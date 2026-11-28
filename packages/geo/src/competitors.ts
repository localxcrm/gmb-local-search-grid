export interface CompetitorRef {
  id: string;
  name: string;
}

/** One grid point's top results, best first. Only the first 3 entries are considered. */
export interface Top3Result {
  top3: readonly CompetitorRef[];
}

export interface CompetitorStat {
  id: string;
  /** Name from the first point where this id appeared. */
  name: string;
  /** Number of points where it appears in the top 3. */
  appearances: number;
  /** Percentage (0-100) of all points where it appears in the top 3. */
  share: number;
  /** Mean position (1-3) across its top-3 appearances. */
  averagePosition: number;
}

export interface TopCompetitorsOptions {
  /** Max entries returned. Default: all. */
  limit?: number;
  /** Ids to leave out, e.g. the business being scanned. */
  excludeIds?: readonly string[];
}

/**
 * Ranks businesses by how many grid points they appear in the top 3. Ties are broken by better
 * average position, then by name. A repeated id within the same point counts once (its best
 * position).
 */
export function topCompetitors(
  points: readonly Top3Result[],
  options?: TopCompetitorsOptions,
): CompetitorStat[] {
  const exclude = new Set(options?.excludeIds ?? []);
  const stats = new Map<string, { name: string; appearances: number; positionSum: number }>();

  for (const point of points) {
    const seen = new Set<string>();
    point.top3.slice(0, 3).forEach((competitor, index) => {
      if (exclude.has(competitor.id) || seen.has(competitor.id)) return;
      seen.add(competitor.id);
      const entry = stats.get(competitor.id);
      if (entry) {
        entry.appearances++;
        entry.positionSum += index + 1;
      } else {
        stats.set(competitor.id, { name: competitor.name, appearances: 1, positionSum: index + 1 });
      }
    });
  }

  const total = points.length;
  const ranked = [...stats.entries()]
    .map(([id, s]) => ({
      id,
      name: s.name,
      appearances: s.appearances,
      share: (s.appearances / total) * 100,
      averagePosition: s.positionSum / s.appearances,
    }))
    .sort(
      (a, b) =>
        b.appearances - a.appearances ||
        a.averagePosition - b.averagePosition ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );

  const limit = options?.limit;
  if (limit === undefined) return ranked;
  if (!Number.isInteger(limit) || limit < 0) {
    throw new RangeError(`limit must be an integer >= 0 (got ${limit})`);
  }
  return ranked.slice(0, limit);
}
