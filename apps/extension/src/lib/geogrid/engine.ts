import { generateGrid } from '@gbp/geo';
import { estimateGeogridCost } from '@gbp/shared';
import type { HistoryStore } from '../history/db';
import { scanMetrics } from '../history/metrics';
import type { ScanPoint, ScanRecord } from '../history/schema';
import {
  spacingMeters,
  type GeogridEstimate,
  type GeogridJob,
  type JobPoint,
  type JobStatus,
  type ScanParams,
} from '../messaging/geogrid-messages';
import {
  backoffMs,
  classifyFailure,
  errorCode,
  errorDetail,
  isBlockingCode,
  runPool,
  sleep as defaultSleep,
} from './errors';
import { candidatesFromDataForSeo, matchTarget, type DfsMapsItemLike } from './match';

/**
 * Geogrid runs in the service worker.
 *
 * Live: one synchronous Maps SERP per point, 8 in flight, up to 2 retries per
 * point (exponential backoff with jitter); a point that still fails is marked
 * `failed`. Economic (Standard queue): points are posted in batches of up to
 * 100 tasks, task ids are stored with the job in IndexedDB, and a
 * `chrome.alarms` tick (about every minute) collects finished tasks through
 * tasks_ready / task_get.
 *
 * Every change is written to IndexedDB, so a job survives the side panel
 * closing and the service worker restarting: `resume()` (service worker
 * start) and `poll()` (alarm) pick up whatever is still running. When a job
 * finishes, one history scan per keyword is saved.
 *
 * This module never sees a key: `provider()` hands it a DataForSEO client
 * built by the BYOK layer.
 */

export const GEOGRID_ALARM = 'geogrid-poll';
export const POLL_PERIOD_MINUTES = 1;
export const LIVE_CONCURRENCY = 8;
export const MAX_RETRIES = 2;
export const BASE_DELAY_MS = 1000;
export const MAX_ACTIVE_JOBS = 3;
/** Economic: ask task_get directly for tasks not listed as ready after this long. */
export const DIRECT_CHECK_AFTER_MS = 10 * 60_000;
export const DIRECT_CHECKS_PER_POLL = 20;
/** A job still unfinished after this long is closed; its missing points are marked failed. */
export const JOB_DEADLINE_MS = 12 * 60 * 60_000;
export const KEEP_FINISHED_JOBS_MS = 7 * 24 * 60 * 60_000;
/** Live: touch an extension API this often so Chrome keeps the service worker awake. */
export const KEEP_ALIVE_MS = 20_000;
/** Progress of single points is written at most once per this long (status changes at once). */
export const SAVE_DEBOUNCE_MS = 250;
/**
 * Economic: a task_post whose answer was never saved is looked for in
 * tasks_ready for this long before its points are posted again. The Standard
 * queue may take up to 45 minutes; posting earlier could bill a point twice.
 */
export const POST_CONFIRM_WINDOW_MS = 45 * 60_000;
/**
 * Failures of a task_post that say nothing about whether DataForSEO received
 * it: no answer in time, or the connection dropped (possibly after the request
 * went out, or while its answer was being read). The tasks may be queued and
 * billed, so the same points are never posted again right away.
 */
const POST_OUTCOME_UNKNOWN: ReadonlySet<string> = new Set(['timeout', 'network']);

interface MapsParams {
  keyword: string;
  locationCoordinate: string;
  languageCode: string;
  depth: number;
  device: 'desktop' | 'mobile';
}

interface MapsResultLike {
  items?: readonly DfsMapsItemLike[] | null;
}

/** The part of the DataForSEO client the geogrid uses (see providers/dataforseo.ts). */
export interface GeogridProvider {
  mapsLiveAdvanced(params: MapsParams): Promise<{ cost: number; result: MapsResultLike | null }>;
  mapsTaskPost(tasks: Array<MapsParams & { priority?: 1 | 2; tag?: string }>): Promise<{
    cost: number;
    tasks: Array<{ id: string | null; statusCode: number; tag?: string; created: boolean }>;
  }>;
  tasksReady(): Promise<{ cost: number; tasks: Array<{ id: string; tag?: string }> }>;
  taskGet(
    id: string,
  ): Promise<
    | { ready: true; cost: number; result: MapsResultLike | null }
    | { ready: false; cost: number; statusCode: number }
  >;
}

export interface AlarmsLike {
  create(name: string, info: { delayInMinutes?: number; periodInMinutes?: number }): unknown;
  clear(name: string): unknown;
  /** Resolves to the alarm when it exists (`chrome.alarms.get`). */
  get?(name: string): unknown;
}

export interface GeogridEngineDeps {
  store: HistoryStore;
  /** DataForSEO client; throws a coded error when the key is missing or locked. */
  provider: () => Promise<GeogridProvider>;
  alarms: AlarmsLike;
  now: () => number;
  newId: () => string;
  random?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Called after every change (the service worker forwards it to the side panel). */
  onJob?: (job: GeogridJob) => void;
  /** Cheap extension API call; keeps the service worker alive during a live run. */
  keepAlive?: () => unknown;
  concurrency?: number;
  maxRetries?: number;
  baseDelayMs?: number;
}

export class GeogridError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'GeogridError';
  }
}

/**
 * Economic: set (and saved) right before a point goes into a task_post and
 * removed once the answer is recorded. A pending point that still carries it
 * may already be queued, and billed, at DataForSEO.
 */
type PostingPoint = JobPoint & { postingAt?: number };

const ACTIVE: readonly JobStatus[] = ['running', 'waiting'];
const FINISHED: readonly JobStatus[] = ['done', 'failed', 'cancelled'];
const isTerminal = (s: JobStatus) => s === 'done' || s === 'failed' || s === 'cancelled';
/** Re-reads the status after an await (a cancel may have landed meanwhile). */
const wasCancelled = (job: GeogridJob) => job.status === 'cancelled';
const pointOpen = (p: JobPoint) => p.status === 'pending' || p.status === 'posted';
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function estimateScan(params: ScanParams): GeogridEstimate {
  const keywords = params.keywords.length;
  const points = params.gridSize * params.gridSize * keywords;
  return {
    points,
    requests: points,
    estimatedCost: estimateGeogridCost(params.gridSize, params.mode, keywords),
  };
}

/** `lat,lng,zoomz` as DataForSEO expects it. */
export function locationCoordinate(lat: number, lng: number, zoom: number): string {
  return `${lat.toFixed(7)},${lng.toFixed(7)},${Math.round(zoom)}z`;
}

function taskParams(job: GeogridJob, point: JobPoint): MapsParams {
  const p = job.params;
  return {
    keyword: p.keywords[point.k] as string,
    locationCoordinate: locationCoordinate(point.lat, point.lng, p.zoom),
    languageCode: p.languageCode,
    depth: p.depth,
    device: p.device,
  };
}

/** One history scan per keyword that got at least one result. */
export function buildScans(job: GeogridJob): ScanRecord[] {
  const p = job.params;
  const perKeyword = estimateGeogridCost(p.gridSize, p.mode, 1);
  const scans: ScanRecord[] = [];
  p.keywords.forEach((keyword, k) => {
    const points: ScanPoint[] = job.points
      .filter((pt) => pt.k === k)
      .map((pt) => ({
        row: pt.row,
        col: pt.col,
        lat: pt.lat,
        lng: pt.lng,
        status: pt.status === 'done' ? 'done' : 'failed',
        rank: pt.status === 'done' ? pt.rank : null,
        top3: pt.status === 'done' ? pt.top3 : [],
        cost: round6(pt.cost),
      }));
    if (!points.some((pt) => pt.status === 'done')) return;
    scans.push({
      id: `${job.id}-${k}`,
      runId: job.id,
      createdAt: job.createdAt,
      place: p.target,
      keyword,
      gridSize: p.gridSize,
      spacing: p.spacing,
      zoom: p.zoom,
      mode: p.mode,
      languageCode: p.languageCode,
      device: p.device,
      depth: p.depth,
      estimatedCost: perKeyword,
      actualCost: round6(points.reduce((sum, pt) => sum + pt.cost, 0)),
      metrics: scanMetrics(points, p.depth),
      points,
    });
  });
  return scans;
}

export function createGeogridEngine(deps: GeogridEngineDeps) {
  const concurrency = deps.concurrency ?? LIVE_CONCURRENCY;
  const maxRetries = deps.maxRetries ?? MAX_RETRIES;
  const baseDelay = deps.baseDelayMs ?? BASE_DELAY_MS;
  const random = deps.random ?? Math.random;
  const sleep = deps.sleep ?? defaultSleep;

  /** One in-memory object per job, so a cancel and a poll never write diverging copies. */
  const cache = new Map<string, GeogridJob>();
  /** Jobs with a live run or an economic post in progress in this service worker. */
  const busy = new Map<string, AbortController>();
  const runs = new Set<Promise<unknown>>();
  let saving: Promise<unknown> = Promise.resolve();
  /** Jobs changed since their last write, waiting for the trailing write. */
  const dirty = new Map<string, GeogridJob>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let starting: Promise<unknown> = Promise.resolve();
  let polling: Promise<void> | null = null;
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

  function adopt(job: GeogridJob): GeogridJob {
    const known = cache.get(job.id);
    if (known) return known;
    cache.set(job.id, job);
    return job;
  }

  /** Writes the job now: status changes, and whatever must not be lost. */
  function save(job: GeogridJob): Promise<unknown> {
    job.updatedAt = deps.now();
    dirty.delete(job.id);
    const snapshot = structuredClone(job);
    saving = saving.then(() => deps.store.putJob(snapshot)).catch(() => undefined);
    deps.onJob?.(snapshot);
    return saving;
  }

  /**
   * Progress of one point: one trailing write per SAVE_DEBOUNCE_MS instead of
   * a copy of the whole job per point. A worker stop loses at most that window.
   */
  function touch(job: GeogridJob): void {
    job.updatedAt = deps.now();
    dirty.set(job.id, job);
    flushTimer ??= setTimeout(() => void flush(), SAVE_DEBOUNCE_MS);
  }

  /** Writes every job still waiting for its trailing write. */
  function flush(): Promise<unknown> {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    for (const job of [...dirty.values()]) void save(job);
    return saving;
  }

  /** Starts run one after the other, so two of them cannot both pass the job limit. */
  function serialStart<T>(fn: () => Promise<T>): Promise<T> {
    const next = starting.catch(() => undefined).then(fn);
    starting = next;
    return next;
  }

  function track<T>(promise: Promise<T>): Promise<T> {
    runs.add(promise);
    void promise.finally(() => runs.delete(promise)).catch(() => undefined);
    return promise;
  }

  async function ensureAlarm(): Promise<void> {
    // Creating an alarm that exists restarts its delay: keep the one already ticking.
    if (deps.alarms.get) {
      try {
        if (await deps.alarms.get(GEOGRID_ALARM)) return;
      } catch {
        // Unknown: create it below.
      }
    }
    await deps.alarms.create(GEOGRID_ALARM, {
      delayInMinutes: POLL_PERIOD_MINUTES,
      periodInMinutes: POLL_PERIOD_MINUTES,
    });
  }

  async function clearAlarmIfIdle(): Promise<void> {
    const open = await deps.store.listJobs(ACTIVE);
    if (open.every((j) => isTerminal(adopt(j).status))) await deps.alarms.clear(GEOGRID_ALARM);
  }

  function updateKeepAlive(): void {
    const liveBusy = [...busy.keys()].some((id) => cache.get(id)?.params.mode === 'live');
    if (liveBusy && !keepAliveTimer && deps.keepAlive) {
      keepAliveTimer = setInterval(() => void deps.keepAlive?.(), KEEP_ALIVE_MS);
    } else if (!liveBusy && keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
  }

  function applyResult(
    job: GeogridJob,
    point: JobPoint,
    result: MapsResultLike | null,
    cost: number,
  ): void {
    job.actualCost = round6(job.actualCost + cost);
    point.cost = round6(point.cost + cost);
    if (!pointOpen(point)) return; // Cancelled meanwhile: keep the cost, drop the result.
    const match = matchTarget(
      candidatesFromDataForSeo(result?.items),
      job.params.target,
      job.params.depth,
    );
    point.status = 'done';
    point.rank = match.rank;
    point.top3 = match.top3;
    delete point.error;
  }

  function setJobError(job: GeogridJob, err: unknown): void {
    job.error = errorCode(err);
    const detail = errorDetail(err);
    if (detail) job.errorDetail = detail;
    else delete job.errorDetail;
  }

  function failPoint(point: JobPoint, code: string): void {
    if (!pointOpen(point)) return;
    point.status = 'failed';
    point.error = code;
  }

  async function finalize(job: GeogridJob): Promise<void> {
    if (isTerminal(job.status)) return;
    for (const p of job.points) failPoint(p, job.error ?? 'no_result');
    const scans = buildScans(job);
    if (scans.length > 0) {
      await deps.store.putScans(scans);
      job.scanIds = scans.map((s) => s.id);
      job.status = 'done';
    } else {
      job.status = 'failed';
      job.error ??= 'no_result';
    }
    await save(job);
  }

  // ---------- Live ----------

  async function runLive(job: GeogridJob): Promise<void> {
    if (busy.has(job.id) || isTerminal(job.status)) return;
    const ctl = new AbortController();
    busy.set(job.id, ctl);
    updateKeepAlive();
    try {
      let provider: GeogridProvider;
      try {
        provider = await deps.provider();
      } catch (err) {
        setJobError(job, err);
        await finalize(job);
        return;
      }
      const pending = job.points.filter((p) => p.status === 'pending');
      await runPool(
        pending,
        concurrency,
        async (point) => {
          for (let attempt = 0; ; attempt++) {
            if (ctl.signal.aborted || !pointOpen(point)) return;
            point.attempts++;
            try {
              const res = await provider.mapsLiveAdvanced(taskParams(job, point));
              applyResult(job, point, res.result, res.cost);
              touch(job);
              return;
            } catch (err) {
              const kind = classifyFailure(err);
              if (kind === 'fatal') {
                setJobError(job, err);
                ctl.abort();
                return;
              }
              if (kind === 'point' || attempt >= maxRetries) {
                failPoint(point, errorCode(err));
                touch(job);
                return;
              }
              await sleep(backoffMs(attempt, baseDelay, random), ctl.signal);
            }
          }
        },
        ctl.signal,
      );
      if (!wasCancelled(job)) await finalize(job);
    } finally {
      busy.delete(job.id);
      updateKeepAlive();
      // Costs of requests that answered after a cancel are still unwritten.
      await flush();
      await clearAlarmIfIdle().catch(() => undefined);
    }
  }

  // ---------- Economic ----------

  /**
   * Points whose task_post was sent but never confirmed (the worker stopped
   * before the answer was saved, the request timed out or the connection dropped). Their tags are
   * looked for in tasks_ready; a point found there takes that task instead of
   * being posted, and billed, again. A point with no sign of its task after
   * POST_CONFIRM_WINDOW_MS goes back to plain pending. Returns false on a
   * fatal error.
   */
  async function reconcilePosting(job: GeogridJob, provider: GeogridProvider): Promise<boolean> {
    const unconfirmed = new Map<string, PostingPoint>();
    job.points.forEach((p: PostingPoint, i) => {
      if (p.status === 'pending' && p.postingAt !== undefined) unconfirmed.set(`${job.id}:${i}`, p);
    });
    if (unconfirmed.size === 0) return true;
    let ready: Awaited<ReturnType<GeogridProvider['tasksReady']>>;
    try {
      ready = await provider.tasksReady();
    } catch (err) {
      if (classifyFailure(err) === 'fatal') {
        setJobError(job, err);
        return false;
      }
      return true; // Still unknown: asked again at the next poll.
    }
    job.actualCost = round6(job.actualCost + ready.cost);
    for (const task of ready.tasks) {
      const point = task.tag ? unconfirmed.get(task.tag) : undefined;
      if (!point || point.status !== 'pending') continue;
      job.postedAt ??= point.postingAt;
      point.status = 'posted';
      point.taskId = task.id;
      delete point.postingAt;
      unconfirmed.delete(task.tag as string);
    }
    const now = deps.now();
    for (const point of unconfirmed.values()) {
      if (now - (point.postingAt as number) > POST_CONFIRM_WINDOW_MS) delete point.postingAt;
    }
    await save(job);
    return true;
  }

  /** Posts the job's pending points. Returns false when a fatal error stopped it. */
  async function postPending(job: GeogridJob, provider: GeogridProvider): Promise<boolean> {
    if (!(await reconcilePosting(job, provider))) return false;
    const pending = job.points
      .map((p, i) => [p as PostingPoint, i] as const)
      .filter(([p]) => p.status === 'pending' && p.postingAt === undefined);
    for (let start = 0; start < pending.length; start += 100) {
      if (job.status === 'cancelled') return true;
      const chunk = pending.slice(start, start + 100);
      // Intent first: if the worker stops between the request and the save of
      // its answer, the next run finds these marks and does not post blindly.
      const postingAt = deps.now();
      for (const [p] of chunk) p.postingAt = postingAt;
      await save(job);
      const unmark = () => {
        for (const [p] of chunk) delete p.postingAt;
      };
      let res: Awaited<ReturnType<GeogridProvider['mapsTaskPost']>> | null = null;
      for (let attempt = 0; res === null; attempt++) {
        try {
          res = await provider.mapsTaskPost(
            chunk.map(([p, i]) => ({ ...taskParams(job, p), priority: 1, tag: `${job.id}:${i}` })),
          );
        } catch (err) {
          // No answer at all (timeout, connection lost): the tasks may be queued.
          // Keep the marks and let the next poll look for them.
          if (POST_OUTCOME_UNKNOWN.has(errorCode(err))) return true;
          // Any other error means nothing was queued.
          const kind = classifyFailure(err);
          if (kind === 'fatal') {
            setJobError(job, err);
            unmark();
            await save(job);
            return false;
          }
          if (kind === 'point') {
            for (const [p] of chunk) failPoint(p, errorCode(err));
            break;
          }
          // Transient: leave the points pending, the next poll posts them again.
          if (attempt >= maxRetries) {
            unmark();
            await save(job);
            return true;
          }
          await sleep(backoffMs(attempt, baseDelay, random));
        }
      }
      unmark();
      if (res) {
        job.actualCost = round6(job.actualCost + res.cost);
        const created = res.tasks.filter((t) => t.created && t.id).length;
        const share = created > 0 ? res.cost / created : 0;
        const byTag = new Map(res.tasks.filter((t) => t.tag).map((t) => [t.tag, t]));
        chunk.forEach(([p, i], pos) => {
          const task = byTag.get(`${job.id}:${i}`) ?? res.tasks[pos];
          if (task?.created && task.id) {
            p.cost = round6(p.cost + share);
            if (p.status !== 'pending') return; // Cancelled while posting.
            p.status = 'posted';
            p.taskId = task.id;
          } else {
            failPoint(p, `dfs_${task?.statusCode ?? 'missing'}`);
          }
        });
        job.postedAt ??= deps.now();
      }
      await save(job);
    }
    return true;
  }

  async function runEconomicPost(job: GeogridJob): Promise<void> {
    if (busy.has(job.id) || isTerminal(job.status)) return;
    busy.set(job.id, new AbortController());
    try {
      let provider: GeogridProvider;
      try {
        provider = await deps.provider();
      } catch (err) {
        setJobError(job, err);
        await finalize(job);
        return;
      }
      const ok = await postPending(job, provider);
      if (wasCancelled(job)) return;
      const anyPosted = job.points.some((p) => p.status === 'posted');
      if (!ok && !anyPosted) {
        await finalize(job);
        return;
      }
      if (!ok)
        for (const p of job.points)
          if (p.status === 'pending') failPoint(p, job.error ?? 'internal_error');
      if (job.points.every((p) => !pointOpen(p))) {
        await finalize(job);
        return;
      }
      job.status = 'waiting';
      await save(job);
      await ensureAlarm();
    } finally {
      busy.delete(job.id);
    }
  }

  async function collect(jobs: GeogridJob[]): Promise<void> {
    let provider: GeogridProvider;
    try {
      provider = await deps.provider();
    } catch (err) {
      // Locked vault, missing key: keep waiting and show why.
      const code = errorCode(err);
      for (const job of jobs) {
        job.error = code;
        await save(job);
      }
      return;
    }
    for (const job of jobs) {
      if (job.error && isBlockingCode(job.error)) {
        delete job.error;
        delete job.errorDetail;
      }
      if (job.points.some((p) => p.status === 'pending')) {
        busy.set(job.id, new AbortController());
        try {
          await postPending(job, provider);
        } finally {
          busy.delete(job.id);
        }
      }
    }

    const owners = new Map<string, [GeogridJob, JobPoint]>();
    for (const job of jobs) {
      if (job.status === 'cancelled') continue;
      for (const p of job.points)
        if (p.status === 'posted' && p.taskId) owners.set(p.taskId, [job, p]);
    }
    if (owners.size > 0) {
      let readyIds: string[] = [];
      try {
        const ready = await provider.tasksReady();
        if (ready.cost > 0 && jobs[0]) jobs[0].actualCost = round6(jobs[0].actualCost + ready.cost);
        readyIds = ready.tasks.map((t) => t.id).filter((id) => owners.has(id));
      } catch (err) {
        if (classifyFailure(err) === 'fatal') {
          for (const job of jobs) setJobError(job, err);
        }
      }
      const readySet = new Set(readyIds);
      const now = deps.now();
      const stale = [...owners.entries()]
        .filter(
          ([id, [job]]) =>
            !readySet.has(id) && now - (job.postedAt ?? job.createdAt) > DIRECT_CHECK_AFTER_MS,
        )
        .sort(([, [, a]], [, [, b]]) => a.attempts - b.attempts)
        .slice(0, DIRECT_CHECKS_PER_POLL)
        .map(([id]) => id);

      for (const id of [...readyIds, ...stale]) {
        const [job, point] = owners.get(id) as [GeogridJob, JobPoint];
        if (!pointOpen(point)) continue;
        point.attempts++;
        try {
          const res = await provider.taskGet(id);
          if (res.ready) {
            applyResult(job, point, res.result, res.cost);
            job.lastProgressAt = deps.now();
          } else if (res.cost > 0) {
            job.actualCost = round6(job.actualCost + res.cost);
            point.cost = round6(point.cost + res.cost);
          }
        } catch (err) {
          const kind = classifyFailure(err);
          if (kind === 'fatal') {
            setJobError(job, err);
            break;
          }
          if (kind === 'point') failPoint(point, errorCode(err));
        }
        touch(job);
      }
    }

    for (const job of jobs) {
      if (job.status !== 'cancelled' && job.points.every((p) => !pointOpen(p))) await finalize(job);
    }
  }

  async function pollOnce(): Promise<void> {
    const rows = await deps.store.listJobs(ACTIVE);
    const jobs = rows.map(adopt).filter((j) => !isTerminal(j.status) && !busy.has(j.id));
    const now = deps.now();
    const economic: GeogridJob[] = [];
    for (const job of jobs) {
      if (now - job.createdAt > JOB_DEADLINE_MS) {
        job.error = 'timeout';
        await finalize(job);
      } else if (job.params.mode === 'live') {
        void track(runLive(job));
      } else if (job.status === 'running') {
        void track(runEconomicPost(job));
      } else {
        economic.push(job);
      }
    }
    try {
      if (economic.length > 0) await collect(economic);
    } finally {
      await flush();
    }
    await clearAlarmIfIdle();
  }

  /** Alarm tick. Concurrent calls share one run. */
  function poll(): Promise<void> {
    polling ??= pollOnce()
      .catch(() => undefined)
      .finally(() => {
        polling = null;
      });
    return polling;
  }

  return {
    estimate: estimateScan,
    poll,

    async start(params: ScanParams, confirmedCost: number): Promise<GeogridJob> {
      const estimate = estimateScan(params);
      if (Math.abs(estimate.estimatedCost - confirmedCost) > 1e-9) {
        throw new GeogridError('estimate_changed');
      }
      // The limit is checked and the job stored under one lock.
      return serialStart(async () => {
        const open = (await deps.store.listJobs(ACTIVE))
          .map(adopt)
          .filter((j) => !isTerminal(j.status));
        if (open.length >= MAX_ACTIVE_JOBS) throw new GeogridError('too_many_jobs');
        try {
          await deps.provider();
        } catch (err) {
          throw new GeogridError(errorCode(err));
        }
        let grid;
        try {
          grid = generateGrid({
            center: { lat: params.target.lat, lng: params.target.lng },
            size: params.gridSize,
            spacingMeters: spacingMeters(params.spacing),
          });
        } catch {
          throw new GeogridError('invalid_grid');
        }
        const now = deps.now();
        const job: GeogridJob = {
          id: deps.newId(),
          createdAt: now,
          updatedAt: now,
          status: 'running',
          params,
          estimatedCost: estimate.estimatedCost,
          actualCost: 0,
          scanIds: [],
          points: params.keywords.flatMap((_, k) =>
            grid.map((g) => ({
              k,
              row: g.row,
              col: g.col,
              lat: g.lat,
              lng: g.lng,
              status: 'pending' as const,
              rank: null,
              top3: [],
              cost: 0,
              attempts: 0,
            })),
          ),
        };
        cache.set(job.id, job);
        await save(job);
        // Watchdog: resumes the run if the service worker restarts mid-way.
        await ensureAlarm();
        void track(params.mode === 'live' ? runLive(job) : runEconomicPost(job));
        return structuredClone(job);
      });
    },

    async cancel(jobId: string): Promise<GeogridJob> {
      const stored = cache.get(jobId) ?? (await deps.store.getJob(jobId));
      if (!stored) throw new GeogridError('not_found');
      const job = adopt(stored);
      if (isTerminal(job.status)) return structuredClone(job);
      for (const p of job.points as PostingPoint[]) {
        if (pointOpen(p)) {
          p.status = 'cancelled';
          delete p.taskId;
          delete p.postingAt;
        }
      }
      job.status = 'cancelled';
      busy.get(jobId)?.abort();
      await save(job);
      await clearAlarmIfIdle().catch(() => undefined);
      return structuredClone(job);
    },

    async get(jobId: string): Promise<GeogridJob | undefined> {
      const job = cache.get(jobId) ?? (await deps.store.getJob(jobId));
      return job ? structuredClone(job) : undefined;
    },

    /** Unfinished jobs first, then the most recent ones. */
    async list(limit = 10): Promise<GeogridJob[]> {
      // Only the rows shown are read: every job carries all its points.
      const stored = [
        ...(await deps.store.listJobs(ACTIVE)),
        ...(await deps.store.listJobs(FINISHED, limit)),
      ];
      // The copy in memory may be ahead of the stored one (a job that just ended).
      const rows = [...new Map(stored.map((j) => [j.id, adopt(j)])).values()].sort(
        (a, b) => b.createdAt - a.createdAt,
      );
      const open = rows.filter((j) => !isTerminal(j.status));
      const rest = rows.filter((j) => isTerminal(j.status)).slice(0, limit);
      return structuredClone([...open, ...rest]);
    },

    /** Service worker start: drop old finished jobs, then pick up unfinished ones. */
    async resume(): Promise<void> {
      const cutoff = deps.now() - KEEP_FINISHED_JOBS_MS;
      for (const job of await deps.store.listJobs(FINISHED)) {
        if (job.updatedAt < cutoff) await deps.store.deleteJob(job.id);
      }
      const open = await deps.store.listJobs(ACTIVE);
      if (open.length > 0) await ensureAlarm();
      await poll();
    },

    /** Resolves when every run started so far and every write have finished (tests). */
    async idle(): Promise<void> {
      while (runs.size > 0 || polling) {
        await Promise.allSettled([...runs, polling]);
      }
      await flush();
    },
  };
}

export type GeogridEngine = ReturnType<typeof createGeogridEngine>;
