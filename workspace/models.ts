export type WorkspaceLifecycleState = 'provisioning' | 'active' | 'idle' | 'stopped';

export interface ResourceLimits {
  memoryMb: number;
  cpuCores: number;
  maxPids: number;
  logMaxBytes: number;
  logRetainedFiles: number;
  storageLimitBytes: number;
}

export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = Object.freeze({
  memoryMb: 768,
  cpuCores: 0.5,
  maxPids: 150,
  logMaxBytes: 10 * 1024 * 1024,
  logRetainedFiles: 2,
  storageLimitBytes: 20 * 1024 * 1024 * 1024,
});

export interface HostCapacity {
  memoryMb: number;
  cpuCores: number;
}

export const REFERENCE_HOST_CAPACITY: HostCapacity = Object.freeze({
  memoryMb: 3800,
  cpuCores: 2,
});

export interface TenantWorkspace {
  workspaceId: string;
  tenantId: string;
  ownerId: string;
  state: WorkspaceLifecycleState;
  limits: ResourceLimits;
  privateNetworkId: string;
  storageUsedBytes: number;
  databaseId: string | null;
  activeDeploymentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export function createWorkspaceId(): string {
  return `ws_${crypto.randomUUID()}`;
}
