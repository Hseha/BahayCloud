import { z } from 'zod';

const megabytes = (mb: number) => mb * 1024 * 1024;

export const hostLimitsSchema = z
  .object({
    totalMemoryMb: z.number().int().positive(),
    totalCpuCores: z.number().positive(),
    maxWorkspaces: z.number().int().positive().default(3),
  })
  .strict();

export const workspaceDefaultsSchema = z
  .object({
    memoryMb: z.number().int().positive(),
    cpuCores: z.number().positive(),
    pids: z.number().int().positive(),
    logMaxBytes: z.number().int().positive(),
    logRetainedFiles: z.number().int().min(1),
    storageQuotaBytes: z.number().int().positive(),
    idleTimeoutSeconds: z.number().int().positive().default(900),
  })
  .strict();

export const featurePathsSchema = z
  .object({
    preflightGate: z.boolean(),
    autoIdleSleep: z.boolean(),
    customRouteManagement: z.boolean(),
    workspaceQuotas: z.boolean(),
    hostedDatabaseProvisioning: z.boolean(),
  })
  .strict();

export const platformConfigSchema = z
  .object({
    hostLimits: hostLimitsSchema,
    workspaceDefaults: workspaceDefaultsSchema,
    featurePaths: featurePathsSchema,
  })
  .strict();

export type HostLimitsConfig = z.infer<typeof hostLimitsSchema>;
export type WorkspaceDefaultsConfig = z.infer<typeof workspaceDefaultsSchema>;
export type FeaturePathsConfig = z.infer<typeof featurePathsSchema>;
export type PlatformConfig = z.infer<typeof platformConfigSchema>;

export const referenceHostLimits: HostLimitsConfig = hostLimitsSchema.parse({
  totalMemoryMb: 3800,
  totalCpuCores: 2,
  maxWorkspaces: 3,
});

export const defaultWorkspaceSettings: WorkspaceDefaultsConfig = workspaceDefaultsSchema.parse({
  memoryMb: 768,
  cpuCores: 0.5,
  pids: 150,
  logMaxBytes: megabytes(10),
  logRetainedFiles: 2,
  storageQuotaBytes: 20 * 1024 * 1024 * 1024,
  idleTimeoutSeconds: 900,
});

export const mvpFeaturePaths: FeaturePathsConfig = featurePathsSchema.parse({
  preflightGate: true,
  autoIdleSleep: false,
  customRouteManagement: false,
  workspaceQuotas: true,
  hostedDatabaseProvisioning: false,
});

export const defaultPlatformConfig: PlatformConfig = platformConfigSchema.parse({
  hostLimits: referenceHostLimits,
  workspaceDefaults: defaultWorkspaceSettings,
  featurePaths: mvpFeaturePaths,
});
