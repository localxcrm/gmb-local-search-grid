import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { canCompare, compareScans, scanTimeline } from './compare';
import { createHistoryStore } from './db';
import { buildExport, exportFileName, parseImport } from './exchange';
import { formatRankMetric, formatShare, scanCompetitors } from './metrics';
import { HISTORY_FORMAT, ScanRecordSchema, placeKey } from './schema';
import { makeScan } from '../../test/scan-fixture';

const A = makeScan('a', 1000, [1, 2, 3, 4, 5, null, 8, 'failed', 12]);
const B = makeScan('b', 2000, [1, 1, 5, 4, null, 3, 8, 2, null]);

describe('scan metrics (UI)', () => {
  it('leaves failed points out and formats the labels', () => {
    expect(A.metrics).toEqual({
      arp: (1 + 2 + 3 + 4 + 5 + 8 + 12) / 7,
      atrp: (1 + 2 + 3 + 4 + 5 + 21 + 8 + 12) / 8,
      solv: (3 / 8) * 100,
      found: 7,
      top3: 3,
      total: 8,
      depth: 20,
    });
    expect(formatRankMetric(A.metrics.arp)).toBe('5.0');
    expect(formatRankMetric(null)).toBe('—');
    expect(formatShare(A.metrics.solv)).toBe('38%');
  });

  it('lists competitors without the scanned business', () => {
    const list = scanCompetitors(A.points, A.place);
    expect(list.map((c) => c.id)).toEqual(['cid:1', 'cid:2']);
    expect(list[0]).toMatchObject({ appearances: 8, share: 100, averagePosition: 1 });
  });
});

describe('history export / import', () => {
  it('round-trips through JSON and reopens identically', async () => {
    const idb = new IDBFactory();
    const store = createHistoryStore({ indexedDB: idb, IDBKeyRange });
    await store.putScans([B, A]);
    const text = JSON.stringify(buildExport(await store.listScans(), 5000));

    const other = createHistoryStore({ indexedDB: new IDBFactory(), IDBKeyRange });
    const parsed = parseImport(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.format).toBe(HISTORY_FORMAT);
    await other.putScans(parsed.data.scans);
    expect(await other.getScan('a')).toEqual(A);
    expect(await other.getScan('b')).toEqual(B);
    expect(await other.listScans({ placeKey: placeKey(A.place), keywordKey: 'pizza' })).toEqual([
      B,
      A,
    ]);
  });

  it('refuses invalid, unknown-version and tampered files', () => {
    expect(parseImport('{nope')).toEqual({ ok: false, error: 'invalid_json' });
    expect(parseImport({ format: HISTORY_FORMAT, version: 99, scans: [] })).toEqual({
      ok: false,
      error: 'unsupported_version',
    });
    const file = buildExport([A], 1);
    const extra = structuredClone(file) as unknown as { scans: Array<Record<string, unknown>> };
    extra.scans[0]!.html = '<div>scraped</div>';
    expect(parseImport(extra)).toEqual({ ok: false, error: 'invalid_file' });
    const short = structuredClone(file);
    short.scans[0]!.points.pop();
    expect(parseImport(short)).toEqual({ ok: false, error: 'invalid_file' });
    const dup = buildExport([A, A], 1);
    expect(parseImport(dup)).toEqual({ ok: false, error: 'invalid_file' });
  });

  it('exports only form input and DataForSEO fields', () => {
    expect(Object.keys(ScanRecordSchema.parse(A)).sort()).toEqual(
      [
        'actualCost',
        'createdAt',
        'depth',
        'device',
        'estimatedCost',
        'gridSize',
        'id',
        'keyword',
        'languageCode',
        'metrics',
        'mode',
        'place',
        'points',
        'runId',
        'spacing',
        'zoom',
      ].sort(),
    );
    expect(exportFileName(Date.UTC(2026, 10, 18), A)).toBe('gbp-scan-pizza-2026-11-18.json');
  });

  it('accepts grids up to 21×21 and refuses larger ones', () => {
    // 11 × 11 puts (0, 9) and (1, 0) on different cells, which a 9-wide index mixed up.
    for (const size of [11, 15, 21]) {
      const scan = makeScan(
        `g${size}`,
        1,
        Array.from({ length: size * size }, (_, i) => (i % 30) + 1),
      );
      expect(ScanRecordSchema.safeParse(scan).success).toBe(true);
      expect(parseImport(buildExport([scan], 1)).ok).toBe(true);
    }
    const big = makeScan(
      'g23',
      1,
      Array.from({ length: 23 * 23 }, () => 1),
    );
    expect(ScanRecordSchema.safeParse(big).success).toBe(false);
    const even = makeScan(
      'g4',
      1,
      Array.from({ length: 16 }, () => 1),
    );
    expect(ScanRecordSchema.safeParse(even).success).toBe(false);
  });
});

describe('scan comparison', () => {
  it('compares cell by cell and reports metric deltas', () => {
    expect(canCompare(A, B)).toBe(true);
    expect(canCompare(A, { ...B, keyword: 'pasta' })).toBe(false);
    const c = compareScans(B, A); // order does not matter
    expect(c.before.id).toBe('a');
    const byCell = (row: number, col: number) =>
      c.points.find((p) => p.row === row && p.col === col);
    expect(byCell(0, 1)).toMatchObject({ before: 2, after: 1, delta: 1, change: 'up' });
    expect(byCell(0, 2)).toMatchObject({ before: 3, after: 5, delta: -2, change: 'down' });
    expect(byCell(1, 0)).toMatchObject({ change: 'same', delta: 0 });
    expect(byCell(1, 1)).toMatchObject({ before: 5, after: null, delta: -16, change: 'down' });
    expect(byCell(1, 2)).toMatchObject({ before: null, after: 3, delta: 18, change: 'up' });
    expect(byCell(2, 1)).toMatchObject({ change: 'na', delta: null });
    expect(byCell(2, 2)).toMatchObject({ before: 12, after: null, change: 'down' });
    expect(c.improved).toBe(2);
    expect(c.declined).toBe(3);
    expect(c.metrics.arp).toBeCloseTo(B.metrics.arp! - A.metrics.arp!, 9);
    expect(c.metrics.solv).toBeCloseTo(B.metrics.solv! - A.metrics.solv!, 9);
  });

  it('skips cell deltas when the grid sizes differ, and builds a timeline', () => {
    const big = makeScan(
      'c',
      3000,
      Array.from({ length: 25 }, () => 2),
    );
    const c = compareScans(A, big);
    expect(c.sameGrid).toBe(false);
    expect(c.points).toEqual([]);
    expect(scanTimeline([big, A, B]).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });
});
