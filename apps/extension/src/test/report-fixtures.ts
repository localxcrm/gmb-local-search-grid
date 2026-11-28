import type { PlaceDetails, PostItem, ReviewItem } from '@gbp/shared';
import type { AuditJob } from '@/lib/messaging/audit-messages';
import type { ReportPayload } from '@/lib/messaging/report-messages';
import type { VisibilityCheck } from '@/lib/messaging/visibility-messages';
import type { WebsiteAudit } from '@/lib/messaging/website-messages';
import { buildPostsData, buildReviewsData, scanFromRecord } from '@/lib/report/model';
import { makeScan } from './scan-fixture';

/** Synthetic data for the PDF report tests. Midday UTC, so the local date is the same everywhere. */
export const REPORT_NOW = Date.UTC(2026, 10, 18, 12, 0, 0);

export const REPORT_PLACE: PlaceDetails = {
  name: 'Padaria Lua',
  primaryCategory: 'Bakery',
  categories: ['Bakery', 'Coffee shop'],
  placeId: 'ChIJSyntheticPadariaLua0001',
  cid: '16406829232824261652',
  featureId: '0x94ce59c8da0aa315:0xe3b1a6c1d2f3a4b5',
  kgId: '/g/11synthetic01',
  lat: -23.5617,
  lng: -46.6559,
  address: 'Rua das Flores, 123 - Bela Vista, São Paulo - SP',
  phone: '+55 11 5555-0100',
  website: 'https://padarialua.example/',
  rating: 4.6,
  reviewCount: 128,
};

/** `count` reviews, one per day going back from `REPORT_NOW`; every third one answered. */
export function makeReviews(count: number): ReviewItem[] {
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(REPORT_NOW - i * 86_400_000).toISOString().slice(0, 10);
    return {
      id: `r${i}`,
      rating: (i % 5) + 1,
      date,
      dateApproximate: i % 4 === 0,
      // Every seventh review is a rating without text.
      ...(i % 7 === 0 ? {} : { text: `Great sourdough bread and friendly service, visit ${i}` }),
      ...(i % 3 === 0
        ? {
            ownerResponse: {
              text: `Thank you for visit ${i}`,
              date,
              dateApproximate: false,
            },
          }
        : {}),
      localGuide: i % 2 === 0,
      photoCount: i % 5 === 0 ? 2 : 0,
    };
  });
}

export function makePosts(count: number): PostItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    date: new Date(REPORT_NOW - i * 7 * 86_400_000).toISOString().slice(0, 10),
    dateApproximate: false,
    text: `Weekly special number ${i}: fresh croissants`,
    hasLink: i % 2 === 0,
    hasMedia: true,
    ...(i % 3 === 0 ? { ctaType: 'order' as const } : {}),
  }));
}

export const REPORT_SCAN = makeScan('scan-1', REPORT_NOW - 86_400_000, [
  1,
  2,
  4,
  12,
  null,
  'failed',
  3,
  3,
  25,
]);
export const REPORT_SCAN_LATER = makeScan('scan-2', REPORT_NOW, [1, 1, 2, 15, 9, 6, 3, 4, null]);

export const REPORT_WEBSITE: WebsiteAudit = {
  id: 'w1',
  createdAt: REPORT_NOW,
  url: 'https://padarialua.example/',
  finalUrl: 'https://padarialua.example/',
  pages: [
    { url: 'https://padarialua.example/', status: 'ok', bytes: 12_000 },
    { url: 'https://padarialua.example/contact', status: 'skipped', reason: 'timeout', bytes: 0 },
  ],
  profile: {
    name: 'Padaria Lua',
    address: 'Rua das Flores, 123 - Bela Vista, São Paulo - SP',
    phone: '+55 11 5555-0100',
    primaryCategory: 'Bakery',
    city: 'São Paulo',
  },
  score: 72,
  checks: [
    { id: 'nap.name', group: 'nap', status: 'pass', weight: 10, found: 'Padaria Lua' },
    {
      id: 'nap.phone',
      group: 'nap',
      status: 'warn',
      weight: 10,
      found: '+55 11 5555-0199',
      expected: '+55 11 5555-0100',
      note: 'call_tracking',
    },
    { id: 'title.city', group: 'relevance', status: 'fail', weight: 5, expected: 'São Paulo' },
    { id: 'hours', group: 'hours', status: 'na', weight: 0, note: 'profile_hours_unavailable' },
    { id: 'https', group: 'quality', status: 'pass', weight: 5 },
  ],
  fixes: ['title.city', 'nap.phone'],
  site: {
    title: 'Padaria Lua — fresh bread every day',
    metaDescription: null,
    h1: ['Padaria Lua'],
    phones: ['+55 11 5555-0199'],
    schemaTypes: ['Bakery'],
    hours: ['Mo 07:00-19:00'],
    social: ['instagram.com/padarialua'],
  },
};

export const REPORT_VISIBILITY: VisibilityCheck = {
  id: 'v1',
  createdAt: REPORT_NOW,
  profileName: 'Padaria Lua',
  keyword: 'bakery',
  city: 'São Paulo',
  runsPerProvider: 2,
  providers: [
    {
      provider: 'openai',
      model: 'gpt-4o-mini',
      stats: { runs: 2, completed: 2, mentions: 1, avgPosition: 3 },
      runs: [
        { names: ['Pão Dourado', 'Forno Velho', 'Padaria Lua'], position: 3 },
        { names: ['Pão Dourado', 'Forno Velho'], position: null },
      ],
    },
  ],
  overall: { runs: 2, completed: 2, mentions: 1, avgPosition: 3 },
  competitors: [
    { name: 'Pão Dourado', count: 2, avgPosition: 1 },
    { name: 'Forno Velho', count: 2, avgPosition: 2 },
  ],
};

export function makeAuditJob(
  kind: AuditJob['params']['kind'],
  over: Partial<AuditJob> = {},
): AuditJob {
  const base = {
    id: `job-${kind}`,
    createdAt: REPORT_NOW,
    updatedAt: REPORT_NOW,
    status: 'done' as const,
    estimatedCost: 0.0075,
    actualCost: 0.0071,
  };
  const params = {
    locationCoordinate: '-23.561700,-46.655900',
    languageCode: 'pt',
    depth: 100,
  };
  if (kind === 'reviews') {
    return {
      ...base,
      params: { ...params, kind, targets: [{ name: 'Padaria Lua' }] },
      tasks: [
        {
          index: 0,
          status: 'done',
          profile: { title: 'Padaria Lua', rating: 4.6, reviewsCount: 128 },
          reviews: makeReviews(12),
        },
      ],
      ...over,
    };
  }
  if (kind === 'updates') {
    return {
      ...base,
      params: {
        ...params,
        kind,
        depth: 20,
        targets: [{ name: 'Padaria Lua' }, { name: 'Pão Dourado' }, { name: 'Forno Velho' }],
      },
      tasks: [
        { index: 0, status: 'done', profile: { title: 'Padaria Lua' }, posts: makePosts(6) },
        { index: 1, status: 'done', profile: { title: 'Pão Dourado' }, posts: makePosts(3) },
        { index: 2, status: 'failed', error: 'failed' },
      ],
      ...over,
    };
  }
  return {
    ...base,
    params: {
      ...params,
      kind,
      depth: 10,
      targets: [{ name: 'Padaria Lua' }, { name: 'Pão Dourado' }],
    },
    tasks: [
      {
        index: 0,
        status: 'done',
        info: {
          title: 'Padaria Lua',
          category: 'Bakery',
          additionalCategories: ['Coffee shop'],
          rating: 4.6,
          reviewsCount: 128,
          website: 'https://padarialua.example/',
          isClaimed: true,
          attributes: [],
        },
      },
      { index: 1, status: 'done', info: null },
    ],
    ...over,
  };
}

/** One valid hand-over payload of every type. */
export function reportPayloads(): Record<ReportPayload['type'], ReportPayload> {
  return {
    basic_audit: { type: 'basic_audit', place: REPORT_PLACE, source: 'network' },
    geogrid: { type: 'geogrid', scan: scanFromRecord(REPORT_SCAN) },
    teleport: {
      type: 'teleport',
      teleport: {
        target: { name: 'Padaria Lua', lat: -23.5617, lng: -46.6559, cid: '42' },
        single: {
          keyword: 'bakery',
          lat: -23.56,
          lng: -46.65,
          startedAt: REPORT_NOW,
          result: { rank: 4, loaded: 20, matchedBy: 'cid', at: REPORT_NOW },
        },
      },
    },
    reviews: {
      type: 'reviews',
      business: { name: REPORT_PLACE.name, address: REPORT_PLACE.address },
      data: buildReviewsData(makeReviews(12), REPORT_NOW),
    },
    posts: {
      type: 'posts',
      business: { name: REPORT_PLACE.name },
      data: buildPostsData(makePosts(6), REPORT_NOW),
    },
    local_scan: {
      type: 'local_scan',
      places: [
        REPORT_PLACE,
        {
          name: 'Pão Dourado',
          primaryCategory: 'Bakery',
          categories: ['Bakery', 'Cake shop'],
          cid: '777',
          lat: -23.56,
          lng: -46.65,
          rating: 4.2,
          reviewCount: 80,
        },
        {
          name: 'Forno Velho',
          primaryCategory: 'Bakery',
          categories: ['Bakery', 'Cake shop'],
          cid: '778',
          lat: -23.565,
          lng: -46.66,
          website: 'https://fornovelho.example/',
        },
      ],
      url: 'https://www.google.com/maps/search/bakery/@-23.56,-46.65,14z',
      target: REPORT_PLACE,
      unit: 'km',
    },
  };
}
