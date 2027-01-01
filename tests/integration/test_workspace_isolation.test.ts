import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { defaultLimits } from '../../workspace/limits.js';
import type { TenantWorkspace } from '../../workspace/models.js';
import { buildWorkspaceEnforcementSpec } from '../../workspace/enforcement.js';
import { buildWorkspaceNetworkPlan } from '../../network/workspace-network.js';
import { PodmanRuntime } from '../../workspace/podman-runtime.js';
import { WorkspaceProvisioner } from '../../workspace/provisioner.js';

function workspace(overrides: Partial<TenantWorkspace> = {}): TenantWorkspace {
  const now = new Date().toISOString();
  return {
    workspaceId: 'ws_iso_a',
    tenantId: 'tenant_iso',
    ownerId: 'student_iso',
    state: 'provisioning',
    limits: defaultLimits(),
    privateNetworkId: 'net_iso_a',
    storageUsedBytes: 0,
    databaseId: null,
    activeDeploymentIds: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const IMAGE = process.env.BAHAY_WORKSPACE_IMAGE ?? 'bahaycloud/workspace:latest';

const PODMAN_AVAILABLE =
  spawnSync('podman', ['--version'], {
    encoding: 'utf8',
    stdio: 'ignore',
  }).status === 0 &&
  spawnSync('podman', ['image', 'exists', IMAGE], {
    encoding: 'utf8',
    stdio: 'ignore',
  }).status === 0;

async function podmanInspect(...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('podman', args, {
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function podmanExecExitCode(
  container: string,
  ...cmd: string[]
): Promise<{ code: number | null; stderr: string }> {
  try {
    await execFileAsync('podman', ['exec', container, ...cmd], {
      encoding: 'utf8',
    });
    return { code: 0, stderr: '' };
  } catch (error) {
    const err = error as Error & { code?: number | null; stderr?: string };
    return {
      code: err.code ?? null,
      stderr: err.stderr ?? err.message,
    };
  }
}

describe.skipIf(!PODMAN_AVAILABLE)('workspace runtime isolation (rootless Podman)', () => {
  let runtime: PodmanRuntime;
  let provisioner: WorkspaceProvisioner;
  const created: { containers: string[]; networks: string[] } = {
    containers: [],
    networks: [],
  };

  beforeEach(() => {
    runtime = new PodmanRuntime();
    provisioner = new WorkspaceProvisioner({ runtime, image: IMAGE });
  });

  afterEach(async () => {
    for (const container of created.containers) {
      try {
        await runtime.stopContainer(container);
      } catch {
        // best-effort
      }
      try {
        await runtime.removeContainer(container);
      } catch {
        // best-effort
      }
    }
    for (const network of created.networks) {
      try {
        await runtime.removeNetwork(network);
      } catch {
        // best-effort
      }
    }
    created.containers = [];
    created.networks = [];
  });

  it('provisions two workspaces with enforced limits, no published host ports, and separate networks', async () => {
    const a = workspace({ workspaceId: 'ws_iso_a', privateNetworkId: 'net_iso_a' });
    const b = workspace({ workspaceId: 'ws_iso_b', privateNetworkId: 'net_iso_b' });

    const resultA = await provisioner.provision(a);
    const resultB = await provisioner.provision(b);
    created.containers.push(resultA.containerName, resultB.containerName);
    created.networks.push(resultA.networkName, resultB.networkName);

    expect(resultA.networkName).not.toBe(resultB.networkName);
    expect(resultA.containerName).not.toBe(resultB.containerName);

    expect(await runtime.networkExists(resultA.networkName)).toBe(true);
    expect(await runtime.networkExists(resultB.networkName)).toBe(true);
    expect(await runtime.containerExists(resultA.containerName)).toBe(true);
    expect(await runtime.containerExists(resultB.containerName)).toBe(true);

    const specA = buildWorkspaceEnforcementSpec(a);
    const specB = buildWorkspaceEnforcementSpec(b);
    const planA = buildWorkspaceNetworkPlan(a);
    const planB = buildWorkspaceNetworkPlan(b);

    expect(specA.runtimeApplication).toBe('rootless-podman');
    expect(specB.runtimeApplication).toBe('rootless-podman');
    expect(specA.podmanArgs).toEqual([
      '--memory=768m',
      '--cpus=0.5',
      '--pids-limit=150',
      '--log-opt=max-size=10m',
      '--log-opt=max-file=2',
    ]);
    expect(specB.podmanArgs).toEqual(specA.podmanArgs);
    expect(planA.publishedHostPorts).toEqual([]);
    expect(planB.publishedHostPorts).toEqual([]);
    expect(planA.networkName).not.toBe(planB.networkName);

    const inspectA = JSON.parse(
      await podmanInspect(
        'container',
        'inspect',
        '--format',
        '{{json .HostConfig}}',
        resultA.containerName,
      ),
    );
    expect(inspectA.Memory).toBe(768 * 1024 * 1024);
    expect(inspectA.CpuQuota).toBeGreaterThan(0);
    expect(inspectA.PidsLimit).toBe(150);
    expect(inspectA.LogConfig.Type).toBe('json-file');
    expect(inspectA.LogConfig.Config['max-size']).toBe('10m');
    expect(inspectA.LogConfig.Config['max-file']).toBe('2');
    expect(inspectA.PortBindings).toEqual({});
    expect(inspectA.NetworkMode).not.toBe('host');

    const netSettingsA = JSON.parse(
      await podmanInspect(
        'container',
        'inspect',
        '--format',
        '{{json .NetworkSettings.Networks}}',
        resultA.containerName,
      ),
    );
    expect(Object.keys(netSettingsA)).toContain(resultA.networkName);
    expect(Object.keys(netSettingsA)).not.toContain(resultB.networkName);
    expect(netSettingsA[resultA.networkName].Driver).toBe('bridge');
  });

  it('denies direct cross-workspace reachability between containers', async () => {
    const a = workspace({ workspaceId: 'ws_iso_a', privateNetworkId: 'net_iso_a' });
    const b = workspace({ workspaceId: 'ws_iso_b', privateNetworkId: 'net_iso_b' });

    const resultA = await provisioner.provision(a);
    const resultB = await provisioner.provision(b);
    created.containers.push(resultA.containerName, resultB.containerName);
    created.networks.push(resultA.networkName, resultB.networkName);

    const ipB = await podmanInspect(
      'container',
      'inspect',
      '--format',
      `{{.NetworkSettings.Networks.${resultB.networkName}.IPAddress}}`,
      resultB.containerName,
    );
    expect(ipB).toMatch(/\d+\.\d+\.\d+\.\d+/);

    const reach = await podmanExecExitCode(
      resultA.containerName,
      'sh',
      '-c',
      `nc -z -w2 ${ipB} 80`,
    );
    expect(reach.code).not.toBe(0);
    expect(reach.code).not.toBeNull();

    const ipA = await podmanInspect(
      'container',
      'inspect',
      '--format',
      `{{.NetworkSettings.Networks.${resultA.networkName}.IPAddress}}`,
      resultA.containerName,
    );
    expect(ipA).toMatch(/\d+\.\d+\.\d+\.\d+/);

    const reachBack = await podmanExecExitCode(
      resultB.containerName,
      'sh',
      '-c',
      `nc -z -w2 ${ipA} 80`,
    );
    expect(reachBack.code).not.toBe(0);
    expect(reachBack.code).not.toBeNull();
  });
});
