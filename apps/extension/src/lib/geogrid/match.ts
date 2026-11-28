import { haversineMeters, isValidLatLng } from '@gbp/geo';
import type { Competitor } from '../history/schema';

/**
 * Finds the scanned business in a ranked result list. Identifiers are tried
 * in order of strength over the whole list: CID, then place id, then feature
 * id, and only then the normalized name within 200 m of the target. Every
 * field may be missing; a missing field never matches. The name never matches
 * a result that carries an id of the same kind as the target's with another value.
 */

export const NAME_MATCH_MAX_METERS = 200;

/** What we know about the business being looked for. */
export interface MatchTarget {
  name?: string;
  cid?: string;
  placeId?: string;
  featureId?: string;
  lat?: number;
  lng?: number;
}

/** One ranked result, normalized from DataForSEO items or from the Maps page. */
export interface RankedCandidate {
  rank: number;
  name?: string;
  cid?: string;
  placeId?: string;
  featureId?: string;
  lat?: number;
  lng?: number;
}

export type MatchedBy = 'cid' | 'place_id' | 'feature_id' | 'name_distance';

export interface MatchResult {
  rank: number | null;
  matchedBy: MatchedBy | null;
  top3: Competitor[];
}

/** Lowercase, no accents, no punctuation, single spaces. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const clean = (v: string | null | undefined): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t.length > 0 ? t : undefined;
};

/** Leading zeros do not change a CID. */
const cidKey = (v: string | undefined) => (v && /^\d+$/.test(v) ? v.replace(/^0+(?=\d)/, '') : v);

function hasPoint(lat: number | undefined, lng: number | undefined): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && isValidLatLng(lat, lng);
}

const fidKey = (v: string) => v.toLowerCase();

/** Both sides carry the same kind of id with different values: two different places. */
function idsDiffer(target: MatchTarget, c: RankedCandidate): boolean {
  return (
    Boolean(target.cid && c.cid && cidKey(target.cid) !== cidKey(c.cid)) ||
    Boolean(target.placeId && c.placeId && target.placeId !== c.placeId) ||
    Boolean(target.featureId && c.featureId && fidKey(target.featureId) !== fidKey(c.featureId))
  );
}

function sameByName(target: MatchTarget, c: RankedCandidate): boolean {
  if (!target.name || !c.name) return false;
  // A sibling branch of a chain has the same name and may be this close.
  if (idsDiffer(target, c)) return false;
  if (normalizeName(target.name) !== normalizeName(c.name)) return false;
  if (!hasPoint(target.lat, target.lng) || !hasPoint(c.lat, c.lng)) return false;
  const d = haversineMeters(
    { lat: target.lat as number, lng: target.lng as number },
    { lat: c.lat as number, lng: c.lng as number },
  );
  return d < NAME_MATCH_MAX_METERS;
}

const MATCHERS: ReadonlyArray<[MatchedBy, (t: MatchTarget, c: RankedCandidate) => boolean]> = [
  ['cid', (t, c) => Boolean(t.cid && c.cid && cidKey(t.cid) === cidKey(c.cid))],
  ['place_id', (t, c) => Boolean(t.placeId && c.placeId && t.placeId === c.placeId)],
  [
    'feature_id',
    (t, c) => Boolean(t.featureId && c.featureId && fidKey(t.featureId) === fidKey(c.featureId)),
  ],
  ['name_distance', sameByName],
];

/** Stable id of a competitor: CID, place id, feature id, else its normalized name. */
export function competitorId(c: RankedCandidate): string {
  return (
    (c.cid ? `cid:${cidKey(c.cid)}` : undefined) ??
    (c.placeId ? `pid:${c.placeId}` : undefined) ??
    (c.featureId ? `fid:${c.featureId.toLowerCase()}` : undefined) ??
    `name:${normalizeName(c.name ?? '') || 'unknown'}`
  );
}

/** Ids under which the target itself can appear in `top3` lists. */
export function targetIds(target: MatchTarget): string[] {
  const ids: string[] = [];
  if (target.cid) ids.push(`cid:${cidKey(target.cid)}`);
  if (target.placeId) ids.push(`pid:${target.placeId}`);
  if (target.featureId) ids.push(`fid:${target.featureId.toLowerCase()}`);
  return ids;
}

/**
 * Rank of the target among `candidates` (already sorted by rank), counting
 * only ranks within `depth`. Also returns the first three results.
 */
export function matchTarget(
  candidates: readonly RankedCandidate[],
  target: MatchTarget,
  depth: number,
): MatchResult {
  const ranked = candidates
    .filter((c) => Number.isInteger(c.rank) && c.rank >= 1)
    .sort((a, b) => a.rank - b.rank);
  const within = ranked.filter((c) => c.rank <= depth);

  let found: RankedCandidate | undefined;
  let matchedBy: MatchedBy | null = null;
  for (const [kind, matches] of MATCHERS) {
    found = within.find((c) => matches(target, c));
    if (found) {
      matchedBy = kind;
      break;
    }
  }

  const top3 = ranked.slice(0, 3).map((c): Competitor => {
    const entry: Competitor = {
      id: competitorId(c),
      name: (c.name ?? '').slice(0, 300),
      rank: Math.min(c.rank, 700),
    };
    if (found && c === found) entry.self = true;
    return entry;
  });

  return { rank: found ? found.rank : null, matchedBy, top3 };
}

/** Loose DataForSEO Maps item (every field optional or null). */
export interface DfsMapsItemLike {
  type?: string | null;
  rank_group?: number | null;
  rank_absolute?: number | null;
  title?: string | null;
  place_id?: string | null;
  cid?: string | null;
  feature_id?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

/**
 * Organic Maps results as ranked candidates. Paid items are skipped; the rank
 * is `rank_group` (position among organic results), else `rank_absolute`,
 * else the position in the list.
 */
export function candidatesFromDataForSeo(
  items: readonly DfsMapsItemLike[] | null | undefined,
): RankedCandidate[] {
  const out: RankedCandidate[] = [];
  let position = 0;
  for (const item of items ?? []) {
    if (typeof item !== 'object' || item === null) continue;
    if (item.type && item.type !== 'maps_search') continue;
    position++;
    const rank =
      typeof item.rank_group === 'number' && item.rank_group >= 1
        ? item.rank_group
        : typeof item.rank_absolute === 'number' && item.rank_absolute >= 1
          ? item.rank_absolute
          : position;
    out.push({
      rank: Math.floor(rank),
      name: clean(item.title),
      cid: clean(item.cid),
      placeId: clean(item.place_id),
      featureId: clean(item.feature_id),
      lat: typeof item.latitude === 'number' ? item.latitude : undefined,
      lng: typeof item.longitude === 'number' ? item.longitude : undefined,
    });
  }
  return out;
}
