import { describe, expect, it } from 'vitest';
import { runPreflight, preflightGate, isPreflightPassed } from '../../deployment/preflight/gate.js';
import {
  filterTrackedFiles,
  isDocumentationOnlyPath,
  isThirdPartyDependencyPath,
} from '../../deployment/preflight/discovery.js';
import {
  cleanFixtureFiles,
  docsOnlyFixtureWithProhibitedText,
  prohibitedPatternFixtures,
} from '../fixtures/prohibited-patterns.js';

describe('pre-flight gate', () => {
  it('passes clean repositories with no findings', () => {
    const result = runPreflight('sub_clean', cleanFixtureFiles);
    expect(result.outcome).toBe('passed');
    expect(result.findings).toEqual([]);
    expect(isPreflightPassed(result)).toBe(true);
    expect(preflightGate(result).allowed).toBe(true);
  });

  it.each(prohibitedPatternFixtures)('detects $name', ({ file, expectedCategories }) => {
    const result = runPreflight('sub_fixture', [file]);
    expect(result.outcome).toBe('rejected');
    const categories = new Set(result.findings.map((finding) => finding.category));
    for (const category of expectedCategories) {
      expect(categories.has(category)).toBe(true);
    }
    for (const finding of result.findings) {
      expect(finding.trackedPath).toBe(file.path);
      expect(finding.redacted).toBe(true);
      expect(finding.remediation.length).toBeGreaterThan(10);
      expect(['low', 'medium', 'high', 'critical']).toContain(finding.severity);
    }
    expect(preflightGate(result).allowed).toBe(false);
  });

  it('does not leak prohibited secret values in findings', () => {
    const fixture = prohibitedPatternFixtures.find(
      (item) => item.name === 'hardcoded credential key value',
    );
    expect(fixture).toBeDefined();
    const result = runPreflight('sub_secret', [fixture!.file]);
    expect(JSON.stringify(result)).not.toContain('supersecretvalue');
  });

  it('ignores documentation-only paths and third-party dependency directories', () => {
    expect(isDocumentationOnlyPath('docs/deployment.md')).toBe(true);
    expect(isDocumentationOnlyPath('README.md')).toBe(true);
    expect(isDocumentationOnlyPath('src/app.ts')).toBe(false);
    expect(isThirdPartyDependencyPath('node_modules/foo/.env')).toBe(true);
    expect(isThirdPartyDependencyPath('vendor/lib/config.php')).toBe(true);
    expect(filterTrackedFiles(docsOnlyFixtureWithProhibitedText)).toHaveLength(0);
    const result = runPreflight('sub_docs', docsOnlyFixtureWithProhibitedText);
    expect(result.outcome).toBe('passed');
  });

  it('rejects traversal and absolute tracked paths', () => {
    expect(() =>
      runPreflight('sub_bad', [{ path: '../secret.env', content: 'DB_HOST=localhost' }]),
    ).toThrow(/relative/);
    expect(() => runPreflight('sub_bad', [{ path: '/etc/passwd', content: 'x' }])).toThrow(
      /relative/,
    );
  });

  it('sorts findings deterministically by path and category', () => {
    const result = runPreflight('sub_sort', [
      { path: 'z/app.ts', content: 'const password = "supersecretvalue";' },
      { path: 'a/db.env', content: 'DB_HOST=localhost\n' },
    ]);
    expect(result.findings.map((finding) => finding.trackedPath)).toEqual(['a/db.env', 'z/app.ts']);
  });

  it('blocks interrupted pre-flight outcomes', () => {
    const gate = preflightGate({
      submissionId: 'sub_interrupted',
      outcome: 'interrupted',
      findings: [],
    });
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toMatch(/interrupted/i);
  });
});
