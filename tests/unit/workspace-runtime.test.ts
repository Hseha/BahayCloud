import { describe, expect, it } from 'vitest';
import { defaultLimits } from '../../workspace/limits.js';
import type { TenantWorkspace } from '../../workspace/models.js';
import { WorkspaceProvisioner } from '../../workspace/provisioner.js';
import type { ContainerRuntime } from '../../workspace/runtime.js';

class FakeContainerRuntime implements ContainerRuntime {
  readonly name = 'fake';
  networks = new Set<string>();
  containers = new Map<string, { args: string[]; started: boolean; removed: boolean }>();
  calls: string[] = [];
  shouldFailCreateNetwork = false;
  shouldFailCreateContainer = false;
  shouldFailStartContainer = false;
  shouldFailRemoveContainer = false;
  shouldFailRemoveNetwork = false;

  async networkExists(networkName: string): Promise<boolean> {
    this.calls.push(`networkExists:${networkName}`);
    return this.networks.has(networkName);
  }

  async createNetwork(networkName: string): Promise<void> {
    this.calls.push(`createNetwork:${networkName}`);
    if (this.shouldFailCreateNetwork) throw new Error('network create failed');
    this.networks.add(networkName);
  }

  async removeNetwork(networkName: string): Promise<void> {
    this.calls.push(`removeNetwork:${networkName}`);
    if (this.shouldFailRemoveNetwork) throw new Error('network remove failed');
    this.networks.delete(networkName);
  }

  async containerExists(containerName: string): Promise<boolean> {
    this.calls.push(`containerExists:${containerName}`);
    return this.containers.has(containerName);
  }

  async createContainer(args: readonly string[]): Promise<string> {
    this.calls.push(`createContainer:${args.join(' ')}`);
    if (this.shouldFailCreateContainer) throw new Error('container create failed');
    const name = args.find((a) => a.startsWith('--name='))?.split('=')[1] ?? 'unknown';
    this.containers.set(name, { args: [...args], started: false, removed: false });
    return name;
  }

  async startContainer(containerName: string): Promise<void> {
    this.calls.push(`startContainer:${containerName}`);
    if (this.shouldFailStartContainer) throw new Error('container start failed');
    const c = this.containers.get(containerName);
    if (c) c.started = true;
  }

  async stopContainer(containerName: string): Promise<void> {
    this.calls.push(`stopContainer:${containerName}`);
  }

  async removeContainer(containerName: string): Promise<void> {
    this.calls.push(`removeContainer:${containerName}`);
    if (this.shouldFailRemoveContainer) throw new Error('container remove failed');
    this.containers.delete(containerName);
  }
}

function workspace(overrides: Partial<TenantWorkspace> = {}): TenantWorkspace {
  const now = new Date().toISOString();
  return {
    workspaceId: 'ws_a',
    tenantId: 'tenant_a',
    ownerId: 'student_a',
    state: 'provisioning',
    limits: defaultLimits(),
    privateNetworkId: 'net_a',
    storageUsedBytes: 0,
    databaseId: null,
    activeDeploymentIds: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('WorkspaceProvisioner (runtime boundary)', () => {
  it('provision passes resource limits to runtime, attaches private network, and never publishes host ports', async () => {
    const runtime = new FakeContainerRuntime();
    const provisioner = new WorkspaceProvisioner({ runtime });
    const ws = workspace({ workspaceId: 'ws_a', privateNetworkId: 'net_a' });

    const result = await provisioner.provision(ws);

    expect(result.workspaceId).toBe('ws_a');
    expect(result.networkName).toBe('bahay-ws-net_a');
    expect(result.limitsApplied.memoryMb).toBe(768);
    expect(result.limitsApplied.cpuCores).toBe(0.5);
    expect(result.limitsApplied.maxPids).toBe(150);

    const createCall = runtime.calls.find((c) => c.startsWith('createContainer:'));
    expect(createCall).toBeDefined();
    expect(createCall).toContain('--memory=768m');
    expect(createCall).toContain('--cpus=0.5');
    expect(createCall).toContain('--pids-limit=150');
    expect(createCall).toContain('--log-opt=max-size=10m');
    expect(createCall).toContain('--log-opt=max-file=2');
    expect(createCall).toContain('--network=bahay-ws-net_a');
    expect(createCall).not.toContain('--network=bahay-db');
    expect(createCall).not.toContain('--publish');
    expect(runtime.calls.some((c) => c.startsWith('startContainer:'))).toBe(true);
  });

  it('attaches the database network only when the workspace has a provisioned database', async () => {
    const runtime = new FakeContainerRuntime();
    const provisioner = new WorkspaceProvisioner({ runtime });

    await provisioner.provision(
      workspace({ workspaceId: 'ws_db', privateNetworkId: 'net_db', databaseId: 'db_ws' }),
    );

    const createCall = runtime.calls.find((c) => c.startsWith('createContainer:'));
    expect(createCall).toContain('--network=bahay-ws-net_db');
    expect(createCall).toContain('--network=bahay-db');
    expect(createCall).not.toContain('--publish');
  });

  it('uses separate network and container per workspace', async () => {
    const runtime = new FakeContainerRuntime();
    const provisioner = new WorkspaceProvisioner({ runtime });

    const a = await provisioner.provision(
      workspace({ workspaceId: 'ws_a', privateNetworkId: 'net_a' }),
    );
    const b = await provisioner.provision(
      workspace({ workspaceId: 'ws_b', privateNetworkId: 'net_b' }),
    );

    expect(a.networkName).not.toBe(b.networkName);
    expect(a.containerName).not.toBe(b.containerName);
    const aCreate = runtime.calls.find((c) => c.includes('--network=bahay-ws-net_a'));
    const bCreate = runtime.calls.find((c) => c.includes('--network=bahay-ws-net_b'));
    expect(aCreate).toBeDefined();
    expect(bCreate).toBeDefined();
    expect(aCreate).not.toContain('--publish');
    expect(bCreate).not.toContain('--publish');
  });

  it('rejects invalid limits before invoking any runtime command', async () => {
    const runtime = new FakeContainerRuntime();
    const provisioner = new WorkspaceProvisioner({ runtime });

    await expect(
      provisioner.provision(workspace({ limits: { ...defaultLimits(), memoryMb: 4096 } })),
    ).rejects.toThrow(/Invalid resource limits/);
    expect(runtime.calls.length).toBe(0);
  });

  it('requires workspaceId and tenantId before invoking runtime', async () => {
    const runtime = new FakeContainerRuntime();
    const provisioner = new WorkspaceProvisioner({ runtime });

    await expect(provisioner.provision(workspace({ workspaceId: '' }))).rejects.toThrow(
      /workspaceId and tenantId are required/,
    );
    expect(runtime.calls.length).toBe(0);
  });

  it('provisioning failure throws explicitly and cleans up partial resources', async () => {
    const runtime = new FakeContainerRuntime();
    runtime.shouldFailStartContainer = true;
    const provisioner = new WorkspaceProvisioner({ runtime });
    const ws = workspace();

    await expect(provisioner.provision(ws)).rejects.toThrow(/container start failed/);

    expect(runtime.calls.some((c) => c.startsWith('removeNetwork:'))).toBe(true);
    expect(runtime.calls.some((c) => c.startsWith('removeContainer:'))).toBe(true);
    expect(runtime.calls.some((c) => c.startsWith('stopContainer:'))).toBe(true);
  });

  it('reports cleanup failures while preserving the original provisioning error', async () => {
    const runtime = new FakeContainerRuntime();
    runtime.shouldFailStartContainer = true;
    runtime.shouldFailRemoveContainer = true;
    runtime.shouldFailRemoveNetwork = true;
    const provisioner = new WorkspaceProvisioner({ runtime });

    await expect(provisioner.provision(workspace())).rejects.toThrow(
      /container start failed; partial provisioning cleanup errors: remove container .*remove network/,
    );
  });

  it('deprovision stops, removes container, and removes network', async () => {
    const runtime = new FakeContainerRuntime();
    const provisioner = new WorkspaceProvisioner({ runtime });
    const ws = workspace();

    await provisioner.provision(ws);
    runtime.calls = [];
    await provisioner.deprovision(ws);

    expect(runtime.calls.some((c) => c.startsWith('stopContainer:'))).toBe(true);
    expect(runtime.calls.some((c) => c.startsWith('removeContainer:'))).toBe(true);
    expect(runtime.calls.some((c) => c.startsWith('removeNetwork:'))).toBe(true);
  });
});
