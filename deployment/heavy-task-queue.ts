import type { PlatformStore } from '../database/store.js';
import {
  DEFAULT_HEAVY_TASK_MAX_ATTEMPTS,
  DEFAULT_HEAVY_TASK_TIMEOUT_MS,
  MAX_HEAVY_TASK_TIMEOUT_MS,
  type HeavyTask,
  type HeavyTaskType,
} from './models.js';
import { isTerminalHeavyTaskState } from './heavy-task-state.js';

export class HeavyTaskQueueStoppedError extends Error {
  constructor(message = 'Heavy task queue stopped before the task completed.') {
    super(message);
    this.name = 'HeavyTaskQueueStoppedError';
  }
}

export class HeavyTaskCancelledError extends Error {
  constructor(message = 'Heavy task was cancelled.') {
    super(message);
    this.name = 'HeavyTaskCancelledError';
  }
}

export class HeavyTaskTimeoutError extends Error {
  constructor(message = 'Heavy task timed out.') {
    super(message);
    this.name = 'HeavyTaskTimeoutError';
  }
}

export class HeavyTaskLeaseLostError extends Error {
  constructor(message = 'Heavy task worker lease was lost.') {
    super(message);
    this.name = 'HeavyTaskLeaseLostError';
  }
}

export type HeavyTaskOperationResult = string | null | undefined;

export interface HeavyTaskExecutorContext {
  task: HeavyTask;
  signal: AbortSignal;
}

export interface HeavyTaskExecutor {
  execute(
    context: HeavyTaskExecutorContext,
  ): Promise<HeavyTaskOperationResult> | HeavyTaskOperationResult;
  idempotent?: boolean;
}

export interface HeavyTaskQueueOptions {
  store: PlatformStore;
  executors?: Partial<Record<HeavyTaskType, HeavyTaskExecutor>>;
  workerId?: string;
  pollIntervalMs?: number;
  leaseDurationMs?: number;
  now?: () => Date;
  onError?: (error: Error) => void;
}

export interface EnqueueHeavyTaskOptions {
  idempotencyKey?: string | null;
  timeoutMs?: number;
  maxAttempts?: number;
  idempotent?: boolean;
}

interface PendingOperation {
  execute: HeavyTaskExecutor['execute'];
}

interface Waiter {
  resolve: (task: HeavyTask) => void;
  reject: (error: Error) => void;
}

interface ActiveExecution {
  taskId: string;
  controller: AbortController;
}

function defaultTimeoutFor(taskType: HeavyTaskType): number {
  return taskType === 'build' ? MAX_HEAVY_TASK_TIMEOUT_MS : DEFAULT_HEAVY_TASK_TIMEOUT_MS;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export class HeavyTaskQueue {
  private readonly store: PlatformStore;
  private readonly executors: Partial<Record<HeavyTaskType, HeavyTaskExecutor>>;
  private readonly workerId: string;
  private readonly pollIntervalMs: number;
  private readonly leaseDurationMs: number;
  private readonly now: () => Date;
  private readonly onError: (error: Error) => void;
  private readonly operations = new Map<string, PendingOperation>();
  private readonly waiters = new Map<string, Set<Waiter>>();
  private started = false;
  private stopping = false;
  private draining = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private drainPromise: Promise<void> | null = null;
  private active: ActiveExecution | null = null;

  constructor(options: HeavyTaskQueueOptions) {
    this.store = options.store;
    this.executors = { ...(options.executors ?? {}) };
    this.workerId = options.workerId ?? `worker_${crypto.randomUUID()}`;
    this.pollIntervalMs = Math.max(1, options.pollIntervalMs ?? 100);
    this.leaseDurationMs = Math.max(10, options.leaseDurationMs ?? 30_000);
    this.now = options.now ?? (() => new Date());
    this.onError =
      options.onError ??
      ((error) => {
        process.emitWarning(error.message, { code: 'BAHAY_HEAVY_TASK_WORKER' });
      });
  }

  get id(): string {
    return this.workerId;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.stopping = false;
    this.recoverExpired();
    this.kick();
  }

  async stop(): Promise<void> {
    if (!this.started) {
      this.operations.clear();
      this.rejectAllWaiters(new HeavyTaskQueueStoppedError());
      return;
    }
    this.stopping = true;
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.active) {
      const stopError = new HeavyTaskQueueStoppedError();
      if (!this.active.controller.signal.aborted) {
        this.active.controller.abort(stopError);
      }
    }
    if (this.drainPromise) {
      try {
        await this.drainPromise;
      } catch (error) {
        this.reportError(error);
      }
    }
    this.started = false;
    this.operations.clear();
    this.rejectAllWaiters(new HeavyTaskQueueStoppedError());
  }

  enqueue(
    input: {
      taskType: HeavyTaskType;
      workspaceId: string;
      idempotencyKey?: string | null;
      timeoutMs?: number;
      maxAttempts?: number;
      idempotent?: boolean;
    },
    execute?: HeavyTaskExecutor['execute'],
  ): { task: HeavyTask; created: boolean } {
    const executor = this.executors[input.taskType];
    const idempotent = input.idempotent ?? executor?.idempotent ?? false;
    const result = this.store.enqueueHeavyTask({
      taskType: input.taskType,
      workspaceId: input.workspaceId,
      idempotencyKey: input.idempotencyKey ?? null,
      timeoutMs: input.timeoutMs ?? defaultTimeoutFor(input.taskType),
      maxAttempts: input.maxAttempts ?? DEFAULT_HEAVY_TASK_MAX_ATTEMPTS,
      idempotent,
    });
    if (result.created && execute) {
      this.operations.set(result.task.taskId, { execute });
    }
    if (this.started && !this.stopping) {
      this.kick();
    }
    return result;
  }

  waitForTask(taskId: string): Promise<HeavyTask> {
    const current = this.store.getHeavyTask(taskId);
    if (!current) {
      return Promise.reject(new Error(`Heavy task not found: ${taskId}`));
    }
    if (isTerminalHeavyTaskState(current.state)) {
      return Promise.resolve(current);
    }
    return new Promise<HeavyTask>((resolve, reject) => {
      let settled = false;
      let timer: NodeJS.Timeout | null = null;
      const settleResolve = (task: HeavyTask): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearInterval(timer);
          timer = null;
        }
        resolve(task);
      };
      const settleReject = (error: Error): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearInterval(timer);
          timer = null;
        }
        reject(error);
      };
      let set = this.waiters.get(taskId);
      if (!set) {
        set = new Set<Waiter>();
        this.waiters.set(taskId, set);
      }
      const waiter: Waiter = { resolve: settleResolve, reject: settleReject };
      set.add(waiter);
      timer = setInterval(() => {
        try {
          const latest = this.store.getHeavyTask(taskId);
          if (!latest) {
            const activeWaiters = this.waiters.get(taskId);
            activeWaiters?.delete(waiter);
            if (activeWaiters?.size === 0) this.waiters.delete(taskId);
            settleReject(new Error(`Heavy task not found: ${taskId}`));
            return;
          }
          if (isTerminalHeavyTaskState(latest.state)) {
            const activeWaiters = this.waiters.get(taskId);
            activeWaiters?.delete(waiter);
            if (activeWaiters?.size === 0) this.waiters.delete(taskId);
            settleResolve(latest);
          }
        } catch (error) {
          const activeWaiters = this.waiters.get(taskId);
          activeWaiters?.delete(waiter);
          if (activeWaiters?.size === 0) this.waiters.delete(taskId);
          settleReject(normalizeError(error));
        }
      }, this.pollIntervalMs);
      timer.unref?.();
    });
  }

  cancel(taskId: string): HeavyTask {
    const task = this.store.requestHeavyTaskCancellation(taskId, this.now());
    if (isTerminalHeavyTaskState(task.state)) {
      this.operations.delete(taskId);
      this.notifyWaiters(task);
    } else if (this.active?.taskId === taskId) {
      if (!this.active.controller.signal.aborted) {
        this.active.controller.abort(new HeavyTaskCancelledError());
      }
    }
    return task;
  }

  private kick(): void {
    if (!this.started || this.stopping || this.draining) return;
    this.draining = true;
    this.drainPromise = this.drain();
    void this.drainPromise.catch((error: unknown) => {
      this.reportError(error);
    });
  }

  private async drain(): Promise<void> {
    try {
      while (!this.stopping) {
        this.recoverExpired();
        const now = this.now();
        const leaseExpiresAt = new Date(now.getTime() + this.leaseDurationMs);
        const task = this.store.claimNextHeavyTask(this.workerId, leaseExpiresAt, now);
        if (!task) break;
        await this.executeTask(task);
      }
    } finally {
      this.draining = false;
      this.drainPromise = null;
      if (this.started && !this.stopping) {
        this.schedulePoll();
      }
    }
  }

  private schedulePoll(): void {
    if (this.pollTimer !== null || this.stopping) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      this.kick();
    }, this.pollIntervalMs);
    this.pollTimer.unref?.();
  }

  private recoverExpired(): void {
    const recovered = this.store.recoverExpiredHeavyTasks(this.now());
    for (const task of recovered) {
      this.operations.delete(task.taskId);
      this.notifyWaiters(task);
    }
  }

  private async executeTask(task: HeavyTask): Promise<void> {
    const operation = this.operations.get(task.taskId) ?? this.executors[task.taskType];
    if (!operation) {
      try {
        const failed = this.store.finishHeavyTask(
          task.taskId,
          this.workerId,
          'failed',
          `No executor available for ${task.taskType} task ${task.taskId}; task input is not recoverable after restart.`,
          this.now(),
        );
        this.notifyWaiters(failed);
      } catch (error) {
        this.reportError(error);
      }
      return;
    }

    const controller = new AbortController();
    const active: ActiveExecution = { taskId: task.taskId, controller };
    this.active = active;
    let finalTask: HeavyTask | null = null;
    let retrying = false;

    const heartbeat = setInterval(
      () => {
        try {
          const now = this.now();
          const renewal = this.store.renewHeavyTaskLease(
            task.taskId,
            this.workerId,
            new Date(now.getTime() + this.leaseDurationMs),
          );
          if (!renewal.renewed) {
            if (!controller.signal.aborted) {
              controller.abort(new HeavyTaskLeaseLostError());
            }
            return;
          }
          if (renewal.cancelRequested && !controller.signal.aborted) {
            controller.abort(new HeavyTaskCancelledError());
          }
        } catch (error) {
          this.reportError(error);
          if (!controller.signal.aborted) {
            controller.abort(new HeavyTaskLeaseLostError('Heavy task lease renewal failed.'));
          }
        }
      },
      Math.max(5, Math.floor(this.leaseDurationMs / 3)),
    );
    const timeoutTimer = setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort(
          new HeavyTaskTimeoutError(`Heavy task timed out after ${task.timeoutMs} ms.`),
        );
      }
    }, task.timeoutMs);

    try {
      const abortPromise = new Promise<never>((_resolve, reject) => {
        const abort = () => {
          const reason = controller.signal.reason;
          reject(reason instanceof Error ? reason : new HeavyTaskCancelledError());
        };
        if (controller.signal.aborted) {
          abort();
          return;
        }
        controller.signal.addEventListener('abort', abort, { once: true });
      });
      const operationPromise = Promise.resolve().then(() =>
        operation.execute({ task, signal: controller.signal }),
      );
      operationPromise.catch(() => {
        // The race below observes failures while the task is active.
      });
      const outcome = await Promise.race([operationPromise, abortPromise]);
      if (controller.signal.aborted) {
        throw controller.signal.reason instanceof Error
          ? controller.signal.reason
          : new HeavyTaskCancelledError();
      }
      const summary = typeof outcome === 'string' ? outcome : null;
      finalTask = this.store.finishHeavyTask(
        task.taskId,
        this.workerId,
        'succeeded',
        summary,
        this.now(),
      );
    } catch (error) {
      const outcome = this.handleTaskFailure(task, error, controller);
      finalTask = outcome.finalTask;
      retrying = outcome.retrying;
    } finally {
      clearInterval(heartbeat);
      clearTimeout(timeoutTimer);
      if (this.active === active) {
        this.active = null;
      }
      if (!retrying) {
        this.operations.delete(task.taskId);
      }
      if (finalTask) {
        this.notifyWaiters(finalTask);
      }
    }
  }

  private handleTaskFailure(
    task: HeavyTask,
    error: unknown,
    controller: AbortController,
  ): { finalTask: HeavyTask | null; retrying: boolean } {
    const reason = controller.signal.aborted ? controller.signal.reason : error;
    if (reason instanceof HeavyTaskLeaseLostError) {
      this.reportError(reason);
      const current = this.store.getHeavyTask(task.taskId);
      return {
        finalTask: current && isTerminalHeavyTaskState(current.state) ? current : null,
        retrying: false,
      };
    }
    if (reason instanceof HeavyTaskCancelledError) {
      return {
        finalTask: this.store.finishHeavyTask(
          task.taskId,
          this.workerId,
          'cancelled',
          reason.message,
          this.now(),
        ),
        retrying: false,
      };
    }
    if (reason instanceof HeavyTaskTimeoutError) {
      return {
        finalTask: this.store.finishHeavyTask(
          task.taskId,
          this.workerId,
          'failed',
          reason.message,
          this.now(),
        ),
        retrying: false,
      };
    }
    if (reason instanceof HeavyTaskQueueStoppedError) {
      return {
        finalTask: this.store.finishHeavyTask(
          task.taskId,
          this.workerId,
          'failed',
          reason.message,
          this.now(),
        ),
        retrying: false,
      };
    }

    const message = normalizeError(reason).message;
    if (task.idempotent && task.attempt < task.maxAttempts) {
      try {
        const retried = this.store.retryHeavyTask(
          task.taskId,
          this.workerId,
          `Attempt ${task.attempt} failed: ${message}; retrying.`,
        );
        if (retried.state === 'cancelled') {
          return { finalTask: retried, retrying: false };
        }
        return { finalTask: null, retrying: true };
      } catch (retryError) {
        this.reportError(retryError);
      }
    }
    try {
      return {
        finalTask: this.store.finishHeavyTask(
          task.taskId,
          this.workerId,
          'failed',
          message,
          this.now(),
        ),
        retrying: false,
      };
    } catch (finishError) {
      this.reportError(finishError);
      const current = this.store.getHeavyTask(task.taskId);
      return {
        finalTask: current && isTerminalHeavyTaskState(current.state) ? current : null,
        retrying: false,
      };
    }
  }

  private notifyWaiters(task: HeavyTask): void {
    const waiters = this.waiters.get(task.taskId);
    if (!waiters) return;
    this.waiters.delete(task.taskId);
    for (const waiter of waiters) {
      waiter.resolve(task);
    }
  }

  private rejectAllWaiters(error: Error): void {
    for (const waiters of this.waiters.values()) {
      for (const waiter of waiters) {
        waiter.reject(error);
      }
    }
    this.waiters.clear();
  }

  private reportError(error: unknown): void {
    const normalized = normalizeError(error);
    try {
      this.onError(normalized);
    } catch {
      process.emitWarning(normalized.message, { code: 'BAHAY_HEAVY_TASK_WORKER' });
    }
  }
}
