import { describe, expect, it } from 'vitest';
import {
  defaultPlatformConfig,
  hostLimitsSchema,
  platformConfigSchema,
  workspaceDefaultsSchema,
} from '../../contracts/config.js';
import { ContractValidator } from '../../contracts/validator.js';
import { createReferenceHostTelemetry } from '../fixtures/host.js';

describe('contract validator', () => {
  const validator = new ContractValidator();

  it('loads every JSON schema contract', () => {
    const names = validator.contractNames();
    expect(names).toHaveLength(17);
    expect(names).toContain('preflight-result');
    expect(names).toContain('deployment');
    expect(names).toContain('telemetry');
    for (const name of names) {
      expect(() => validator.validate(name, {})).not.toThrow();
    }
  });

  it('validates pre-flight results strictly', () => {
    const valid = {
      submissionId: 'sub_1',
      outcome: 'rejected',
      findings: [
        {
          category: 'tracked-env-file',
          trackedPath: '.env',
          severity: 'critical',
          remediation: 'Untrack the environment file.',
          redacted: true,
        },
      ],
    };
    expect(validator.validate('preflight-result', valid).valid).toBe(true);

    const leaked = {
      ...valid,
      findings: [{ ...valid.findings[0], secretValue: 'supersecret' }],
    };
    expect(validator.validate('preflight-result', leaked).valid).toBe(false);

    const unredacted = {
      ...valid,
      findings: [{ ...valid.findings[0], redacted: false }],
    };
    expect(validator.validate('preflight-result', unredacted).valid).toBe(false);

    const badCategory = {
      ...valid,
      findings: [{ ...valid.findings[0], category: 'host_port' }],
    };
    expect(validator.validate('preflight-result', badCategory).valid).toBe(false);
  });

  it('validates deployment idle-tracking fields', () => {
    const base = {
      submissionId: 'sub_1',
      workspaceId: 'ws_1',
      state: 'idle',
      lastAccessedAt: '2026-01-01T00:00:00.000Z',
      idleSince: '2026-01-01T00:15:00.000Z',
      idleTimeoutSeconds: 900,
    };
    expect(validator.validate('deployment', base).valid).toBe(true);
    expect(validator.validate('deployment', { ...base, idleTimeoutSeconds: 0 }).valid).toBe(false);
    expect(validator.validate('deployment', { ...base, state: 'sleeping' }).valid).toBe(false);
  });

  it('validates telemetry against the admin contract', () => {
    expect(validator.validate('telemetry', createReferenceHostTelemetry()).valid).toBe(true);
    expect(
      validator.validate('telemetry', { ...createReferenceHostTelemetry(), tenantRows: [] }).valid,
    ).toBe(false);
    expect(
      validator.validate('telemetry', { ...createReferenceHostTelemetry(), cpu: 101 }).valid,
    ).toBe(false);
  });

  it('validates api error envelopes', () => {
    expect(validator.validate('api', { ok: true, data: {} }).valid).toBe(true);
    expect(
      validator.validate('api', { ok: false, error: { code: 'X', message: 'Failed' } }).valid,
    ).toBe(true);
    expect(validator.validate('api', { ok: 'yes' }).valid).toBe(false);
  });
});

describe('configuration schemas', () => {
  it('provides validated defaults', () => {
    expect(platformConfigSchema.parse(defaultPlatformConfig)).toEqual(defaultPlatformConfig);
    expect(defaultPlatformConfig.featurePaths.preflightGate).toBe(true);
    expect(defaultPlatformConfig.workspaceDefaults.logMaxBytes).toBe(10 * 1024 * 1024);
    expect(defaultPlatformConfig.workspaceDefaults.logRetainedFiles).toBe(2);
    expect(defaultPlatformConfig.workspaceDefaults.idleTimeoutSeconds).toBe(900);
  });

  it('rejects invalid overrides and unknown keys', () => {
    expect(() => hostLimitsSchema.parse({ totalMemoryMb: 0, totalCpuCores: 2 })).toThrow();
    expect(() => workspaceDefaultsSchema.parse({ unknown: true })).toThrow();
    expect(() => platformConfigSchema.parse({ ...defaultPlatformConfig, extra: 1 })).toThrow();
  });
});
