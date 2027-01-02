import type { HeavyTaskState } from './models.js';

const ALLOWED_TRANSITIONS: Record<HeavyTaskState, HeavyTaskState[]> = {
  queued: ['running', 'cancelled'],
  running: ['succeeded', 'failed', 'cancelled', 'queued'],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export function canTransitionHeavyTask(from: HeavyTaskState, to: HeavyTaskState): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertHeavyTaskTransition(from: HeavyTaskState, to: HeavyTaskState): void {
  if (!canTransitionHeavyTask(from, to)) {
    throw new Error(`Illegal heavy task transition: ${from} -> ${to}`);
  }
}

export function isTerminalHeavyTaskState(state: HeavyTaskState): boolean {
  return state === 'succeeded' || state === 'failed' || state === 'cancelled';
}
