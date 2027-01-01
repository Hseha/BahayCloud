import { describe, expect, it } from 'vitest';
import { PodmanRuntime } from '../../workspace/podman-runtime.js';

type FakeExec = (
  file: string,
  args: string[],
  options: { encoding: string },
) => Promise<{ stdout: string; stderr: string }>;

type ExecParam = ConstructorParameters<typeof PodmanRuntime>[1];

function makeRuntime(exec: FakeExec): PodmanRuntime {
  return new PodmanRuntime({ binary: 'podman' }, exec as unknown as ExecParam);
}

describe('PodmanRuntime (rootless adapter)', () => {
  it('createNetwork emits --internal bridge network with no host port publishing', async () => {
    let capturedArgs: string[] = [];
    const runtime = makeRuntime(async (_file, args) => {
      capturedArgs = args;
      return { stdout: '', stderr: '' };
    });

    await runtime.createNetwork('bahay-ws-net_a');

    expect(capturedArgs).toEqual([
      'network',
      'create',
      '--internal',
      '--driver',
      'bridge',
      'bahay-ws-net_a',
    ]);
    expect(capturedArgs).not.toContain('--publish');
  });

  it('createContainer passes resource limits and attaches network, never publishes host ports', async () => {
    let capturedArgs: string[] = [];
    const runtime = makeRuntime(async (_file, args) => {
      capturedArgs = args;
      return { stdout: 'container_id', stderr: '' };
    });

    await runtime.createContainer([
      '--name=bahay-ws-ws_a',
      '--memory=768m',
      '--cpus=0.5',
      '--pids-limit=150',
      '--log-opt=max-size=10m',
      '--log-opt=max-file=2',
      '--network=bahay-ws-net_a',
      'bahaycloud/workspace:latest',
    ]);

    expect(capturedArgs).toContain('--memory=768m');
    expect(capturedArgs).toContain('--cpus=0.5');
    expect(capturedArgs).toContain('--pids-limit=150');
    expect(capturedArgs).toContain('--log-opt=max-size=10m');
    expect(capturedArgs).toContain('--log-opt=max-file=2');
    expect(capturedArgs).toContain('--network=bahay-ws-net_a');
    expect(capturedArgs).not.toContain('--publish');
    expect(capturedArgs[0]).toBe('container');
    expect(capturedArgs[1]).toBe('create');
    expect(capturedArgs[2]).toBe('--name=bahay-ws-ws_a');
    expect(capturedArgs).not.toContain('--detach');
  });

  it('start/stop/rm emit the expected podman subcommands', async () => {
    let capturedArgs: string[] = [];
    const runtime = makeRuntime(async (_file, args) => {
      capturedArgs = args;
      return { stdout: '', stderr: '' };
    });

    await runtime.startContainer('bahay-ws-ws_a');
    expect(capturedArgs).toEqual(['start', 'bahay-ws-ws_a']);

    await runtime.stopContainer('bahay-ws-ws_a');
    expect(capturedArgs).toEqual(['stop', 'bahay-ws-ws_a']);

    await runtime.removeContainer('bahay-ws-ws_a');
    expect(capturedArgs).toEqual(['rm', '-f', 'bahay-ws-ws_a']);
  });

  it('networkExists returns true only when inspect output matches the name', async () => {
    const runtime = makeRuntime(async (_file, args) => {
      if (args[1] === 'inspect') return { stdout: 'bahay-ws-net_a', stderr: '' };
      return { stdout: '', stderr: '' };
    });

    expect(await runtime.networkExists('bahay-ws-net_a')).toBe(true);
    expect(await runtime.networkExists('bahay-ws-net_b')).toBe(false);
  });

  it('containerExists returns true only when inspect output matches /name', async () => {
    const runtime = makeRuntime(async (_file, args) => {
      if (args[1] === 'inspect') return { stdout: '/bahay-ws-ws_a', stderr: '' };
      return { stdout: '', stderr: '' };
    });

    expect(await runtime.containerExists('bahay-ws-ws_a')).toBe(true);
    expect(await runtime.containerExists('bahay-ws-ws_b')).toBe(false);
  });

  it('non-zero podman exit throws ContainerRuntimeError with stderr and exit code', async () => {
    const error = new Error('network already exists') as Error & {
      stderr: string;
      code: number;
    };
    error.stderr = 'Error: network bahay-ws-net_a already exists';
    error.code = 125;
    const runtime = makeRuntime(async () => {
      throw error;
    });

    await expect(runtime.createNetwork('bahay-ws-net_a')).rejects.toMatchObject({
      name: 'ContainerRuntimeError',
      operation: expect.stringContaining('network create'),
      exitCode: 125,
      stderr: 'Error: network bahay-ws-net_a already exists',
    });
  });

  it('networkExists returns false when podman reports the network is missing', async () => {
    const error = new Error('not found') as Error & { stderr: string; code: number };
    error.stderr = 'Error: network "bahay-ws-net_missing" not found';
    error.code = 125;
    const runtime = makeRuntime(async () => {
      throw error;
    });

    expect(await runtime.networkExists('bahay-ws-net_missing')).toBe(false);
  });

  it('containerExists returns false when podman reports the container is missing', async () => {
    const error = new Error('no such container') as Error & { stderr: string; code: number };
    error.stderr = 'Error: no such container "bahay-ws-missing"';
    error.code = 125;
    const runtime = makeRuntime(async () => {
      throw error;
    });

    expect(await runtime.containerExists('bahay-ws-missing')).toBe(false);
  });

  it('exists checks propagate runtime errors that are not missing resources', async () => {
    const error = new Error('cannot connect') as Error & { stderr: string; code: number };
    error.stderr = 'Cannot connect to Podman. Please verify your connection';
    error.code = 125;
    const runtime = makeRuntime(async () => {
      throw error;
    });

    await expect(runtime.networkExists('bahay-ws-net_a')).rejects.toMatchObject({
      name: 'ContainerRuntimeError',
      exitCode: 125,
      stderr: error.stderr,
    });
    await expect(runtime.containerExists('bahay-ws-ws_a')).rejects.toMatchObject({
      name: 'ContainerRuntimeError',
      exitCode: 125,
      stderr: error.stderr,
    });
  });

  it('reports unavailable when podman binary cannot run', async () => {
    const runtime = makeRuntime(async () => {
      throw new Error('enoent');
    });

    const health = await runtime.healthCheck();
    expect(health.available).toBe(false);
    expect(health.binary).toBe('podman');
    expect(health.reason).toBe('enoent');
  });
});
