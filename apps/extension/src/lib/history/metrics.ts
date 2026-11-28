import { computeGridMetrics, topCompetitors, type CompetitorStat } from '@gbp/geo';
import type { Competitor, ScanMetrics, ScanPlace } from './schema';
import { formatDecimal, formatNumber } from '../i18n/format';

/**
 * Metrics of a scan, shared by the service worker (when saving) and the UI
 * (live progress, history). Failed points are left out: they say nothing
 * about the rank, and counting them as "not found" would skew the averages.
 */

export interface RankedPointLike {
  status: string;
  rank: number | null;
  top3: readonly Competitor[];
}

export function scanMetrics(points: readonly RankedPointLike[], depth: number): ScanMetrics {
  const done = points.filter((p) => p.status === 'done');
  const m = computeGridMetrics(
    done.map((p) => ({ rank: p.rank })),
    { depth },
  );
  return {
    arp: m.arp,
    atrp: m.atrp,
    solv: m.solv,
    found: m.found,
    top3: m.top3,
    total: m.total,
    depth: m.depth,
  };
}

/** Ids under which the scanned business appears in `top3` lists (see geogrid/match competitorId). */
export function placeIds(place: Pick<ScanPlace, 'cid' | 'placeId' | 'featureId'>): string[] {
  const ids: string[] = [];
  if (place.cid) ids.push(`cid:${place.cid.replace(/^0+(?=\d)/, '')}`);
  if (place.placeId) ids.push(`pid:${place.placeId}`);
  if (place.featureId) ids.push(`fid:${place.featureId.toLowerCase()}`);
  return ids;
}

/** Businesses seen most often in the top 3, without the scanned one. */
export function scanCompetitors(
  points: readonly RankedPointLike[],
  place: Pick<ScanPlace, 'cid' | 'placeId' | 'featureId'>,
  limit = 10,
): CompetitorStat[] {
  const done = points.filter((p) => p.status === 'done');
  if (done.length === 0) return [];
  const selfIds = new Set(placeIds(place));
  for (const p of done) for (const c of p.top3) if (c.self) selfIds.add(c.id);
  return topCompetitors(done, { excludeIds: [...selfIds], limit });
}

/** "4.3", "—" for null. */
export function formatRankMetric(value: number | null): string {
  return value === null ? '—' : formatDecimal(value, 1);
}

/** "42%", "—" for null. */
export function formatShare(value: number | null): string {
  return value === null ? '—' : `${formatNumber(Math.round(value))}%`;
}

/** "US$ 0.0123" style: DataForSEO bills fractions of a cent. */
export function formatUsd(value: number): string {
  const digits = value > 0 && value < 0.1 ? 4 : 2;
  return `US$ ${formatDecimal(value, digits)}`;
}
