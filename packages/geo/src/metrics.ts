/** Rank of the target business at one grid point; `null` means it was not found. */
export interface RankResult {
  rank: number | null;
}

export interface MetricsOptions {
  /** How many results were scanned per point. Ranks above it count as not found. Default 20. */
  depth?: number;
}

export interface GridMetrics {
  /** Average rank over points where the business appears; null if it never appears. */
  arp: number | null;
  /** Average rank over all points, counting not found as depth + 1; null if there are no points. */
  atrp: number | null;
  /** Share of local voice: percentage (0-100) of points ranked 1-3; null if there are no points. */
  solv: number | null;
  /** Points where the business appears within the depth. */
  found: number;
  /** Points ranked 1-3. */
  top3: number;
  total: number;
  depth: number;
}

export const DEFAULT_DEPTH = 20;

export type RankBucket = 'top3' | 'top10' | 'top20' | 'out';

function resolveDepth(options?: MetricsOptions): number {
  const depth = options?.depth ?? DEFAULT_DEPTH;
  if (!Number.isInteger(depth) || depth < 1) {
    throw new RangeError(`depth must be an integer >= 1 (got ${depth})`);
  }
  return depth;
}

/** Returns the rank if it is within depth, null otherwise. Throws on malformed ranks. */
function effectiveRank(rank: number | null, depth: number): number | null {
  if (rank === null) return null;
  if (!Number.isInteger(rank) || rank < 1) {
    throw new RangeError(`rank must be an integer >= 1 or null (got ${rank})`);
  }
  return rank <= depth ? rank : null;
}

/** Computes ARP, ATRP and SoLV in one pass. */
export function computeGridMetrics(
  points: readonly RankResult[],
  options?: MetricsOptions,
): GridMetrics {
  const depth = resolveDepth(options);
  let found = 0;
  let foundSum = 0;
  let totalSum = 0;
  let top3 = 0;
  for (const point of points) {
    const rank = effectiveRank(point.rank, depth);
    if (rank === null) {
      totalSum += depth + 1;
      continue;
    }
    found++;
    foundSum += rank;
    totalSum += rank;
    if (rank <= 3) top3++;
  }
  const total = points.length;
  return {
    arp: found > 0 ? foundSum / found : null,
    atrp: total > 0 ? totalSum / total : null,
    solv: total > 0 ? (top3 / total) * 100 : null,
    found,
    top3,
    total,
    depth,
  };
}

/** Average Rank Position: mean rank where the business appears; null if it never appears. */
export function averageRankPosition(
  points: readonly RankResult[],
  options?: MetricsOptions,
): number | null {
  return computeGridMetrics(points, options).arp;
}

/** Average Total Rank Position: mean over all points, not found counted as depth + 1. */
export function averageTotalRankPosition(
  points: readonly RankResult[],
  options?: MetricsOptions,
): number | null {
  return computeGridMetrics(points, options).atrp;
}

/** Share of Local Voice: percentage (0-100) of points ranked 1-3. */
export function shareOfLocalVoice(
  points: readonly RankResult[],
  options?: MetricsOptions,
): number | null {
  return computeGridMetrics(points, options).solv;
}

/**
 * Color bucket for a pin: 1-3 top3, 4-10 top10, 11-20 top20, anything else (null, > 20 or not a
 * valid rank) out. Never throws, so it is safe to call while rendering.
 */
export function rankColorBucket(rank: number | null | undefined): RankBucket {
  if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 1) return 'out';
  if (rank <= 3) return 'top3';
  if (rank <= 10) return 'top10';
  if (rank <= 20) return 'top20';
  return 'out';
}
