import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { canTransitionWorkspace, assertWorkspaceTransition } from '../../workspace/lifecycle.js';
import {
  assertValidResourceLimits,
  defaultLimits,
  validateResourceLimits,
} from '../../workspace/limits.js';
import { REFERENCE_HOST_CAPACITY, type TenantWorkspace } from '../../workspace/models.js';
import { buildWorkspaceEnforcementSpec, checkStorageQuota } from '../../workspace/enforcement.js';
import {
  createQuotaSnapshot,
  isQuotaExceeded,
  measureStorageUsage,
  QUOTA_LIMIT_BYTES,
} from '../../workspace/quota.js';

const tempDirectories: string[] = [];

afterEach(() => {
  while (tempDirectories.length > 0) {
    const directory = tempDirectories.pop();
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

describe('workspace resource limits', () => {
  it('accepts the default limits within reference host capacity', () => {
    const limits = defaultLimits();
    expect(validateResourceLimits(limits)).toEqual({ valid: true, errors: [] });
    expect(() => assertValidResourceLimits(limits)).not.toThrow();
    expect(limits.memoryMb).toBe(768);
    expect(limits.cpuCores).toBe(0.5);
    expect(limits.maxPids).toBe(150);
    expect(limits.storageLimitBytes).toBe(20 * 1024 * 1024 * 1024);
  });

  it('rejects limits exceeding reference host capacity', () => {
    const result = validateResourceLimits(
      { ...defaultLimits(), memoryMb: 4096, cpuCores: 4 },
      REFERENCE_HOST_CAPACITY,
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('exceeds host capacity');
    expect(() => assertValidResourceLimits({ ...defaultLimits(), memoryMb: 4096 })).toThrow(
      /Invalid resource limits/,
    );
  });

  it('rejects non-positive and non-integer values', () => {
    const result = validateResourceLimits({
      ...defaultLimits(),
      memoryMb: 0,
      cpuCores: -1,
      maxPids: 0,
      logMaxBytes: 0,
      logRetainedFiles: -1,
      storageLimitBytes: 0,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(5);
  });
});

describe('workspace enforcement', () => {
  function workspaceWith(overrides: Partial<TenantWorkspace> = {}): TenantWorkspace {
    const now = new Date().toISOString();
    return {
      workspaceId: 'ws_enforcement',
      tenantId: 'tenant_demo',
      ownerId: 'student_demo',
      state: 'active',
      limits: defaultLimits(),
      privateNetworkId: 'net_enforcement',
      storageUsedBytes: 0,
      databaseId: null,
      activeDeploymentIds: [],
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
  }

  it('builds podman enforcement args from configured limits', () => {
    const spec = buildWorkspaceEnforcementSpec(workspaceWith());
    expect(spec.memoryMb).toBe(768);
    expect(spec.cpuCores).toBe(0.5);
    expect(spec.maxPids).toBe(150);
    expect(spec.logRetainedFiles).toBe(2);
    expect(spec.storageLimitBytes).toBe(QUOTA_LIMIT_BYTES);
    expect(spec.podmanArgs).toEqual([
      '--memory=768m',
      '--cpus=0.5',
      '--pids-limit=150',
      '--log-opt=max-size=10m',
      '--log-opt=max-file=2',
    ]);
    expect(spec.runtimeApplication).toBe('pending-host-runtime');
  });

  it('blocks deployment at or above storage quota and allows below it', () => {
    const below = checkStorageQuota(workspaceWith({ storageUsedBytes: QUOTA_LIMIT_BYTES - 1 }));
    expect(below.allowed).toBe(true);
    const atLimit = checkStorageQuota(workspaceWith({ storageUsedBytes: QUOTA_LIMIT_BYTES }));
    expect(atLimit.allowed).toBe(false);
    expect(atLimit.reason).toMatch(/ceiling/);
    const above = checkStorageQuota(workspaceWith({ storageUsedBytes: QUOTA_LIMIT_BYTES + 1 }));
    expect(above.allowed).toBe(false);
  });

  it('rejects invalid limits when generating an enforcement spec', () => {
    expect(() =>
      buildWorkspaceEnforcementSpec(
        workspaceWith({ limits: { ...defaultLimits(), memoryMb: 4096 } }),
      ),
    ).toThrow(/Invalid resource limits/);
  });
});

describe('workspace lifecycle', () => {
  it('allows provisioning to active and auto-sleep wake transitions', () => {
    expect(canTransitionWorkspace('provisioning', 'active', 'provision')).toBe(true);
    expect(canTransitionWorkspace('active', 'idle', 'auto_sleep')).toBe(true);
    expect(canTransitionWorkspace('idle', 'active', 'visitor_request')).toBe(true);
    expect(canTransitionWorkspace('idle', 'active', 'manual_start')).toBe(true);
    expect(canTransitionWorkspace('stopped', 'active', 'manual_start')).toBe(true);
    expect(canTransitionWorkspace('idle', 'stopped', 'manual_stop')).toBe(false);
    expect(canTransitionWorkspace('active', 'idle', 'manual_stop')).toBe(false);
    expect(() => assertWorkspaceTransition('idle', 'stopped', 'manual_stop')).toThrow(
      /Illegal workspace transition/,
    );
  });
});

describe('workspace quota', () => {
  it('creates immutable snapshots and detects exceeded quota', () => {
    const snapshot = createQuotaSnapshot(
      'ws_demo',
      QUOTA_LIMIT_BYTES,
      undefined,
      new Date('2026-01-01T00:00:00Z'),
    );
    expect(snapshot.workspaceId).toBe('ws_demo');
    expect(snapshot.snapshotId).toMatch(/^quota_/);
    expect(snapshot.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(isQuotaExceeded(snapshot)).toBe(true);
    expect(isQuotaExceeded({ ...snapshot, usedBytes: snapshot.limitBytes - 1 })).toBe(false);
    expect(() => createQuotaSnapshot('ws_demo', -1)).toThrow(/non-negative/);
    expect(() => createQuotaSnapshot('ws_demo', 0, 0)).toThrow(/positive/);
  });

  it('measures nested storage usage', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'bahay-quota-'));
    tempDirectories.push(directory);
    writeFileSync(join(directory, 'a.txt'), '12345');
    writeFileSync(join(directory, 'b.txt'), '1234567890');
    expect(await measureStorageUsage(directory)).toBe(15);
  });
});
