import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_RESOURCE_LIMITS } from './models.js';

export const QUOTA_LIMIT_BYTES = DEFAULT_RESOURCE_LIMITS.storageLimitBytes;

export interface QuotaSnapshot {
  readonly snapshotId: string;
  readonly workspaceId: string;
  readonly usedBytes: number;
  readonly limitBytes: number;
  readonly createdAt: string;
}

export async function measureStorageUsage(root: string): Promise<number> {
  let total = 0;
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      total += await measureStorageUsage(path);
    } else if (entry.isFile()) {
      total += (await stat(path)).size;
    }
  }
  return total;
}

export function createQuotaSnapshot(
  workspaceId: string,
  usedBytes: number,
  limitBytes: number = QUOTA_LIMIT_BYTES,
  now: Date = new Date(),
): QuotaSnapshot {
  if (!Number.isFinite(usedBytes) || usedBytes < 0) {
    throw new Error('usedBytes must be a non-negative number');
  }
  if (!Number.isFinite(limitBytes) || limitBytes <= 0) {
    throw new Error('limitBytes must be a positive number');
  }
  return Object.freeze({
    snapshotId: `quota_${crypto.randomUUID()}`,
    workspaceId,
    usedBytes,
    limitBytes,
    createdAt: now.toISOString(),
  });
}

export function isQuotaExceeded(snapshot: QuotaSnapshot): boolean {
  return snapshot.usedBytes >= snapshot.limitBytes;
}
