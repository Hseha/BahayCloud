import { describe, expect, it } from 'vitest';
import {
  assertHeavyTaskTransition,
  canTransitionHeavyTask,
  isTerminalHeavyTaskState,
} from '../../deployment/heavy-task-state.js';

describe('heavy task state machine', () => {
  it('allows the declared queue, claim, completion, and retry transitions', () => {
    expect(canTransitionHeavyTask('queued', 'running')).toBe(true);
    expect(canTransitionHeavyTask('queued', 'cancelled')).toBe(true);
    expect(canTransitionHeavyTask('running', 'succeeded')).toBe(true);
    expect(canTransitionHeavyTask('running', 'failed')).toBe(true);
    expect(canTransitionHeavyTask('running', 'cancelled')).toBe(true);
    expect(canTransitionHeavyTask('running', 'queued')).toBe(true);
  });

  it('rejects invalid and terminal-state transitions', () => {
    expect(canTransitionHeavyTask('queued', 'succeeded')).toBe(false);
    expect(canTransitionHeavyTask('queued', 'failed')).toBe(false);
    expect(canTransitionHeavyTask('succeeded', 'running')).toBe(false);
    expect(canTransitionHeavyTask('failed', 'queued')).toBe(false);
    expect(canTransitionHeavyTask('cancelled', 'failed')).toBe(false);
    expect(() => assertHeavyTaskTransition('queued', 'succeeded')).toThrow(
      /Illegal heavy task transition/,
    );
  });

  it('classifies terminal states', () => {
    expect(isTerminalHeavyTaskState('succeeded')).toBe(true);
    expect(isTerminalHeavyTaskState('failed')).toBe(true);
    expect(isTerminalHeavyTaskState('cancelled')).toBe(true);
    expect(isTerminalHeavyTaskState('queued')).toBe(false);
    expect(isTerminalHeavyTaskState('running')).toBe(false);
  });
});
