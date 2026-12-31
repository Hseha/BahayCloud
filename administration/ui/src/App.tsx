import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  createDeployment,
  listDeployments,
  type Deployment,
  type PreflightResult,
} from './api';
import { DeploymentCard } from './components/DeploymentCard';
import { PreflightFindingCard } from './components/PreflightFindingCard';
import { PreflightForm } from './components/PreflightForm';

export function App() {
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const refreshDeployments = useCallback(async () => {
    try {
      setDeployments(await listDeployments());
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load deployments.');
    }
  }, []);

  useEffect(() => {
    void refreshDeployments();
  }, [refreshDeployments]);

  function handlePreflightResult(result: PreflightResult) {
    setPreflight(result);
    setError(null);
  }

  async function handleCreateDeployment() {
    if (!preflight) return;
    setCreating(true);
    setError(null);
    try {
      await createDeployment(preflight.submissionId);
      await refreshDeployments();
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(
          caught.details.length > 0
            ? `${caught.message}: ${caught.details.join('; ')}`
            : caught.message,
        );
      } else {
        setError('Deployment creation failed.');
      }
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="layout">
      <header>
        <h1>BahayCloud deployment console</h1>
        <p className="hint">Student workspace control plane — pre-flight gate MVP</p>
      </header>

      <div className="grid">
        <section aria-labelledby="preflight-heading">
          <PreflightForm onResult={handlePreflightResult} />

          {preflight ? (
            <section className="panel" aria-labelledby="result-heading">
              <h2 id="result-heading">Pre-flight result</h2>
              <p>
                Submission <code>{preflight.submissionId}</code> for{' '}
                <code>{preflight.repositoryRef}</code>
              </p>
              <p role="status" aria-live="polite">
                Outcome:{' '}
                <strong className={`badge outcome-${preflight.outcome}`}>
                  {preflight.outcome === 'passed'
                    ? 'Passed'
                    : preflight.outcome === 'interrupted'
                      ? 'Interrupted'
                      : 'Blocked'}
                </strong>
              </p>

              {preflight.findings.length > 0 ? (
                <div className="findings">
                  {preflight.findings.map((finding) => (
                    <PreflightFindingCard
                      key={`${finding.category}-${finding.trackedPath}`}
                      finding={finding}
                    />
                  ))}
                </div>
              ) : (
                <p>No prohibited patterns were found in the submitted files.</p>
              )}

              {preflight.outcome === 'passed' ? (
                <button
                  type="button"
                  onClick={() => void handleCreateDeployment()}
                  disabled={creating}
                  aria-busy={creating}
                >
                  {creating ? 'Creating deployment...' : 'Create deployment'}
                </button>
              ) : (
                <p className="error">
                  Deployment creation is blocked until every pre-flight finding is remediated.
                </p>
              )}
            </section>
          ) : null}

          {error ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : null}
        </section>

        <section aria-labelledby="deployments-heading">
          <div className="panel">
            <h2 id="deployments-heading">Deployments</h2>
            {deployments.length === 0 ? (
              <p className="hint">No deployments yet.</p>
            ) : (
              <div className="deployments">
                {deployments.map((deployment) => (
                  <DeploymentCard key={deployment.deploymentId} deployment={deployment} />
                ))}
              </div>
            )}
            <button type="button" onClick={() => void refreshDeployments()}>
              Refresh deployments
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
