import { describe, expect, it } from 'vitest';
import { containsLikelySecretValue, redactSecretText } from '../../deployment/redaction.js';

describe('secret redaction', () => {
  it('redacts password literals and preserves structure', () => {
    const output = redactSecretText('const password = "supersecret123";');
    expect(output).toBe('const password = "[REDACTED]";');
    expect(output).not.toContain('supersecret123');
  });

  it('redacts credentials in database URIs', () => {
    const output = redactSecretText('postgres://student:hunter2@db.internal:5432/app');
    expect(output).toBe('postgres://student:[REDACTED]@db.internal:5432/app');
    expect(containsLikelySecretValue('postgres://student:hunter2@db.internal/app')).toBe(true);
  });

  it('redacts private keys and known token prefixes', () => {
    const key = '-----BEGIN RSA PRIVATE KEY-----\nabcdef\n-----END RSA PRIVATE KEY-----';
    expect(redactSecretText(key)).toBe(
      '-----BEGIN RSA PRIVATE KEY-----[REDACTED]-----END RSA PRIVATE KEY-----',
    );
    expect(redactSecretText('token AKIAABCDEFGHIJKLMNOP')).toBe('token [REDACTED]');
    expect(redactSecretText('ghp_abcdefghijklmnopqrstuvwxyz0123456789')).toBe('[REDACTED]');
  });

  it('leaves safe text unchanged', () => {
    const safe = 'const host = process.env.DB_HOST;';
    expect(redactSecretText(safe)).toBe(safe);
    expect(containsLikelySecretValue(safe)).toBe(false);
  });
});
