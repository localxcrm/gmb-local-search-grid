import { keywordKey, placeKey, type ScanRecord, type ScanSummary } from './schema';

/**
 * Comparison of two scans of the same business and keyword, and the
 * timeline of a series of scans. Ranks are "better" when lower; a point
 * where the business was not found counts as depth + 1 for the deltas.
 */

export type PointChange = 'up' | 'down' | 'same' | 'na';

export interface PointDelta {
  row: number;
  col: number;
  before: number | null;
  after: number | null;
  /** Positions gained (positive = better), null when either point failed. */
  delta: number | null;
  change: PointChange;
}

export interface MetricDeltas {
  /** Avg. rank: negative is better. */
  arp: number | null;
  /** Avg. total rank: negative is better. */
  atrp: number | null;
  /** Top-3 share (percentage points): positive is better. */
  solv: number | null;
}

export interface ScanComparison {
  before: ScanRecord;
  after: ScanRecord;
  /** Same grid size: points are compared cell by cell. */
  sameGrid: boolean;
  points: PointDelta[];
  metrics: MetricDeltas;
  improved: number;
  declined: number;
}

export function canCompare(a: ScanSummary, b: ScanSummary): boolean {
  return (
    a.id !== b.id &&
    placeKey(a.place) === placeKey(b.place) &&
    keywordKey(a.keyword) === keywordKey(b.keyword)
  );
}

const diff = (after: number | null, before: number | null) =>
  after === null || before === null ? null : after - before;

/** Orders the two scans by date (older first) and compares them. */
export function compareScans(x: ScanRecord, y: ScanRecord): ScanComparison {
  const [before, after] = x.createdAt <= y.createdAt ? [x, y] : [y, x];
  const sameGrid = before.gridSize === after.gridSize;
  const points: PointDelta[] = [];
  let improved = 0;
  let declined = 0;
  if (sameGrid) {
    const old = new Map(before.points.map((p) => [`${p.row}:${p.col}`, p]));
    for (const p of after.points) {
      const o = old.get(`${p.row}:${p.col}`);
      if (!o || o.status !== 'done' || p.status !== 'done') {
        points.push({
          row: p.row,
          col: p.col,
          before: o?.rank ?? null,
          after: p.rank,
          delta: null,
          change: 'na',
        });
        continue;
      }
      const b = o.rank ?? before.depth + 1;
      const a = p.rank ?? after.depth + 1;
      const delta = b - a;
      const change: PointChange = delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';
      if (change === 'up') improved++;
      if (change === 'down') declined++;
      points.push({ row: p.row, col: p.col, before: o.rank, after: p.rank, delta, change });
    }
  }
  return {
    before,
    after,
    sameGrid,
    points,
    metrics: {
      arp: diff(after.metrics.arp, before.metrics.arp),
      atrp: diff(after.metrics.atrp, before.metrics.atrp),
      solv: diff(after.metrics.solv, before.metrics.solv),
    },
    improved,
    declined,
  };
}

export interface TimelineEntry {
  id: string;
  createdAt: number;
  arp: number | null;
  atrp: number | null;
  solv: number | null;
}

/** Oldest first. Meant for 3 or more scans of the same business and keyword. */
export function scanTimeline(scans: readonly ScanSummary[]): TimelineEntry[] {
  return [...scans]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((s) => ({
      id: s.id,
      createdAt: s.createdAt,
      arp: s.metrics.arp,
      atrp: s.metrics.atrp,
      solv: s.metrics.solv,
    }));
}
