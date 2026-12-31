import type { PreflightFinding } from '../api';

interface PreflightFindingCardProps {
  finding: PreflightFinding;
}

export function PreflightFindingCard({ finding }: PreflightFindingCardProps) {
  return (
    <article className="finding" aria-label={`${finding.severity} finding`}>
      <header className="finding-header">
        <span className={`badge severity-${finding.severity}`}>{finding.severity}</span>
        <code>{finding.category}</code>
      </header>
      <p className="finding-path">
        <strong>Tracked path:</strong> <code>{finding.trackedPath}</code>
      </p>
      <p>{finding.remediation}</p>
      <p className="hint">Sensitive values are redacted.</p>
    </article>
  );
}
