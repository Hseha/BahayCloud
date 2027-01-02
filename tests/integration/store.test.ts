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
});
