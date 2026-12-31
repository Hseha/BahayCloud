import { describe, expect, it } from 'vitest';
import {
  assertDeploymentTransition,
  canTransitionDeployment,
  deploymentStateNeedsRuntimeStop,
  deploymentStateShouldStartOnVisitorRequest,
} from '../../deployment/state.js';

describe('deployment state machine', () => {
  it('allows the full build flow and auto-sleep/wake transitions', () => {
    expect(canTransitionDeployment('queued', 'preflight', 'start_preflight')).toBe(true);
    expect(canTransitionDeployment('preflight', 'building', 'preflight_passed')).toBe(true);
    expect(canTransitionDeployment('building', 'provisioning', 'build_started')).toBe(true);
    expect(canTransitionDeployment('provisioning', 'active', 'provisioned')).toBe(true);
    expect(canTransitionDeployment('active', 'idle', 'auto_sleep')).toBe(true);
    expect(canTransitionDeployment('idle', 'active', 'visitor_request')).toBe(true);
    expect(canTransitionDeployment('idle', 'active', 'manual_start')).toBe(true);
    expect(canTransitionDeployment('stopped', 'active', 'manual_start')).toBe(true);
  });

  it('rejects illegal transitions', () => {
    expect(canTransitionDeployment('queued', 'active', 'provisioned')).toBe(false);
    expect(canTransitionDeployment('active', 'idle', 'manual_stop')).toBe(false);
    expect(canTransitionDeployment('idle', 'stopped', 'manual_stop')).toBe(false);
    expect(canTransitionDeployment('failed', 'active', 'manual_start')).toBe(false);
    expect(() => assertDeploymentTransition('queued', 'building', 'build_started')).toThrow(
      /Illegal deployment transition/,
    );
  });

  it('classifies runtime stop and visitor wake behavior', () => {
    expect(deploymentStateNeedsRuntimeStop('idle')).toBe(true);
    expect(deploymentStateNeedsRuntimeStop('stopped')).toBe(true);
    expect(deploymentStateNeedsRuntimeStop('active')).toBe(false);
    expect(deploymentStateShouldStartOnVisitorRequest('idle')).toBe(true);
    expect(deploymentStateShouldStartOnVisitorRequest('stopped')).toBe(false);
  });
});
