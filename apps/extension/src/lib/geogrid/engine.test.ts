import { estimateGeogridCost } from '@gbp/shared';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHistoryStore } from '../history/db';
import { ScanRecordSchema } from '../history/schema';
import type { ScanParams } from '../messaging/geogrid-messages';
import { createMemoryHistoryStore } from '../../test/history-store-memory';
import {
  GEOGRID_ALARM,
  MAX_ACTIVE_JOBS,
  POST_CONFIRM_WINDOW_MS,
  SAVE_DEBOUNCE_MS,
  createGeogridEngine,
  locationCoordinate,
  type GeogridEngineDeps,
  type GeogridProvider,
} from './engine';

const TARGET_CID = '1234567890';

function params(over: Partial<ScanParams> = {}): ScanParams {
  return {
    target: { name: 'Joe Pizza', cid: TARGET_CID, lat: 40.7, lng: -74 },
    keywords: ['pizza'],
    gridSize: 3,
    spacing: { value: 0.5, unit: 'mi' },
    zoom: 15,
    mode: 'live',
    languageCode: 'en',
    device: 'desktop',
    depth: 20,
    ...over,
  };
}

/** Maps result where the target sits at `rank` (null: absent). */
function result(rank: number | null) {
  const items = Array.from({ length: 20 }, (_, i) => ({
    type: 'maps_search',
    rank_group: i + 1,
    rank_absolute: i + 1,
    title: `Biz ${i + 1}`,
    cid: i + 1 === rank ? TARGET_CID : `77${i}`,
  }));
  return { items };
}

function alarmsMock() {
  const active = new Set<string>();
  return {
    active,
    create: vi.fn((name: string) => void active.add(name)),
    clear: vi.fn((name: string) => void active.delete(name)),
  };
}

function baseDeps(
  over: Omit<Partial<GeogridEngineDeps>, 'alarms' | 'store'> & {
    provider: GeogridEngineDeps['provider'];
  },
) {
  let n = 0;
  return {
    now: () => Date.now(),
    newId: () => `job${++n}`,
    random: () => 0.5,
    ...over,
    store: createMemoryHistoryStore(),
    alarms: alarmsMock(),
  } satisfies GeogridEngineDeps;
}

const unused = (): never => {
  throw new Error('not used');
};

function liveProvider(live: GeogridProvider['mapsLiveAdvanced']): GeogridProvider {
  return { mapsLiveAdvanced: live, mapsTaskPost: unused, tasksReady: unused, taskGet: unused };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('geogrid live runner', () => {
  it('keeps at most 8 requests in flight and finishes every point', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    let inFlight = 0;
    let peak = 0;
    const provider = liveProvider(async (p) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 100));
      inFlight--;
      return { cost: 0.002, result: result(p.locationCoordinate.startsWith('40.7000000') ? 1 : 5) };
    });
    const deps = baseDeps({ provider: async () => provider });
    const engine = createGeogridEngine(deps);
    const job = await engine.start(params({ gridSize: 5 }), estimateGeogridCost(5, 'live', 1));
    expect(job.points).toHaveLength(25);
    const idle = engine.idle();
    await vi.advanceTimersByTimeAsync(1000);
    await idle;

    expect(peak).toBe(8);
    const done = await engine.get(job.id);
    expect(done?.status).toBe('done');
    expect(done?.points.every((p) => p.status === 'done')).toBe(true);
    // Center point (the target's own coordinates) ranks 1, the rest 5.
    expect(done?.points.find((p) => p.row === 2 && p.col === 2)?.rank).toBe(1);
    expect(done?.actualCost).toBeCloseTo(0.05, 9);
    expect(deps.alarms.active.has(GEOGRID_ALARM)).toBe(false);
  });

  it('retries transient errors with exponential backoff and marks points that keep failing', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    const calls = new Map<string, number[]>();
    const provider = liveProvider(async (p) => {
      const list = calls.get(p.locationCoordinate) ?? [];
      list.push(Date.now());
      calls.set(p.locationCoordinate, list);
      const [lat, lng] = p.locationCoordinate.split(',');
      const isCenter = lat === '40.7000000' && lng === '-74.0000000';
      const isFirst = list.length === 1;
      if (isCenter) throw Object.assign(new Error('x'), { code: 'timeout' }); // always fails
      if (isFirst && Number(lat) > 40.7)
        throw Object.assign(new Error('x'), { code: 'rate_limited' });
      if (Number(lat) < 40.7 && Number(lng) < -74)
        throw Object.assign(new Error('x'), { code: 'api_error' });
      return { cost: 0.002, result: result(2) };
    });
    const deps = baseDeps({ provider: async () => provider, concurrency: 1 });
    const engine = createGeogridEngine(deps);
    const job = await engine.start(params(), estimateGeogridCost(3, 'live', 1));
    const idle = engine.idle();
    await vi.advanceTimersByTimeAsync(60_000);
    await idle;

    const done = await engine.get(job.id);
    const center = done?.points.find((p) => p.row === 1 && p.col === 1);
    expect(center).toMatchObject({ status: 'failed', error: 'timeout', attempts: 3 });
    const centerCalls = calls.get(locationCoordinate(40.7, -74, 15)) ?? [];
    // random() = 0.5: 750 ms after the 1st try, 1500 ms after the 2nd.
    expect(centerCalls[1]! - centerCalls[0]!).toBe(750);
    expect(centerCalls[2]! - centerCalls[1]!).toBe(1500);

    // Northern row failed once (rate limited), then succeeded.
    for (const p of done!.points.filter((p) => p.row === 0)) {
      expect(p).toMatchObject({ status: 'done', rank: 2, attempts: 2 });
    }
    // Plain API errors are not retried.
    const sw = done!.points.find((p) => p.row === 2 && p.col === 0);
    expect(sw).toMatchObject({ status: 'failed', error: 'api_error', attempts: 1 });

    expect(done?.status).toBe('done');
    const [scan] = await deps.store.listScans();
    expect(ScanRecordSchema.parse(scan).points.filter((p) => p.status === 'failed')).toHaveLength(
      2,
    );
    // Failed points are left out of the metrics.
    expect(scan?.metrics.total).toBe(7);
  });

  it('stops the job on a fatal provider error', async () => {
    const provider = liveProvider(async () => {
      throw Object.assign(new Error('x'), { code: 'payment_required' });
    });
    const deps = baseDeps({ provider: async () => provider, concurrency: 1 });
    const engine = createGeogridEngine(deps);
    const job = await engine.start(params(), estimateGeogridCost(3, 'live', 1));
    await engine.idle();
    const done = await engine.get(job.id);
    expect(done).toMatchObject({ status: 'failed', error: 'payment_required' });
    expect(done?.points.filter((p) => p.attempts > 0)).toHaveLength(1);
    expect(await deps.store.listScans()).toHaveLength(0);
  });

  it('reports estimated and real cost (sum of DataForSEO costs) per job and per scan', async () => {
    const provider = liveProvider(async () => ({ cost: 0.0021, result: result(3) }));
    const deps = baseDeps({ provider: async () => provider });
    const engine = createGeogridEngine(deps);
    const p = params({ keywords: ['pizza', 'pasta'] });
    const estimate = engine.estimate(p);
    expect(estimate).toEqual({
      points: 18,
      requests: 18,
      estimatedCost: estimateGeogridCost(3, 'live', 2),
    });
    const job = await engine.start(p, estimate.estimatedCost);
    expect(job.estimatedCost).toBe(estimate.estimatedCost);
    await engine.idle();
    const done = await engine.get(job.id);
    expect(done?.actualCost).toBeCloseTo(18 * 0.0021, 9);
    const scans = await deps.store.listScans();
    expect(scans.map((s) => s.keyword).sort()).toEqual(['pasta', 'pizza']);
    for (const s of scans) {
      expect(s.actualCost).toBeCloseTo(9 * 0.0021, 9);
      expect(s.estimatedCost).toBe(estimateGeogridCost(3, 'live', 1));
      expect(s.metrics).toMatchObject({ arp: 3, top3: 9, solv: 100 });
    }
  });

  it('refuses to start without a key or with a stale estimate', async () => {
    const provider = liveProvider(async () => ({ cost: 0, result: null }));
    const cost = estimateGeogridCost(3, 'live', 1);
    const noKey = async () => {
      throw Object.assign(new Error('x'), { code: 'not_configured' });
    };
    await expect(
      createGeogridEngine(baseDeps({ provider: noKey })).start(params(), cost),
    ).rejects.toMatchObject({ code: 'not_configured' });
    await expect(
      createGeogridEngine(baseDeps({ provider: async () => provider })).start(params(), cost / 2),
    ).rejects.toMatchObject({ code: 'estimate_changed' });
  });

  it('cancels a running job', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const provider = liveProvider(async () => {
      await new Promise((r) => setTimeout(r, 1000));
      return { cost: 0.002, result: result(1) };
    });
    const deps = baseDeps({ provider: async () => provider, concurrency: 2 });
    const engine = createGeogridEngine(deps);
    const job = await engine.start(params(), estimateGeogridCost(3, 'live', 1));
    await vi.advanceTimersByTimeAsync(1500); // 2 done, 2 in flight
    const cancelled = await engine.cancel(job.id);
    expect(cancelled.status).toBe('cancelled');
    const idle = engine.idle();
    await vi.advanceTimersByTimeAsync(5000);
    await idle;
    const after = await engine.get(job.id);
    expect(after?.status).toBe('cancelled');
    expect(after?.points.filter((p) => p.status === 'done')).toHaveLength(2);
    expect(after?.points.filter((p) => p.status === 'cancelled')).toHaveLength(7);
    // The two requests in flight were still billed.
    expect(after?.actualCost).toBeCloseTo(0.008, 9);
    expect(await deps.store.listScans()).toHaveLength(0);
  });
});

describe('geogrid economic runner', () => {
  function economicProvider() {
    const posted = new Map<string, string>(); // task id -> location
    let seq = 0;
    const provider = {
      mapsLiveAdvanced: unused,
      mapsTaskPost: vi.fn(async (tasks: Array<{ tag?: string; locationCoordinate: string }>) => ({
        cost: tasks.length * 0.0006,
        tasks: tasks.map((t) => {
          const id = `task-${++seq}`;
          posted.set(id, t.locationCoordinate);
          return { id, statusCode: 20100, tag: t.tag, created: true };
        }),
      })),
      readyIds: [] as string[],
      tasksReady: vi.fn(async () => ({
        cost: 0,
        tasks: provider.readyIds.map((id) => ({ id })),
      })),
      taskGet: vi.fn(async (id: string) => ({
        ready: true as const,
        cost: 0,
        result: result(posted.has(id) ? 4 : null),
      })),
    };
    return { provider, posted };
  }

  it('posts in batches of 100 and resumes after a service worker restart', async () => {
    const idb = new IDBFactory();
    const alarms = alarmsMock();
    const { provider, posted } = economicProvider();
    const common = {
      alarms,
      now: () => Date.now(),
      provider: async () => provider,
    };
    const engine1 = createGeogridEngine({
      ...common,
      store: createHistoryStore({ indexedDB: idb, IDBKeyRange }),
      newId: () => 'econ1',
    });
    const p = params({ mode: 'standard', gridSize: 9, keywords: ['pizza', 'pasta'] });
    const job = await engine1.start(p, estimateGeogridCost(9, 'standard', 2));
    await engine1.idle();

    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(2);
    expect(provider.mapsTaskPost.mock.calls.map(([t]) => t.length)).toEqual([100, 62]);
    expect(alarms.active.has(GEOGRID_ALARM)).toBe(true);
    const waiting = await engine1.get(job.id);
    expect(waiting?.status).toBe('waiting');
    expect(waiting?.points.every((pt) => pt.status === 'posted' && pt.taskId)).toBe(true);

    // "Restart": a new engine and a new connection on the same IndexedDB.
    const store2 = createHistoryStore({ indexedDB: idb, IDBKeyRange });
    const engine2 = createGeogridEngine({ ...common, store: store2, newId: unused });
    const ids = [...posted.keys()];
    provider.readyIds = ids.slice(0, 80);
    await engine2.resume();
    await engine2.idle();
    let mid = await engine2.get(job.id);
    expect(mid?.status).toBe('waiting');
    expect(mid?.points.filter((pt) => pt.status === 'done')).toHaveLength(80);

    provider.readyIds = ids.slice(80);
    await engine2.poll(); // alarm tick
    await engine2.idle();
    mid = await engine2.get(job.id);
    expect(mid?.status).toBe('done');
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(2); // nothing posted twice
    expect(mid?.actualCost).toBeCloseTo(162 * 0.0006, 9);
    expect(alarms.active.has(GEOGRID_ALARM)).toBe(false);

    const scans = await store2.listScans();
    expect(scans).toHaveLength(2);
    for (const s of scans) {
      expect(ScanRecordSchema.safeParse(s).success).toBe(true);
      expect(s.points.every((pt) => pt.rank === 4)).toBe(true);
      expect(s.actualCost).toBeCloseTo(81 * 0.0006, 9);
    }
  });

  it('posts the points a restart left pending, and asks task_get for stale tasks', async () => {
    const store = createMemoryHistoryStore();
    const alarms = alarmsMock();
    const { provider } = economicProvider();
    let now = 1_000_000;
    const deps = {
      store,
      alarms,
      now: () => now,
      provider: async () => provider,
      newId: () => 'econ2',
    };
    const engine1 = createGeogridEngine(deps);
    const job = await engine1.start(
      params({ mode: 'standard' }),
      estimateGeogridCost(3, 'standard', 1),
    );
    await engine1.idle();
    // Simulate a crash after posting only 4 points.
    const saved = store.jobs.get(job.id)!;
    saved.status = 'running';
    saved.points.forEach((pt, i) => {
      if (i >= 4) {
        pt.status = 'pending';
        delete pt.taskId;
      }
    });
    store.jobs.set(job.id, saved);
    provider.mapsTaskPost.mockClear();

    const engine2 = createGeogridEngine(deps);
    await engine2.resume();
    await engine2.idle();
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1);
    expect(provider.mapsTaskPost.mock.calls[0]![0]).toHaveLength(5);
    expect((await engine2.get(job.id))?.status).toBe('waiting');

    // Never listed as ready: after 10 minutes the poll asks task_get directly.
    provider.readyIds = [];
    await engine2.poll();
    await engine2.idle();
    expect(provider.taskGet).not.toHaveBeenCalled();
    now += 11 * 60_000;
    await engine2.poll();
    await engine2.idle();
    expect(provider.taskGet).toHaveBeenCalledTimes(9);
    expect((await engine2.get(job.id))?.status).toBe('done');
  });

  it('keeps waiting while the vault is locked', async () => {
    const store = createMemoryHistoryStore();
    const { provider } = economicProvider();
    let locked = false;
    const deps = {
      store,
      alarms: alarmsMock(),
      now: () => Date.now(),
      provider: async () => {
        if (locked) throw Object.assign(new Error('x'), { code: 'vault_locked' });
        return provider;
      },
      newId: () => 'econ3',
    };
    const engine = createGeogridEngine(deps);
    const job = await engine.start(
      params({ mode: 'standard' }),
      estimateGeogridCost(3, 'standard', 1),
    );
    await engine.idle();
    locked = true;
    await engine.poll();
    expect(await engine.get(job.id)).toMatchObject({ status: 'waiting', error: 'vault_locked' });
    locked = false;
    provider.readyIds = (await engine.get(job.id))!.points.map((pt) => pt.taskId!);
    await engine.poll();
    await engine.idle();
    expect(await engine.get(job.id)).toMatchObject({ status: 'done' });
    expect((await engine.get(job.id))?.error).toBeUndefined();
  });
});

describe('geogrid writes', () => {
  it('writes the job once per window while points finish, and at once when it ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    let call = 0;
    // One point finishes every 10 ms.
    const provider = liveProvider(async () => {
      await new Promise((r) => setTimeout(r, 10 * ++call));
      return { cost: 0.002, result: result(3) };
    });
    const onJob = vi.fn();
    const deps = baseDeps({ provider: async () => provider, onJob, concurrency: 81 });
    const putJob = vi.spyOn(deps.store, 'putJob');
    const engine = createGeogridEngine(deps);
    const job = await engine.start(params({ gridSize: 9 }), estimateGeogridCost(9, 'live', 1));
    expect(putJob).toHaveBeenCalledTimes(1); // the new job

    // The first point is done at 10 ms; 25 are done before their one write lands.
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS);
    expect(putJob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(putJob).toHaveBeenCalledTimes(2);
    const stored = deps.store.jobs.get(job.id)!;
    expect(stored.status).toBe('running');
    expect(stored.points.filter((p) => p.status === 'done').length).toBeGreaterThanOrEqual(20);

    const idle = engine.idle();
    await vi.advanceTimersByTimeAsync(1000);
    await idle;
    // 81 points over 810 ms: a handful of writes, not one per point.
    expect(putJob.mock.calls.length).toBeLessThanOrEqual(7);
    expect(onJob.mock.calls.length).toBe(putJob.mock.calls.length);
    const final = deps.store.jobs.get(job.id)!;
    expect(final.status).toBe('done');
    expect(final.points.every((p) => p.status === 'done')).toBe(true);
    expect(final.actualCost).toBeCloseTo(81 * 0.002, 9);
  });

  it('writes a cancel at once, and the cost of requests that answer after it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const provider = liveProvider(async () => {
      await new Promise((r) => setTimeout(r, 100));
      return { cost: 0.002, result: result(1) };
    });
    const deps = baseDeps({ provider: async () => provider });
    const engine = createGeogridEngine(deps);
    const job = await engine.start(params(), estimateGeogridCost(3, 'live', 1));
    await vi.advanceTimersByTimeAsync(10);
    await engine.cancel(job.id);
    expect(deps.store.jobs.get(job.id)).toMatchObject({ status: 'cancelled', actualCost: 0 });

    const idle = engine.idle();
    await vi.advanceTimersByTimeAsync(200);
    await idle;
    // 8 requests were in flight and were billed.
    expect(deps.store.jobs.get(job.id)).toMatchObject({ status: 'cancelled' });
    expect(deps.store.jobs.get(job.id)!.actualCost).toBeCloseTo(8 * 0.002, 9);
  });

  it('lists the open jobs and the newest finished ones without reading the rest', async () => {
    const idb = new IDBFactory();
    const store = createHistoryStore({ indexedDB: idb, IDBKeyRange });
    const row = (id: string, createdAt: number, status: 'done' | 'waiting' | 'failed') => ({
      id,
      createdAt,
      updatedAt: createdAt,
      status,
      params: params({ mode: 'standard' }),
      estimatedCost: 0,
      actualCost: 0,
      scanIds: [],
      points: [],
    });
    for (let i = 1; i <= 30; i++) await store.putJob(row(`old${i}`, i, i % 2 ? 'done' : 'failed'));
    await store.putJob(row('open', 5, 'waiting'));

    expect((await store.listJobs(['done', 'failed'], 3)).map((j) => j.id)).toEqual([
      'old30',
      'old29',
      'old28',
    ]);
    expect((await store.listJobs(['done'], 2)).map((j) => j.id)).toEqual(['old29', 'old27']);
    expect(await store.listJobs(undefined, 0)).toEqual([]);
    expect(await store.listJobs()).toHaveLength(31);

    const listJobs = vi.spyOn(store, 'listJobs');
    const engine = createGeogridEngine({
      store,
      alarms: alarmsMock(),
      now: () => 100,
      newId: unused,
      provider: unused,
    });
    const listed = await engine.list(4);
    expect(listed.map((j) => j.id)).toEqual(['open', 'old30', 'old29', 'old28', 'old27']);
    const read = (await Promise.all(listJobs.mock.results.map((r) => r.value))).flat();
    expect(read).toHaveLength(5);
  });
});

describe('geogrid limits and alarm', () => {
  it('counts simultaneous starts one by one against the job limit', async () => {
    const { provider } = (() => {
      const provider: GeogridProvider = {
        mapsLiveAdvanced: unused,
        mapsTaskPost: async (tasks) => ({
          cost: 0,
          tasks: tasks.map((t, i) => ({
            id: `t${i}`,
            statusCode: 20100,
            created: true,
            ...(t.tag ? { tag: t.tag } : {}),
          })),
        }),
        tasksReady: async () => ({ cost: 0, tasks: [] }),
        taskGet: unused,
      };
      return { provider };
    })();
    const deps = baseDeps({ provider: async () => provider });
    const engine = createGeogridEngine(deps);
    const p = params({ mode: 'standard' });
    const cost = estimateGeogridCost(3, 'standard', 1);
    const results = await Promise.allSettled(
      Array.from({ length: MAX_ACTIVE_JOBS + 2 }, () => engine.start(p, cost)),
    );
    await engine.idle();
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(MAX_ACTIVE_JOBS);
    const refused = results.filter((r) => r.status === 'rejected');
    expect(refused).toHaveLength(2);
    for (const r of refused) expect(r.reason).toMatchObject({ code: 'too_many_jobs' });
    expect(deps.store.jobs.size).toBe(MAX_ACTIVE_JOBS);
    // A refused start does not block the next one.
    for (const id of [...deps.store.jobs.keys()]) await engine.cancel(id);
    await expect(engine.start(p, cost)).resolves.toMatchObject({ status: 'running' });
    await engine.idle();
  });

  it('leaves a ticking alarm alone when the worker starts again', async () => {
    const store = createMemoryHistoryStore();
    const existing = new Set<string>();
    const alarms = {
      create: vi.fn((name: string) => void existing.add(name)),
      clear: vi.fn((name: string) => void existing.delete(name)),
      get: vi.fn(async (name: string) => (existing.has(name) ? { name } : undefined)),
    };
    const provider: GeogridProvider = {
      mapsLiveAdvanced: unused,
      mapsTaskPost: async (tasks) => ({
        cost: 0,
        tasks: tasks.map((t, i) => ({
          id: `t${i}`,
          statusCode: 20100,
          created: true,
          ...(t.tag ? { tag: t.tag } : {}),
        })),
      }),
      tasksReady: async () => ({ cost: 0, tasks: [] }),
      taskGet: unused,
    };
    const deps = {
      store,
      alarms,
      now: () => 1000,
      provider: async () => provider,
      newId: () => 'a1',
    };
    const first = createGeogridEngine(deps);
    await first.start(params({ mode: 'standard' }), estimateGeogridCost(3, 'standard', 1));
    await first.idle();
    expect(alarms.create).toHaveBeenCalledTimes(1);

    // Three worker starts in a row: the delay of the alarm is never restarted.
    for (let i = 0; i < 3; i++) {
      const again = createGeogridEngine(deps);
      await again.resume();
      await again.idle();
    }
    expect(alarms.create).toHaveBeenCalledTimes(1);

    // Gone (browser restart): it is created again.
    existing.clear();
    const later = createGeogridEngine(deps);
    await later.resume();
    await later.idle();
    expect(alarms.create).toHaveBeenCalledTimes(2);
  });
});

describe('geogrid economic posts that were never confirmed', () => {
  function queue() {
    const state = {
      /** tag -> task id of everything DataForSEO accepted. */
      accepted: new Map<string, string>(),
      ready: [] as Array<{ id: string; tag?: string }>,
      dieAfterPost: false,
      timeoutOnPost: false,
      /** The request reaches DataForSEO and the connection drops before its answer. */
      networkDropAfterPost: false,
    };
    let seq = 0;
    const provider = {
      mapsLiveAdvanced: unused,
      mapsTaskPost: vi.fn(async (tasks: Array<{ tag?: string }>) => {
        const reply = tasks.map((t) => {
          const id = `task-${++seq}`;
          state.accepted.set(t.tag as string, id);
          return { id, statusCode: 20100, tag: t.tag, created: true };
        });
        // The request reached DataForSEO, but the worker never sees the answer.
        if (state.dieAfterPost) return new Promise<never>(() => undefined);
        if (state.timeoutOnPost) throw Object.assign(new Error('x'), { code: 'timeout' });
        if (state.networkDropAfterPost) throw Object.assign(new Error('x'), { code: 'network' });
        return { cost: tasks.length * 0.0006, tasks: reply };
      }),
      tasksReady: vi.fn(async () => ({ cost: 0, tasks: state.ready })),
      taskGet: vi.fn(async () => ({ ready: true as const, cost: 0, result: result(2) })),
    };
    return { provider, state };
  }

  it('saves the intent before posting and takes the queued tasks instead of posting again', async () => {
    const store = createMemoryHistoryStore();
    const { provider, state } = queue();
    let now = 1_000_000;
    const deps = {
      store,
      alarms: alarmsMock(),
      now: () => now,
      provider: async () => provider,
      newId: () => 'econ9',
    };
    state.dieAfterPost = true;
    const engine1 = createGeogridEngine(deps);
    const job = await engine1.start(
      params({ mode: 'standard' }),
      estimateGeogridCost(3, 'standard', 1),
    );
    await vi.waitFor(() => expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1));
    // What the dead worker left on the device: every point marked as being posted.
    const left = store.jobs.get(job.id)!;
    expect(left.status).toBe('running');
    expect(left.points.every((p) => p.status === 'pending')).toBe(true);
    expect(left.points.every((p) => (p as { postingAt?: number }).postingAt === now)).toBe(true);

    // New worker. Nothing is ready yet: it waits, it does not post again.
    state.dieAfterPost = false;
    const engine2 = createGeogridEngine(deps);
    now += 60_000;
    await engine2.resume();
    await engine2.idle();
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1);
    expect((await engine2.get(job.id))?.status).toBe('waiting');

    // The tasks finish: they are recognised by their tag and collected.
    state.ready = [...state.accepted].map(([tag, id]) => ({ id, tag }));
    now += 60_000;
    await engine2.poll();
    await engine2.idle();
    const done = await engine2.get(job.id);
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1); // billed once
    expect(done?.status).toBe('done');
    expect(done?.points.every((p) => p.status === 'done' && p.rank === 2)).toBe(true);
    expect(done?.points.some((p) => 'postingAt' in p)).toBe(false);
  });

  it('posts again only after the queue had time to finish and showed nothing', async () => {
    const store = createMemoryHistoryStore();
    const { provider, state } = queue();
    let now = 1_000_000;
    const deps = {
      store,
      alarms: alarmsMock(),
      now: () => now,
      provider: async () => provider,
      newId: () => 'econ10',
    };
    // No answer to the post: the tasks may or may not be queued.
    state.timeoutOnPost = true;
    const engine = createGeogridEngine(deps);
    const job = await engine.start(
      params({ mode: 'standard' }),
      estimateGeogridCost(3, 'standard', 1),
    );
    await engine.idle();
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1);
    expect((await engine.get(job.id))?.status).toBe('waiting');

    state.timeoutOnPost = false;
    now += POST_CONFIRM_WINDOW_MS - 60_000;
    await engine.poll();
    await engine.idle();
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1);

    now += 2 * 60_000;
    await engine.poll();
    await engine.idle();
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(2);
    const posted = await engine.get(job.id);
    expect(posted?.points.every((p) => p.status === 'posted' && p.taskId)).toBe(true);
    expect(posted?.actualCost).toBeCloseTo(9 * 0.0006, 9);
  });

  it('does not post again when the connection drops after the post went out', async () => {
    const store = createMemoryHistoryStore();
    const { provider, state } = queue();
    let now = 1_000_000;
    const engine = createGeogridEngine({
      store,
      alarms: alarmsMock(),
      now: () => now,
      provider: async () => provider,
      newId: () => 'econ11',
      sleep: async () => undefined,
    });
    // DataForSEO accepted (and bills) the 9 tasks; the answer never arrived.
    state.networkDropAfterPost = true;
    const job = await engine.start(
      params({ mode: 'standard' }),
      estimateGeogridCost(3, 'standard', 1),
    );
    await engine.idle();
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1); // no blind retry
    expect(state.accepted.size).toBe(9);
    expect((await engine.get(job.id))?.status).toBe('waiting');

    // The network is back and the tasks finish: they are taken by tag, not posted again.
    state.networkDropAfterPost = false;
    state.ready = [...state.accepted].map(([tag, id]) => ({ id, tag }));
    now += 60_000;
    await engine.poll();
    await engine.idle();
    const done = await engine.get(job.id);
    expect(provider.mapsTaskPost).toHaveBeenCalledTimes(1); // billed once
    expect(done?.status).toBe('done');
    expect(done?.points.every((p) => p.status === 'done' && p.rank === 2)).toBe(true);
  });
});
