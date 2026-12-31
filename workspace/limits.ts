import {
  DEFAULT_RESOURCE_LIMITS,
  type HostCapacity,
  type ResourceLimits,
  REFERENCE_HOST_CAPACITY,
} from './models.js';

export interface LimitsValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateResourceLimits(
  limits: ResourceLimits,
  host: HostCapacity = REFERENCE_HOST_CAPACITY,
): LimitsValidationResult {
  const errors: string[] = [];

  if (!Number.isFinite(limits.memoryMb) || limits.memoryMb <= 0) {
    errors.push('memoryMb must be a positive number');
  } else if (limits.memoryMb > host.memoryMb) {
    errors.push(`memoryMb (${limits.memoryMb}) exceeds host capacity (${host.memoryMb} MB)`);
  }

  if (!Number.isFinite(limits.cpuCores) || limits.cpuCores <= 0) {
    errors.push('cpuCores must be a positive number');
  } else if (limits.cpuCores > host.cpuCores) {
    errors.push(`cpuCores (${limits.cpuCores}) exceeds host capacity (${host.cpuCores} cores)`);
  }

  if (!Number.isInteger(limits.maxPids) || limits.maxPids <= 0) {
    errors.push('maxPids must be a positive integer');
  }
  if (!Number.isInteger(limits.logMaxBytes) || limits.logMaxBytes <= 0) {
    errors.push('logMaxBytes must be a positive integer');
  }
  if (!Number.isInteger(limits.logRetainedFiles) || limits.logRetainedFiles < 0) {
    errors.push('logRetainedFiles must be a non-negative integer');
  }
  if (!Number.isInteger(limits.storageLimitBytes) || limits.storageLimitBytes <= 0) {
    errors.push('storageLimitBytes must be a positive integer');
  }

  return { valid: errors.length === 0, errors };
}

export function assertValidResourceLimits(
  limits: ResourceLimits,
  host: HostCapacity = REFERENCE_HOST_CAPACITY,
): void {
  const result = validateResourceLimits(limits, host);
  if (!result.valid) {
    throw new Error(`Invalid resource limits: ${result.errors.join('; ')}`);
  }
}

export function defaultLimits(): ResourceLimits {
  return { ...DEFAULT_RESOURCE_LIMITS };
}
