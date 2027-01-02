export type DeploymentState =
  | 'queued'
  | 'preflight'
  | 'building'
  | 'provisioning'
  | 'active'
  | 'idle'
  | 'stopped'
  | 'failed'
  | 'cancelled';

export type DeploymentTransitionReason =
  | 'queue'
  | 'start_preflight'
  | 'preflight_passed'
  | 'build_started'
  | 'provisioned'
  | 'deploy_failed'
  | 'auto_sleep'
  | 'visitor_request'
  | 'manual_stop'
  | 'manual_start'
  | 'cancelled';

export type PreflightCategory =
  | 'host-port'
  | 'localhost-database-binding'
  | 'tracked-env-file'
  | 'hardcoded-credential'
  | 'absolute-local-path'
  | 'privileged-config'
  | 'host-volume-mount'
  | 'host-network-binding'
  | 'unsafe-system-execution';

export type PreflightSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface PreflightFinding {
  category: PreflightCategory;
  trackedPath: string;
  severity: PreflightSeverity;
  remediation: string;
  redacted: true;
}

export type PreflightOutcome = 'passed' | 'rejected' | 'interrupted';

export interface PreflightResult {
  submissionId: string;
  outcome: PreflightOutcome;
  findings: PreflightFinding[];
}

export interface TrackedFile {
  path: string;
  content: string;
}

export interface RepositorySubmission {
  submissionId: string;
  workspaceId: string;
  repositoryRef: string;
  commitSha: string | null;
  scanStatus: 'pending' | 'passed' | 'rejected' | 'interrupted';
  findings: PreflightFinding[];
  createdAt: string;
}

export interface Deployment {
  deploymentId: string;
  workspaceId: string;
  submissionId: string;
  state: DeploymentState;
  routeId: string | null;
  lastAccessedAt: string | null;
  idleSince: string | null;
  idleTimeoutSeconds: number;
  createdAt: string;
  updatedAt: string;
}

export type HeavyTaskState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
export type HeavyTaskType = 'preflight' | 'build';

export interface HeavyTask {
  taskId: string;
  taskType: HeavyTaskType;
  workspaceId: string;
  state: HeavyTaskState;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  outcomeSummary: string | null;
  attempt: number;
  maxAttempts: number;
  idempotencyKey: string | null;
  workerId: string | null;
  leaseExpiresAt: string | null;
  cancelRequestedAt: string | null;
  timeoutMs: number;
  idempotent: boolean;
}

export const DEFAULT_HEAVY_TASK_TIMEOUT_MS = 60_000;
export const MAX_HEAVY_TASK_TIMEOUT_MS = 30 * 60_000;
export const DEFAULT_HEAVY_TASK_MAX_ATTEMPTS = 1;
export const MAX_HEAVY_TASK_MAX_ATTEMPTS = 3;

export const DEFAULT_IDLE_TIMEOUT_SECONDS = 900;

export function createDeploymentId(): string {
  return `dep_${crypto.randomUUID()}`;
}

export function createSubmissionId(): string {
  return `sub_${crypto.randomUUID()}`;
}

export function createTaskId(): string {
  return `task_${crypto.randomUUID()}`;
}
