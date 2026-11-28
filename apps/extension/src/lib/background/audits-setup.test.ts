import { describe, expect, it, vi } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import { createFetchMock, jsonResponse, type RecordedRequest } from '@/test/fetch-mock';
import { createMemoryAuditStore } from '../audits/db';
import { AUDITS_ALARM } from '../audits/engine';
import {
  AUDIT_EXPORT_FORMAT,
  estimateAuditCost,
  type AuditExport,
  type AuditJob,
  type AuditParams,
} from '../messaging/audit-messages';
import { createDataForSeoClient } from '../providers/dataforseo';
import { createFetchProvider } from '../providers/fetch-provider';
import { createAuditsModule } from './audits-setup';
import { createBrowserDataModule } from './browser-data-setup';
import { createPageModules } from './modules';

const DFS_SECRET = { login: 'user@example.test', password: 'pw-not-real-1234' };

type Reply = { ok: boolean; data?: unknown; error?: string };

function envelope(tasks: unknown[], cost = 0) {
  return { version: '0.1', status_code: 20000, status_message: 'Ok.', cost, tasks };
}

const REVIEWS_RESULT = {
  title: 'Padaria Lua',
  rating: { value: 4.4, votes_count: 321 },
  reviews_count: 321,
  items: [
    {
      type: 'google_reviews_search',
      review_id: 'dfs-r1',
      rating: { value: 5 },
      timestamp: '2026-10-01 10:00:00 +00:00',
      review_text: 'Ótimo pão',
      owner_answer: 'Obrigado!',
      owner_timestamp: '2026-10-02 08:00:00 +00:00',
      local_guide: true,
      reviews_count: 40,
      profile_name: 'Real Reviewer Name',
      profile_url: 'https://www.google.com/maps/contrib/123',
      profile_image_url: 'https://lh3.example.invalid/photo.jpg',
    },
    { review_id: 'dfs-r2', rating: { value: 2 }, timestamp: '2026-09-01 10:00:00 +00:00' },
    { review_id: 'dfs-r2', rating: { value: 2 } },
    { review_id: 'no-rating' },
  ],
};

const UPDATES_RESULT = {
  title: 'Padaria Lua',
  items: [
    {
      type: 'google_business_post',
      post_id: 'p1',
      post_text: 'Weekend brunch!',
      timestamp: '2026-11-01 12:00:00 +00:00',
      links: [{ type: 'button', title: 'Book', url: 'https://example.test/book' }],
      images_url: ['https://example.test/i.jpg'],
      author: 'Owner Name',
    },
    { post_id: 'p2', snippet: 'Novidade', post_date: '2026-10-10' },
  ],
};

const INFO_RESULT = {
  items: [
    {
      type: 'google_business_info',
      title: 'Padaria Sol',
      category: 'Bakery',
      additional_categories: ['Café', 'Pastry shop'],
      cid: '111',
      place_id: 'ChIJsol',
      rating: { value: 4.7, votes_count: 88 },
      url: 'https://sol.example',
      phone: '+55 11 0000-0000',
      address: 'Rua Inventada, 1',
      is_claimed: true,
      attributes: { available_attributes: { service_options: ['has_takeout', 'has_delivery'] } },
      latitude: -23.5,
      longitude: -46.6,
    },
  ],
};

const RESULTS: Record<string, unknown> = {
  reviews: REVIEWS_RESULT,
  my_business_updates: UPDATES_RESULT,
  my_business_info: INFO_RESULT,
};

function setup(opts: { pendingPolls?: number } = {}) {
  let pending = opts.pendingPolls ?? 1;
  const postCost = 0.0123;
  const { fetch, requests } = createFetchMock((req: RecordedRequest) => {
    const m = /business_data\/google\/([a-z_]+)\/(task_post|task_get)\/?([\w-]*)/.exec(req.url);
    if (!m) return jsonResponse({}, 404);
    const [, endpoint, action, id] = m;
    if (action === 'task_post') {
      const tasks = JSON.parse(req.body) as Array<{ tag: string }>;
      return jsonResponse(
        envelope(
          tasks.map((t, i) => ({
            id: `task-${(endpoint as string).replace(/_/g, '-')}-${i}`,
            status_code: 20100,
            status_message: 'Task Created.',
            data: { tag: t.tag },
          })),
          postCost,
        ),
      );
    }
    if (pending > 0) {
      return jsonResponse(envelope([{ id, status_code: 40602, status_message: 'Task In Queue.' }]));
    }
    return jsonResponse(
      envelope([{ id, status_code: 20000, result: [RESULTS[endpoint as string]] }], 0),
    );
  });
  const fetchProvider = createFetchProvider({
    fetch,
    apiBase: 'https://api.example.test',
    hasHostPermission: async () => true,
  });
  const alarms = { create: vi.fn(), clear: vi.fn() };
  const store = createMemoryAuditStore();
  let n = 0;
  const audits = createAuditsModule({
    store,
    dataForSeo: async () => createDataForSeoClient(fetchProvider, DFS_SECRET),
    alarms,
    now: () => 1_000_000,
    newId: () => `job${++n}`,
  });
  const session = createStorageArea();
  const browserData = createBrowserDataModule({ session, now: () => 1 });
  const route = createPageModules([audits.pageModule, browserData.pageModule]);
  const send = (m: unknown) => (route(m) ?? Promise.resolve(null)) as Promise<Reply | null>;
  return {
    send,
    requests,
    alarms,
    store,
    audits,
    browserData,
    session,
    finishPolling: () => {
      pending = 0;
    },
  };
}

const LOCATION = '-23.5617000,-46.6559000';

function paramsOf(kind: AuditParams['kind'], extra: Partial<AuditParams> = {}): AuditParams {
  return {
    kind,
    targets: [{ name: 'Padaria Lua', cid: '222' }],
    locationCoordinate: LOCATION,
    languageCode: 'pt',
    depth: 100,
    ...extra,
  };
}

async function runFlow(params: AuditParams) {
  const t = setup();
  const estimate = (await t.send({ type: 'audits/estimate', params })) as Reply;
  expect(estimate.ok).toBe(true);
  const { estimatedCost } = estimate.data as { estimatedCost: number };
  const started = (await t.send({
    type: 'audits/start',
    params,
    confirmedCost: estimatedCost,
  })) as Reply;
  expect(started.ok).toBe(true);
  const job = started.data as AuditJob;
  expect(job.status).toBe('waiting');
  expect(t.alarms.create).toHaveBeenCalledWith(AUDITS_ALARM, {
    delayInMinutes: 1,
    periodInMinutes: 1,
  });
  // First tick: DataForSEO still queues the task.
  await t.audits.engine.poll();
  expect((await t.store.get(job.id))?.status).toBe('waiting');
  expect(t.alarms.clear).not.toHaveBeenCalled();
  // Next tick: results are ready.
  t.finishPolling();
  await t.audits.engine.poll();
  const done = (await t.send({ type: 'audits/get', jobId: job.id })) as Reply;
  expect(t.alarms.clear).toHaveBeenCalledWith(AUDITS_ALARM);
  return { ...t, estimatedCost, job: done.data as AuditJob };
}

describe('DataForSEO audits', () => {
  it('reviews: estimate before, task_post + polling, real cost after, no reviewer identity', async () => {
    const params = paramsOf('reviews');
    const { job, requests, estimatedCost, send } = await runFlow(params);
    expect(estimatedCost).toBe(estimateAuditCost(params));
    expect(estimatedCost).toBe(0.0075); // 100 reviews = 10 blocks of 10 at $0.00075
    expect(job.status).toBe('done');
    expect(job.actualCost).toBe(0.0123);
    const post = requests.find((r) => r.url.endsWith('/business_data/google/reviews/task_post'));
    expect(JSON.parse(post?.body ?? '[]')).toEqual([
      {
        keyword: 'cid:222',
        location_coordinate: LOCATION,
        language_code: 'pt',
        priority: 1,
        depth: 100,
        tag: '0',
      },
    ]);
    expect(requests.filter((r) => r.url.includes('/reviews/task_get/task-reviews-0'))).toHaveLength(
      2,
    );
    expect(job.tasks[0]?.profile).toEqual({ title: 'Padaria Lua', rating: 4.4, reviewsCount: 321 });
    expect(job.tasks[0]?.reviews).toEqual([
      {
        id: 'dfs-r1',
        rating: 5,
        date: '2026-10-01',
        dateApproximate: false,
        text: 'Ótimo pão',
        ownerResponse: { text: 'Obrigado!', date: '2026-10-02', dateApproximate: false },
        localGuide: true,
        authorReviewCount: 40,
      },
      { id: 'dfs-r2', rating: 2, date: '2026-09-01', dateApproximate: false },
    ]);
    const exported = (await send({ type: 'audits/export', jobId: job.id })) as Reply;
    const file = exported.data as AuditExport;
    expect(file.format).toBe(AUDIT_EXPORT_FORMAT);
    expect(file.source).toBe('dataforseo');
    const text = JSON.stringify(file);
    for (const leaked of ['Real Reviewer Name', 'contrib/123', 'photo.jpg', 'task-reviews-0']) {
      expect(text).not.toContain(leaked);
    }
  });

  it('updates: business plus competitors, cost summed per target', async () => {
    const params = paramsOf('updates', {
      depth: 20,
      targets: [
        { name: 'Padaria Lua', cid: '222' },
        { name: 'Padaria Sol' },
        { name: 'Pão Bom', cid: '333' },
      ],
    });
    const { job, requests, estimatedCost } = await runFlow(params);
    // (0.0015 + 2 × 0.00075) per target.
    expect(estimatedCost).toBe(0.009);
    const body = JSON.parse(
      requests.find((r) => r.url.endsWith('/my_business_updates/task_post'))?.body ?? '[]',
    ) as Array<{ keyword: string }>;
    expect(body.map((t) => t.keyword)).toEqual(['cid:222', 'Padaria Sol', 'cid:333']);
    expect(job.tasks).toHaveLength(3);
    expect(job.tasks[0]?.posts).toEqual([
      {
        id: 'p1',
        date: '2026-11-01',
        dateApproximate: false,
        text: 'Weekend brunch!',
        hasLink: true,
        hasMedia: true,
        ctaType: 'book',
      },
      {
        id: 'p2',
        date: '2026-10-10',
        dateApproximate: false,
        text: 'Novidade',
        hasLink: false,
        hasMedia: false,
      },
    ]);
    expect(JSON.stringify(job)).not.toContain('Owner Name');
  });

  it('business info (Local Scan enrichment): one task per result, no depth', async () => {
    const params = paramsOf('business_info', {
      targets: [{ name: 'Padaria Sol', cid: '111' }, { name: 'Padaria Lua' }],
    });
    const { job, requests, estimatedCost } = await runFlow(params);
    expect(estimatedCost).toBe(0.003);
    const body = JSON.parse(
      requests.find((r) => r.url.endsWith('/my_business_info/task_post'))?.body ?? '[]',
    ) as Array<Record<string, unknown>>;
    expect(body[0]).not.toHaveProperty('depth');
    expect(job.tasks[0]?.info).toEqual({
      title: 'Padaria Sol',
      category: 'Bakery',
      additionalCategories: ['Café', 'Pastry shop'],
      cid: '111',
      placeId: 'ChIJsol',
      rating: 4.7,
      reviewsCount: 88,
      website: 'https://sol.example',
      phone: '+55 11 0000-0000',
      address: 'Rua Inventada, 1',
      isClaimed: true,
      attributes: ['has_takeout', 'has_delivery'],
      lat: -23.5,
      lng: -46.6,
    });
  });

  it('refuses to start when the confirmed cost no longer matches', async () => {
    const { send, requests } = setup();
    await expect(
      send({ type: 'audits/start', params: paramsOf('reviews'), confirmedCost: 0.001 }),
    ).resolves.toEqual({ ok: false, error: 'estimate_changed' });
    expect(requests).toHaveLength(0);
  });

  it('keeps waiting while the vault is locked and resumes later', async () => {
    const t = setup({ pendingPolls: 0 });
    const params = paramsOf('reviews');
    const started = (await t.send({
      type: 'audits/start',
      params,
      confirmedCost: estimateAuditCost(params),
    })) as Reply;
    const id = (started.data as AuditJob).id;
    const locked = createAuditsModule({
      store: t.store,
      dataForSeo: async () => {
        throw Object.assign(new Error('locked'), { code: 'vault_locked' });
      },
      alarms: t.alarms,
      now: () => 1_000_000,
      newId: () => 'x',
    });
    await locked.engine.poll();
    expect(await t.store.get(id)).toMatchObject({ status: 'waiting', error: 'vault_locked' });
    await t.audits.engine.poll();
    const job = await t.store.get(id);
    expect(job?.status).toBe('done');
    expect(job?.error).toBeUndefined();
  });

  it('a DataForSEO export never includes data read in the browser (which has its own export)', async () => {
    const t = setup({ pendingPolls: 0 });
    const marker = 'BROWSER-ONLY-REVIEW-TEXT';
    const url = 'https://www.google.com/maps/place/Padaria+Lua/@-23.56,-46.65,17z';
    await t.browserData.onReviewsLoaded(7, url, [
      { id: 'browser-r1', rating: 5, dateApproximate: true, text: marker },
    ]);
    await t.browserData.onPostsLoaded(7, url, [
      { text: `${marker} post`, dateApproximate: false, hasLink: false, hasMedia: false },
    ]);
    const loaded = (await t.send({ type: 'browser-data/reviews', tabId: 7 })) as Reply;
    expect(JSON.stringify(loaded.data)).toContain(marker);
    // Browser data is exported by its own route, by the user, without any author identity
    // (see browser-data-setup.test.ts); it never rides along a DataForSEO export.
    const own = (await t.send({
      type: 'browser-data/export',
      kind: 'reviews',
      format: 'json',
      tabId: 7,
    })) as Reply;
    expect(own.ok).toBe(true);
    expect(JSON.stringify(own.data)).toContain(marker);
    expect(JSON.parse((own.data as { text: string }).text)).toMatchObject({ source: 'browser' });
    const params = paramsOf('reviews');
    const started = (await t.send({
      type: 'audits/start',
      params,
      confirmedCost: estimateAuditCost(params),
    })) as Reply;
    const id = (started.data as AuditJob).id;
    await t.audits.engine.poll();
    const exported = (await t.send({ type: 'audits/export', jobId: id })) as Reply;
    expect(exported.ok).toBe(true);
    expect(JSON.stringify(exported.data)).not.toContain(marker);
    expect(JSON.stringify(exported.data)).not.toContain('browser-r1');
    // An unfinished job cannot be exported either.
    const second = (await t.send({
      type: 'audits/start',
      params,
      confirmedCost: estimateAuditCost(params),
    })) as Reply;
    await expect(
      t.send({ type: 'audits/export', jobId: (second.data as AuditJob).id }),
    ).resolves.toEqual({ ok: false, error: 'not_finished' });
  });

  it('browser data resets on another place and is removed with the tab', async () => {
    const t = setup();
    const a = 'https://www.google.com/maps/place/A/@1,2,15z';
    const b = 'https://www.google.com/maps/place/B/@1,2,15z';
    await t.browserData.onReviewsLoaded(3, a, [{ id: 'r1', rating: 4, dateApproximate: false }]);
    await t.browserData.onReviewsLoaded(3, a, [{ id: 'r2', rating: 3, dateApproximate: false }]);
    let data = (await t.send({ type: 'browser-data/reviews', tabId: 3 })) as Reply;
    expect((data.data as { reviews: unknown[] }).reviews).toHaveLength(2);
    await t.browserData.onReviewsLoaded(3, b, [{ id: 'r9', rating: 1, dateApproximate: false }]);
    data = (await t.send({ type: 'browser-data/reviews', tabId: 3 })) as Reply;
    expect((data.data as { reviews: Array<{ id: string }> }).reviews.map((r) => r.id)).toEqual([
      'r9',
    ]);
    await t.browserData.onTabRemoved(3);
    expect(t.session.data.has('loaded:3')).toBe(false);
  });
});
