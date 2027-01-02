import Database from 'better-sqlite3';
import {
  DEFAULT_HEAVY_TASK_MAX_ATTEMPTS,
  DEFAULT_HEAVY_TASK_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  MAX_HEAVY_TASK_MAX_ATTEMPTS,
  MAX_HEAVY_TASK_TIMEOUT_MS,
  createDeploymentId,
  createTaskId,
  type Deployment,
  type DeploymentState,
  type DeploymentTransitionReason,
  type HeavyTask,
  type HeavyTaskState,
  type HeavyTaskType,
  type PreflightResult,
} from '../deployment/models.js';
import {
  assertHeavyTaskTransition,
  isTerminalHeavyTaskState,
} from '../deployment/heavy-task-state.js';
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
  task_type: HeavyTaskType;
  workspace_id: string;
  state: HeavyTaskState;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  outcome_summary: string | null;
  attempt: number;
  max_attempts: number;
  idempotency_key: string | null;
  worker_id: string | null;
  lease_expires_at: string | null;
  cancel_requested_at: string | null;
  timeout_ms: number;
  idempotent: number;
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

export interface EnqueueHeavyTaskInput {
  taskType: HeavyTaskType;
  workspaceId: string;
  idempotencyKey?: string | null;
  timeoutMs?: number;
  maxAttempts?: number;
  idempotent?: boolean;
}

export interface EnqueueHeavyTaskResult {
  task: HeavyTask;
  created: boolean;
}

export interface HeavyTaskLeaseRenewal {
  renewed: boolean;
  cancelRequested: boolean;
  state: HeavyTaskState | null;
}

const MAX_OUTCOME_SUMMARY_LENGTH = 2000;

const LEGACY_HEAVY_TASK_COLUMNS = [
  'task_id',
  'task_type',
  'workspace_id',
  'state',
  'created_at',
  'started_at',
  'completed_at',
  'outcome_summary',
] as const;

const HEAVY_TASK_COLUMN_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['attempt', 'ALTER TABLE heavy_tasks ADD COLUMN attempt INTEGER NOT NULL DEFAULT 0'],
  ['max_attempts', 'ALTER TABLE heavy_tasks ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 1'],
  ['idempotency_key', 'ALTER TABLE heavy_tasks ADD COLUMN idempotency_key TEXT'],
  ['worker_id', 'ALTER TABLE heavy_tasks ADD COLUMN worker_id TEXT'],
  ['lease_expires_at', 'ALTER TABLE heavy_tasks ADD COLUMN lease_expires_at TEXT'],
  ['cancel_requested_at', 'ALTER TABLE heavy_tasks ADD COLUMN cancel_requested_at TEXT'],
  ['timeout_ms', 'ALTER TABLE heavy_tasks ADD COLUMN timeout_ms INTEGER NOT NULL DEFAULT 60000'],
  ['idempotent', 'ALTER TABLE heavy_tasks ADD COLUMN idempotent INTEGER NOT NULL DEFAULT 0'],
];

const REQUIRED_HEAVY_TASK_COLUMNS = [
  ...LEGACY_HEAVY_TASK_COLUMNS,
  ...HEAVY_TASK_COLUMN_MIGRATIONS.map(([name]) => name),
] as const;

function boundedOutcomeSummary(summary: string | null): string | null {
  if (summary === null) return null;
  return summary.slice(0, MAX_OUTCOME_SUMMARY_LENGTH);
}

function validateHeavyTaskTimeout(timeoutMs: number): number {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_HEAVY_TASK_TIMEOUT_MS) {
    throw new Error(
      `Heavy task timeout must be an integer between 1 and ${MAX_HEAVY_TASK_TIMEOUT_MS} ms`,
    );
  }
  return timeoutMs;
}

function validateHeavyTaskMaxAttempts(maxAttempts: number): number {
  if (
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1 ||
    maxAttempts > MAX_HEAVY_TASK_MAX_ATTEMPTS
  ) {
    throw new Error(
      `Heavy task maxAttempts must be an integer between 1 and ${MAX_HEAVY_TASK_MAX_ATTEMPTS}`,
    );
  }
  return maxAttempts;
}

export class PlatformStore {
  private readonly db: Database.Database;

  constructor(filename = ':memory:') {
    this.db = new Database(filename);
    try {
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('foreign_keys = ON');
      this.db.exec(SCHEMA_SQL);
      this.migrateHeavyTaskSchema();
    } catch (error) {
      try {
        this.db.close();
      } catch {
        // Preserve the original initialization failure.
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to initialize platform database schema: ${message}`, {
        cause: error,
      });
    }
  }

  private migrateHeavyTaskSchema(): void {
    const migrate = this.db.transaction((): void => {
      const table = this.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'heavy_tasks'")
        .get() as { name: string } | undefined;
      if (!table) {
        throw new Error('Required heavy_tasks table is missing after schema initialization');
      }
      const columns = this.db.prepare('PRAGMA table_info(heavy_tasks)').all() as Array<{
        name: string;
      }>;
      const existing = new Set(columns.map((column) => column.name));
      const missingLegacy = LEGACY_HEAVY_TASK_COLUMNS.filter((name) => !existing.has(name));
      if (missingLegacy.length > 0) {
        throw new Error(
          `Unsupported heavy_tasks schema; missing legacy columns: ${missingLegacy.join(', ')}`,
        );
      }
      for (const [name, statement] of HEAVY_TASK_COLUMN_MIGRATIONS) {
        if (!existing.has(name)) {
          this.db.exec(statement);
          existing.add(name);
        }
      }
      const missingAfterMigration = REQUIRED_HEAVY_TASK_COLUMNS.filter(
        (name) => !existing.has(name),
      );
      if (missingAfterMigration.length > 0) {
        throw new Error(
          `Failed to migrate heavy_tasks schema; missing columns: ${missingAfterMigration.join(', ')}`,
        );
      }
      this.db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS heavy_tasks_running_unique_idx
          ON heavy_tasks(state) WHERE state = 'running';
        CREATE INDEX IF NOT EXISTS heavy_tasks_queued_idx
          ON heavy_tasks(state, created_at, task_id);
        CREATE UNIQUE INDEX IF NOT EXISTS heavy_tasks_idempotency_idx
          ON heavy_tasks(idempotency_key) WHERE idempotency_key IS NOT NULL;
      `);
      this.db.exec(
        `CREATE TABLE IF NOT EXISTS capacity_lock (
          id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          worker_id TEXT NOT NULL,
          expires_at TEXT NOT NULL
        )`,
      );
      this.migrateCapacityLockSchema();
    });
    migrate.immediate();
  }

  private migrateCapacityLockSchema(): void {
    const tableInfo = this.db.prepare('PRAGMA table_info(capacity_lock)').all() as Array<{
      name: string;
    }>;
    if (tableInfo.length === 0) return;
    const hasId = tableInfo.some((column) => column.name === 'id');
    const hasWorkerId = tableInfo.some((column) => column.name === 'worker_id');
    if (hasId && hasWorkerId) return;
    const existing = this.db
      .prepare('SELECT worker_id, expires_at FROM capacity_lock LIMIT 1')
      .get() as { worker_id: string; expires_at: string } | undefined;
    this.db.exec('DROP TABLE IF EXISTS capacity_lock');
    this.db.exec(
      `CREATE TABLE capacity_lock (
        id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        worker_id TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )`,
    );
    if (existing) {
      this.db
        .prepare('INSERT INTO capacity_lock (id, worker_id, expires_at) VALUES (1, ?, ?)')
        .run(existing.worker_id, existing.expires_at);
    }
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

  enqueueHeavyTask(input: EnqueueHeavyTaskInput): EnqueueHeavyTaskResult {
    const timeoutMs = validateHeavyTaskTimeout(input.timeoutMs ?? DEFAULT_HEAVY_TASK_TIMEOUT_MS);
    const maxAttempts = validateHeavyTaskMaxAttempts(
      input.maxAttempts ?? DEFAULT_HEAVY_TASK_MAX_ATTEMPTS,
    );
    const idempotencyKey = input.idempotencyKey?.trim() || null;
    const idempotent = input.idempotent === true;

    const enqueue = this.db.transaction((): EnqueueHeavyTaskResult => {
      if (idempotencyKey !== null) {
        const existing = this.db
          .prepare('SELECT * FROM heavy_tasks WHERE idempotency_key = ?')
          .get(idempotencyKey) as HeavyTaskRow | undefined;
        if (existing) {
          if (
            existing.task_type !== input.taskType ||
            existing.workspace_id !== input.workspaceId
          ) {
            throw new Error(`Heavy task idempotency key conflict: ${idempotencyKey}`);
          }
          return { task: this.toHeavyTask(existing), created: false };
        }
      }

      const task: HeavyTask = {
        taskId: createTaskId(),
        taskType: input.taskType,
        workspaceId: input.workspaceId,
        state: 'queued',
        createdAt: new Date().toISOString(),
        startedAt: null,
        completedAt: null,
        outcomeSummary: null,
        attempt: 0,
        maxAttempts,
        idempotencyKey,
        workerId: null,
        leaseExpiresAt: null,
        cancelRequestedAt: null,
        timeoutMs,
        idempotent,
      };
      this.db
        .prepare(
          `INSERT INTO heavy_tasks (
            task_id, task_type, workspace_id, state, created_at, started_at,
            completed_at, outcome_summary, attempt, max_attempts, idempotency_key,
            worker_id, lease_expires_at, cancel_requested_at, timeout_ms, idempotent
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          task.attempt,
          task.maxAttempts,
          task.idempotencyKey,
          task.workerId,
          task.leaseExpiresAt,
          task.cancelRequestedAt,
          task.timeoutMs,
          task.idempotent ? 1 : 0,
        );
      return { task, created: true };
    });

    return enqueue.immediate();
  }

  createHeavyTask(
    taskType: HeavyTaskType,
    workspaceId: string,
    options: Omit<EnqueueHeavyTaskInput, 'taskType' | 'workspaceId'> = {},
  ): HeavyTask {
    return this.enqueueHeavyTask({ taskType, workspaceId, ...options }).task;
  }

  getHeavyTask(taskId: string): HeavyTask | null {
    const row = this.db.prepare('SELECT * FROM heavy_tasks WHERE task_id = ?').get(taskId) as
      HeavyTaskRow | undefined;
    return row ? this.toHeavyTask(row) : null;
  }

  listHeavyTasks(workspaceId?: string): HeavyTask[] {
    const rows = (
      workspaceId
        ? this.db
            .prepare(
              `SELECT * FROM heavy_tasks WHERE workspace_id = ?
               ORDER BY created_at ASC, rowid ASC`,
            )
            .all(workspaceId)
        : this.db.prepare('SELECT * FROM heavy_tasks ORDER BY created_at ASC, rowid ASC').all()
    ) as HeavyTaskRow[];
    return rows.map((row) => this.toHeavyTask(row));
  }

  claimNextHeavyTask(
    workerId: string,
    leaseExpiresAt: Date,
    now: Date = new Date(),
  ): HeavyTask | null {
    const nowIso = now.toISOString();
    const leaseIso = leaseExpiresAt.toISOString();
    const claim = this.db.transaction((): HeavyTask | null => {
      this.recoverExpiredHeavyTaskRows(nowIso);
      const running = this.db
        .prepare("SELECT 1 AS present FROM heavy_tasks WHERE state = 'running' LIMIT 1")
        .get();
      if (running) return null;

      const candidate = this.db
        .prepare(
          `SELECT * FROM heavy_tasks
           WHERE state = 'queued'
           ORDER BY created_at ASC, rowid ASC
           LIMIT 1`,
        )
        .get() as HeavyTaskRow | undefined;
      if (!candidate) return null;

      const result = this.db
        .prepare(
          `UPDATE heavy_tasks
           SET state = 'running',
               started_at = COALESCE(started_at, ?),
               completed_at = NULL,
               worker_id = ?,
               lease_expires_at = ?,
               attempt = attempt + 1,
               cancel_requested_at = NULL
           WHERE task_id = ? AND state = 'queued'`,
        )
        .run(nowIso, workerId, leaseIso, candidate.task_id);
      if (result.changes !== 1) return null;

      const claimed = this.db
        .prepare('SELECT * FROM heavy_tasks WHERE task_id = ?')
        .get(candidate.task_id) as HeavyTaskRow | undefined;
      return claimed ? this.toHeavyTask(claimed) : null;
    });

    return claim.immediate();
  }

  renewHeavyTaskLease(
    taskId: string,
    workerId: string,
    leaseExpiresAt: Date,
  ): HeavyTaskLeaseRenewal {
    const result = this.db
      .prepare(
        `UPDATE heavy_tasks
         SET lease_expires_at = ?
         WHERE task_id = ? AND state = 'running' AND worker_id = ?`,
      )
      .run(leaseExpiresAt.toISOString(), taskId, workerId);
    if (result.changes === 0) {
      const row = this.db.prepare('SELECT state FROM heavy_tasks WHERE task_id = ?').get(taskId) as
        { state: HeavyTaskState } | undefined;
      return { renewed: false, cancelRequested: false, state: row?.state ?? null };
    }
    const row = this.db
      .prepare('SELECT state, cancel_requested_at FROM heavy_tasks WHERE task_id = ?')
      .get(taskId) as { state: HeavyTaskState; cancel_requested_at: string | null } | undefined;
    return {
      renewed: true,
      cancelRequested: row?.cancel_requested_at !== null && row?.cancel_requested_at !== undefined,
      state: row?.state ?? null,
    };
  }

  recoverExpiredHeavyTasks(now: Date = new Date()): HeavyTask[] {
    const recover = this.db.transaction((): HeavyTask[] =>
      this.recoverExpiredHeavyTaskRows(now.toISOString()),
    );
    return recover.immediate();
  }

  private recoverExpiredHeavyTaskRows(nowIso: string): HeavyTask[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM heavy_tasks
         WHERE state = 'running'
           AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(nowIso) as HeavyTaskRow[];
    if (rows.length === 0) return [];
    const update = this.db.prepare(
      `UPDATE heavy_tasks
       SET state = 'failed',
           completed_at = ?,
           outcome_summary = ?,
           worker_id = NULL,
           lease_expires_at = NULL
       WHERE task_id = ? AND state = 'running'`,
    );
    const summary =
      'Interrupted: worker lease expired before completion; task was not automatically retried.';
    return rows.map((row) => {
      update.run(nowIso, summary, row.task_id);
      const updated: HeavyTaskRow = {
        ...row,
        state: 'failed',
        completed_at: nowIso,
        outcome_summary: summary,
        worker_id: null,
        lease_expires_at: null,
      };
      return this.toHeavyTask(updated);
    });
  }

  requestHeavyTaskCancellation(taskId: string, now: Date = new Date()): HeavyTask {
    const nowIso = now.toISOString();
    const cancel = this.db.transaction((): HeavyTask => {
      const row = this.db.prepare('SELECT * FROM heavy_tasks WHERE task_id = ?').get(taskId) as
        HeavyTaskRow | undefined;
      if (!row) throw new Error(`Heavy task not found: ${taskId}`);
      assertHeavyTaskTransition(row.state, 'cancelled');
      if (row.state === 'queued') {
        const summary = 'Cancelled before execution.';
        this.db
          .prepare(
            `UPDATE heavy_tasks
             SET state = 'cancelled',
                 completed_at = ?,
                 outcome_summary = ?,
                 cancel_requested_at = ?
             WHERE task_id = ? AND state = 'queued'`,
          )
          .run(nowIso, summary, nowIso, taskId);
        const updated: HeavyTaskRow = {
          ...row,
          state: 'cancelled',
          completed_at: nowIso,
          outcome_summary: summary,
          cancel_requested_at: nowIso,
        };
        return this.toHeavyTask(updated);
      }

      const cancelRequestedAt = row.cancel_requested_at ?? nowIso;
      this.db
        .prepare(
          `UPDATE heavy_tasks
           SET cancel_requested_at = ?
           WHERE task_id = ? AND state = 'running'`,
        )
        .run(cancelRequestedAt, taskId);
      const updated: HeavyTaskRow = { ...row, cancel_requested_at: cancelRequestedAt };
      return this.toHeavyTask(updated);
    });
    return cancel.immediate();
  }

  finishHeavyTask(
    taskId: string,
    workerId: string,
    state: 'succeeded' | 'failed' | 'cancelled',
    outcomeSummary: string | null,
    now: Date = new Date(),
  ): HeavyTask {
    const nowIso = now.toISOString();
    const summary = boundedOutcomeSummary(outcomeSummary);
    const finish = this.db.transaction((): HeavyTask => {
      const row = this.db.prepare('SELECT * FROM heavy_tasks WHERE task_id = ?').get(taskId) as
        HeavyTaskRow | undefined;
      if (!row) throw new Error(`Heavy task not found: ${taskId}`);
      assertHeavyTaskTransition(row.state, state);
      if (row.worker_id !== workerId) {
        throw new Error(`Heavy task claim lost for ${taskId}`);
      }
      const result = this.db
        .prepare(
          `UPDATE heavy_tasks
           SET state = ?,
               completed_at = ?,
               outcome_summary = ?,
               worker_id = NULL,
               lease_expires_at = NULL
           WHERE task_id = ? AND state = 'running' AND worker_id = ?`,
        )
        .run(state, nowIso, summary, taskId, workerId);
      if (result.changes !== 1) {
        throw new Error(`Heavy task claim lost for ${taskId}`);
      }
      const updated: HeavyTaskRow = {
        ...row,
        state,
        completed_at: nowIso,
        outcome_summary: summary,
        worker_id: null,
        lease_expires_at: null,
      };
      return this.toHeavyTask(updated);
    });
    return finish.immediate();
  }

  retryHeavyTask(taskId: string, workerId: string, outcomeSummary: string | null): HeavyTask {
    const summary = boundedOutcomeSummary(outcomeSummary);
    const retry = this.db.transaction((): HeavyTask => {
      const row = this.db.prepare('SELECT * FROM heavy_tasks WHERE task_id = ?').get(taskId) as
        HeavyTaskRow | undefined;
      if (!row) throw new Error(`Heavy task not found: ${taskId}`);
      assertHeavyTaskTransition(row.state, 'queued');
      if (row.worker_id !== workerId) {
        throw new Error(`Heavy task claim lost for ${taskId}`);
      }
      if (row.cancel_requested_at !== null) {
        const now = new Date().toISOString();
        const cancelSummary = 'Cancelled before retry.';
        const cancelled = this.db
          .prepare(
            `UPDATE heavy_tasks
             SET state = 'cancelled',
                 completed_at = ?,
                 outcome_summary = ?,
                 worker_id = NULL,
                 lease_expires_at = NULL
             WHERE task_id = ? AND state = 'running' AND worker_id = ?`,
          )
          .run(now, cancelSummary, taskId, workerId);
        if (cancelled.changes !== 1) {
          throw new Error(`Heavy task claim lost for ${taskId}`);
        }
        return this.toHeavyTask({
          ...row,
          state: 'cancelled',
          completed_at: now,
          outcome_summary: cancelSummary,
          worker_id: null,
          lease_expires_at: null,
        });
      }
      if (row.attempt >= row.max_attempts) {
        throw new Error(`Heavy task retry limit reached for ${taskId}`);
      }
      const result = this.db
        .prepare(
          `UPDATE heavy_tasks
           SET state = 'queued',
               worker_id = NULL,
               lease_expires_at = NULL,
               completed_at = NULL,
               outcome_summary = ?,
               cancel_requested_at = NULL
           WHERE task_id = ? AND state = 'running' AND worker_id = ?`,
        )
        .run(summary, taskId, workerId);
      if (result.changes !== 1) {
        throw new Error(`Heavy task claim lost for ${taskId}`);
      }
      const updated: HeavyTaskRow = {
        ...row,
        state: 'queued',
        worker_id: null,
        lease_expires_at: null,
        completed_at: null,
        outcome_summary: summary,
        cancel_requested_at: null,
      };
      return this.toHeavyTask(updated);
    });
    return retry.immediate();
  }

  acquireCapacityLock(workerId: string, leaseExpiresAt: Date): boolean {
    const result = this.db
      .prepare('INSERT OR IGNORE INTO capacity_lock (id, worker_id, expires_at) VALUES (1, ?, ?)')
      .run(workerId, leaseExpiresAt.toISOString());
    return result.changes === 1;
  }

  releaseCapacityLock(workerId: string): void {
    this.db.prepare('DELETE FROM capacity_lock WHERE id = 1 AND worker_id = ?').run(workerId);
  }

  updateHeavyTaskState(
    taskId: string,
    state: HeavyTaskState,
    outcomeSummary: string | null = null,
  ): HeavyTask {
    const update = this.db.transaction((): HeavyTask => {
      const row = this.db.prepare('SELECT * FROM heavy_tasks WHERE task_id = ?').get(taskId) as
        HeavyTaskRow | undefined;
      if (!row) throw new Error(`Heavy task not found: ${taskId}`);
      assertHeavyTaskTransition(row.state, state);
      const now = new Date().toISOString();
      const startedAt = state === 'running' ? (row.started_at ?? now) : row.started_at;
      const completedAt = isTerminalHeavyTaskState(state) ? now : null;
      const nextAttempt = state === 'running' ? row.attempt + 1 : row.attempt;
      const nextOutcome = boundedOutcomeSummary(outcomeSummary) ?? row.outcome_summary;
      const workerId = state === 'running' ? row.worker_id : null;
      const leaseExpiresAt = state === 'running' ? row.lease_expires_at : null;
      this.db
        .prepare(
          `UPDATE heavy_tasks
           SET state = ?,
               started_at = ?,
               completed_at = ?,
               outcome_summary = ?,
               attempt = ?,
               worker_id = ?,
               lease_expires_at = ?
           WHERE task_id = ?`,
        )
        .run(
          state,
          startedAt,
          completedAt,
          nextOutcome,
          nextAttempt,
          workerId,
          leaseExpiresAt,
          taskId,
        );
      const updated: HeavyTaskRow = {
        ...row,
        state,
        started_at: startedAt,
        completed_at: completedAt,
        outcome_summary: nextOutcome,
        attempt: nextAttempt,
        worker_id: workerId,
        lease_expires_at: leaseExpiresAt,
      };
      return this.toHeavyTask(updated);
    });
    return update.immediate();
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

  private toHeavyTask(row: HeavyTaskRow): HeavyTask {
    return {
      taskId: row.task_id,
      taskType: row.task_type,
      workspaceId: row.workspace_id,
      state: row.state,
      createdAt: row.created_at,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      outcomeSummary: row.outcome_summary,
      attempt: row.attempt,
      maxAttempts: row.max_attempts,
      idempotencyKey: row.idempotency_key,
      workerId: row.worker_id,
      leaseExpiresAt: row.lease_expires_at,
      cancelRequestedAt: row.cancel_requested_at,
      timeoutMs: row.timeout_ms,
      idempotent: row.idempotent === 1,
    };
  }
}
