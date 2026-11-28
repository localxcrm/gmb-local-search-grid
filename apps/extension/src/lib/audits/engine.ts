import { roundUsd } from '@gbp/shared';
import { classifyFailure, errorCode, isBlockingCode } from '../geogrid/errors';
import {
  AUDIT_EXPORT_FORMAT,
  MAX_ACTIVE_AUDITS,
  auditSummary,
  estimateAuditCost,
  type AuditEstimate,
  type AuditExport,
  type AuditJob,
  type AuditKind,
  type AuditParams,
  type AuditSummary,
  type AuditTask,
  type AuditTarget,
} from '../messaging/audit-messages';
import { MAX_AUDIT_JOBS_PER_KIND, type AuditStore } from './db';
import { businessInfoFromDfs, postsFromDfs, profileSummary, reviewsFromDfs } from './normalize';

/**
 * DataForSEO audits in the service worker (Review Audit, Post Audit and the
 * Local Scan enrichment). Same pattern as the geogrid Economic mode: tasks
 * are queued with task_post (Standard queue), task ids are stored with the
 * job in IndexedDB, and a `chrome.alarms` tick about every minute asks
 * task_get for each one until every task is finished. The alarm is cleared
 * when nothing is waiting.
 *
 * The user confirms the estimated cost first; the real cost DataForSEO
 * reports is summed on the job. This module never sees a key: `provider()`
 * hands it a client built by the BYOK layer.
 */

export const AUDITS_ALARM = 'audits-poll';
export const AUDITS_POLL_MINUTES = 1;
/** Waiting tasks still unfinished after this long are marked failed. */
export const AUDIT_DEADLINE_MS = 12 * 60 * 60_000;
/** task_get calls per alarm tick, over every waiting job. */
export const GETS_PER_POLL = 30;

export type BusinessEndpoint = AuditKind;

/** The part of the DataForSEO client the audits use (see providers/dataforseo.ts). */
export interface AuditProvider {
  businessTaskPost(
    endpoint: BusinessEndpoint,
    tasks: Array<{
      keyword: string;
      locationCoordinate: string;
      languageCode: string;
      depth?: number;
      tag?: string;
    }>,
  ): Promise<{
    cost: number;
    tasks: Array<{ id: string | null; statusCode: number; tag?: string; created: boolean }>;
  }>;
  businessTaskGet(
    endpoint: BusinessEndpoint,
    id: string,
  ): Promise<
    | { ready: true; cost: number; result: unknown }
    | { ready: false; cost: number; statusCode: number }
  >;
}

export interface AlarmsLike {
  create(name: string, info: { delayInMinutes?: number; periodInMinutes?: number }): unknown;
  clear(name: string): unknown;
  /** Resolves to the alarm when it exists (`chrome.alarms.get`). */
  get?(name: string): unknown;
}

/**
 * A task_post was sent and its answer never recorded (the worker stopped, the
 * request timed out or the connection dropped): the tasks may be queued and
 * billed, with no id to collect them by. They are never posted a second time.
 */
export const POST_UNCONFIRMED = 'post_unconfirmed';
/** Failures of a task_post that do not tell whether DataForSEO received it. */
const POST_OUTCOME_UNKNOWN: ReadonlySet<string> = new Set(['timeout', 'network']);

/** An open task and when it was last asked for (kept only while the task is open). */
type PolledTask = AuditTask & { checkedAt?: number };

export interface AuditEngineDeps {
  store: AuditStore;
  provider: () => Promise<AuditProvider>;
  alarms: AlarmsLike;
  now: () => number;
  newId: () => string;
}

export class AuditError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'AuditError';
  }
}

/** DataForSEO keyword of a target: `cid:<digits>` when known, else the name. */
export function auditKeyword(target: AuditTarget): string {
  return target.cid ? `cid:${target.cid}` : target.name;
}

export function estimateAudit(params: AuditParams): AuditEstimate {
  return { tasks: params.targets.length, estimatedCost: estimateAuditCost(params) };
}

/** Export of a finished job: DataForSEO results and request parameters only. */
export function buildAuditExport(job: AuditJob, now: number): AuditExport {
  return {
    format: AUDIT_EXPORT_FORMAT,
    version: 1,
    exportedAt: now,
    source: 'dataforseo',
    job: {
      id: job.id,
      kind: job.params.kind,
      createdAt: job.createdAt,
      params: job.params,
      estimatedCost: job.estimatedCost,
      actualCost: job.actualCost,
      results: job.tasks.map(
        ({ taskId: _taskId, checkedAt: _checkedAt, ...rest }: PolledTask) => rest,
      ),
    },
  };
}

function applyResult(kind: AuditKind, task: AuditTask, result: unknown): AuditTask {
  switch (kind) {
    case 'reviews':
      return {
        ...task,
        status: 'done',
        profile: profileSummary(result),
        reviews: reviewsFromDfs(result),
      };
    case 'updates':
      return {
        ...task,
        status: 'done',
        profile: profileSummary(result),
        posts: postsFromDfs(result),
      };
    case 'business_info':
      return { ...task, status: 'done', info: businessInfoFromDfs(result) };
  }
}

const isOpen = (t: AuditTask) => t.status === 'pending' || t.status === 'posted';

export function createAuditEngine(deps: AuditEngineDeps) {
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = queue.catch(() => undefined).then(fn);
    queue = next;
    return next;
  }

  async function ensureAlarm(): Promise<void> {
    try {
      // Creating an alarm that exists restarts its delay: keep the one already ticking.
      if (deps.alarms.get && (await deps.alarms.get(AUDITS_ALARM))) return;
      await deps.alarms.create(AUDITS_ALARM, {
        delayInMinutes: AUDITS_POLL_MINUTES,
        periodInMinutes: AUDITS_POLL_MINUTES,
      });
    } catch {
      // No alarm API answer: the next start or worker start tries again.
    }
  }

  async function clearAlarm(): Promise<void> {
    try {
      await deps.alarms.clear(AUDITS_ALARM);
    } catch {
      // Nothing to do: a stray tick finds nothing waiting and clears it again.
    }
  }

  async function clearAlarmIfIdle() {
    if ((await deps.store.list(['waiting'])).length === 0) await clearAlarm();
  }

  const prune = () => deps.store.prune(MAX_AUDIT_JOBS_PER_KIND).catch(() => undefined);

  function finishIfComplete(job: AuditJob): AuditJob {
    if (job.status !== 'waiting' || job.tasks.some(isOpen)) return job;
    const anyDone = job.tasks.some((t) => t.status === 'done');
    return {
      ...job,
      status: anyDone ? 'done' : 'failed',
      ...(anyDone ? {} : { error: job.error ?? job.tasks.find((t) => t.error)?.error ?? 'failed' }),
    };
  }

  async function start(params: AuditParams, confirmedCost: number): Promise<AuditJob> {
    const estimate = estimateAudit(params);
    if (Math.abs(estimate.estimatedCost - confirmedCost) > 1e-9) {
      throw new AuditError('estimate_changed');
    }
    return serial(async () => {
      if ((await deps.store.list(['waiting'])).length >= MAX_ACTIVE_AUDITS) {
        throw new AuditError('too_many_jobs');
      }
      let provider: AuditProvider;
      try {
        provider = await deps.provider();
      } catch (err) {
        throw new AuditError(errorCode(err));
      }
      const now = deps.now();
      const withDepth = params.kind !== 'business_info';
      // Stored before anything is queued: if the worker stops between the
      // request and the save of its answer, the job is still on record.
      const draft: AuditJob = {
        id: deps.newId(),
        createdAt: now,
        updatedAt: now,
        status: 'waiting',
        params,
        estimatedCost: estimate.estimatedCost,
        actualCost: 0,
        tasks: params.targets.map((_, i) => ({ index: i, status: 'pending' })),
      };
      await deps.store.put(draft);
      let posted: Awaited<ReturnType<AuditProvider['businessTaskPost']>>;
      try {
        posted = await provider.businessTaskPost(
          params.kind,
          params.targets.map((t, i) => ({
            keyword: auditKeyword(t),
            locationCoordinate: params.locationCoordinate,
            languageCode: params.languageCode,
            ...(withDepth ? { depth: params.depth } : {}),
            tag: String(i),
          })),
        );
      } catch (err) {
        const code = errorCode(err);
        if (POST_OUTCOME_UNKNOWN.has(code)) {
          // No answer at all (timeout, connection lost, maybe after the request went
          // out): the tasks may be queued. The job stays as a record of it.
          await deps.store.put({
            ...draft,
            status: 'failed',
            error: POST_UNCONFIRMED,
            tasks: draft.tasks.map((t) => ({ ...t, status: 'failed', error: POST_UNCONFIRMED })),
          });
        } else {
          // Nothing was queued: no job is kept.
          await deps.store.delete(draft.id);
        }
        throw new AuditError(code);
      }
      const tasks: AuditTask[] = params.targets.map((_, i) => {
        const reply = posted.tasks.find((t) => t.tag === String(i)) ?? posted.tasks[i];
        if (reply?.created && reply.id) return { index: i, status: 'posted', taskId: reply.id };
        return { index: i, status: 'failed', error: 'task_refused' };
      });
      const job = finishIfComplete({ ...draft, actualCost: roundUsd(posted.cost), tasks });
      await deps.store.put(job);
      if (job.status === 'waiting') await ensureAlarm();
      else await prune();
      return job;
    });
  }

  /** Alarm tick: collects finished tasks of every waiting job. */
  function poll(): Promise<void> {
    return serial(async () => {
      const waiting = await deps.store.list(['waiting']);
      if (waiting.length === 0) {
        await clearAlarm();
        return;
      }
      let provider: AuditProvider | null = null;
      let blocking: string | undefined;
      try {
        provider = await deps.provider();
      } catch (err) {
        blocking = errorCode(err);
      }
      const now = deps.now();
      const work = waiting.map((job) => ({
        job,
        tasks: [...job.tasks] as PolledTask[],
        cost: job.actualCost,
        error: job.error,
        changed: false,
        /** No more task_get for this job in this tick. */
        closed: false,
      }));
      for (const w of work) {
        const expired = now - w.job.createdAt > AUDIT_DEADLINE_MS;
        w.tasks.forEach((task, i) => {
          // `start` runs under the same lock as this tick, so a task still
          // pending here was left by a start that never recorded its answer.
          if (!(expired ? isOpen(task) : task.status === 'pending')) return;
          const { checkedAt: _checkedAt, ...bare } = task;
          w.tasks[i] = { ...bare, status: 'failed', error: expired ? 'timeout' : POST_UNCONFIRMED };
          w.changed = true;
        });
        if (expired) w.closed = true;
        else if (!provider) {
          if (blocking && w.error !== blocking) {
            w.error = blocking;
            w.changed = true;
          }
          w.closed = true;
        } else if (w.error !== undefined) {
          // The provider is back: the blocking error no longer holds.
          w.error = undefined;
          w.changed = true;
        }
      }
      if (provider) {
        // The budget goes to the tasks asked for longest ago, over every job,
        // so a job with many slow tasks cannot keep the others from being read.
        const due = work
          .filter((w) => !w.closed)
          .flatMap((w) => w.tasks.map((task, i) => ({ w, i, task })))
          .filter(({ task }) => task.status === 'posted' && task.taskId)
          .sort((a, b) => (a.task.checkedAt ?? 0) - (b.task.checkedAt ?? 0))
          .slice(0, GETS_PER_POLL);
        for (const { w, i, task } of due) {
          if (w.closed) continue;
          const { kind } = w.job.params;
          const { checkedAt: _checkedAt, ...bare } = task;
          w.changed = true;
          try {
            const reply = await provider.businessTaskGet(kind, task.taskId as string);
            w.cost += reply.cost;
            w.tasks[i] = reply.ready
              ? applyResult(kind, bare, reply.result)
              : { ...bare, checkedAt: now };
          } catch (err) {
            const code = errorCode(err);
            const failure = classifyFailure(err);
            if (failure === 'fatal' || isBlockingCode(code)) {
              w.error = code;
              w.closed = true;
            } else if (failure === 'point') {
              w.tasks[i] = { ...bare, status: 'failed', error: code };
            } else {
              // 'retry': try again on a later tick.
              w.tasks[i] = { ...bare, checkedAt: now };
            }
          }
        }
      }
      let ended = false;
      for (const w of work) {
        if (!w.changed) continue;
        const { error: _previous, ...rest } = w.job;
        const job = finishIfComplete({
          ...rest,
          tasks: w.tasks,
          actualCost: roundUsd(w.cost),
          updatedAt: now,
          ...(w.error ? { error: w.error } : {}),
        });
        await deps.store.put(job);
        if (job.status !== 'waiting') ended = true;
      }
      if (ended) await prune();
      await clearAlarmIfIdle();
    });
  }

  async function cancel(id: string): Promise<AuditJob> {
    return serial(async () => {
      const job = await deps.store.get(id);
      if (!job) throw new AuditError('not_found');
      if (job.status !== 'waiting') return job;
      const next: AuditJob = { ...job, status: 'cancelled', updatedAt: deps.now() };
      await deps.store.put(next);
      await prune();
      await clearAlarmIfIdle();
      return next;
    });
  }

  async function remove(id: string): Promise<void> {
    await serial(async () => {
      await deps.store.delete(id);
      await clearAlarmIfIdle();
    });
  }

  async function get(id: string): Promise<AuditJob | undefined> {
    return deps.store.get(id);
  }

  async function list(kind?: AuditKind): Promise<AuditSummary[]> {
    return (await deps.store.list(undefined, kind)).map(auditSummary);
  }

  async function exportJob(id: string): Promise<AuditExport> {
    const job = await deps.store.get(id);
    if (!job) throw new AuditError('not_found');
    if (job.status !== 'done') throw new AuditError('not_finished');
    return buildAuditExport(job, deps.now());
  }

  /** Service worker start: keep polling jobs that are still waiting. */
  async function resume(): Promise<void> {
    if ((await deps.store.list(['waiting'])).length > 0) await ensureAlarm();
    await prune();
  }

  return {
    estimate: estimateAudit,
    start,
    poll,
    cancel,
    remove,
    get,
    list,
    exportJob,
    resume,
  };
}

export type AuditEngine = ReturnType<typeof createAuditEngine>;
