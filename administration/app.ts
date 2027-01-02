import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ContractValidator, findRepoRoot } from '../contracts/validator.js';
import { PlatformStore } from '../database/store.js';
import type { AuthUser, PublicUser } from '../database/models.js';
import { HeavyTaskQueue } from '../deployment/heavy-task-queue.js';
import { createSubmissionId, type PreflightResult } from '../deployment/models.js';
import { preflightGate, runPreflight } from '../deployment/preflight/gate.js';
import { buildWorkspaceNetworkPlan } from '../network/workspace-network.js';
import { buildWorkspaceEnforcementSpec, checkStorageQuota } from '../workspace/enforcement.js';
import { validateResourceLimits } from '../workspace/limits.js';
import {
  createWorkspaceId,
  DEFAULT_RESOURCE_LIMITS,
  type ResourceLimits,
  type TenantWorkspace,
} from '../workspace/models.js';
import {
  AuthError,
  authenticateCredentials,
  createLocalUser,
  ensureBootstrapAdmin,
  issueSession,
  resolveSessionUser,
  revokeSession,
  toPublicUser,
  DEFAULT_SESSION_TTL_SECONDS,
} from './auth.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser: AuthUser | null;
  }
}

const SESSION_COOKIE_NAME = 'bahay_session';

const preflightBodySchema = z.object({
  workspaceId: z.string().min(1).optional(),
  repositoryRef: z.string().min(1).max(500),
  commitSha: z.string().min(1).max(128).optional(),
  files: z
    .array(
      z.object({
        path: z.string().min(1).max(500),
        content: z.string().max(2 * 1024 * 1024),
      }),
    )
    .min(1)
    .max(2000),
});

const createDeploymentBodySchema = z.object({
  submissionId: z.string().min(1),
  idleTimeoutSeconds: z.number().int().min(1).max(86400).optional(),
});

const loginBodySchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(1024),
});

const createUserBodySchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(1024),
  role: z.enum(['student', 'admin']),
  tenantId: z.string().min(1).max(128).optional(),
  tenantName: z.string().min(1).max(200).optional(),
});

const resourceLimitsSchema = z
  .object({
    memoryMb: z.number(),
    cpuCores: z.number(),
    maxPids: z.number().int(),
    logMaxBytes: z.number().int(),
    logRetainedFiles: z.number().int(),
    storageLimitBytes: z.number().int(),
  })
  .strict();

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: string[] } };

function ok<T>(data: T): ApiEnvelope<T> {
  return { ok: true, data };
}

function fail(code: string, message: string, details?: string[]): ApiEnvelope<never> {
  return details
    ? { ok: false, error: { code, message, details } }
    : { ok: false, error: { code, message } };
}

function sendError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: string[],
): FastifyReply {
  return reply.code(status).send(fail(code, message, details));
}

function sessionTokenFromRequest(request: FastifyRequest): string | null {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith('Bearer ')) {
    const token = authorization.slice('Bearer '.length).trim();
    if (token) return token;
  }
  const cookie = request.headers.cookie;
  if (!cookie) return null;
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE_NAME) {
      const value = rest.join('=');
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function requireUser(request: FastifyRequest, reply: FastifyReply): AuthUser | null {
  const user = request.authUser;
  if (!user) {
    sendError(reply, 401, 'UNAUTHENTICATED', 'Authentication is required');
    return null;
  }
  return user;
}

function requireAdmin(request: FastifyRequest, reply: FastifyReply): AuthUser | null {
  const user = requireUser(request, reply);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendError(reply, 403, 'FORBIDDEN', 'Administrator role is required');
    return null;
  }
  return user;
}

function canAccessWorkspace(user: AuthUser, workspace: TenantWorkspace): boolean {
  if (workspace.tenantId !== user.tenantId) return false;
  if (user.role === 'admin') return true;
  return workspace.ownerId === user.userId;
}

function workspaceBundle(workspace: TenantWorkspace): {
  workspace: TenantWorkspace;
  enforcement: ReturnType<typeof buildWorkspaceEnforcementSpec>;
  network: ReturnType<typeof buildWorkspaceNetworkPlan>;
} {
  return {
    workspace,
    enforcement: buildWorkspaceEnforcementSpec(workspace),
    network: buildWorkspaceNetworkPlan(workspace),
  };
}

export interface BuildServerOptions {
  store?: PlatformStore;
  contracts?: ContractValidator;
  serveUi?: boolean;
  bootstrapAdmin?: { email: string; password: string; tenantName?: string };
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const store = options.store ?? new PlatformStore(process.env.BAHAY_DB_PATH ?? ':memory:');
  const contracts = options.contracts ?? new ContractValidator();
  if (options.bootstrapAdmin) {
    ensureBootstrapAdmin(store, options.bootstrapAdmin);
  }
  const app = Fastify({ logger: false });
  const heavyTaskQueue = new HeavyTaskQueue({ store });

  app.decorate('platformStore', store);
  app.decorate('contracts', contracts);
  app.decorateRequest('authUser', null);
  app.addHook('onClose', async () => {
    await heavyTaskQueue.stop();
  });
  heavyTaskQueue.start();

  app.addHook('preHandler', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    if (request.method === 'POST' && request.url === '/api/auth/login') return;
    const token = sessionTokenFromRequest(request);
    if (!token) {
      return sendError(reply, 401, 'UNAUTHENTICATED', 'Authentication is required');
    }
    const user = resolveSessionUser(store, token);
    if (!user) {
      return sendError(reply, 401, 'UNAUTHENTICATED', 'Invalid or expired session');
    }
    request.authUser = user;
  });

  app.setErrorHandler((error: Error & { validation?: unknown }, _request, reply) => {
    const status =
      typeof (error as unknown as { statusCode?: number }).statusCode === 'number'
        ? (error as unknown as { statusCode: number }).statusCode
        : 500;
    return reply
      .code(status >= 400 && status < 600 ? status : 500)
      .send(fail('INTERNAL_ERROR', status === 500 ? 'Unexpected platform error' : error.message));
  });

  app.get('/health', async () => ok({ status: 'ok' }));

  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Invalid login request',
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      );
    }
    const user = authenticateCredentials(store, parsed.data.email, parsed.data.password);
    if (!user) {
      return sendError(reply, 401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    const tenant = store.getTenant(user.tenantId);
    if (!tenant || tenant.state !== 'active') {
      return sendError(reply, 403, 'FORBIDDEN', 'Account tenant is not active');
    }
    const { token, session } = issueSession(store, user.userId);
    const secure = request.protocol === 'https' || process.env.NODE_ENV === 'production';
    reply.header('set-cookie', sessionCookie(token, DEFAULT_SESSION_TTL_SECONDS, secure));
    return reply.code(200).send(
      ok({
        user: toPublicUser(user),
        token,
        expiresAt: session.expiresAt,
      }),
    );
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = sessionTokenFromRequest(request);
    if (token) revokeSession(store, token);
    const secure = request.protocol === 'https' || process.env.NODE_ENV === 'production';
    reply.header('set-cookie', sessionCookie('', 0, secure));
    return ok({ loggedOut: true });
  });

  app.get('/api/auth/me', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    return ok({ user: toPublicUser(user) });
  });

  app.post('/api/admin/users', async (request, reply) => {
    const admin = requireAdmin(request, reply);
    if (!admin) return;
    const parsed = createUserBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Invalid account request',
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      );
    }
    try {
      const created = createLocalUser(store, parsed.data);
      return reply.code(201).send(
        ok({
          user: toPublicUser(created.user) satisfies PublicUser,
          tenant: created.tenant,
        }),
      );
    } catch (error) {
      if (error instanceof AuthError) {
        return sendError(reply, error.status, error.code, error.message);
      }
      throw error;
    }
  });

  app.get('/api/workspaces', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    const workspaces = store
      .listWorkspacesByTenant(user.tenantId)
      .filter((workspace) => canAccessWorkspace(user, workspace))
      .map(workspaceBundle);
    return ok(workspaces);
  });

  app.get('/api/workspaces/:workspaceId', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    const params = request.params as { workspaceId?: string };
    if (!params.workspaceId) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'workspaceId is required');
    }
    const workspace = store.getWorkspace(params.workspaceId);
    if (!workspace) {
      return sendError(
        reply,
        404,
        'WORKSPACE_NOT_FOUND',
        `Workspace not found: ${params.workspaceId}`,
      );
    }
    if (!canAccessWorkspace(user, workspace)) {
      return sendError(reply, 403, 'FORBIDDEN', 'Workspace access is denied');
    }
    return ok(workspaceBundle(workspace));
  });

  app.patch('/api/admin/workspaces/:workspaceId/limits', async (request, reply) => {
    const admin = requireAdmin(request, reply);
    if (!admin) return;
    const params = request.params as { workspaceId?: string };
    if (!params.workspaceId) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'workspaceId is required');
    }
    const parsed = resourceLimitsSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Invalid resource limits',
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      );
    }
    const limits: ResourceLimits = parsed.data;
    const validation = validateResourceLimits(limits);
    if (!validation.valid) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Invalid resource limits',
        validation.errors,
      );
    }
    const workspace = store.getWorkspace(params.workspaceId);
    if (!workspace) {
      return sendError(
        reply,
        404,
        'WORKSPACE_NOT_FOUND',
        `Workspace not found: ${params.workspaceId}`,
      );
    }
    const updated = store.updateWorkspaceLimits(workspace.workspaceId, limits);
    return ok(workspaceBundle(updated));
  });

  app.post('/api/preflight', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    const parsed = preflightBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Invalid pre-flight request',
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      );
    }

    const input = parsed.data;
    const now = new Date().toISOString();
    let workspace = input.workspaceId ? store.getWorkspace(input.workspaceId) : null;
    if (input.workspaceId && !workspace) {
      return sendError(
        reply,
        404,
        'WORKSPACE_NOT_FOUND',
        `Workspace not found: ${input.workspaceId}`,
      );
    }
    if (workspace && !canAccessWorkspace(user, workspace)) {
      return sendError(reply, 403, 'FORBIDDEN', 'Workspace access is denied');
    }
    if (!workspace) {
      workspace = {
        workspaceId: createWorkspaceId(),
        tenantId: user.tenantId,
        ownerId: user.userId,
        state: 'active',
        limits: { ...DEFAULT_RESOURCE_LIMITS },
        privateNetworkId: `net_${crypto.randomUUID()}`,
        storageUsedBytes: 0,
        databaseId: null,
        activeDeploymentIds: [],
        createdAt: now,
        updatedAt: now,
      } satisfies TenantWorkspace;
      store.createWorkspace(workspace);
    }

    const submissionId = createSubmissionId();
    let preflightResult: PreflightResult | null = null;
    const enqueued = heavyTaskQueue.enqueue(
      {
        taskType: 'preflight',
        workspaceId: workspace.workspaceId,
        idempotencyKey: submissionId,
      },
      () => {
        const result = runPreflight(submissionId, input.files);
        contracts.assertValid('preflight-result', result);
        preflightResult = result;
        return result.findings.length === 0
          ? result.outcome
          : `${result.outcome}: ${result.findings.length} finding(s)`;
      },
    );

    const completed = await heavyTaskQueue.waitForTask(enqueued.task.taskId);
    if (completed.state !== 'succeeded' || preflightResult === null) {
      return sendError(
        reply,
        503,
        'PREFLIGHT_INTERRUPTED',
        completed.outcomeSummary ?? 'Pre-flight execution did not complete.',
      );
    }

    const audit = store.recordPreflightAudit({
      submissionId,
      workspaceId: workspace.workspaceId,
      repositoryRef: input.repositoryRef,
      commitSha: input.commitSha ?? null,
      result: preflightResult,
    });

    return reply.code(200).send(
      ok({
        submissionId,
        workspaceId: workspace.workspaceId,
        repositoryRef: audit.repositoryRef,
        commitSha: audit.commitSha,
        outcome: audit.outcome,
        findings: audit.findings,
        createdAt: audit.createdAt,
      }),
    );
  });

  app.get('/api/submissions/:submissionId', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    const params = request.params as { submissionId?: string };
    if (!params.submissionId) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'submissionId is required');
    }
    const audit = store.getPreflightAudit(params.submissionId);
    if (!audit) {
      return sendError(reply, 404, 'SUBMISSION_NOT_FOUND', 'Submission not found');
    }
    const workspace = store.getWorkspace(audit.workspaceId);
    if (!workspace) {
      return sendError(reply, 404, 'WORKSPACE_NOT_FOUND', 'Submission workspace not found');
    }
    if (!canAccessWorkspace(user, workspace)) {
      return sendError(reply, 403, 'FORBIDDEN', 'Submission access is denied');
    }
    return ok(audit);
  });

  app.post('/api/deployments', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    const parsed = createDeploymentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Invalid deployment request',
        parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      );
    }

    const { submissionId, idleTimeoutSeconds } = parsed.data;
    const audit = store.getPreflightAudit(submissionId);
    if (!audit) {
      return sendError(reply, 404, 'SUBMISSION_NOT_FOUND', 'Submission not found');
    }
    const workspace = store.getWorkspace(audit.workspaceId);
    if (!workspace) {
      return sendError(reply, 404, 'WORKSPACE_NOT_FOUND', 'Submission workspace not found');
    }
    if (!canAccessWorkspace(user, workspace)) {
      return sendError(reply, 403, 'FORBIDDEN', 'Deployment access is denied');
    }

    const result: PreflightResult = {
      submissionId: audit.submissionId,
      outcome: audit.outcome,
      findings: audit.findings,
    };
    const gate = preflightGate(result);
    if (!gate.allowed) {
      return sendError(
        reply,
        409,
        'PREFLIGHT_REJECTED',
        gate.reason ?? 'Pre-flight gate rejected the deployment',
        audit.findings.map(
          (finding) => `${finding.category}: ${finding.trackedPath} — ${finding.remediation}`,
        ),
      );
    }

    const quota = checkStorageQuota(workspace);
    if (!quota.allowed) {
      return sendError(
        reply,
        409,
        'STORAGE_QUOTA_EXCEEDED',
        quota.reason ?? 'Workspace storage quota is exceeded',
        [`usedBytes=${quota.usedBytes}`, `limitBytes=${quota.limitBytes}`],
      );
    }

    const deployment = store.createDeployment({
      workspaceId: audit.workspaceId,
      submissionId,
      ...(idleTimeoutSeconds === undefined ? {} : { idleTimeoutSeconds }),
    });
    return reply.code(201).send(ok(deployment));
  });

  app.get('/api/deployments', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    const visible = store.listDeployments().filter((deployment) => {
      const workspace = store.getWorkspace(deployment.workspaceId);
      return workspace !== null && canAccessWorkspace(user, workspace);
    });
    return ok(visible);
  });

  app.get('/api/deployments/:deploymentId', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return;
    const params = request.params as { deploymentId?: string };
    if (!params.deploymentId) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'deploymentId is required');
    }
    const deployment = store.getDeployment(params.deploymentId);
    if (!deployment) {
      return sendError(reply, 404, 'DEPLOYMENT_NOT_FOUND', 'Deployment not found');
    }
    const workspace = store.getWorkspace(deployment.workspaceId);
    if (!workspace) {
      return sendError(reply, 404, 'WORKSPACE_NOT_FOUND', 'Deployment workspace not found');
    }
    if (!canAccessWorkspace(user, workspace)) {
      return sendError(reply, 403, 'FORBIDDEN', 'Deployment access is denied');
    }
    return ok(deployment);
  });

  if (options.serveUi !== false) {
    const uiDist = join(findRepoRoot(), 'administration', 'ui', 'dist');
    if (existsSync(uiDist)) {
      void app.register(fastifyStatic, {
        root: uiDist,
        prefix: '/bahaycloud/',
      });
      app.get('/', async (_request, reply) => reply.redirect('/bahaycloud/'));
    }
  }

  return app;
}
