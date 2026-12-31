import { useId, useState, type FormEvent } from 'react';
import { ApiError, submitPreflight, type PreflightResult } from '../api';

interface PreflightFormProps {
  onResult: (result: PreflightResult) => void;
}

export function PreflightForm({ onResult }: PreflightFormProps) {
  const repositoryId = useId();
  const pathId = useId();
  const contentId = useId();
  const helpId = useId();
  const [repositoryRef, setRepositoryRef] = useState('student/demo-app');
  const [filePath, setFilePath] = useState('.env');
  const [fileContent, setFileContent] = useState(
    'DATABASE_URL=postgres://student:example@localhost:5432/app',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await submitPreflight({
        repositoryRef,
        files: [{ path: filePath, content: fileContent }],
      });
      onResult(result);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(
          caught.details.length > 0
            ? `${caught.message}: ${caught.details.join('; ')}`
            : caught.message,
        );
      } else {
        setError('Pre-flight request failed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="panel" aria-labelledby="preflight-heading" onSubmit={handleSubmit}>
      <h2 id="preflight-heading">Repository pre-flight</h2>
      <p id={helpId} className="hint">
        Paste a tracked file from the repository. Secrets are redacted and never shown back.
      </p>

      <div className="field">
        <label htmlFor={repositoryId}>Repository reference</label>
        <input
          id={repositoryId}
          name="repositoryRef"
          type="text"
          required
          value={repositoryRef}
          onChange={(event) => setRepositoryRef(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={helpId}
        />
      </div>

      <div className="field">
        <label htmlFor={pathId}>Tracked file path</label>
        <input
          id={pathId}
          name="filePath"
          type="text"
          required
          value={filePath}
          onChange={(event) => setFilePath(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <div className="field">
        <label htmlFor={contentId}>Tracked file content</label>
        <textarea
          id={contentId}
          name="fileContent"
          required
          rows={5}
          value={fileContent}
          onChange={(event) => setFileContent(event.target.value)}
          spellCheck={false}
        />
      </div>

      <button type="submit" disabled={submitting} aria-busy={submitting}>
        {submitting ? 'Running pre-flight...' : 'Run pre-flight'}
      </button>

      <div role="status" aria-live="polite" className="status">
        {submitting ? 'Checking repository files for prohibited patterns.' : ''}
      </div>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
