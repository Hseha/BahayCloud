export interface ContainerRuntime {
  readonly name: string;

  networkExists(networkName: string): Promise<boolean>;
  createNetwork(networkName: string): Promise<void>;
  removeNetwork(networkName: string): Promise<void>;

  containerExists(containerName: string): Promise<boolean>;
  createContainer(args: readonly string[]): Promise<string>;
  startContainer(containerName: string): Promise<void>;
  stopContainer(containerName: string): Promise<void>;
  removeContainer(containerName: string): Promise<void>;
}

export class ContainerRuntimeError extends Error {
  constructor(
    message: string,
    public readonly operation: string,
    public readonly exitCode?: number,
    public readonly stderr?: string,
  ) {
    super(message);
    this.name = 'ContainerRuntimeError';
  }
}

export interface RuntimeHealthCheck {
  readonly available: boolean;
  readonly binary: string;
  readonly reason?: string;
}
