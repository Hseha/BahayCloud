export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface PreflightFinding {
  category: string;
  trackedPath: string;
  severity: FindingSeverity;
  remediation: string;
  redacted: true;
}

export interface PreflightResult {
  submissionId: string;
  workspaceId: string;
  repositoryRef: string;
  commitSha: string | null;
  outcome: 'passed' | 'rejected' | 'interrupted';
  findings: PreflightFinding[];
  createdAt: string;
}

export type DeploymentState =
  'queued' | 'preflight' | 'building' | 'starting' | 'active' | 'idle' | 'stopped' | 'failed';

export interface Deployment {
  deploymentId: string;
  workspaceId: string;
  submissionId: string;
  state: DeploymentState;
  idleTimeoutSeconds: number;
  idleSince: string | null;
  lastAccessedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ApiSuccess<T> {
  ok: true;
  data: T;
}

interface ApiFailure {
  ok: false;
  error: { code: string; message: string; details?: string[] };
}

type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: string[];

  constructor(status: number, code: string, message: string, details: string[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  let body: ApiEnvelope<T>;
  try {
    body = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'The platform returned an unreadable response.',
    );
  }
  if (!response.ok || !body.ok) {
    const error = body.ok
      ? { code: 'UNKNOWN_ERROR', message: 'Request failed', details: [] }
      : body.error;
    throw new ApiError(response.status, error.code, error.message, error.details ?? []);
  }
  return body.data;
}

export function submitPreflight(input: {
  repositoryRef: string;
  files: Array<{ path: string; content: string }>;
}): Promise<PreflightResult> {
  return request<PreflightResult>('/api/preflight', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createDeployment(submissionId: string): Promise<Deployment> {
  return request<Deployment>('/api/deployments', {
    method: 'POST',
    body: JSON.stringify({ submissionId }),
  });
}

export function listDeployments(): Promise<Deployment[]> {
  return request<Deployment[]>('/api/deployments');
}
