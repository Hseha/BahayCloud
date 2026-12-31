import type { WorkspaceLifecycleState } from './models.js';

export type WorkspaceTransitionReason =
  'provision' | 'auto_sleep' | 'visitor_request' | 'manual_stop' | 'manual_start';

const ALLOWED_TRANSITIONS: Record<
  WorkspaceLifecycleState,
  Partial<Record<WorkspaceLifecycleState, WorkspaceTransitionReason[]>>
> = {
  provisioning: { active: ['provision'] },
  active: {
    idle: ['auto_sleep'],
    stopped: ['manual_stop'],
  },
  idle: {
    active: ['visitor_request', 'manual_start'],
  },
  stopped: {
    active: ['manual_start'],
  },
};

export function canTransitionWorkspace(
  from: WorkspaceLifecycleState,
  to: WorkspaceLifecycleState,
  reason: WorkspaceTransitionReason,
): boolean {
  return ALLOWED_TRANSITIONS[from][to]?.includes(reason) ?? false;
}

export function assertWorkspaceTransition(
  from: WorkspaceLifecycleState,
  to: WorkspaceLifecycleState,
  reason: WorkspaceTransitionReason,
): void {
  if (!canTransitionWorkspace(from, to, reason)) {
    throw new Error(`Illegal workspace transition: ${from} -> ${to} (${reason})`);
  }
}
