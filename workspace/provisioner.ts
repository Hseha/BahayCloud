import { assertValidResourceLimits } from './limits.js';
import type { ResourceLimits, TenantWorkspace } from './models.js';
import { buildWorkspaceEnforcementSpec } from './enforcement.js';
import { buildWorkspaceNetworkPlan, DATABASE_NETWORK_ID } from '../network/workspace-network.js';
import type { ContainerRuntime } from './runtime.js';

export interface WorkspaceProvisionerOptions {
  readonly runtime: ContainerRuntime;
  readonly image?: string;
}

export interface ProvisionResult {
  readonly workspaceId: string;
  readonly tenantId: string;
  readonly containerName: string;
  readonly networkName: string;
  readonly limitsApplied: ResourceLimits;
}

export class WorkspaceProvisioner {
  private readonly runtime: ContainerRuntime;
  private readonly image: string;

  constructor(options: WorkspaceProvisionerOptions) {
    this.runtime = options.runtime;
    this.image = options.image ?? 'bahaycloud/workspace:latest';
  }

  private containerNameFor(workspaceId: string): string {
    return `bahay-ws-${workspaceId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
  }

  async provision(workspace: TenantWorkspace, image?: string): Promise<ProvisionResult> {
    if (!workspace.workspaceId || !workspace.tenantId) {
      throw new Error('Cannot provision workspace: workspaceId and tenantId are required');
    }
    assertValidResourceLimits(workspace.limits);

    const spec = buildWorkspaceEnforcementSpec(workspace);
    const plan = buildWorkspaceNetworkPlan(workspace);
    const containerName = this.containerNameFor(workspace.workspaceId);
    let networkCreated = false;
    let containerCreated = false;

    try {
      if (!(await this.runtime.networkExists(plan.networkName))) {
        await this.runtime.createNetwork(plan.networkName);
        networkCreated = true;
      }

      const containerArgs = [
        `--name=${containerName}`,
        ...spec.podmanArgs,
        ...plan.containerNetworkArgs,
        image ?? this.image,
      ];
      await this.runtime.createContainer(containerArgs);
      containerCreated = true;
      await this.runtime.startContainer(containerName);

      return Object.freeze({
        workspaceId: workspace.workspaceId,
        tenantId: workspace.tenantId,
        containerName,
        networkName: plan.networkName,
        limitsApplied: Object.freeze({ ...workspace.limits }),
      });
    } catch (error) {
      const cleanupErrors = await this.cleanupOnFailure(
        containerName,
        containerCreated,
        plan.networkName,
        networkCreated,
      );
      if (cleanupErrors.length > 0) {
        const originalMessage = error instanceof Error ? error.message : String(error);
        throw new Error(
          `${originalMessage}; partial provisioning cleanup errors: ${cleanupErrors.join('; ')}`,
          { cause: error },
        );
      }
      throw error;
    }
  }

  async deprovision(workspace: TenantWorkspace): Promise<void> {
    const plan = buildWorkspaceNetworkPlan(workspace);
    const containerName = this.containerNameFor(workspace.workspaceId);

    const errors: string[] = [];

    if ((await this.runtime.containerExists(containerName)) === false) {
      // container already gone; still attempt network cleanup below
    } else {
      try {
        await this.runtime.stopContainer(containerName);
      } catch (error) {
        errors.push(`stop container: ${(error as Error).message}`);
      }
      try {
        await this.runtime.removeContainer(containerName);
      } catch (error) {
        errors.push(`remove container: ${(error as Error).message}`);
      }
    }

    if ((await this.runtime.networkExists(plan.networkName)) === false) {
      // network already gone
    } else {
      try {
        await this.runtime.removeNetwork(plan.networkName);
      } catch (error) {
        errors.push(`remove network ${plan.networkName}: ${(error as Error).message}`);
      }
    }

    if (errors.length > 0) {
      throw new Error(
        `Workspace deprovisioning errors for ${workspace.workspaceId}: ${errors.join('; ')}`,
      );
    }
  }

  private async cleanupOnFailure(
    containerName: string,
    containerCreated: boolean,
    networkName: string,
    networkCreated: boolean,
  ): Promise<string[]> {
    const cleanupErrors: string[] = [];

    if (containerCreated) {
      try {
        await this.runtime.stopContainer(containerName);
      } catch (error) {
        cleanupErrors.push(`stop container ${containerName}: ${(error as Error).message}`);
      }
      try {
        await this.runtime.removeContainer(containerName);
      } catch (error) {
        cleanupErrors.push(`remove container ${containerName}: ${(error as Error).message}`);
      }
    }

    if (networkCreated) {
      try {
        await this.runtime.removeNetwork(networkName);
      } catch (error) {
        cleanupErrors.push(`remove network ${networkName}: ${(error as Error).message}`);
      }
    }

    return cleanupErrors;
  }
}

export { DATABASE_NETWORK_ID };
