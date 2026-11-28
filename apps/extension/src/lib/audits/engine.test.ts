import Dexie from 'dexie';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_ACTIVE_AUDITS,
  estimateAuditCost,
  type AuditJob,
  type AuditKind,
  type AuditParams,
} from '../messaging/audit-messages';
import {
  AUDITS_DB_NAME,
  MAX_AUDIT_JOBS_PER_KIND,
  createAuditStore,
  createMemoryAuditStore,
  type AuditStore,
} from './db';
import {
  AUDITS_ALARM,
  GETS_PER_POLL,
  POST_UNCONFIRMED,
  createAuditEngine,
  type AlarmsLike,
  type AuditProvider,
} from './engine';

const coded = (code: string) => Object.assign(new Error(code), { code });

function paramsOf(targets = 1, kind: AuditKind = 'business_info'): AuditParams {
  return {
    kind,
    targets: Array.from({ length: targets }, (_, i) => ({ name: `Place ${i}`, cid: `${100 + i}` })),
    locationCoordinate: '-23.5617000,-46.6559000',
    languageCode: 'pt',
    depth: 100,
  };
}

/** A DataForSEO queue: what was posted, what is ready, and every call made. */
function queue() {
  const state = {
    ready: false,
    /** `hang`: the request is sent and the worker never sees the answer. */
    post: 'ok' as 'ok' | 'hang' | string,
    posts: 0,
    gets: [] as string[],
    onPost: undefined as (() => Promise<void>) | undefined,
  };
  let seq = 0;
  const provider: AuditProvider = {
    async businessTaskPost(_endpoint, tasks) {
      state.posts++;
      await state.onPost?.();
      if (state.post === 'hang') return new Promise<never>(() => undefined);
      if (state.post !== 'ok') throw coded(state.post);
      return {
        cost: tasks.length * 0.001,
        tasks: tasks.map((t) => ({
          id: `task-${++seq}`,
          statusCode: 20100,
          created: true,
          ...(t.tag !== undefined ? { tag: t.tag } : {}),
        })),
      };
    },
    async businessTaskGet(_endpoint, id) {
      state.gets.push(id);
      if (!state.ready) return { ready: false, cost: 0, statusCode: 40602 };
      return { ready: true, cost: 0, result: { items: [{ title: id }] } };
    },
  };
  return { provider, state };
}

function setup(over: { store?: AuditStore; alarms?: AlarmsLike; provider?: AuditProvider } = {}) {
  const q = queue();
  const store = over.store ?? createMemoryAuditStore();
  const alarms = over.alarms ?? { create: vi.fn(), clear: vi.fn() };
  const clock = { now: 1_000_000 };
  let n = 0;
  const engine = () =>
    createAuditEngine({
      store,
      provider: async () => over.provider ?? q.provider,
      alarms,
      now: () => clock.now,
      newId: () => `job${++n}`,
    });
  const start = (e: ReturnType<typeof engine>, params = paramsOf()) =>
    e.start(params, estimateAuditCost(params));
  return { ...q, store, alarms, clock, engine, start };
}

describe('audit jobs and the task_post that pays for them', () => {
  it('stores the job before the request goes out', async () => {
    const t = setup();
    let seen: AuditJob[] = [];
    t.state.onPost = async () => {
      seen = await t.store.list();
    };
    const job = await t.start(t.engine(), paramsOf(2));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: job.id, status: 'waiting', actualCost: 0 });
    expect(seen[0]?.tasks).toEqual([
      { index: 0, status: 'pending' },
      { index: 1, status: 'pending' },
    ]);
    expect(await t.store.get(job.id)).toMatchObject({
      status: 'waiting',
      actualCost: 0.002,
      tasks: [
        { index: 0, status: 'posted', taskId: 'task-1' },
        { index: 1, status: 'posted', taskId: 'task-2' },
      ],
    });
  });

  it('never posts again a job whose answer was lost with the worker', async () => {
    const t = setup();
    t.state.post = 'hang';
    void t.start(t.engine(), paramsOf(3));
    await vi.waitFor(() => expect(t.state.posts).toBe(1));

    // A new worker finds the job on the device, with no task id to collect.
    t.state.post = 'ok';
    const second = t.engine();
    await second.resume();
    await second.poll();
    const [job] = await t.store.list();
    expect(job).toMatchObject({ status: 'failed', error: POST_UNCONFIRMED });
    expect(job?.tasks.every((task) => task.error === POST_UNCONFIRMED)).toBe(true);
    expect(t.state.posts).toBe(1);
    expect(t.state.gets).toEqual([]);
    // It does not count against the limit of waiting jobs any more.
    await expect(t.start(second)).resolves.toMatchObject({ status: 'waiting' });
  });

  it('keeps a record when the post got no answer, and none when it was refused', async () => {
    const t = setup();
    const engine = t.engine();
    t.state.post = 'timeout';
    await expect(t.start(engine)).rejects.toMatchObject({ code: 'timeout' });
    expect(await t.store.list()).toMatchObject([{ status: 'failed', error: POST_UNCONFIRMED }]);

    t.state.post = 'payment_required';
    await expect(t.start(engine)).rejects.toMatchObject({ code: 'payment_required' });
    expect(await t.store.list()).toHaveLength(1);
    expect(t.alarms.create).not.toHaveBeenCalled();
  });

  it('keeps a record when the connection drops after the post went out', async () => {
    const t = setup();
    const engine = t.engine();
    // The request may have reached DataForSEO: the tasks can be queued and billed.
    t.state.post = 'network';
    await expect(t.start(engine)).rejects.toMatchObject({ code: 'network' });
    expect(t.state.posts).toBe(1);
    const [job] = await t.store.list();
    expect(job).toMatchObject({ status: 'failed', error: POST_UNCONFIRMED });
    expect(job?.tasks.every((task) => task.error === POST_UNCONFIRMED)).toBe(true);
    // Nothing is posted again on its own afterwards.
    await engine.poll();
    expect(t.state.posts).toBe(1);
  });
});

describe('audit polling', () => {
  it('shares the task_get budget between jobs instead of always starting from the first', async () => {
    const t = setup();
    const engine = t.engine();
    const jobs: AuditJob[] = [];
    for (let i = 0; i < MAX_ACTIVE_AUDITS; i++) {
      t.clock.now += 1000;
      jobs.push(await t.start(engine, paramsOf(20)));
    }
    const all = jobs.flatMap((j) => j.tasks.map((task) => task.taskId as string));
    expect(all).toHaveLength(60);

    t.clock.now += 60_000;
    await engine.poll();
    expect(t.state.gets).toHaveLength(GETS_PER_POLL);
    t.clock.now += 60_000;
    await engine.poll();
    // Two ticks: every task of every job was asked for exactly once.
    expect(t.state.gets).toHaveLength(2 * GETS_PER_POLL);
    expect([...t.state.gets].sort()).toEqual([...all].sort());

    // Once the tasks are ready, two more ticks read all 60.
    t.state.gets.length = 0;
    t.state.ready = true;
    t.clock.now += 60_000;
    await engine.poll();
    t.clock.now += 60_000;
    await engine.poll();
    const listed = await engine.list();
    expect(listed.map((j) => j.status)).toEqual(['done', 'done', 'done']);
    expect(t.state.gets).toHaveLength(60);
    const done = await t.store.get(jobs[0]!.id);
    expect(done?.tasks.every((task) => task.status === 'done')).toBe(true);
    expect(done?.tasks.some((task) => 'checkedAt' in task)).toBe(false);
    expect((await engine.exportJob(jobs[0]!.id)).job.results[0]).not.toHaveProperty('checkedAt');
  });

  it('leaves a ticking alarm alone on a worker start, and survives an alarm API that fails', async () => {
    const existing = new Set<string>();
    const alarms = {
      create: vi.fn((name: string) => void existing.add(name)),
      clear: vi.fn((name: string) => void existing.delete(name)),
      get: vi.fn(async (name: string) => (existing.has(name) ? { name } : undefined)),
    };
    const t = setup({ alarms });
    await t.start(t.engine());
    expect(alarms.create).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) await t.engine().resume();
    expect(alarms.create).toHaveBeenCalledTimes(1);
    existing.clear();
    await t.engine().resume();
    expect(alarms.create).toHaveBeenCalledTimes(2);
    expect(alarms.create).toHaveBeenLastCalledWith(AUDITS_ALARM, {
      delayInMinutes: 1,
      periodInMinutes: 1,
    });

    const broken = setup({
      alarms: {
        create: () => Promise.reject(new Error('no alarms')),
        clear: () => Promise.reject(new Error('no alarms')),
      },
    });
    const engine = broken.engine();
    const job = await broken.start(engine);
    broken.state.ready = true;
    await engine.poll();
    await engine.poll();
    expect(await broken.store.get(job.id)).toMatchObject({ status: 'done' });
  });
});

describe('audits kept on the device', () => {
  const stored = (id: string, createdAt: number, kind: AuditKind, status: AuditJob['status']) =>
    ({
      id,
      createdAt,
      updatedAt: createdAt,
      status,
      params: paramsOf(1, kind),
      estimatedCost: 0,
      actualCost: 0,
      tasks: [],
    }) satisfies AuditJob;

  async function fill(store: AuditStore) {
    for (let i = 1; i <= MAX_AUDIT_JOBS_PER_KIND + 5; i++) {
      await store.put(stored(`r${i}`, i, 'reviews', i % 2 ? 'done' : 'failed'));
    }
    await store.put(stored('u1', 1, 'updates', 'cancelled'));
    await store.put(stored('old-waiting', 0, 'reviews', 'waiting'));
  }

  async function check(store: AuditStore) {
    const reviews = await store.list(undefined, 'reviews');
    expect(reviews.map((j) => j.id)).toEqual([
      ...Array.from({ length: MAX_AUDIT_JOBS_PER_KIND }, (_, i) => `r${25 - i}`),
      'old-waiting',
    ]);
    // Another kind has its own allowance, and a waiting job is never dropped.
    expect((await store.list(undefined, 'updates')).map((j) => j.id)).toEqual(['u1']);
    expect((await store.list(['waiting'])).map((j) => j.id)).toEqual(['old-waiting']);
    expect((await store.list(['done'], 'reviews')).every((j) => j.status === 'done')).toBe(true);
    expect(await store.list()).toHaveLength(MAX_AUDIT_JOBS_PER_KIND + 2);
  }

  it('keeps the newest ended audits of each kind (memory store)', async () => {
    const t = setup();
    await fill(t.store);
    await t.engine().resume();
    await check(t.store);
  });

  it('keeps the newest ended audits of each kind (IndexedDB)', async () => {
    const store = createAuditStore({ indexedDB: new IDBFactory(), IDBKeyRange });
    const t = setup({ store });
    await fill(store);
    await t.engine().resume();
    await check(store);
  });

  it('drops the oldest when one more audit ends', async () => {
    const t = setup();
    for (let i = 1; i <= MAX_AUDIT_JOBS_PER_KIND; i++) {
      await t.store.put(stored(`b${i}`, i, 'business_info', 'done'));
    }
    const engine = t.engine();
    const job = await t.start(engine);
    t.state.ready = true;
    await engine.poll();
    const ids = (await engine.list('business_info')).map((j) => j.id);
    expect(ids).toHaveLength(MAX_AUDIT_JOBS_PER_KIND);
    expect(ids[0]).toBe(job.id);
    expect(ids).not.toContain('b1');
  });

  it('opens a database made by the previous version with its jobs intact', async () => {
    const idb = new IDBFactory();
    const v1 = new Dexie(AUDITS_DB_NAME, { indexedDB: idb, IDBKeyRange });
    v1.version(1).stores({ jobs: 'id, status, createdAt' });
    const old = [stored('a', 1, 'reviews', 'done'), stored('b', 2, 'updates', 'waiting')];
    await v1.table('jobs').bulkPut(old);
    v1.close();

    const store = createAuditStore({ indexedDB: idb, IDBKeyRange });
    expect(await store.get('a')).toEqual(old[0]);
    expect((await store.list()).map((j) => j.id)).toEqual(['b', 'a']);
    expect((await store.list(undefined, 'updates')).map((j) => j.id)).toEqual(['b']);
    await store.prune(0);
    expect((await store.list()).map((j) => j.id)).toEqual(['b']);
  });
});
