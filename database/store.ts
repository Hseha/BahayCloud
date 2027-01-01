import Database from 'better-sqlite3';
import {
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  createDeploymentId,
  createTaskId,
  type Deployment,
  type DeploymentState,
  type DeploymentTransitionReason,
  type HeavyTask,
  type HeavyTaskState,
  type PreflightResult,
} from '../deployment/models.js';
import { assertDeploymentTransition } from '../deployment/state.js';
import type { QuotaSnapshot } from '../workspace/quota.js';
import { assertValidResourceLimits } from '../workspace/limits.js';
import type {
  ResourceLimits,
  TenantWorkspace,
  WorkspaceLifecycleState,
} from '../workspace/models.js';
import type {
  AccountState,
  AuthRole,
  AuthSession,
  AuthUser,
  Tenant,
  TenantState,
} from './models.js';
import { SCHEMA_SQL } from './schema.js';

interface TenantRow {
  tenant_id: string;
  display_name: string;
  state: TenantState;
  created_at: string;
}

interface UserRow {
  user_id: string;
  tenant_id: string;
  email: string;
  password_hash: string;
  role: AuthRole;
  state: AccountState;
  created_at: string;
}

interface SessionRow {
  session_id: string;
  user_id: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
}

interface WorkspaceRow {
  workspace_id: string;
  tenant_id: string;
  owner_id: string;
  state: WorkspaceLifecycleState;
  limits_json: string;
  private_network_id: string;
  storage_used_bytes: number;
  database_id: string | null;
  active_deployment_ids_json: string;
  created_at: string;
  updated_at: string;
}

interface DeploymentRow {
  deployment_id: string;
  workspace_id: string;
  submission_id: string;
  state: DeploymentState;
  route_id: string | null;
  last_accessed_at: string | null;
  idle_since: string | null;
  idle_timeout_seconds: number;
  created_at: string;
  updated_at: string;
}

interface PreflightAuditRow {
  submission_id: string;
  workspace_id: string;
  repository_ref: string;
  commit_sha: string | null;
  outcome: PreflightResult['outcome'];
  findings_json: string;
  created_at: string;
}

interface HeavyTaskRow {
  task_id: string;
  task_type: HeavyTask['taskType'];
  workspace_id: string;
  state: HeavyTaskState;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  outcome_summary: string | null;
}

interface QuotaRow {
  snapshot_id: string;
  workspace_id: string;
  used_bytes: number;
  limit_bytes: number;
  created_at: string;
}

export interface PreflightAuditRecord {
  submissionId: string;
  workspaceId: string;
  repositoryRef: string;
  commitSha: string | null;
  outcome: PreflightResult['outcome'];
  findings: PreflightResult['findings'];
  createdAt: string;
}

export interface CreateDeploymentInput {
  workspaceId: string;
  submissionId: string;
  idleTimeoutSeconds?: number;
}

export class PlatformStore {
  private readonly db: Database.Database;

  constructor(filename = ':memory:') {
    this.db = new Database(filename);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(SCHEMA_SQL);
  }

  close(): void {
    this.db.close();
  }

  createTenant(tenant: Tenant): Tenant {
    this.db
      .prepare(
        `INSERT INTO tenants (tenant_id, display_name, state, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(tenant.tenantId, tenant.displayName, tenant.state, tenant.createdAt);
    return tenant;
  }

  getTenant(tenantId: string): Tenant | null {
    const row = this.db.prepare('SELECT * FROM tenants WHERE tenant_id = ?').get(tenantId) as
      TenantRow | undefined;
    if (!row) return null;
    return {
      tenantId: row.tenant_id,
      displayName: row.display_name,
      state: row.state,
      createdAt: row.created_at,
    };
  }

  createUser(user: AuthUser): AuthUser {
    this.db
      .prepare(
        `INSERT INTO users (user_id, tenant_id, email, password_hash, role, state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.userId,
        user.tenantId,
        user.email,
        user.passwordHash,
        user.role,
        user.state,
        user.createdAt,
      );
    return user;
  }

  getUserByEmail(email: string): AuthUser | null {
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      UserRow | undefined;
    return row ? this.toUser(row) : null;
  }

  getUserById(userId: string): AuthUser | null {
    const row = this.db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId) as
      UserRow | undefined;
    return row ? this.toUser(row) : null;
  }

  createSession(session: AuthSession): AuthSession {
    this.db
      .prepare(
        `INSERT INTO sessions (session_id, user_id, token_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        session.sessionId,
        session.userId,
        session.tokenHash,
        session.createdAt,
        session.expiresAt,
      );
    return session;
  }

  getSessionByTokenHash(tokenHash: string): AuthSession | null {
    const row = this.db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash) as
      SessionRow | undefined;
    if (!row) return null;
    return {
      sessionId: row.session_id,
      userId: row.user_id,
      tokenHash: row.token_hash,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  deleteSession(sessionId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE session_id = ?').run(sessionId);
  }

  createWorkspace(workspace: TenantWorkspace): void {
    assertValidResourceLimits(workspace.limits);
    if (!workspace.privateNetworkId.trim()) {
      throw new Error('Workspace privateNetworkId is required');
    }
    this.db
      .prepare(
        `INSERT INTO workspaces (
          workspace_id, tenant_id, owner_id, state, limits_json, private_network_id,
          storage_used_bytes, database_id, active_deployment_ids_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        workspace.workspaceId,
        workspace.tenantId,
        workspace.ownerId,
        workspace.state,
        JSON.stringify(workspace.limits),
        workspace.privateNetworkId,
        workspace.storageUsedBytes,
        workspace.databaseId,
        JSON.stringify(workspace.activeDeploymentIds),
        workspace.createdAt,
        workspace.updatedAt,
      );
  }

  getWorkspace(workspaceId: string): TenantWorkspace | null {
    const row = this.db
      .prepare('SELECT * FROM workspaces WHERE workspace_id = ?')
      .get(workspaceId) as WorkspaceRow | undefined;
    return row ? this.toWorkspace(row) : null;
  }

  listWorkspacesByTenant(tenantId: string): TenantWorkspace[] {
    const rows = this.db
      .prepare('SELECT * FROM workspaces WHERE tenant_id = ? ORDER BY created_at ASC')
      .all(tenantId) as WorkspaceRow[];
    return rows.map((row) => this.toWorkspace(row));
  }

  updateWorkspaceState(workspaceId: string, state: WorkspaceLifecycleState): void {
    const result = this.db
      .prepare('UPDATE workspaces SET state = ?, updated_at = ? WHERE workspace_id = ?')
      .run(state, new Date().toISOString(), workspaceId);
    if (result.changes === 0) {
      throw new Error(`Workspace not found: ${workspaceId}`);
    }
  }

  updateWorkspaceLimits(workspaceId: string, limits: ResourceLimits): TenantWorkspace {
    assertValidResourceLimits(limits);
    const result = this.db
      .prepare('UPDATE workspaces SET limits_json = ?, updated_at = ? WHERE workspace_id = ?')
      .run(JSON.stringify(limits), new Date().toISOString(), workspaceId);
    if (result.changes === 0) {
      throw new Error(`Workspace not found: ${workspaceId}`);
    }
    const workspace = this.getWorkspace(workspaceId);
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`);
    return workspace;
  }

  updateWorkspaceStorageUsage(workspaceId: string, storageUsedBytes: number): TenantWorkspace {
    if (!Number.isInteger(storageUsedBytes) || storageUsedBytes < 0) {
      throw new Error('storageUsedBytes must be a non-negative integer');
    }
    const result = this.db
      .prepare(
        'UPDATE workspaces SET storage_used_bytes = ?, updated_at = ? WHERE workspace_id = ?',
      )
      .run(storageUsedBytes, new Date().toISOString(), workspaceId);
    if (result.changes === 0) {
      throw new Error(`Workspace not found: ${workspaceId}`);
    }
    const workspace = this.getWorkspace(workspaceId);
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`);
    return workspace;
  }

  recordPreflightAudit(input: {
    submissionId: string;
    workspaceId: string;
    repositoryRef: string;
    commitSha: string | null;
    result: PreflightResult;
  }): PreflightAuditRecord {
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO preflight_audits (
          submission_id, workspace_id, repository_ref, commit_sha, outcome, findings_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.submissionId,
        input.workspaceId,
        input.repositoryRef,
        input.commitSha,
        input.result.outcome,
        JSON.stringify(input.result.findings),
        createdAt,
      );
    return {
      submissionId: input.submissionId,
      workspaceId: input.workspaceId,
      repositoryRef: input.repositoryRef,
      commitSha: input.commitSha,
      outcome: input.result.outcome,
      findings: input.result.findings,
      createdAt,
    };
  }

  getPreflightAudit(submissionId: string): PreflightAuditRecord | null {
    const row = this.db
      .prepare('SELECT * FROM preflight_audits WHERE submission_id = ?')
      .get(submissionId) as PreflightAuditRow | undefined;
    if (!row) return null;
    return {
      submissionId: row.submission_id,
      workspaceId: row.workspace_id,
      repositoryRef: row.repository_ref,
      commitSha: row.commit_sha,
      outcome: row.outcome,
      findings: JSON.parse(row.findings_json) as PreflightResult['findings'],
      createdAt: row.created_at,
    };
  }

  createDeployment(input: CreateDeploymentInput): Deployment {
    const now = new Date().toISOString();
    const deployment: Deployment = {
      deploymentId: createDeploymentId(),
      workspaceId: input.workspaceId,
      submissionId: input.submissionId,
      state: 'queued',
      routeId: null,
      lastAccessedAt: null,
      idleSince: null,
      idleTimeoutSeconds: input.idleTimeoutSeconds ?? DEFAULT_IDLE_TIMEOUT_SECONDS,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO deployments (
          deployment_id, workspace_id, submission_id, state, route_id,
          last_accessed_at, idle_since, idle_timeout_seconds, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        deployment.deploymentId,
        deployment.workspaceId,
        deployment.submissionId,
        deployment.state,
        deployment.routeId,
        deployment.lastAccessedAt,
        deployment.idleSince,
        deployment.idleTimeoutSeconds,
        deployment.createdAt,
        deployment.updatedAt,
      );
    return deployment;
  }

  getDeployment(deploymentId: string): Deployment | null {
    const row = this.db
      .prepare('SELECT * FROM deployments WHERE deployment_id = ?')
      .get(deploymentId) as DeploymentRow | undefined;
    return row ? this.toDeployment(row) : null;
  }

  listDeployments(): Deployment[] {
    const rows = this.db
      .prepare('SELECT * FROM deployments ORDER BY created_at ASC')
      .all() as DeploymentRow[];
    return rows.map((row) => this.toDeployment(row));
  }

  updateDeploymentState(
    deploymentId: string,
    to: DeploymentState,
    reason: DeploymentTransitionReason,
  ): Deployment {
    const deployment = this.getDeployment(deploymentId);
    if (!deployment) {
      throw new Error(`Deployment not found: ${deploymentId}`);
    }
    assertDeploymentTransition(deployment.state, to, reason);
    const now = new Date().toISOString();
    const idleSince = to === 'idle' ? now : to === 'active' ? null : deployment.idleSince;
    this.db
      .prepare(
        'UPDATE deployments SET state = ?, idle_since = ?, updated_at = ? WHERE deployment_id = ?',
      )
      .run(to, idleSince, now, deploymentId);
    return { ...deployment, state: to, idleSince, updatedAt: now };
  }

  updateDeploymentAccess(deploymentId: string, at: Date = new Date()): void {
    const result = this.db
      .prepare(
        'UPDATE deployments SET last_accessed_at = ?, updated_at = ? WHERE deployment_id = ?',
      )
      .run(at.toISOString(), new Date().toISOString(), deploymentId);
    if (result.changes === 0) {
      throw new Error(`Deployment not found: ${deploymentId}`);
    }
  }

  createHeavyTask(taskType: HeavyTask['taskType'], workspaceId: string): HeavyTask {
    const task: HeavyTask = {
      taskId: createTaskId(),
      taskType,
      workspaceId,
      state: 'queued',
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
      outcomeSummary: null,
    };
    this.db
      .prepare(
        `INSERT INTO heavy_tasks (
          task_id, task_type, workspace_id, state, created_at, started_at, completed_at, outcome_summary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        task.taskId,
        task.taskType,
        task.workspaceId,
        task.state,
        task.createdAt,
        task.startedAt,
        task.completedAt,
        task.outcomeSummary,
      );
    return task;
  }

  updateHeavyTaskState(
    taskId: string,
    state: HeavyTaskState,
    outcomeSummary: string | null = null,
  ): HeavyTask {
    const row = this.db.prepare('SELECT * FROM heavy_tasks WHERE task_id = ?').get(taskId) as
      HeavyTaskRow | undefined;
    if (!row) throw new Error(`Heavy task not found: ${taskId}`);
    const now = new Date().toISOString();
    const startedAt = state === 'running' ? (row.started_at ?? now) : row.started_at;
    const completedAt =
      state === 'succeeded' || state === 'failed' || state === 'cancelled' ? now : row.completed_at;
    this.db
      .prepare(
        `UPDATE heavy_tasks
         SET state = ?, started_at = ?, completed_at = ?, outcome_summary = ?
         WHERE task_id = ?`,
      )
      .run(state, startedAt, completedAt, outcomeSummary ?? row.outcome_summary, taskId);
    return {
      taskId: row.task_id,
      taskType: row.task_type,
      workspaceId: row.workspace_id,
      state,
      createdAt: row.created_at,
      startedAt,
      completedAt,
      outcomeSummary: outcomeSummary ?? row.outcome_summary,
    };
  }

  createQuotaSnapshot(snapshot: QuotaSnapshot): void {
    this.db
      .prepare(
        `INSERT INTO quota_snapshots (snapshot_id, workspace_id, used_bytes, limit_bytes, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        snapshot.snapshotId,
        snapshot.workspaceId,
        snapshot.usedBytes,
        snapshot.limitBytes,
        snapshot.createdAt,
      );
  }

  listQuotaSnapshots(workspaceId: string): QuotaSnapshot[] {
    const rows = this.db
      .prepare('SELECT * FROM quota_snapshots WHERE workspace_id = ? ORDER BY created_at ASC')
      .all(workspaceId) as QuotaRow[];
    return rows.map((row) => ({
      snapshotId: row.snapshot_id,
      workspaceId: row.workspace_id,
      usedBytes: row.used_bytes,
      limitBytes: row.limit_bytes,
      createdAt: row.created_at,
    }));
  }

  private toUser(row: UserRow): AuthUser {
    return {
      userId: row.user_id,
      tenantId: row.tenant_id,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
      state: row.state,
      createdAt: row.created_at,
    };
  }

  private toWorkspace(row: WorkspaceRow): TenantWorkspace {
    return {
      workspaceId: row.workspace_id,
      tenantId: row.tenant_id,
      ownerId: row.owner_id,
      state: row.state,
      limits: JSON.parse(row.limits_json) as TenantWorkspace['limits'],
      privateNetworkId: row.private_network_id,
      storageUsedBytes: row.storage_used_bytes,
      databaseId: row.database_id,
      activeDeploymentIds: JSON.parse(row.active_deployment_ids_json) as string[],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private toDeployment(row: DeploymentRow): Deployment {
    return {
      deploymentId: row.deployment_id,
      workspaceId: row.workspace_id,
      submissionId: row.submission_id,
      state: row.state,
      routeId: row.route_id,
      lastAccessedAt: row.last_accessed_at,
      idleSince: row.idle_since,
      idleTimeoutSeconds: row.idle_timeout_seconds,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
