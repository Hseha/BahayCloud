import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { PlatformStore } from '../../database/store.js';
import { createQuotaSnapshot } from '../../workspace/quota.js';
import { defaultLimits } from '../../workspace/limits.js';
import { createWorkspaceId, type TenantWorkspace } from '../../workspace/models.js';

const tempDirectories: string[] = [];

afterEach(() => {
  while (tempDirectories.length > 0) {
    const directory = tempDirectories.pop();
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

function createWorkspace(): TenantWorkspace {
  const now = new Date().toISOString();
  return {
    workspaceId: createWorkspaceId(),
    tenantId: 'tenant_demo',
    ownerId: 'student_demo',
    state: 'active',
    limits: defaultLimits(),
    privateNetworkId: 'net_demo',
    storageUsedBytes: 0,
    databaseId: null,
    activeDeploymentIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

describe('platform store', () => {
  it('persists workspaces, deployments, and idle fields', () => {
    const store = new PlatformStore(':memory:');
    const workspace = createWorkspace();
    store.createWorkspace(workspace);
    expect(store.getWorkspace(workspace.workspaceId)).toEqual(workspace);

    store.updateWorkspaceState(workspace.workspaceId, 'idle');
    expect(store.getWorkspace(workspace.workspaceId)?.state).toBe('idle');

    const deployment = store.createDeployment({
      workspaceId: workspace.workspaceId,
      submissionId: 'sub_demo',
      idleTimeoutSeconds: 1200,
    });
    expect(deployment.state).toBe('queued');
    expect(deployment.idleTimeoutSeconds).toBe(1200);
    expect(store.getDeployment(deployment.deploymentId)?.state).toBe('queued');

    expect(() =>
      store.updateDeploymentState(deployment.deploymentId, 'active', 'provisioned'),
    ).toThrow(/Illegal deployment transition/);
    store.updateDeploymentState(deployment.deploymentId, 'preflight', 'start_preflight');
    store.updateDeploymentState(deployment.deploymentId, 'building', 'preflight_passed');
    store.updateDeploymentState(deployment.deploymentId, 'provisioning', 'build_started');
    const active = store.updateDeploymentState(deployment.deploymentId, 'active', 'provisioned');
    expect(active.idleSince).toBeNull();

    const idle = store.updateDeploymentState(deployment.deploymentId, 'idle', 'auto_sleep');
    expect(idle.state).toBe('idle');
    expect(idle.idleSince).not.toBeNull();
    const woken = store.updateDeploymentState(deployment.deploymentId, 'active', 'visitor_request');
    expect(woken.idleSince).toBeNull();

    store.updateDeploymentAccess(deployment.deploymentId, new Date('2026-01-01T00:00:00Z'));
    expect(store.getDeployment(deployment.deploymentId)?.lastAccessedAt).toBe(
      '2026-01-01T00:00:00.000Z',
    );
    expect(store.listDeployments()).toHaveLength(1);
    store.close();
  });

  it('keeps pre-flight audits and quota snapshots immutable across reopen', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bahay-db-'));
    tempDirectories.push(directory);
    const dbPath = join(directory, 'platform.db');
    const workspace = createWorkspace();
    const store = new PlatformStore(dbPath);
    store.createWorkspace(workspace);
    store.recordPreflightAudit({
      submissionId: 'sub_immutable',
      workspaceId: workspace.workspaceId,
      repositoryRef: 'student/demo-app',
      commitSha: null,
      result: {
        submissionId: 'sub_immutable',
        outcome: 'rejected',
        findings: [
          {
            category: 'tracked-env-file',
            trackedPath: '.env',
            severity: 'critical',
            remediation: 'Untrack the environment file.',
            redacted: true,
          },
        ],
      },
    });
    store.createQuotaSnapshot(createQuotaSnapshot(workspace.workspaceId, 1024));
    store.close();

    const reopened = new PlatformStore(dbPath);
    const audit = reopened.getPreflightAudit('sub_immutable');
    expect(audit?.outcome).toBe('rejected');
    expect(audit?.findings[0]?.category).toBe('tracked-env-file');
    expect(reopened.listQuotaSnapshots(workspace.workspaceId)).toHaveLength(1);
    reopened.close();

    const raw = new Database(dbPath);
    expect(() => raw.prepare("UPDATE preflight_audits SET outcome = 'passed'").run()).toThrow(
      /immutable/,
    );
    expect(() => raw.prepare('DELETE FROM preflight_audits').run()).toThrow(/immutable/);
    expect(() => raw.prepare('UPDATE quota_snapshots SET used_bytes = 0').run()).toThrow(
      /immutable/,
    );
    expect(() => raw.prepare('DELETE FROM quota_snapshots').run()).toThrow(/immutable/);
    raw.close();
  });

  it('tracks heavy task lifecycle and rejects invalid transitions', () => {
    const store = new PlatformStore(':memory:');
    const task = store.createHeavyTask('preflight', 'ws_demo');
    expect(task.state).toBe('queued');
    expect(task.attempt).toBe(0);
    const running = store.updateHeavyTaskState(task.taskId, 'running');
    expect(running.startedAt).not.toBeNull();
    expect(running.completedAt).toBeNull();
    expect(running.attempt).toBe(1);
    const done = store.updateHeavyTaskState(task.taskId, 'succeeded', 'clean');
    expect(done.completedAt).not.toBeNull();
    expect(done.outcomeSummary).toBe('clean');
    expect(() => store.updateHeavyTaskState(task.taskId, 'running')).toThrow(
      /Illegal heavy task transition/,
    );
    expect(() => store.updateHeavyTaskState('task_missing', 'running')).toThrow(/not found/);
    store.close();
  });

  it('migrates a legacy heavy_tasks table transactionally and idempotently', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bahay-db-migration-'));
    tempDirectories.push(directory);
    const dbPath = join(directory, 'legacy.db');
    const createdAt = '2026-01-01T00:00:00.000Z';
    const startedAt = '2026-01-01T00:00:05.000Z';
    const completedAt = '2026-01-01T00:00:10.000Z';
    const legacy = new Database(dbPath);
    legacy.exec(`
      CREATE TABLE heavy_tasks (
        task_id TEXT PRIMARY KEY,
        task_type TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        state TEXT NOT NULL,
        created_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        outcome_summary TEXT
      );
    `);
    legacy
      .prepare(
        `INSERT INTO heavy_tasks (
          task_id, task_type, workspace_id, state, created_at, started_at,
          completed_at, outcome_summary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'task_legacy_1',
        'preflight',
        'ws_legacy',
        'succeeded',
        createdAt,
        startedAt,
        completedAt,
        'legacy-clean',
      );
    legacy.close();

    const store = new PlatformStore(dbPath);
    const legacyTask = store.getHeavyTask('task_legacy_1');
    expect(legacyTask).toEqual({
      taskId: 'task_legacy_1',
      taskType: 'preflight',
      workspaceId: 'ws_legacy',
      state: 'succeeded',
      createdAt,
      startedAt,
      completedAt,
      outcomeSummary: 'legacy-clean',
      attempt: 0,
      maxAttempts: 1,
      idempotencyKey: null,
      workerId: null,
      leaseExpiresAt: null,
      cancelRequestedAt: null,
      timeoutMs: 60_000,
      idempotent: false,
    });

    const enqueued = store.enqueueHeavyTask({
      taskType: 'preflight',
      workspaceId: 'ws_migrated',
      idempotencyKey: 'migrated-task',
      timeoutMs: 5000,
      maxAttempts: 2,
      idempotent: true,
    });
    expect(enqueued.created).toBe(true);
    const leaseExpiresAt = new Date(Date.now() + 1000);
    const claimed = store.claimNextHeavyTask('migrated_worker', leaseExpiresAt);
    expect(claimed?.taskId).toBe(enqueued.task.taskId);
    expect(claimed?.attempt).toBe(1);
    const finished = store.finishHeavyTask(
      enqueued.task.taskId,
      'migrated_worker',
      'succeeded',
      'new-clean',
    );
    expect(finished.state).toBe('succeeded');
    expect(finished.outcomeSummary).toBe('new-clean');
    store.close();

    const reopened = new PlatformStore(dbPath);
    expect(reopened.getHeavyTask('task_legacy_1')).toEqual(legacyTask);
    expect(reopened.getHeavyTask(enqueued.task.taskId)).toEqual(finished);
    reopened.close();

    const raw = new Database(dbPath);
    const columns = raw.prepare('PRAGMA table_info(heavy_tasks)').all() as Array<{
      name: string;
    }>;
    expect(columns.map((column) => column.name)).toEqual([
      'task_id',
      'task_type',
      'workspace_id',
      'state',
      'created_at',
      'started_at',
      'completed_at',
      'outcome_summary',
      'attempt',
      'max_attempts',
      'idempotency_key',
      'worker_id',
      'lease_expires_at',
      'cancel_requested_at',
      'timeout_ms',
      'idempotent',
    ]);
    const indexes = raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'heavy_tasks'")
      .all() as Array<{ name: string }>;
    expect(indexes.map((index) => index.name)).toEqual(
      expect.arrayContaining([
        'heavy_tasks_running_unique_idx',
        'heavy_tasks_queued_idx',
        'heavy_tasks_idempotency_idx',
      ]),
    );
    raw.close();
  });

  it('rolls back the heavy_tasks migration and fails clearly when legacy rows violate constraints', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bahay-db-migration-failure-'));
    tempDirectories.push(directory);
    const dbPath = join(directory, 'legacy-invalid.db');
    const legacy = new Database(dbPath);
    legacy.exec(`
      CREATE TABLE heavy_tasks (
        task_id TEXT PRIMARY KEY,
        task_type TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        state TEXT NOT NULL,
        created_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        outcome_summary TEXT
      );
      INSERT INTO heavy_tasks (
        task_id, task_type, workspace_id, state, created_at, started_at,
        completed_at, outcome_summary
      ) VALUES
        ('task_running_1', 'preflight', 'ws_a', 'running', '2026-01-01T00:00:00.000Z', NULL, NULL, NULL),
        ('task_running_2', 'build', 'ws_b', 'running', '2026-01-01T00:00:01.000Z', NULL, NULL, NULL);
    `);
    legacy.close();

    expect(() => new PlatformStore(dbPath)).toThrow(
      /Failed to initialize platform database schema/,
    );

    const raw = new Database(dbPath);
    const columns = raw.prepare('PRAGMA table_info(heavy_tasks)').all() as Array<{
      name: string;
    }>;
    expect(columns.map((column) => column.name)).toEqual([
      'task_id',
      'task_type',
      'workspace_id',
      'state',
      'created_at',
      'started_at',
      'completed_at',
      'outcome_summary',
    ]);
    const rows = raw
      .prepare('SELECT task_id, state FROM heavy_tasks ORDER BY task_id')
      .all() as Array<{
      task_id: string;
      state: string;
    }>;
    expect(rows).toEqual([
      { task_id: 'task_running_1', state: 'running' },
      { task_id: 'task_running_2', state: 'running' },
    ]);
    raw.close();
  });
});
