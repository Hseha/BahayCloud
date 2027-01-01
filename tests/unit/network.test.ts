import { describe, expect, it } from 'vitest';
import { RouteRegistry } from '../../network/routes.js';
import {
  buildWorkspaceNetworkPlan,
  canReachWorkspace,
  DATABASE_NETWORK_ID,
} from '../../network/workspace-network.js';
import { defaultLimits } from '../../workspace/limits.js';
import type { TenantWorkspace } from '../../workspace/models.js';

function createWorkspace(workspaceId: string, privateNetworkId: string): TenantWorkspace {
  const now = new Date().toISOString();
  return {
    workspaceId,
    tenantId: `tenant_${workspaceId}`,
    ownerId: `owner_${workspaceId}`,
    state: 'active',
    limits: defaultLimits(),
    privateNetworkId,
    storageUsedBytes: 0,
    databaseId: null,
    activeDeploymentIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

describe('workspace network boundary model', () => {
  it('defines a distinct internal network plan with no published host ports', () => {
    const workspace = createWorkspace('ws_a', 'net_a');
    const plan = buildWorkspaceNetworkPlan(workspace);
    expect(plan.internal).toBe(true);
    expect(plan.driver).toBe('bridge');
    expect(plan.networkName).toBe('bahay-ws-net_a');
    expect(plan.networkCreateArgs).toEqual([
      'network',
      'create',
      '--internal',
      '--driver',
      'bridge',
      'bahay-ws-net_a',
    ]);
    expect(plan.containerNetworkArgs).toEqual(['--network=bahay-ws-net_a']);
    expect(plan.attachNetworks).toEqual(['bahay-ws-net_a']);
    expect(plan.publishedHostPorts).toEqual([]);
    expect(plan.runtimeEnforcement).toBe('rootless-podman');
  });

  it('attaches the database network only after a workspace database is provisioned', () => {
    const workspace = createWorkspace('ws_db', 'net_db');
    const plan = buildWorkspaceNetworkPlan({ ...workspace, databaseId: 'db_ws_db' });
    expect(plan.attachNetworks).toEqual(['bahay-ws-net_db', DATABASE_NETWORK_ID]);
    expect(plan.containerNetworkArgs).toEqual([
      '--network=bahay-ws-net_db',
      `--network=${DATABASE_NETWORK_ID}`,
    ]);
  });

  it('denies direct reachability between different workspaces', () => {
    const a = createWorkspace('ws_a', 'net_a');
    const b = createWorkspace('ws_b', 'net_b');
    expect(canReachWorkspace(a, a)).toBe(true);
    expect(canReachWorkspace(a, b)).toBe(false);
    expect(canReachWorkspace(b, a)).toBe(false);
    expect(buildWorkspaceNetworkPlan(a).networkName).not.toBe(
      buildWorkspaceNetworkPlan(b).networkName,
    );
  });
});

describe('route registry', () => {
  it('registers routes and detects conflicts deterministically', () => {
    const registry = new RouteRegistry();
    registry.register({
      routeId: 'route_1',
      projectId: 'proj_1',
      deploymentId: 'dep_1',
      path: '/student-b',
      exposure: 'funnel',
      tlsState: 'managed',
      state: 'active',
    });
    registry.register({
      routeId: 'route_2',
      projectId: 'proj_2',
      deploymentId: 'dep_2',
      path: '/student-a',
      exposure: 'tailnet',
      tlsState: 'managed',
      state: 'registered',
    });
    expect(registry.list().map((route) => route.path)).toEqual(['/student-a', '/student-b']);
    expect(() =>
      registry.register({
        routeId: 'route_3',
        projectId: 'proj_3',
        deploymentId: 'dep_3',
        path: '/student-b',
        exposure: 'funnel',
        tlsState: 'managed',
        state: 'registered',
      }),
    ).toThrow(/Route conflict/);
    expect(registry.get('route_1')?.deploymentId).toBe('dep_1');
  });

  it('allows re-registering a removed path', () => {
    const registry = new RouteRegistry();
    registry.register({
      routeId: 'route_1',
      projectId: 'proj_1',
      deploymentId: 'dep_1',
      path: '/student-b',
      exposure: 'funnel',
      tlsState: 'managed',
      state: 'removed',
    });
    expect(() =>
      registry.register({
        routeId: 'route_2',
        projectId: 'proj_2',
        deploymentId: 'dep_2',
        path: '/student-b',
        exposure: 'funnel',
        tlsState: 'managed',
        state: 'active',
      }),
    ).not.toThrow();
  });
});
