import type { ReviewItem } from '@gbp/shared';
import { estimateGeogridCost } from '@gbp/shared';
import { describe, expect, it, vi } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import {
  REPORT_NOW,
  REPORT_PLACE,
  REPORT_SCAN,
  REPORT_SCAN_LATER,
  REPORT_VISIBILITY,
  REPORT_WEBSITE,
  makeAuditJob,
  makePosts,
  makeReviews,
  reportPayloads,
} from '@/test/report-fixtures';
import type { GeogridJob } from '../messaging/geogrid-messages';
import { ModuleError, createModuleClient, type ModuleClient } from '../messaging/module-client';
import {
  REPORT_POSTS_MAX,
  REPORT_REVIEWS_MAX,
  ReportPayloadSchema,
  ReportScanSchema,
  ReviewsReportDataSchema,
  PostsReportDataSchema,
  ReportTeleportSchema,
} from '../messaging/report-messages';
import {
  EMPTY_REPORT_HEADER,
  REPORT_HEADER_KEY,
  loadReportHeader,
  saveReportHeader,
} from './header';
import {
  REPORT_KINDS,
  buildPostsData,
  buildReviewsData,
  businessOf,
  docFromAudit,
  docFromEntry,
  documentTitle,
  loadReportDoc,
  localIsoDate,
  reportTypeLabel,
  scanFromJob,
  scanFromRecord,
  teleportFromStatus,
} from './model';
import { createReportOpener } from './open';

describe('reviews and updates as printed', () => {
  it('computes the metrics over every review and keeps the most recent ones in full', () => {
    const reviews = makeReviews(REPORT_REVIEWS_MAX + 50);
    // Hand them over oldest first: the report still lists the newest first.
    const data = buildReviewsData([...reviews].reverse(), REPORT_NOW);
    expect(ReviewsReportDataSchema.safeParse(data).success).toBe(true);
    expect(data.total).toBe(250);
    expect(data.metrics.count).toBe(250);
    expect(data.reviews).toHaveLength(REPORT_REVIEWS_MAX);
    expect(data.reviews[0]?.id).toBe('r0');
    expect(data.reviews.at(-1)?.id).toBe('r199');
    const dates = data.reviews.map((r) => r.date!);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('never lets an author name or photo through, even on objects that carry one', () => {
    const tainted = makeReviews(5).map((r) => ({
      ...r,
      authorName: 'Maria Real Person',
      authorPhoto: 'https://lh3.example.invalid/photo.jpg',
      authorReviewCount: 12,
    })) as ReviewItem[];
    const data = buildReviewsData(tainted, REPORT_NOW);
    const text = JSON.stringify(data);
    expect(text).not.toContain('Maria Real Person');
    expect(text).not.toContain('photo.jpg');
    // The count of reviews an author wrote only feeds a metric; it is not printed per review.
    expect(data.metrics.avgAuthorReviews).toBe(12);
    expect(data.reviews.every((r) => !('authorReviewCount' in r))).toBe(true);
    expect(Object.keys(data.reviews[0]!).sort()).toEqual(
      [
        'date',
        'dateApproximate',
        'id',
        'localGuide',
        'ownerResponse',
        'photoCount',
        'rating',
      ].sort(),
    );
  });

  it('puts undated reviews last, in the order they came', () => {
    const data = buildReviewsData(
      [
        { id: 'a', rating: 5, dateApproximate: false },
        { id: 'b', rating: 4, dateApproximate: false, date: '2026-01-02' },
        { id: 'c', rating: 3, dateApproximate: false },
        { id: 'd', rating: 2, dateApproximate: false, date: '2026-03-01' },
      ],
      REPORT_NOW,
    );
    expect(data.reviews.map((r) => r.id)).toEqual(['d', 'b', 'a', 'c']);
  });

  it('summarizes updates the same way', () => {
    const data = buildPostsData(makePosts(REPORT_POSTS_MAX + 20).reverse(), REPORT_NOW);
    expect(PostsReportDataSchema.safeParse(data).success).toBe(true);
    expect(data.total).toBe(120);
    expect(data.metrics.count).toBe(120);
    expect(data.posts).toHaveLength(REPORT_POSTS_MAX);
    expect(data.posts[0]?.id).toBe('p0');
    expect('timeline' in data.metrics).toBe(false);
    expect(data.metrics.ctas).toEqual([{ cta: 'order', count: 40 }]);
  });
});

describe('scans as printed', () => {
  it('turns a saved scan into a complete printed scan', () => {
    const scan = scanFromRecord(REPORT_SCAN);
    expect(ReportScanSchema.safeParse(scan).success).toBe(true);
    expect(scan).toMatchObject({
      keyword: 'pizza',
      gridSize: 3,
      complete: true,
      estimatedCost: REPORT_SCAN.estimatedCost,
    });
    expect(scan.points).toHaveLength(9);
    expect(scan.points.every((p) => !('cost' in p))).toBe(true);
  });

  it('prints the keyword on screen of a running job, pending points included', () => {
    const params = {
      target: { name: 'Joe Pizza', cid: '42', lat: 40.71, lng: -73.99 },
      keywords: ['pizza', 'pizza delivery'],
      gridSize: 3 as const,
      spacing: { value: 0.5, unit: 'mi' as const },
      zoom: 15,
      mode: 'live' as const,
      languageCode: 'en',
      device: 'desktop' as const,
      depth: 20,
    };
    const job: GeogridJob = {
      id: 'j1',
      createdAt: REPORT_NOW,
      updatedAt: REPORT_NOW,
      status: 'running',
      params,
      estimatedCost: estimateGeogridCost(3, 'live', 2),
      actualCost: 0.004,
      scanIds: [],
      points: [0, 1].flatMap((k) =>
        Array.from({ length: 9 }, (_, i) => ({
          k,
          row: Math.floor(i / 3),
          col: i % 3,
          lat: 40.7 + Math.floor(i / 3) * 0.01,
          lng: -74 + (i % 3) * 0.01,
          status: k === 1 && i < 2 ? ('done' as const) : ('pending' as const),
          rank: k === 1 && i < 2 ? i + 1 : null,
          top3: [],
          cost: 0.002,
          attempts: 1,
          taskId: 'secret-task-id',
        })),
      ),
    };
    const second = scanFromJob(job, 1)!;
    expect(ReportScanSchema.safeParse(second).success).toBe(true);
    expect(second).toMatchObject({ keyword: 'pizza delivery', complete: false });
    expect(second.points.filter((p) => p.status === 'done')).toHaveLength(2);
    expect(JSON.stringify(second)).not.toContain('secret-task-id');
    expect(scanFromJob({ ...job, status: 'done' }, 0)).toMatchObject({
      keyword: 'pizza',
      complete: true,
    });
    expect(scanFromJob(job, 5)).toBeNull();
  });
});

describe('rank check as printed', () => {
  const target = { name: 'Joe Pizza', lat: 40.71, lng: -73.99 };
  it('needs a result, and leaves tab ids and URLs out', () => {
    expect(teleportFromStatus(target, null)).toBeNull();
    const waiting = {
      id: 's',
      tabId: 99,
      keyword: 'pizza',
      lat: 40.7,
      lng: -74,
      zoom: 15,
      url: 'https://www.google.com/maps/search/pizza/@40.7,-74,15z',
      target,
      startedAt: REPORT_NOW,
    };
    expect(teleportFromStatus(target, { session: waiting })).toBeNull();
    const teleport = teleportFromStatus(target, {
      session: { ...waiting, result: { rank: 4, loaded: 20, matchedBy: 'cid', at: REPORT_NOW } },
    })!;
    expect(ReportTeleportSchema.safeParse(teleport).success).toBe(true);
    expect(teleport.single?.result?.rank).toBe(4);
    const text = JSON.stringify(teleport);
    expect(text).not.toContain('tabId');
    expect(text).not.toContain('google.com');
  });
});

describe('document title', () => {
  it('is "<business> – <report type> – <YYYY-MM-DD>"', () => {
    expect(
      documentTitle({ business: { name: 'Padaria Lua' }, kind: 'geogrid', createdAt: REPORT_NOW }),
    ).toBe('Padaria Lua – Geogrid scan – 2026-11-18');
    expect(
      documentTitle({
        business: { name: '  Joe\n  Pizza ' },
        kind: 'basic_audit',
        createdAt: REPORT_NOW,
      }),
    ).toBe('Joe Pizza – Basic Audit – 2026-11-18');
    expect(localIsoDate(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05');
  });

  it('has a label for every kind of report', () => {
    const labels = REPORT_KINDS.map(reportTypeLabel);
    expect(new Set(labels).size).toBe(REPORT_KINDS.length);
    expect(labels).toContain('Review Audit');
    expect(labels).toContain('AI visibility check');
  });

  it('takes the name and address of the header from the profile', () => {
    expect(businessOf(REPORT_PLACE)).toEqual({
      name: 'Padaria Lua',
      address: 'Rua das Flores, 123 - Bela Vista, São Paulo - SP',
    });
    expect(businessOf({ name: 'Joe Pizza', address: '  ' })).toEqual({ name: 'Joe Pizza' });
  });
});

describe('documents', () => {
  it('builds one from every handed-over payload', () => {
    for (const [type, payload] of Object.entries(reportPayloads())) {
      const doc = docFromEntry({
        createdAt: REPORT_NOW,
        expiresAt: REPORT_NOW + 1,
        payload: ReportPayloadSchema.parse(payload),
      });
      expect(doc.kind, type).toBe(type);
      expect(doc.business.name.length).toBeGreaterThan(0);
      expect(documentTitle(doc)).toMatch(/ – \d{4}-\d{2}-\d{2}$/);
    }
    const scan = docFromEntry({
      createdAt: REPORT_NOW,
      expiresAt: REPORT_NOW + 1,
      payload: { ...reportPayloads().local_scan, target: null } as never,
    });
    expect(scan.business.name).toBe('Local search results');
  });

  it('builds one from a finished DataForSEO audit, by what it fetched', () => {
    const reviews = docFromAudit(makeAuditJob('reviews'), REPORT_NOW);
    expect(reviews).toMatchObject({
      kind: 'reviews',
      business: { name: 'Padaria Lua' },
      origin: { source: 'dataforseo', estimatedCost: 0.0075, actualCost: 0.0071 },
      data: { total: 12 },
    });
    const posts = docFromAudit(makeAuditJob('updates'), REPORT_NOW);
    if (posts.kind !== 'posts') throw new Error('expected posts');
    expect(posts.data.total).toBe(6);
    expect(
      posts.data.comparison?.map((r) => [r.name, r.isTarget, r.metrics?.count ?? null]),
    ).toEqual([
      ['Padaria Lua', true, 6],
      ['Pão Dourado', false, 3],
      ['Forno Velho', false, null],
    ]);
    expect(docFromAudit(makeAuditJob('business_info'), REPORT_NOW).kind).toBe('business_info');
    expect(() => docFromAudit(makeAuditJob('reviews', { status: 'waiting' }), REPORT_NOW)).toThrow(
      new ModuleError('not_finished'),
    );
  });
});

/** A module client whose routes answer from the given records. */
function fakeClient(over: Record<string, unknown> = {}): ModuleClient {
  const replies: Record<string, unknown> = {
    'history/get:scan-1': REPORT_SCAN,
    'history/get:scan-2': REPORT_SCAN_LATER,
    'audits/get:job-reviews': makeAuditJob('reviews'),
    'audits/get:job-business_info': makeAuditJob('business_info'),
    'browser-data/snapshot:s1': {
      id: 's1',
      kind: 'reviews',
      savedAt: REPORT_NOW - 86_400_000,
      place: { name: 'Padaria Lua', cid: '1' },
      placeKey: 'cid:1',
      url: 'https://www.google.com/maps/place/x',
      count: 4,
      reviews: makeReviews(4),
    },
    'website/list': [REPORT_WEBSITE],
    'ai-visibility/list': [REPORT_VISIBILITY],
    ...over,
  };
  return createModuleClient(async (m) => {
    const msg = m as { type: string; id?: string; jobId?: string; key?: string };
    const key = [msg.type, msg.id ?? msg.jobId ?? msg.key].filter(Boolean).join(':');
    if (!(key in replies)) return { ok: false, error: 'not_found' };
    const data = replies[key];
    return typeof data === 'string' ? { ok: false, error: data } : { ok: true, data };
  });
}

describe('loading a report by reference', () => {
  it('reads stored reports through the routes of the side panel', async () => {
    const client = fakeClient();
    await expect(
      loadReportDoc({ kind: 'scan', id: 'scan-1' }, client, REPORT_NOW),
    ).resolves.toMatchObject({
      kind: 'geogrid',
      business: { name: 'Joe Pizza' },
      scan: { keyword: 'pizza', complete: true },
    });
    const compare = await loadReportDoc({ kind: 'compare', a: 'scan-2', b: 'scan-1' }, client, 1);
    if (compare.kind !== 'geogrid_compare') throw new Error('expected a comparison');
    // Ordered by date whatever the order asked for.
    expect(compare.comparison.before.id).toBe('scan-1');
    expect(compare.comparison.after.id).toBe('scan-2');
    expect(compare.createdAt).toBe(REPORT_SCAN_LATER.createdAt);

    await expect(
      loadReportDoc({ kind: 'audit', id: 'job-reviews' }, client, REPORT_NOW),
    ).resolves.toMatchObject({ kind: 'reviews', origin: { source: 'dataforseo' } });
    await expect(
      loadReportDoc({ kind: 'snapshot', id: 's1' }, client, REPORT_NOW),
    ).resolves.toMatchObject({
      kind: 'reviews',
      business: { name: 'Padaria Lua' },
      origin: { source: 'saved', savedAt: REPORT_NOW - 86_400_000 },
      data: { total: 4 },
    });
    await expect(loadReportDoc({ kind: 'website', id: 'w1' }, client, 1)).resolves.toMatchObject({
      kind: 'website',
      business: { name: 'Padaria Lua', address: REPORT_WEBSITE.profile.address },
      audit: { score: 72 },
    });
    await expect(loadReportDoc({ kind: 'visibility', id: 'v1' }, client, 1)).resolves.toMatchObject(
      { kind: 'ai_visibility', check: { keyword: 'bakery' } },
    );
  });

  it('reads a handed-over report by its key, and its stored enrichment by id', async () => {
    const key = 'd'.repeat(32);
    const entry = (payload: unknown) => ({
      createdAt: REPORT_NOW,
      expiresAt: REPORT_NOW + 600_000,
      payload,
    });
    const client = fakeClient({
      [`report/get:${key}`]: entry({
        ...reportPayloads().local_scan,
        enrichJobId: 'job-business_info',
      }),
    });
    const doc = await loadReportDoc({ kind: 'temp', key }, client, REPORT_NOW);
    if (doc.kind !== 'local_scan') throw new Error('expected a local scan');
    expect(doc.places).toHaveLength(3);
    expect(doc.enrichment?.id).toBe('job-business_info');

    // The enrichment was deleted meanwhile: the scan is printed without it.
    const gone = fakeClient({
      [`report/get:${key}`]: entry({ ...reportPayloads().local_scan, enrichJobId: 'deleted' }),
    });
    const plain = await loadReportDoc({ kind: 'temp', key }, gone, REPORT_NOW);
    expect(plain.kind === 'local_scan' && plain.enrichment).toBeFalsy();
  });

  it('fails with the code of the route: refused, expired, deleted', async () => {
    const key = 'd'.repeat(32);
    const locked = fakeClient({
      'history/get:scan-1': 'too_large',
      'website/list': 'too_large',
      [`report/get:${key}`]: 'too_large',
    });
    for (const ref of [
      { kind: 'scan', id: 'scan-1' },
      { kind: 'website', id: 'w1' },
      { kind: 'temp', key },
    ] as const) {
      await expect(loadReportDoc(ref, locked, 1), ref.kind).rejects.toMatchObject({
        code: 'too_large',
      });
    }
    const client = fakeClient();
    await expect(loadReportDoc({ kind: 'temp', key }, client, 1)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(loadReportDoc({ kind: 'website', id: 'nope' }, client, 1)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      loadReportDoc({ kind: 'visibility', id: 'nope' }, client, 1),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(loadReportDoc({ kind: 'scan', id: 'nope' }, client, 1)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('opening a report', () => {
  it('opens a stored report by reference without touching the registry', async () => {
    const put = vi.fn();
    const openHash = vi.fn();
    const open = createReportOpener({ report: { put, get: vi.fn() } } as never, openHash);
    await open({ ref: { kind: 'scan', id: 'scan-1' } });
    expect(openHash).toHaveBeenCalledWith('kind=scan&id=scan-1');
    await open({ ref: { kind: 'snapshot', id: 's1' }, options: { list: false } });
    expect(openHash).toHaveBeenLastCalledWith('kind=snapshot&id=s1&list=0');
    expect(put).not.toHaveBeenCalled();
  });

  it('hands a payload to the service worker and opens the key it gets back', async () => {
    const key = '1'.repeat(32);
    const put = vi.fn(async () => ({ key, expiresAt: 1 }));
    const openHash = vi.fn();
    const open = createReportOpener({ report: { put, get: vi.fn() } } as never, openHash);
    const payload = reportPayloads().basic_audit;
    await open({ payload });
    expect(put).toHaveBeenCalledWith(payload);
    expect(openHash).toHaveBeenCalledWith(`kind=temp&key=${key}`);
  });

  it('checks the payload before it leaves the panel', async () => {
    const put = vi.fn();
    const openHash = vi.fn();
    const open = createReportOpener({ report: { put, get: vi.fn() } } as never, openHash);
    await expect(
      open({ payload: { type: 'basic_audit', place: { name: '' } } as never }),
    ).rejects.toMatchObject({ code: 'invalid_report' });
    expect(put).not.toHaveBeenCalled();
    expect(openHash).not.toHaveBeenCalled();
    // A refused hand-over opens nothing.
    const refused = createReportOpener(
      {
        report: {
          put: async () => {
            throw new ModuleError('too_large');
          },
          get: vi.fn(),
        },
      } as never,
      openHash,
    );
    await expect(refused({ payload: reportPayloads().geogrid })).rejects.toMatchObject({
      code: 'too_large',
    });
    expect(openHash).not.toHaveBeenCalled();
  });
});

describe('report header (white label)', () => {
  it('is empty until set, and stays on the device', async () => {
    const local = createStorageArea();
    expect(await loadReportHeader(local)).toEqual(EMPTY_REPORT_HEADER);
    const saved = await saveReportHeader(local, {
      author: '  Lua   Local SEO\n',
      contact: 'hello@lualocal.example · +55 11 5555-0100',
    });
    expect(saved).toEqual({
      author: 'Lua Local SEO',
      contact: 'hello@lualocal.example · +55 11 5555-0100',
    });
    expect(local.data.get(REPORT_HEADER_KEY)).toEqual(saved);
    expect(await saveReportHeader(local, { contact: '' })).toEqual({
      author: 'Lua Local SEO',
      contact: '',
    });
  });

  it('keeps one line of text of a sane length, whatever is stored', async () => {
    const local = createStorageArea({
      [REPORT_HEADER_KEY]: {
        author: 'A'.repeat(500),
        contact: 42,
        logo: 'data:image/png;base64,AA',
      },
    });
    const header = await loadReportHeader(local);
    expect(header.author).toHaveLength(120);
    expect(header.contact).toBe('');
    expect(header).not.toHaveProperty('logo');
    expect(await loadReportHeader(createStorageArea({ [REPORT_HEADER_KEY]: 'garbage' }))).toEqual(
      EMPTY_REPORT_HEADER,
    );
  });
});
