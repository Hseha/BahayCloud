import type { PreflightResult, TrackedFile } from '../models.js';
import { runDetectors } from './detectors.js';
import { filterTrackedFiles, validateTrackedFiles } from './discovery.js';

export function runPreflight(submissionId: string, files: TrackedFile[]): PreflightResult {
  const validated = validateTrackedFiles(files);
  const scoped = filterTrackedFiles(validated);
  const findings = scoped
    .flatMap((file) => runDetectors(file))
    .sort((a, b) => {
      const pathOrder = a.trackedPath.localeCompare(b.trackedPath);
      return pathOrder !== 0 ? pathOrder : a.category.localeCompare(b.category);
    });

  return {
    submissionId,
    outcome: findings.length === 0 ? 'passed' : 'rejected',
    findings,
  };
}

export function isPreflightPassed(result: PreflightResult): boolean {
  return result.outcome === 'passed' && result.findings.length === 0;
}

export function preflightGate(result: PreflightResult): {
  allowed: boolean;
  reason: string | null;
} {
  if (isPreflightPassed(result)) {
    return { allowed: true, reason: null };
  }
  return {
    allowed: false,
    reason:
      result.outcome === 'interrupted'
        ? 'Pre-flight inspection was interrupted; build and provisioning are blocked.'
        : `Pre-flight rejected the submission with ${result.findings.length} finding(s); build and provisioning are blocked.`,
  };
}

export function assertPreflightGate(result: PreflightResult): void {
  const gate = preflightGate(result);
  if (!gate.allowed) {
    throw new Error(gate.reason ?? 'Pre-flight gate failed');
  }
}
