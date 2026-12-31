import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ADMIN_TELEMETRY_FIELDS,
  filterTelemetryForAdmin,
  filterTelemetryListForAdmin,
} from '../../telemetry/filter.js';
import { LOG_ROTATION_DEFAULTS, RotatingLogger } from '../../telemetry/logger.js';
import { createReferenceHostTelemetry } from '../fixtures/host.js';

const tempDirectories: string[] = [];

afterEach(() => {
  while (tempDirectories.length > 0) {
    const directory = tempDirectories.pop();
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

describe('administrative telemetry filter', () => {
  it('returns only allowlisted telemetry fields', () => {
    const raw = {
      ...createReferenceHostTelemetry(),
      tenantRows: [{ email: 'student@example.com' }],
      secret: 'supersecret',
      databaseRows: ['row'],
    };
    const filtered = filterTelemetryForAdmin(raw);
    expect(Object.keys(filtered).sort()).toEqual([...ADMIN_TELEMETRY_FIELDS].sort());
    expect(filtered).not.toHaveProperty('tenantRows');
    expect(filtered).not.toHaveProperty('secret');
    expect(filtered).not.toHaveProperty('databaseRows');
    expect(filtered.scopeId).toBe('host_reference');
  });

  it('validates values and lists', () => {
    const list = filterTelemetryListForAdmin([
      createReferenceHostTelemetry(),
      { ...createReferenceHostTelemetry(), scopeId: 'ws_two', scopeType: 'workspace' },
    ]);
    expect(list).toHaveLength(2);
    expect(() =>
      filterTelemetryForAdmin({ ...createReferenceHostTelemetry(), cpu: 150 }),
    ).toThrow();
    expect(() =>
      filterTelemetryForAdmin({ ...createReferenceHostTelemetry(), health: 'unknown' }),
    ).toThrow();
  });
});

describe('rotating logger', () => {
  it('uses bounded rotation defaults', () => {
    expect(LOG_ROTATION_DEFAULTS.maxFileBytes).toBe(10 * 1024 * 1024);
    expect(LOG_ROTATION_DEFAULTS.retainedFiles).toBe(2);
  });

  it('rotates bounded log files and redacts secrets', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bahay-logs-'));
    tempDirectories.push(directory);
    const logger = new RotatingLogger(directory, {
      maxFileBytes: 120,
      retainedFiles: 2,
      fileName: 'app.log',
    });
    for (let index = 0; index < 12; index += 1) {
      logger.write(`line ${index} password = "supersecret${index}" ${'x'.repeat(40)}`);
    }
    const files = readdirSync(directory).sort();
    expect(files).toEqual(['app.log', 'app.log.1', 'app.log.2']);
    const content = files.map((file) => readFileSync(join(directory, file), 'utf8')).join('');
    expect(content).toContain('[REDACTED]');
    expect(content).not.toContain('supersecret');
    expect(files.some((file) => file.includes('app.log.3'))).toBe(false);
  });
});
