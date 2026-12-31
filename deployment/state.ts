import type { DeploymentState, DeploymentTransitionReason } from './models.js';

const ALLOWED_TRANSITIONS: Record<
  DeploymentState,
  Partial<Record<DeploymentState, DeploymentTransitionReason[]>>
> = {
  queued: {
    preflight: ['start_preflight'],
    failed: ['deploy_failed'],
    cancelled: ['cancelled'],
  },
  preflight: {
    building: ['preflight_passed'],
    failed: ['deploy_failed'],
    cancelled: ['cancelled'],
  },
  building: {
    provisioning: ['build_started'],
    failed: ['deploy_failed'],
    cancelled: ['cancelled'],
  },
  provisioning: {
    active: ['provisioned'],
    failed: ['deploy_failed'],
    cancelled: ['cancelled'],
  },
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
  failed: {},
  cancelled: {},
};

export function canTransitionDeployment(
  from: DeploymentState,
  to: DeploymentState,
  reason: DeploymentTransitionReason,
): boolean {
  return ALLOWED_TRANSITIONS[from][to]?.includes(reason) ?? false;
}

export function assertDeploymentTransition(
  from: DeploymentState,
  to: DeploymentState,
  reason: DeploymentTransitionReason,
): void {
  if (!canTransitionDeployment(from, to, reason)) {
    throw new Error(`Illegal deployment transition: ${from} -> ${to} (${reason})`);
  }
}

export function deploymentStateNeedsRuntimeStop(to: DeploymentState): boolean {
  return to === 'idle' || to === 'stopped';
}

export function deploymentStateShouldStartOnVisitorRequest(from: DeploymentState): boolean {
  return from === 'idle';
}
