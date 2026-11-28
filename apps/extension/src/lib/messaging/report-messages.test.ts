import { describe, expect, it } from 'vitest';
import { REPORT_PLACE, makeReviews, reportPayloads } from '@/test/report-fixtures';
import {
  REPORT_REVIEWS_MAX,
  ReportPayloadSchema,
  ReportRefSchema,
  ReportRequestSchema,
  parseReportHash,
  reportHash,
  type ReportRef,
} from './report-messages';

const KEY = 'a'.repeat(32);

describe('report payload schema', () => {
  it('accepts one payload of every type the side panel hands over', () => {
    const payloads = reportPayloads();
    expect(Object.keys(payloads).sort()).toEqual(
      ['basic_audit', 'geogrid', 'local_scan', 'posts', 'reviews', 'teleport'].sort(),
    );
    for (const [type, payload] of Object.entries(payloads)) {
      const parsed = ReportPayloadSchema.safeParse(payload);
      expect(parsed.success, type).toBe(true);
      // What comes out is what went in: nothing of a valid payload is dropped.
      expect(parsed.data).toEqual(payload);
    }
  });

  it('refuses unknown types, unknown fields and malformed data', () => {
    const { basic_audit, geogrid, reviews, local_scan } = reportPayloads();
    const bad: unknown[] = [
      null,
      {},
      { type: 'everything' },
      { ...basic_audit, apiKey: 'sk-secret' },
      { type: 'basic_audit', place: { name: '' } },
      { ...geogrid, scan: { ...(geogrid as { scan: object }).scan, points: [] } },
      { ...geogrid, scan: { ...(geogrid as { scan: object }).scan, gridSize: 4 } },
      { ...reviews, business: { name: '' } },
      { ...reviews, business: { name: 'x', logo: 'data:image/png;base64,AAAA' } },
      { ...reviews, data: { reviews: makeReviews(3) } },
      { ...local_scan, places: [] },
      { ...local_scan, unit: 'yd' },
    ];
    for (const payload of bad) {
      expect(ReportPayloadSchema.safeParse(payload).success, JSON.stringify(payload)).toBe(false);
    }
  });

  it('drops author names and photos from reviews, whatever the sender put there', () => {
    const { reviews } = reportPayloads();
    if (reviews.type !== 'reviews') throw new Error('fixture');
    const tainted = {
      ...reviews,
      data: {
        ...reviews.data,
        reviews: reviews.data.reviews.map((r) => ({
          ...r,
          authorName: 'Maria Real Person',
          authorPhoto: 'https://lh3.example.invalid/photo.jpg',
          authorUrl: 'https://www.google.com/maps/contrib/123',
        })),
      },
    };
    const parsed = ReportPayloadSchema.parse(tainted);
    const text = JSON.stringify(parsed);
    expect(text).not.toContain('Maria Real Person');
    expect(text).not.toContain('photo.jpg');
    expect(text).not.toContain('contrib');
    expect(text).toContain('Great sourdough bread');
  });

  it('caps the reviews carried in full', () => {
    const { reviews } = reportPayloads();
    if (reviews.type !== 'reviews') throw new Error('fixture');
    const many = {
      ...reviews,
      data: { ...reviews.data, reviews: makeReviews(REPORT_REVIEWS_MAX + 1) },
    };
    expect(ReportPayloadSchema.safeParse(many).success).toBe(false);
  });
});

describe('report routes', () => {
  it('validates both routes', () => {
    const payload = reportPayloads().basic_audit;
    expect(ReportRequestSchema.safeParse({ type: 'report/put', payload }).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ type: 'report/get', key: KEY }).success).toBe(true);
    for (const bad of [
      { type: 'report/put' },
      { type: 'report/put', payload: { type: 'basic_audit' } },
      { type: 'report/get' },
      { type: 'report/get', key: 'short' },
      { type: 'report/get', key: `${KEY}0` },
      { type: 'report/get', key: 'G'.repeat(32) },
      { type: 'report/get', key: '../session/vault' },
      { type: 'report/list' },
    ]) {
      expect(ReportRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('report references (the hash of report.html)', () => {
  const refs: ReportRef[] = [
    { kind: 'temp', key: KEY },
    { kind: 'scan', id: 'a1b2-c3' },
    { kind: 'compare', a: 'scan-1', b: 'scan-2' },
    { kind: 'audit', id: 'job 1/x' },
    { kind: 'snapshot', id: 's1' },
    { kind: 'website', id: 'w1' },
    { kind: 'visibility', id: 'v1' },
  ];

  it('round-trips every kind of reference', () => {
    for (const ref of refs) {
      expect(parseReportHash(`#${reportHash(ref)}`)).toEqual({ ref, options: { list: true } });
      expect(parseReportHash(reportHash(ref, { list: false }))).toEqual({
        ref,
        options: { list: false },
      });
    }
    expect(reportHash({ kind: 'scan', id: 'x' })).toBe('kind=scan&id=x');
    expect(reportHash({ kind: 'scan', id: 'x' }, { list: false })).toBe('kind=scan&id=x&list=0');
  });

  it('refuses what is not a reference', () => {
    for (const hash of [
      '',
      '#',
      '#kind=scan',
      '#kind=temp&key=nothex',
      '#kind=everything&id=1',
      '#kind=scan&id=1&extra=2',
      `#kind=scan&id=${'x'.repeat(65)}`,
      '#id=1',
    ]) {
      expect(parseReportHash(hash), hash).toBeNull();
    }
    expect(ReportRefSchema.safeParse({ kind: 'compare', a: 'only-one' }).success).toBe(false);
  });

  it('never carries report data, only an id or a key', () => {
    const hash = reportHash({ kind: 'temp', key: KEY });
    expect(hash).toBe(`kind=temp&key=${KEY}`);
    expect(hash).not.toContain(REPORT_PLACE.name);
  });
});
