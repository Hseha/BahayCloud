import { assertValidResourceLimits } from './limits.js';
import type { TenantWorkspace } from './models.js';
import { createQuotaSnapshot, isQuotaExceeded } from './quota.js';

export interface WorkspaceEnforcementSpec {
  readonly workspaceId: string;
  readonly tenantId: string;
  readonly memoryMb: number;
  readonly cpuCores: number;
  readonly maxPids: number;
  readonly logMaxBytes: number;
  readonly logRetainedFiles: number;
  readonly storageLimitBytes: number;
  readonly podmanArgs: readonly string[];
  readonly storageMode: 'ext4-project-quota';
  readonly runtimeApplication: 'pending-host-runtime';
}

export interface StorageQuotaDecision {
  readonly allowed: boolean;
  readonly usedBytes: number;
  readonly limitBytes: number;
  readonly reason?: string;
}

export function formatPodmanSize(bytes: number): string {
  const gib = 1024 ** 3;
  const mib = 1024 ** 2;
  const kib = 1024;
  if (bytes % gib === 0) return `${bytes / gib}g`;
  if (bytes % mib === 0) return `${bytes / mib}m`;
  if (bytes % kib === 0) return `${bytes / kib}k`;
  return `${bytes}b`;
}

export function buildWorkspaceEnforcementSpec(
  workspace: TenantWorkspace,
): WorkspaceEnforcementSpec {
  assertValidResourceLimits(workspace.limits);
  const { memoryMb, cpuCores, maxPids, logMaxBytes, logRetainedFiles, storageLimitBytes } =
    workspace.limits;
  return Object.freeze({
    workspaceId: workspace.workspaceId,
    tenantId: workspace.tenantId,
    memoryMb,
    cpuCores,
    maxPids,
    logMaxBytes,
    logRetainedFiles,
    storageLimitBytes,
    podmanArgs: Object.freeze([
      `--memory=${memoryMb}m`,
      `--cpus=${cpuCores}`,
      `--pids-limit=${maxPids}`,
      `--log-opt=max-size=${formatPodmanSize(logMaxBytes)}`,
      `--log-opt=max-file=${logRetainedFiles}`,
    ]),
    storageMode: 'ext4-project-quota',
    runtimeApplication: 'pending-host-runtime',
  });
}

export function checkStorageQuota(workspace: TenantWorkspace): StorageQuotaDecision {
  const snapshot = createQuotaSnapshot(
    workspace.workspaceId,
    workspace.storageUsedBytes,
    workspace.limits.storageLimitBytes,
  );
  if (isQuotaExceeded(snapshot)) {
    return {
      allowed: false,
      usedBytes: snapshot.usedBytes,
      limitBytes: snapshot.limitBytes,
      reason: `Workspace storage usage (${snapshot.usedBytes} bytes) reached the ${snapshot.limitBytes}-byte ceiling`,
    };
  }
  return {
    allowed: true,
    usedBytes: snapshot.usedBytes,
    limitBytes: snapshot.limitBytes,
  };
}
