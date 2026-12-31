import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { z } from 'zod';
import { ContractValidator, findRepoRoot } from '../contracts/validator.js';
import { PlatformStore } from '../database/store.js';
import { createSubmissionId, type PreflightResult } from '../deployment/models.js';
import { preflightGate, runPreflight } from '../deployment/preflight/gate.js';
import {
  createWorkspaceId,
  DEFAULT_RESOURCE_LIMITS,
  type TenantWorkspace,
} from '../workspace/models.js';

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

export interface BuildServerOptions {
  store?: PlatformStore;
  contracts?: ContractValidator;
  serveUi?: boolean;
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const store = options.store ?? new PlatformStore(process.env.BAHAY_DB_PATH ?? ':memory:');
  const contracts = options.contracts ?? new ContractValidator();
  const app = Fastify({ logger: false });

  app.decorate('platformStore', store);
  app.decorate('contracts', contracts);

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

  app.post('/api/preflight', async (request, reply) => {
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
    if (!workspace) {
      workspace = {
        workspaceId: createWorkspaceId(),
        tenantId: `tenant_${crypto.randomUUID()}`,
        ownerId: 'student_demo',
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
    const result = runPreflight(submissionId, input.files);
    contracts.assertValid('preflight-result', result);

    const audit = store.recordPreflightAudit({
      submissionId,
      workspaceId: workspace.workspaceId,
      repositoryRef: input.repositoryRef,
      commitSha: input.commitSha ?? null,
      result,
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
    const params = request.params as { submissionId?: string };
    if (!params.submissionId) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'submissionId is required');
    }
    const audit = store.getPreflightAudit(params.submissionId);
    if (!audit) {
      return sendError(reply, 404, 'SUBMISSION_NOT_FOUND', 'Submission not found');
    }
    return ok(audit);
  });

  app.post('/api/deployments', async (request, reply) => {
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

    const deployment = store.createDeployment({
      workspaceId: audit.workspaceId,
      submissionId,
      ...(idleTimeoutSeconds === undefined ? {} : { idleTimeoutSeconds }),
    });
    return reply.code(201).send(ok(deployment));
  });

  app.get('/api/deployments', async () => ok(store.listDeployments()));

  app.get('/api/deployments/:deploymentId', async (request, reply) => {
    const params = request.params as { deploymentId?: string };
    if (!params.deploymentId) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'deploymentId is required');
    }
    const deployment = store.getDeployment(params.deploymentId);
    if (!deployment) {
      return sendError(reply, 404, 'DEPLOYMENT_NOT_FOUND', 'Deployment not found');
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
