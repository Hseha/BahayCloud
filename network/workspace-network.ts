import type { TenantWorkspace } from '../workspace/models.js';

export const DATABASE_NETWORK_ID = 'bahay-db';

export interface WorkspaceNetworkPlan {
  readonly networkId: string;
  readonly networkName: string;
  readonly workspaceId: string;
  readonly tenantId: string;
  readonly internal: true;
  readonly driver: 'bridge';
  readonly publishedHostPorts: readonly string[];
  readonly attachNetworks: readonly string[];
  readonly networkCreateArgs: readonly string[];
  readonly containerNetworkArgs: readonly string[];
  readonly runtimeEnforcement: 'rootless-podman';
}

function networkNameFor(networkId: string): string {
  return `bahay-ws-${networkId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
}

export function buildWorkspaceNetworkPlan(workspace: TenantWorkspace): WorkspaceNetworkPlan {
  const networkName = networkNameFor(workspace.privateNetworkId);
  const networkCreateArgs = Object.freeze([
    'network',
    'create',
    '--internal',
    '--driver',
    'bridge',
    networkName,
  ]);
  const attachNetworks = workspace.databaseId
    ? Object.freeze([networkName, DATABASE_NETWORK_ID])
    : Object.freeze([networkName]);
  return Object.freeze({
    networkId: workspace.privateNetworkId,
    networkName,
    workspaceId: workspace.workspaceId,
    tenantId: workspace.tenantId,
    internal: true,
    driver: 'bridge',
    publishedHostPorts: Object.freeze([]),
    attachNetworks,
    networkCreateArgs,
    containerNetworkArgs: Object.freeze(attachNetworks.map((network) => `--network=${network}`)),
    runtimeEnforcement: 'rootless-podman',
  });
}

export function canReachWorkspace(
  source: Pick<TenantWorkspace, 'workspaceId' | 'privateNetworkId'>,
  target: Pick<TenantWorkspace, 'workspaceId' | 'privateNetworkId'>,
): boolean {
  return (
    source.workspaceId === target.workspaceId && source.privateNetworkId === target.privateNetworkId
  );
}
