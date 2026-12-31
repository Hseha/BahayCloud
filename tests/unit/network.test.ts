import { describe, expect, it } from 'vitest';
import { RouteRegistry } from '../../network/routes.js';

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
