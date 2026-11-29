import { scanMetrics } from '@/lib/history/metrics';
import type { ScanRecord } from '@/lib/history/schema';

/** A saved scan of "Joe Pizza" for "pizza"; `ranks` in row-major order ('failed' = no result). */
export function makeScan(
  id: string,
  createdAt: number,
  ranks: Array<number | null | 'failed'>,
  over: Partial<ScanRecord> = {},
): ScanRecord {
  const size = Math.sqrt(ranks.length) as ScanRecord['gridSize'];
  const points = ranks.map((r, i) => ({
    row: Math.floor(i / size),
    col: i % size,
    lat: 40.7 + Math.floor(i / size) * 0.01,
    lng: -74 + (i % size) * 0.01,
    status: r === 'failed' ? ('failed' as const) : ('done' as const),
    rank: r === 'failed' ? null : r,
    top3:
      r === 'failed'
        ? []
        : [
            { id: 'cid:1', name: 'Rival One', rank: 1 },
            { id: 'cid:2', name: 'Rival Two', rank: 2 },
            { id: 'cid:42', name: 'Joe Pizza', rank: 3, self: true },
          ],
    cost: 0.002,
  }));
  return {
    id,
    runId: `run-${id}`,
    createdAt,
    place: { name: 'Joe Pizza', cid: '42', lat: 40.71, lng: -73.99 },
    keyword: 'pizza',
    gridSize: size,
    spacing: { value: 0.5, unit: 'mi' },
    zoom: 15,
    mode: 'live',
    languageCode: 'en',
    device: 'desktop',
    depth: 20,
    estimatedCost: 0.018,
    actualCost: 0.002 * ranks.length,
    metrics: scanMetrics(points, 20),
    points,
    ...over,
  };
}
