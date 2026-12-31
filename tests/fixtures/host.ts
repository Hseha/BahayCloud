export const referenceHostProfile = {
  totalMemoryMb: 3800,
  totalCpuCores: 2,
  maxWorkspaces: 3,
  storagePath: '/mnt/cloud_storage',
  hostname: 'reference-student-host',
} as const;

export function createReferenceHostTelemetry() {
  return {
    scopeId: 'host_reference',
    scopeType: 'host' as const,
    cpu: 34.5,
    memory: 2140,
    disk: 12_884_901_888,
    health: 'healthy' as const,
    sourceState: 'live' as const,
    timestamp: '2026-01-01T00:00:00.000Z',
  };
}

export function createWorkspaceTelemetry(scopeId = 'ws_demo') {
  return {
    scopeId,
    scopeType: 'workspace' as const,
    cpu: 12,
    memory: 420,
    disk: 1_048_576,
    health: 'healthy' as const,
    sourceState: 'live' as const,
    timestamp: '2026-01-01T00:00:00.000Z',
  };
}
