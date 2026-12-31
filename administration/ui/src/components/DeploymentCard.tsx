import type { Deployment } from '../api';

const STATE_LABELS: Record<Deployment['state'], string> = {
  queued: 'Queued',
  preflight: 'Running pre-flight',
  building: 'Building',
  starting: 'Starting',
  active: 'Active',
  idle: 'Idle (auto-sleep, wakes on request)',
  stopped: 'Stopped',
  failed: 'Failed',
};

interface DeploymentCardProps {
  deployment: Deployment;
}

export function DeploymentCard({ deployment }: DeploymentCardProps) {
  return (
    <article className="deployment" aria-label="Deployment">
      <header className="deployment-header">
        <h3>{deployment.deploymentId}</h3>
        <span className={`badge state-${deployment.state}`}>
          {STATE_LABELS[deployment.state] ?? deployment.state}
        </span>
      </header>
      <dl>
        <div>
          <dt>Workspace</dt>
          <dd>{deployment.workspaceId}</dd>
        </div>
        <div>
          <dt>Submission</dt>
          <dd>{deployment.submissionId}</dd>
        </div>
        <div>
          <dt>Idle timeout</dt>
          <dd>{Math.round(deployment.idleTimeoutSeconds / 60)} min</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{new Date(deployment.createdAt).toLocaleString()}</dd>
        </div>
      </dl>
    </article>
  );
}
