/**
 * DataForSEO prices in USD, kept as plain data so the UI can show estimates before a scan and the
 * service worker can compare them with the real cost DataForSEO reports afterwards.
 *
 * Queue modes: `standard` (task_post, slowest and cheapest), `priority` (task_post with high
 * priority) and `live` (synchronous).
 */

export type DataForSeoMode = 'standard' | 'priority' | 'live';
export type DataForSeoQueueMode = Exclude<DataForSeoMode, 'live'>;

export interface DataForSeoPrice {
  /** Charged once per task (one SERP for SERP endpoints). */
  perTask: number;
  /** Charged for every started block of `itemsPerUnit` returned items. */
  perUnit?: number;
  /** Items per billed unit (1 = per item, 10 = per 10 items). Defaults to 1. */
  itemsPerUnit?: number;
}

type ModePrices<M extends DataForSeoMode> = Readonly<Record<M, DataForSeoPrice>>;

const serpPrices = {
  standard: { perTask: 0.0006 },
  priority: { perTask: 0.0012 },
  live: { perTask: 0.002 },
} as const satisfies ModePrices<DataForSeoMode>;

export const DATAFORSEO_PRICING = {
  currency: 'USD',
  serp: {
    /** Google Maps SERP, per SERP. Used by the geogrid. */
    maps: serpPrices,
    /** Google Local Finder SERP, per SERP. */
    local_finder: serpPrices,
    /** Google Organic SERP, per SERP. */
    organic: serpPrices,
  },
  keywords_data: {
    /** Google Ads search volume, per task. */
    google_ads_search_volume: {
      standard: { perTask: 0.06 },
      live: { perTask: 0.09 },
    },
  },
  labs: {
    /** Keyword suggestions, per task plus per returned item. */
    keyword_suggestions: {
      live: { perTask: 0.012, perUnit: 0.00012, itemsPerUnit: 1 },
    },
  },
  business_data: {
    my_business_info: {
      standard: { perTask: 0.0015 },
      priority: { perTask: 0.003 },
      live: { perTask: 0.0054 },
    },
    /** Per task plus per 10 returned updates (posts). */
    my_business_updates: {
      standard: { perTask: 0.0015, perUnit: 0.00075, itemsPerUnit: 10 },
      priority: { perTask: 0.003, perUnit: 0.0015, itemsPerUnit: 10 },
    },
    /** Google reviews, per 10 reviews. */
    reviews: {
      standard: { perTask: 0, perUnit: 0.00075, itemsPerUnit: 10 },
      priority: { perTask: 0, perUnit: 0.0015, itemsPerUnit: 10 },
    },
  },
  backlinks: {
    /** Per task plus per returned row. */
    live: { perTask: 0.024, perUnit: 0.000036, itemsPerUnit: 1 },
  },
  on_page: {
    /**
     * OnPage Content Parsing, per page read (Live only, without JavaScript rendering).
     * https://dataforseo.com/pricing/on-page/onpage-api, checked 2026-11-18.
     */
    content_parsing: {
      live: { perTask: 0.00015 },
    },
  },
} as const;

/** Rounds a USD amount to 6 decimals to drop floating point noise (0.0294 not 0.029399999...). */
export function roundUsd(amount: number): number {
  return Math.round(amount * 1e6) / 1e6;
}

function assertCount(value: number, label: string, min: number): void {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${label} must be an integer >= ${min} (got ${value})`);
  }
}

/** Cost of one task that returns `items` items, rounded to 6 decimals. */
export function priceTask(price: DataForSeoPrice, items = 0): number {
  assertCount(items, 'items', 0);
  const perUnit = price.perUnit ?? 0;
  const itemsPerUnit = price.itemsPerUnit ?? 1;
  return roundUsd(price.perTask + Math.ceil(items / itemsPerUnit) * perUnit);
}

const GEOGRID_SIZES = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21] as const;
export type GeogridSize = (typeof GEOGRID_SIZES)[number];

/** Estimated cost of a geogrid scan: size x size Maps SERPs per keyword. */
export function estimateGeogridCost(size: GeogridSize, mode: DataForSeoMode, keywords = 1): number {
  if (!(GEOGRID_SIZES as readonly number[]).includes(size)) {
    throw new RangeError(`Grid size must be one of ${GEOGRID_SIZES.join(', ')} (got ${size})`);
  }
  assertCount(keywords, 'keywords', 1);
  const price = DATAFORSEO_PRICING.serp.maps[mode];
  if (!price) throw new RangeError(`Unknown mode: ${String(mode)}`);
  return roundUsd(size * size * keywords * price.perTask);
}

/**
 * Estimated cost of fetching `count` reviews for one business. Billed per started block of 10,
 * with a minimum of one block because a task is always charged for at least 10.
 */
export function estimateReviewsCost(count: number, mode: DataForSeoQueueMode): number {
  assertCount(count, 'count', 0);
  const price = DATAFORSEO_PRICING.business_data.reviews[mode];
  if (!price) throw new RangeError(`Unknown mode: ${String(mode)}`);
  return priceTask(price, Math.max(count, price.itemsPerUnit));
}

/**
 * A SERP task is charged one base price per started block of 10 results of its `depth`
 * (https://dataforseo.com/pricing/google-serp/google-organic-serp-api, checked 2026-11-18).
 */
export const SERP_RESULTS_PER_UNIT = 10;

/** Base prices charged for one SERP task of `depth` results: 10 -> 1, 11 to 20 -> 2. */
export function serpUnits(depth: number): number {
  assertCount(depth, 'depth', 1);
  return Math.ceil(depth / SERP_RESULTS_PER_UNIT);
}
