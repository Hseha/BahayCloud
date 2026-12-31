import { z } from 'zod';

export const adminTelemetrySchema = z
  .object({
    scopeId: z.string(),
    scopeType: z.enum(['host', 'workspace']),
    cpu: z.number().min(0).max(100),
    memory: z.number().min(0),
    disk: z.number().min(0),
    health: z.enum(['healthy', 'degraded', 'unavailable', 'paused']),
    sourceState: z.enum(['live', 'stale', 'unavailable']),
    timestamp: z.string().datetime(),
  })
  .strict();

export type AdminTelemetryRecord = z.infer<typeof adminTelemetrySchema>;

export const ADMIN_TELEMETRY_FIELDS = Object.freeze([
  'scopeId',
  'scopeType',
  'cpu',
  'memory',
  'disk',
  'health',
  'sourceState',
  'timestamp',
] as const);

export function selectAdminTelemetryFields(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const field of ADMIN_TELEMETRY_FIELDS) {
    if (field in input) {
      output[field] = input[field];
    }
  }
  return output;
}

export function filterTelemetryForAdmin(input: Record<string, unknown>): AdminTelemetryRecord {
  return adminTelemetrySchema.parse(selectAdminTelemetryFields(input));
}

export function filterTelemetryListForAdmin(
  inputs: Array<Record<string, unknown>>,
): AdminTelemetryRecord[] {
  return inputs.map((input) => filterTelemetryForAdmin(input));
}
