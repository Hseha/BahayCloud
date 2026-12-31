export type RouteExposure = 'funnel' | 'tailnet' | 'internal';
export type RouteState = 'registered' | 'active' | 'failed' | 'removed';

export interface ServiceRoute {
  routeId: string;
  projectId: string;
  deploymentId: string;
  path: string;
  exposure: RouteExposure;
  tlsState: 'managed' | 'disabled';
  state: RouteState;
}

export class RouteRegistry {
  private readonly routes = new Map<string, ServiceRoute>();

  register(route: ServiceRoute): ServiceRoute {
    const conflict = [...this.routes.values()].find(
      (existing) =>
        existing.routeId !== route.routeId &&
        existing.state !== 'removed' &&
        existing.path === route.path,
    );
    if (conflict) {
      throw new Error(
        `Route conflict: path ${route.path} is already registered to deployment ${conflict.deploymentId}`,
      );
    }
    this.routes.set(route.routeId, route);
    return route;
  }

  get(routeId: string): ServiceRoute | null {
    return this.routes.get(routeId) ?? null;
  }

  list(): ServiceRoute[] {
    return [...this.routes.values()].sort((a, b) => a.path.localeCompare(b.path));
  }
}
