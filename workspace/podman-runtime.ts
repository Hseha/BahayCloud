import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ContainerRuntime, RuntimeHealthCheck } from './runtime.js';
import { ContainerRuntimeError } from './runtime.js';

const execFileAsync = promisify(execFile);

export interface PodmanRuntimeOptions {
  readonly binary?: string;
  readonly networkDriver?: string;
}

const DEFAULT_BINARY = 'podman';
const DEFAULT_DRIVER = 'bridge';

function podmanExitCode(error: { code?: string | number; exitCode?: number }): number | undefined {
  if (typeof error.exitCode === 'number') return error.exitCode;
  if (typeof error.code === 'number') return error.code;
  return undefined;
}

function podmanError(operation: string, error: podmanErrorSource): ContainerRuntimeError {
  const stderr = error.stderr ?? error.message;
  const message = `Podman ${operation} failed: ${stderr}`;
  const err = new ContainerRuntimeError(message, operation, podmanExitCode(error), stderr);
  return err;
}

type podmanErrorSource = Error & {
  code?: string | number;
  errno?: string;
  stderr?: string;
  exitCode?: number;
};

export class PodmanRuntime implements ContainerRuntime {
  readonly name = 'rootless-podman';

  constructor(
    private readonly options: PodmanRuntimeOptions = {},
    private readonly exec = execFileAsync,
  ) {}

  private binary(): string {
    return this.options.binary ?? DEFAULT_BINARY;
  }

  private async podman(args: readonly string[]): Promise<string> {
    try {
      const { stdout } = await this.exec(this.binary(), args, {
        encoding: 'utf8',
      });
      return stdout.trim();
    } catch (error) {
      throw podmanError(args.join(' '), error as podmanErrorSource);
    }
  }

  async healthCheck(): Promise<RuntimeHealthCheck> {
    try {
      await this.podman(['--version']);
      return { available: true, binary: this.binary() };
    } catch (error) {
      const err = error as ContainerRuntimeError;
      return {
        available: false,
        binary: this.binary(),
        reason: err.stderr ?? err.message,
      };
    }
  }

  async networkExists(networkName: string): Promise<boolean> {
    try {
      const stdout = await this.podman([
        'network',
        'inspect',
        '--format',
        '{{.Name}}',
        networkName,
      ]);
      return stdout === networkName;
    } catch (error) {
      if (
        error instanceof ContainerRuntimeError &&
        /no such network|network .* not found/i.test(error.stderr ?? error.message)
      ) {
        return false;
      }
      throw error;
    }
  }

  async createNetwork(networkName: string): Promise<void> {
    await this.podman([
      'network',
      'create',
      '--internal',
      '--driver',
      this.options.networkDriver ?? DEFAULT_DRIVER,
      networkName,
    ]);
  }

  async removeNetwork(networkName: string): Promise<void> {
    await this.podman(['network', 'rm', networkName]);
  }

  async containerExists(containerName: string): Promise<boolean> {
    try {
      const stdout = await this.podman([
        'container',
        'inspect',
        '--format',
        '{{.Name}}',
        containerName,
      ]);
      return stdout === `/${containerName}`;
    } catch (error) {
      if (
        error instanceof ContainerRuntimeError &&
        /no such container|container .* not found/i.test(error.stderr ?? error.message)
      ) {
        return false;
      }
      throw error;
    }
  }

  async createContainer(args: readonly string[]): Promise<string> {
    return this.podman(['container', 'create', '--detach', ...args]);
  }

  async startContainer(containerName: string): Promise<void> {
    await this.podman(['start', containerName]);
  }

  async stopContainer(containerName: string): Promise<void> {
    await this.podman(['stop', containerName]);
  }

  async removeContainer(containerName: string): Promise<void> {
    await this.podman(['rm', '-f', containerName]);
  }
}
