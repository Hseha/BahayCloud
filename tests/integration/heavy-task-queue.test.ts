import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../administration/app.js';
import { createLocalUser, issueSession } from '../../administration/auth.js';
import { ContractValidator } from '../../contracts/validator.js';
import { PlatformStore } from '../../database/store.js';
import {
  HeavyTaskQueue,
  type HeavyTaskExecutorContext,
  type HeavyTaskQueueOptions,
} from '../../deployment/heavy-task-queue.js';
import type { PreflightResult } from '../../deployment/models.js';
import { cleanFixtureFiles } from '../fixtures/prohibited-patterns.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('durable heavy-task queue', () => {
  const stores: PlatformStore[] = [];
  const queues: HeavyTaskQueue[] = [];
  const tempDirs: string[] = [];
  const apps: FastifyInstance[] = [];

  function openStore(path = ':memory:'): PlatformStore {
    const store = new PlatformStore(path);
    stores.push(store);
    return store;
  }

  function closeStore(store: PlatformStore): void {
    const index = stores.indexOf(store);
    if (index >= 0) stores.splice(index, 1);
    store.close();
  }

  function openQueue(options: HeavyTaskQueueOptions): HeavyTaskQueue {
    const queue = new HeavyTaskQueue(options);
    queues.push(queue);
    return queue;
  }

  async function closeQueue(queue: HeavyTaskQueue): Promise<void> {
    const index = queues.indexOf(queue);
    if (index >= 0) queues.splice(index, 1);
    await queue.stop();
  }

  function createTempDbPath(): string {
    const dir = mkdtempSync(join(tmpdir(), 'bahay-queue-test-'));
    tempDirs.push(dir);
    return join(dir, 'platform.sqlite');
  }

  afterEach(async () => {
    for (const app of apps.splice(0)) {
      await app.close();
    }
    for (const queue of queues.splice(0)) {
      try {
        await queue.stop();
      } catch {
        // Cleanup should not mask a test failure.
      }
    }
    for (const store of stores.splice(0)) {
      store.close();
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('executes concurrently submitted tasks one at a time', async () => {
    const store = openStore();
    const queue = openQueue({ store, pollIntervalMs: 5, leaseDurationMs: 1000 });
    const firstStarted = deferred();
    const releaseFirst = deferred();
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;

    const execute = (label: string) => async (): Promise<string> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push(`start:${label}`);
      try {
        if (label === 'first') {
          firstStarted.resolve();
          await releaseFirst.promise;
        }
        return label;
      } finally {
        active -= 1;
        events.push(`end:${label}`);
      }
    };

    queue.start();
    const first = queue.enqueue(
      { taskType: 'preflight', workspaceId: 'ws_serial' },
      execute('first'),
    ).task;
    await firstStarted.promise;

    const second = queue.enqueue(
      { taskType: 'preflight', workspaceId: 'ws_serial' },
      execute('second'),
    ).task;
    const third = queue.enqueue(
      { taskType: 'preflight', workspaceId: 'ws_serial' },
      execute('third'),
    ).task;

    expect(store.getHeavyTask(second.taskId)?.state).toBe('queued');
    expect(store.getHeavyTask(third.taskId)?.state).toBe('queued');
    expect(maxActive).toBe(1);

    const waits = Promise.all([first, second, third].map((task) => queue.waitForTask(task.taskId)));
    releaseFirst.resolve();
    const results = await waits;
    expect(results.every((task) => task.state === 'succeeded')).toBe(true);
    expect(maxActive).toBe(1);
    expect(events).toEqual([
      'start:first',
      'end:first',
      'start:second',
      'end:second',
      'start:third',
      'end:third',
    ]);
    await closeQueue(queue);
  });

  it('runs preflight and build task types on the same capacity-one worker', async () => {
    const store = openStore();
    const queue = openQueue({ store, pollIntervalMs: 5, leaseDurationMs: 1000 });
    const buildStarted = deferred();
    const releaseBuild = deferred();
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;

    queue.start();
    const build = queue.enqueue({ taskType: 'build', workspaceId: 'ws_shared' }, async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push('start:build');
      try {
        buildStarted.resolve();
        await releaseBuild.promise;
        return 'build-finished';
      } finally {
        active -= 1;
        events.push('end:build');
      }
    }).task;
    await buildStarted.promise;

    const preflight = queue.enqueue(
      { taskType: 'preflight', workspaceId: 'ws_shared' },
      async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        events.push('start:preflight');
        try {
          return 'preflight-finished';
        } finally {
          active -= 1;
          events.push('end:preflight');
        }
      },
    ).task;

    expect(store.getHeavyTask(preflight.taskId)?.state).toBe('queued');
    const waits = Promise.all([
      queue.waitForTask(build.taskId),
      queue.waitForTask(preflight.taskId),
    ]);
    releaseBuild.resolve();
    const [buildDone, preflightDone] = await waits;

    expect(buildDone.state).toBe('succeeded');
    expect(preflightDone.state).toBe('succeeded');
    expect(maxActive).toBe(1);
    expect(events).toEqual(['start:build', 'end:build', 'start:preflight', 'end:preflight']);
    await closeQueue(queue);
  });

  it('persists queued tasks across store and worker restart and executes them with a registered executor', async () => {
    const dbPath = createTempDbPath();
    const storeBefore = openStore(dbPath);
    const enqueued = storeBefore.enqueueHeavyTask({
      taskType: 'preflight',
      workspaceId: 'ws_restart',
      idempotencyKey: 'restart-queued',
    });
    closeStore(storeBefore);

    const storeAfter = openStore(dbPath);
    const queueAfter = openQueue({
      store: storeAfter,
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: {
        preflight: {
          execute: () => 'resumed-queued',
        },
      },
    });
    queueAfter.start();
    const completed = await queueAfter.waitForTask(enqueued.task.taskId);

    expect(completed.state).toBe('succeeded');
    expect(completed.outcomeSummary).toBe('resumed-queued');
    expect(completed.attempt).toBe(1);
    await closeQueue(queueAfter);
  });

  it('fails a queued task explicitly when no executor is registered after restart', async () => {
    const dbPath = createTempDbPath();
    const storeBefore = openStore(dbPath);
    const enqueued = storeBefore.enqueueHeavyTask({
      taskType: 'preflight',
      workspaceId: 'ws_no_executor',
      idempotencyKey: 'no-executor-after-restart',
    });
    closeStore(storeBefore);

    const storeAfter = openStore(dbPath);
    const queueAfter = openQueue({ store: storeAfter, pollIntervalMs: 5, leaseDurationMs: 1000 });
    queueAfter.start();
    const completed = await queueAfter.waitForTask(enqueued.task.taskId);

    expect(completed.state).toBe('failed');
    expect(completed.outcomeSummary).toMatch(/no executor available/i);
    expect(completed.attempt).toBe(1);
    await closeQueue(queueAfter);
  });

  it('recovers an expired running task as failed without blocking the next queued task', async () => {
    const dbPath = createTempDbPath();
    const storeBefore = openStore(dbPath);
    const running = storeBefore.enqueueHeavyTask({
      taskType: 'preflight',
      workspaceId: 'ws_recover',
      idempotencyKey: 'recover-running',
    }).task;
    const next = storeBefore.enqueueHeavyTask({
      taskType: 'preflight',
      workspaceId: 'ws_recover',
      idempotencyKey: 'recover-next',
    }).task;
    const now = new Date();
    const claimed = storeBefore.claimNextHeavyTask(
      'crashed_worker',
      new Date(now.getTime() - 1000),
      now,
    );
    expect(claimed).not.toBeNull();
    const crashedTask = claimed!;
    const remainingTask = crashedTask.taskId === running.taskId ? next : running;
    closeStore(storeBefore);

    const storeAfter = openStore(dbPath);
    const queueAfter = openQueue({
      store: storeAfter,
      workerId: 'recovery_worker',
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: {
        preflight: {
          execute: () => 'next-ok',
        },
      },
    });
    queueAfter.start();
    const [recovered, completedNext] = await Promise.all([
      queueAfter.waitForTask(crashedTask.taskId),
      queueAfter.waitForTask(remainingTask.taskId),
    ]);

    expect(recovered.state).toBe('failed');
    expect(recovered.outcomeSummary).toMatch(/interrupted|lease/i);
    expect(recovered.workerId).toBeNull();
    expect(recovered.leaseExpiresAt).toBeNull();
    expect(recovered.completedAt).not.toBeNull();
    expect(recovered.attempt).toBe(1);
    expect(completedNext.state).toBe('succeeded');
    expect(completedNext.outcomeSummary).toBe('next-ok');
    expect(completedNext.attempt).toBe(1);
    await closeQueue(queueAfter);
  });

  it('releases capacity after a thrown worker error', async () => {
    const store = openStore();
    const queue = openQueue({ store, pollIntervalMs: 5, leaseDurationMs: 1000 });
    queue.start();
    const failing = queue.enqueue({ taskType: 'preflight', workspaceId: 'ws_failure' }, () => {
      throw new Error('preflight operation exploded');
    }).task;
    const next = queue.enqueue(
      { taskType: 'preflight', workspaceId: 'ws_failure' },
      () => 'next-after-failure',
    ).task;

    const [failed, succeeded] = await Promise.all([
      queue.waitForTask(failing.taskId),
      queue.waitForTask(next.taskId),
    ]);
    expect(failed.state).toBe('failed');
    expect(failed.outcomeSummary).toContain('preflight operation exploded');
    expect(failed.workerId).toBeNull();
    expect(succeeded.state).toBe('succeeded');
    expect(succeeded.outcomeSummary).toBe('next-after-failure');
    await closeQueue(queue);
  });

  it('cancels queued and running tasks and releases capacity', async () => {
    const store = openStore();
    const queue = openQueue({ store, pollIntervalMs: 5, leaseDurationMs: 1000 });
    const firstStarted = deferred();
    let thirdExecuted = false;

    queue.start();
    const running = queue.enqueue(
      { taskType: 'build', workspaceId: 'ws_cancel' },
      ({ signal }: HeavyTaskExecutorContext) =>
        new Promise<string>((_resolve, reject) => {
          firstStarted.resolve();
          if (signal.aborted) {
            reject(signal.reason);
            return;
          }
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
    ).task;
    await firstStarted.promise;

    const next = queue.enqueue(
      { taskType: 'build', workspaceId: 'ws_cancel' },
      () => 'after-cancel',
    ).task;
    const queued = queue.enqueue({ taskType: 'build', workspaceId: 'ws_cancel' }, () => {
      thirdExecuted = true;
      return 'should-not-run';
    }).task;

    queue.cancel(queued.taskId);
    expect(store.getHeavyTask(queued.taskId)?.state).toBe('cancelled');
    queue.cancel(running.taskId);

    const [runningDone, nextDone, queuedDone] = await Promise.all([
      queue.waitForTask(running.taskId),
      queue.waitForTask(next.taskId),
      queue.waitForTask(queued.taskId),
    ]);
    expect(runningDone.state).toBe('cancelled');
    expect(runningDone.outcomeSummary).toMatch(/cancelled/i);
    expect(nextDone.state).toBe('succeeded');
    expect(nextDone.outcomeSummary).toBe('after-cancel');
    expect(queuedDone.state).toBe('cancelled');
    expect(thirdExecuted).toBe(false);
    await closeQueue(queue);
  });

  it('holds capacity after timeout until a non-cooperative operation settles', async () => {
    const store = openStore();
    const errors: Error[] = [];
    const queue = openQueue({
      store,
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      onError: (error) => errors.push(error),
    });
    const timeoutAborted = deferred();
    const release = deferred();
    let active = 0;
    let maxActive = 0;
    let nextStarted = false;
    queue.start();
    const hanging = queue.enqueue(
      { taskType: 'preflight', workspaceId: 'ws_timeout', timeoutMs: 25 },
      ({ signal }) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        const markAborted = () => timeoutAborted.resolve();
        if (signal.aborted) markAborted();
        signal.addEventListener('abort', markAborted, { once: true });
        return release.promise
          .then(() => 'late-success')
          .finally(() => {
            active -= 1;
          });
      },
    ).task;
    const next = queue.enqueue({ taskType: 'preflight', workspaceId: 'ws_timeout' }, async () => {
      nextStarted = true;
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        return 'after-timeout';
      } finally {
        active -= 1;
      }
    }).task;

    await timeoutAborted.promise;
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(store.getHeavyTask(hanging.taskId)?.state).toBe('running');
    expect(store.getHeavyTask(next.taskId)?.state).toBe('queued');
    expect(nextStarted).toBe(false);
    expect(maxActive).toBe(1);
    expect(errors.some((error) => /holding the capacity-one worker/i.test(error.message))).toBe(
      true,
    );

    const waits = Promise.all([queue.waitForTask(hanging.taskId), queue.waitForTask(next.taskId)]);
    release.resolve();
    const [timedOut, succeeded] = await waits;
    expect(timedOut.state).toBe('failed');
    expect(timedOut.outcomeSummary).toMatch(/timed out/i);
    expect(timedOut.outcomeSummary).not.toContain('late-success');
    expect(timedOut.workerId).toBeNull();
    expect(succeeded.state).toBe('succeeded');
    expect(succeeded.outcomeSummary).toBe('after-timeout');
    expect(nextStarted).toBe(true);
    expect(maxActive).toBe(1);
    await closeQueue(queue);
  });

  it('holds capacity after cancellation until a non-cooperative operation settles', async () => {
    const store = openStore();
    const queue = openQueue({ store, pollIntervalMs: 5, leaseDurationMs: 1000 });
    const started = deferred();
    const release = deferred();
    let signalAborted = false;
    let active = 0;
    let maxActive = 0;
    let nextStarted = false;

    queue.start();
    const running = queue.enqueue(
      { taskType: 'build', workspaceId: 'ws_cancel_noncoop' },
      ({ signal }) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        started.resolve();
        if (signal.aborted) {
          signalAborted = true;
        } else {
          signal.addEventListener(
            'abort',
            () => {
              signalAborted = true;
            },
            { once: true },
          );
        }
        return release.promise
          .then(() => 'late-success')
          .finally(() => {
            active -= 1;
          });
      },
    ).task;
    await started.promise;

    const next = queue.enqueue(
      { taskType: 'build', workspaceId: 'ws_cancel_noncoop' },
      async () => {
        nextStarted = true;
        active += 1;
        maxActive = Math.max(maxActive, active);
        try {
          return 'after-cancel';
        } finally {
          active -= 1;
        }
      },
    ).task;

    const cancelling = queue.cancel(running.taskId);
    expect(cancelling.state).toBe('running');
    expect(cancelling.cancelRequestedAt).not.toBeNull();
    await waitFor(() => signalAborted);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(store.getHeavyTask(running.taskId)?.state).toBe('running');
    expect(store.getHeavyTask(next.taskId)?.state).toBe('queued');
    expect(nextStarted).toBe(false);
    expect(maxActive).toBe(1);

    const waits = Promise.all([queue.waitForTask(running.taskId), queue.waitForTask(next.taskId)]);
    release.resolve();
    const [cancelled, succeeded] = await waits;
    expect(cancelled.state).toBe('cancelled');
    expect(cancelled.outcomeSummary).toMatch(/cancelled/i);
    expect(cancelled.outcomeSummary).not.toContain('late-success');
    expect(cancelled.workerId).toBeNull();
    expect(succeeded.state).toBe('succeeded');
    expect(succeeded.outcomeSummary).toBe('after-cancel');
    expect(nextStarted).toBe(true);
    expect(maxActive).toBe(1);
    await closeQueue(queue);
  });

  it('waits for an active executor to settle during shutdown before queued work can run', async () => {
    const store = openStore();
    const queue = openQueue({ store, pollIntervalMs: 5, leaseDurationMs: 1000 });
    const started = deferred();
    const release = deferred();
    let active = 0;
    let maxActive = 0;
    let queuedStarted = false;

    queue.start();
    const activeTask = queue.enqueue({ taskType: 'build', workspaceId: 'ws_shutdown' }, () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      started.resolve();
      return release.promise
        .then(() => 'late-success')
        .finally(() => {
          active -= 1;
        });
    }).task;
    await started.promise;
    const queued = queue.enqueue({ taskType: 'build', workspaceId: 'ws_shutdown' }, async () => {
      queuedStarted = true;
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        return 'should-not-run-on-stopped-queue';
      } finally {
        active -= 1;
      }
    }).task;

    let stopSettled = false;
    const stopPromise = queue.stop().then(() => {
      stopSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(stopSettled).toBe(false);
    expect(store.getHeavyTask(activeTask.taskId)?.state).toBe('running');
    expect(store.getHeavyTask(queued.taskId)?.state).toBe('queued');
    expect(queuedStarted).toBe(false);
    expect(maxActive).toBe(1);

    release.resolve();
    await stopPromise;
    expect(store.getHeavyTask(activeTask.taskId)?.state).toBe('failed');
    expect(store.getHeavyTask(activeTask.taskId)?.outcomeSummary).toMatch(/queue stopped/i);
    expect(store.getHeavyTask(queued.taskId)?.state).toBe('queued');
    expect(queuedStarted).toBe(false);
    expect(maxActive).toBe(1);
    await closeQueue(queue);

    const queueAfterShutdown = openQueue({
      store,
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: {
        build: {
          execute: () => {
            queuedStarted = true;
            return 'after-shutdown';
          },
        },
      },
    });
    queueAfterShutdown.start();
    const completed = await queueAfterShutdown.waitForTask(queued.taskId);
    expect(completed.state).toBe('succeeded');
    expect(completed.outcomeSummary).toBe('after-shutdown');
    expect(queuedStarted).toBe(true);
    expect(maxActive).toBe(1);
    await closeQueue(queueAfterShutdown);
  });

  it('holds capacity and fences stale results after lease loss', async () => {
    const store = openStore();
    const errors: Error[] = [];
    const queue = openQueue({
      store,
      workerId: 'stale_worker',
      pollIntervalMs: 5,
      leaseDurationMs: 30,
      onError: (error) => errors.push(error),
    });
    const started = deferred();
    const release = deferred();
    let signalAborted = false;
    let active = 0;
    let maxActive = 0;
    let nextStarted = false;

    queue.start();
    const stale = queue.enqueue(
      { taskType: 'build', workspaceId: 'ws_lease_loss' },
      ({ signal }) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        started.resolve();
        if (signal.aborted) {
          signalAborted = true;
        } else {
          signal.addEventListener(
            'abort',
            () => {
              signalAborted = true;
            },
            { once: true },
          );
        }
        return release.promise
          .then(() => 'stale-success')
          .finally(() => {
            active -= 1;
          });
      },
    ).task;
    await started.promise;

    const recovered = store.recoverExpiredHeavyTasks(new Date(Date.now() + 60 * 60 * 1000));
    expect(recovered.map((task) => task.taskId)).toContain(stale.taskId);
    await waitFor(() => signalAborted);
    expect(store.getHeavyTask(stale.taskId)?.state).toBe('failed');

    const next = queue.enqueue({ taskType: 'build', workspaceId: 'ws_lease_loss' }, async () => {
      nextStarted = true;
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        return 'after-lease-loss';
      } finally {
        active -= 1;
      }
    }).task;
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(store.getHeavyTask(next.taskId)?.state).toBe('queued');
    expect(nextStarted).toBe(false);
    expect(maxActive).toBe(1);

    const nextWait = queue.waitForTask(next.taskId);
    release.resolve();
    const nextDone = await nextWait;
    expect(nextDone.state).toBe('succeeded');
    expect(nextDone.outcomeSummary).toBe('after-lease-loss');
    expect(nextStarted).toBe(true);
    expect(errors.some((error) => /lease/i.test(error.message))).toBe(true);
    expect(store.getHeavyTask(stale.taskId)?.state).toBe('failed');
    expect(store.getHeavyTask(stale.taskId)?.outcomeSummary).toMatch(/interrupted|lease/i);
    expect(maxActive).toBe(1);
    await closeQueue(queue);
  });

  it('retries only idempotent tasks and bounds attempts', async () => {
    const store = openStore();
    const queue = openQueue({ store, pollIntervalMs: 5, leaseDurationMs: 1000 });
    queue.start();

    let retriedAttempts = 0;
    const retried = queue.enqueue(
      {
        taskType: 'build',
        workspaceId: 'ws_retry',
        idempotent: true,
        maxAttempts: 2,
      },
      () => {
        retriedAttempts += 1;
        if (retriedAttempts === 1) throw new Error('transient failure');
        return 'retry-succeeded';
      },
    ).task;
    const retriedDone = await queue.waitForTask(retried.taskId);
    expect(retriedDone.state).toBe('succeeded');
    expect(retriedDone.attempt).toBe(2);
    expect(retriedDone.outcomeSummary).toBe('retry-succeeded');
    expect(retriedAttempts).toBe(2);

    let nonIdempotentAttempts = 0;
    const nonIdempotent = queue.enqueue(
      {
        taskType: 'build',
        workspaceId: 'ws_retry',
        idempotent: false,
        maxAttempts: 3,
      },
      () => {
        nonIdempotentAttempts += 1;
        throw new Error('do not replay');
      },
    ).task;
    const nonIdempotentDone = await queue.waitForTask(nonIdempotent.taskId);
    expect(nonIdempotentDone.state).toBe('failed');
    expect(nonIdempotentDone.attempt).toBe(1);
    expect(nonIdempotentAttempts).toBe(1);

    let exhaustedAttempts = 0;
    const exhausted = queue.enqueue(
      {
        taskType: 'build',
        workspaceId: 'ws_retry',
        idempotent: true,
        maxAttempts: 2,
      },
      () => {
        exhaustedAttempts += 1;
        throw new Error('always fails');
      },
    ).task;
    const exhaustedDone = await queue.waitForTask(exhausted.taskId);
    expect(exhaustedDone.state).toBe('failed');
    expect(exhaustedDone.attempt).toBe(2);
    expect(exhaustedAttempts).toBe(2);
    await closeQueue(queue);
  });

  it('shares one persisted task across two queue instances without concurrent duplicate execution', async () => {
    const dbPath = createTempDbPath();
    const storeA = openStore(dbPath);
    const storeB = openStore(dbPath);
    const started = deferred();
    const release = deferred();
    let executions = 0;
    let active = 0;
    let maxActive = 0;
    const buildExecutor = {
      idempotent: true,
      execute: async (): Promise<string> => {
        executions += 1;
        active += 1;
        maxActive = Math.max(maxActive, active);
        started.resolve();
        try {
          await release.promise;
          return 'shared-built';
        } finally {
          active -= 1;
        }
      },
    };
    const queueA = openQueue({
      store: storeA,
      workerId: 'shared_worker_a',
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: { build: buildExecutor },
    });
    const queueB = openQueue({
      store: storeB,
      workerId: 'shared_worker_b',
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: { build: buildExecutor },
    });

    const first = queueA.enqueue({
      taskType: 'build',
      workspaceId: 'ws_shared_db',
      idempotencyKey: 'idem-shared-build',
      timeoutMs: 1000,
    });
    const duplicate = queueB.enqueue({
      taskType: 'build',
      workspaceId: 'ws_shared_db',
      idempotencyKey: 'idem-shared-build',
      timeoutMs: 1000,
    });
    expect(first.created).toBe(true);
    expect(duplicate.created).toBe(false);
    expect(duplicate.task.taskId).toBe(first.task.taskId);

    queueA.start();
    queueB.start();
    await started.promise;
    await waitFor(() => storeA.listHeavyTasks('ws_shared_db').length === 1);
    expect(executions).toBe(1);
    expect(maxActive).toBe(1);

    const waits = Promise.all([
      queueA.waitForTask(first.task.taskId),
      queueB.waitForTask(first.task.taskId),
    ]);
    release.resolve();
    const [doneA, doneB] = await waits;
    expect(doneA.state).toBe('succeeded');
    expect(doneA.outcomeSummary).toBe('shared-built');
    expect(doneB.state).toBe('succeeded');
    expect(doneA.attempt).toBe(1);
    expect(executions).toBe(1);
    expect(maxActive).toBe(1);
    expect(() =>
      queueA.enqueue({
        taskType: 'preflight',
        workspaceId: 'ws_shared_db',
        idempotencyKey: 'idem-shared-build',
      }),
    ).toThrow(/idempotency key conflict/i);

    await closeQueue(queueA);
    await closeQueue(queueB);
  });

  it('serializes distinct tasks claimed through two queue instances sharing SQLite', async () => {
    const dbPath = createTempDbPath();
    const storeA = openStore(dbPath);
    const storeB = openStore(dbPath);
    const firstStarted = deferred();
    const releaseFirst = deferred();
    let active = 0;
    let maxActive = 0;
    let executions = 0;
    const buildExecutor = {
      execute: async (): Promise<string> => {
        executions += 1;
        const executionNumber = executions;
        active += 1;
        maxActive = Math.max(maxActive, active);
        try {
          if (executionNumber === 1) {
            firstStarted.resolve();
            await releaseFirst.promise;
          }
          return `execution-${executionNumber}`;
        } finally {
          active -= 1;
        }
      },
    };
    const queueA = openQueue({
      store: storeA,
      workerId: 'serial_worker_a',
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: { build: buildExecutor },
    });
    const queueB = openQueue({
      store: storeB,
      workerId: 'serial_worker_b',
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: { build: buildExecutor },
    });

    queueA.start();
    queueB.start();
    const first = queueA.enqueue({
      taskType: 'build',
      workspaceId: 'ws_two_workers',
      idempotencyKey: 'two-worker-first',
    }).task;
    await firstStarted.promise;
    const second = queueB.enqueue({
      taskType: 'build',
      workspaceId: 'ws_two_workers',
      idempotencyKey: 'two-worker-second',
    }).task;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(executions).toBe(1);
    expect(storeA.getHeavyTask(second.taskId)?.state).toBe('queued');

    const waits = Promise.all([
      queueA.waitForTask(first.taskId),
      queueB.waitForTask(second.taskId),
    ]);
    releaseFirst.resolve();
    const [firstDone, secondDone] = await waits;
    expect(firstDone.state).toBe('succeeded');
    expect(firstDone.outcomeSummary).toBe('execution-1');
    expect(secondDone.state).toBe('succeeded');
    expect(secondDone.outcomeSummary).toBe('execution-2');
    expect(executions).toBe(2);
    expect(maxActive).toBe(1);

    await closeQueue(queueA);
    await closeQueue(queueB);
  });

  it('runs API preflight through the queue and prevents rejected or interrupted work from creating builds', async () => {
    const store = openStore();
    const app = buildServer({ store, contracts: new ContractValidator(), serveUi: false });
    apps.push(app);
    const { user } = createLocalUser(store, {
      email: 'queue-student@example.com',
      password: 'test-password-123',
      role: 'student',
      tenantName: 'queue tenant',
    });
    const { token } = issueSession(store, user.userId);
    const headers = { authorization: `Bearer ${token}` };

    const clean = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers,
      payload: { repositoryRef: 'student/demo-app', files: cleanFixtureFiles },
    });
    expect(clean.statusCode).toBe(200);
    const cleanBody = clean.json() as {
      ok: true;
      data: { submissionId: string; outcome: string; workspaceId: string };
    };
    expect(cleanBody.data.outcome).toBe('passed');
    const preflightTasksBefore = store
      .listHeavyTasks(cleanBody.data.workspaceId)
      .filter((task) => task.taskType === 'preflight');
    expect(preflightTasksBefore).toHaveLength(1);
    expect(preflightTasksBefore[0]?.state).toBe('succeeded');
    expect(preflightTasksBefore[0]?.attempt).toBe(1);
    expect(
      store.listHeavyTasks(cleanBody.data.workspaceId).filter((t) => t.taskType === 'build'),
    ).toHaveLength(0);

    const rejected = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers,
      payload: {
        repositoryRef: 'student/demo-app',
        files: [{ path: '.env', content: 'DB_PASSWORD="secret-value"\n' }],
      },
    });
    expect(rejected.statusCode).toBe(200);
    const rejectedBody = rejected.json() as {
      ok: true;
      data: { submissionId: string; outcome: string; workspaceId: string };
    };
    expect(rejectedBody.data.outcome).toBe('rejected');
    const rejectedTasks = store
      .listHeavyTasks(rejectedBody.data.workspaceId)
      .filter((task) => task.taskType === 'preflight');
    expect(rejectedTasks).toHaveLength(1);
    expect(rejectedTasks[0]?.state).toBe('succeeded');
    expect(rejectedTasks[0]?.outcomeSummary).toContain('rejected');
    const blockedRejected = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers,
      payload: { submissionId: rejectedBody.data.submissionId },
    });
    expect(blockedRejected.statusCode).toBe(409);
    expect(store.listDeployments()).toEqual([]);
    expect(store.listHeavyTasks().filter((task) => task.taskType === 'build')).toHaveLength(0);

    const interrupted = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers,
      payload: {
        repositoryRef: 'student/demo-app',
        files: [{ path: '../escape.txt', content: 'invalid tracked path' }],
      },
    });
    expect(interrupted.statusCode).toBe(503);
    expect((interrupted.json() as { error: { code: string } }).error.code).toBe(
      'PREFLIGHT_INTERRUPTED',
    );
    const failedPreflight = store
      .listHeavyTasks()
      .find((task) => task.taskType === 'preflight' && task.state === 'failed');
    expect(failedPreflight?.state).toBe('failed');
    expect(failedPreflight?.attempt).toBe(1);
    expect(failedPreflight?.outcomeSummary).toBeTruthy();

    const interruptedResult: PreflightResult = {
      submissionId: 'submission_interrupted_gate',
      outcome: 'interrupted',
      findings: [],
    };
    store.recordPreflightAudit({
      submissionId: interruptedResult.submissionId,
      workspaceId: cleanBody.data.workspaceId,
      repositoryRef: 'student/demo-app',
      commitSha: null,
      result: interruptedResult,
    });
    const blockedInterrupted = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers,
      payload: { submissionId: interruptedResult.submissionId },
    });
    expect(blockedInterrupted.statusCode).toBe(409);
    expect(store.listDeployments()).toEqual([]);
    expect(store.listHeavyTasks().filter((task) => task.taskType === 'build')).toHaveLength(0);
  });

  it('does not allow a second queue to claim a task while the first queue’s executor is still pending after lease loss', async () => {
    const dbPath = createTempDbPath();
    const storeA = openStore(dbPath);
    const storeB = openStore(dbPath);
    const releaseA = deferred();
    let active = 0;
    let maxActive = 0;
    const buildExecutor = {
      idempotent: true,
      execute: async (): Promise<string> => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        // keep running until explicitly resolved
        return releaseA.promise
          .then(() => 'a-succeeded')
          .finally(() => {
            active -= 1;
          });
      },
    };
    const queueA = openQueue({
      store: storeA,
      workerId: 'workerA',
      pollIntervalMs: 5,
      leaseDurationMs: 100,
      executors: { build: buildExecutor },
    });
    const queueB = openQueue({
      store: storeB,
      workerId: 'workerB',
      pollIntervalMs: 5,
      leaseDurationMs: 100,
      executors: { build: buildExecutor },
    });

    queueA.start();
    queueB.start();

    // Enqueue task A
    const taskA = queueA.enqueue({
      taskType: 'build',
      workspaceId: 'ws_cross',
      idempotencyKey: 'cross-a',
    }).task;

    // Wait until A is claimed
    await waitFor(() => storeA.getHeavyTask(taskA.taskId)?.state === 'running');

    // Enqueue task B; it should stay queued because A’s capacity lock is held
    const taskB = queueB.enqueue({
      taskType: 'build',
      workspaceId: 'ws_cross',
      idempotencyKey: 'cross-b',
    }).task;
    expect(storeB.getHeavyTask(taskB.taskId)?.state).toBe('queued');

    // Wait past the lease expiry while A’s executor is still pending
    await new Promise((r) => setTimeout(r, 200));

    // B’s task must still be queued – the capacity lock blocks it
    expect(storeB.getHeavyTask(taskB.taskId)?.state).toBe('queued');

    // Resolve A’s executor
    releaseA.resolve();
    await waitFor(() => storeA.getHeavyTask(taskA.taskId)?.state === 'succeeded');

    // After A settles, B should be able to claim and run
    const waitB = queueB.waitForTask(taskB.taskId);
    await new Promise((r) => setTimeout(r, 150));
    const doneB = await waitB;
    expect(doneB.state).toBe('succeeded');
    expect(maxActive).toBe(1);
    await closeQueue(queueA);
    await closeQueue(queueB);
  });

  it('allows only one worker to hold the global capacity lock at a time', async () => {
    const dbPath = createTempDbPath();
    const storeA = openStore(dbPath);
    const storeB = openStore(dbPath);
    const future = new Date(Date.now() + 60000);

    const acquiredA = storeA.acquireCapacityLock('worker-a', future);
    const acquiredB = storeB.acquireCapacityLock('worker-b', future);

    expect(acquiredA !== acquiredB).toBe(true);

    const holder = acquiredA ? storeA : storeB;
    const holderId = acquiredA ? 'worker-a' : 'worker-b';
    const nonHolder = acquiredA ? storeB : storeA;

    // Non-holder cannot acquire while the lock is held
    expect(nonHolder.acquireCapacityLock('worker-c', future)).toBe(false);

    // Holder releases
    holder.releaseCapacityLock(holderId);

    // After release, non-holder can acquire
    expect(nonHolder.acquireCapacityLock('worker-c', future)).toBe(true);

    closeStore(storeA);
    closeStore(storeB);
  });

  it('fences stale worker completion after lease loss across queue instances', async () => {
    const dbPath = createTempDbPath();
    const storeA = openStore(dbPath);
    const storeB = openStore(dbPath);
    const releaseA = deferred();
    const buildExecutorA = {
      idempotent: true,
      execute: async (): Promise<string> => {
        return releaseA.promise.then(() => 'stale-success');
      },
    };
    const queueA = openQueue({
      store: storeA,
      workerId: 'stale-worker',
      pollIntervalMs: 5,
      leaseDurationMs: 100,
      executors: { build: buildExecutorA },
    });
    const queueB = openQueue({
      store: storeB,
      workerId: 'fencing-worker',
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
      executors: { build: { execute: async () => 'b-succeeded' } },
    });

    queueA.start();
    queueB.start();

    const taskA = queueA.enqueue({
      taskType: 'build',
      workspaceId: 'ws_fence',
      idempotencyKey: 'fence-a',
    }).task;

    await waitFor(() => storeA.getHeavyTask(taskA.taskId)?.state === 'running');

    // Wait past lease expiry, then trigger recovery as another worker's drain would
    await new Promise((r) => setTimeout(r, 200));
    storeA.recoverExpiredHeavyTasks(new Date(Date.now() + 60000));

    // Task is recovered as failed, but the stale executor still holds the capacity lock
    expect(storeA.getHeavyTask(taskA.taskId)?.state).toBe('failed');

    // B's task stays queued – lock still held by the pending stale executor
    const taskB = queueB.enqueue({
      taskType: 'build',
      workspaceId: 'ws_fence',
      idempotencyKey: 'fence-b',
    }).task;
    expect(storeB.getHeavyTask(taskB.taskId)?.state).toBe('queued');

    // Resolve the stale executor – its completion must be fenced (claim lost)
    releaseA.resolve();
    await waitFor(() => storeA.getHeavyTask(taskA.taskId)?.state === 'failed');
    expect(storeA.getHeavyTask(taskA.taskId)?.outcomeSummary).not.toContain('stale-success');

    // Once the stale executor settles and releases the lock, B can run
    const waitB = queueB.waitForTask(taskB.taskId);
    await new Promise((r) => setTimeout(r, 200));
    const doneB = await waitB;
    expect(doneB.state).toBe('succeeded');

    await closeQueue(queueA);
    await closeQueue(queueB);
  });

  it('retains capacity through cancellation until the executor settles', async () => {
    const store = openStore();
    const release = deferred();
    const started = deferred();
    let active = 0;
    let maxActive = 0;

    const queue = openQueue({
      store,
      workerId: 'cancel-retain-worker',
      pollIntervalMs: 5,
      leaseDurationMs: 1000,
    });

    queue.start();
    const task = queue.enqueue(
      {
        taskType: 'build',
        workspaceId: 'ws_cancel_retain',
      },
      () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        started.resolve();
        return release.promise
          .then(() => 'settled')
          .finally(() => {
            active -= 1;
          });
      },
    ).task;

    await started.promise;
    expect(store.getHeavyTask(task.taskId)?.state).toBe('running');

    // Cancellation is a request only – the executor is still running
    queue.cancel(task.taskId);
    await new Promise((r) => setTimeout(r, 100));
    expect(store.getHeavyTask(task.taskId)?.state).toBe('running');
    expect(active).toBe(1);
    expect(maxActive).toBe(1);

    // Only once the executor settles is capacity released
    release.resolve();
    const done = await queue.waitForTask(task.taskId);
    expect(done.state).toBe('cancelled');
    expect(active).toBe(0);

    await closeQueue(queue);
  });
});
