import { describe, expect, it } from 'vitest';
import {
  DATAFORSEO_PRICING,
  estimateGeogridCost,
  estimateReviewsCost,
  priceTask,
  roundUsd,
  serpUnits,
  type DataForSeoMode,
  type DataForSeoQueueMode,
  type GeogridSize,
} from './index.js';

describe('DataForSEO pricing table', () => {
  it('lists SERP prices per mode', () => {
    for (const endpoint of ['maps', 'local_finder', 'organic'] as const) {
      expect(DATAFORSEO_PRICING.serp[endpoint].standard.perTask).toBe(0.0006);
      expect(DATAFORSEO_PRICING.serp[endpoint].priority.perTask).toBe(0.0012);
      expect(DATAFORSEO_PRICING.serp[endpoint].live.perTask).toBe(0.002);
    }
    expect(DATAFORSEO_PRICING.currency).toBe('USD');
  });

  it('prices tasks with per-item and per-10 units', () => {
    // keyword suggestions: 0.012 + 100 * 0.00012 = 0.024
    expect(priceTask(DATAFORSEO_PRICING.labs.keyword_suggestions.live, 100)).toBe(0.024);
    // updates standard: 0.0015 + ceil(25 / 10) * 0.00075 = 0.00375
    expect(priceTask(DATAFORSEO_PRICING.business_data.my_business_updates.standard, 25)).toBe(
      0.00375,
    );
    // updates priority: 0.003 + 1 * 0.0015 = 0.0045
    expect(priceTask(DATAFORSEO_PRICING.business_data.my_business_updates.priority, 10)).toBe(
      0.0045,
    );
    // backlinks: 0.024 + 1000 * 0.000036 = 0.06
    expect(priceTask(DATAFORSEO_PRICING.backlinks.live, 1000)).toBe(0.06);
    expect(priceTask(DATAFORSEO_PRICING.business_data.my_business_info.live)).toBe(0.0054);
    expect(priceTask(DATAFORSEO_PRICING.keywords_data.google_ads_search_volume.standard)).toBe(
      0.06,
    );
    expect(() => priceTask(DATAFORSEO_PRICING.backlinks.live, -1)).toThrow(RangeError);
  });
});

describe('estimateGeogridCost', () => {
  it('matches the reference values', () => {
    expect(estimateGeogridCost(7, 'live')).toBe(0.098);
    expect(estimateGeogridCost(7, 'standard')).toBe(0.0294);
    expect(estimateGeogridCost(9, 'priority')).toBe(0.0972);
    expect(estimateGeogridCost(3, 'standard')).toBe(0.0054);
    // 21×21 = 441 points.
    expect(estimateGeogridCost(21, 'live')).toBe(0.882);
    expect(estimateGeogridCost(21, 'standard')).toBe(0.2646);
  });

  it('multiplies by keyword count', () => {
    expect(estimateGeogridCost(7, 'live', 3)).toBe(0.294);
    expect(estimateGeogridCost(5, 'priority', 2)).toBe(0.06);
  });

  it('rejects invalid input', () => {
    expect(() => estimateGeogridCost(4 as GeogridSize, 'live')).toThrow(RangeError);
    expect(() => estimateGeogridCost(23 as GeogridSize, 'live')).toThrow(RangeError);
    expect(() => estimateGeogridCost(7, 'live', 0)).toThrow(RangeError);
    expect(() => estimateGeogridCost(7, 'live', 1.5)).toThrow(RangeError);
    expect(() => estimateGeogridCost(7, 'turbo' as DataForSeoMode)).toThrow(RangeError);
  });
});

describe('estimateReviewsCost', () => {
  it('bills per started block of 10 with a one block minimum', () => {
    expect(estimateReviewsCost(0, 'standard')).toBe(0.00075);
    expect(estimateReviewsCost(10, 'standard')).toBe(0.00075);
    expect(estimateReviewsCost(11, 'standard')).toBe(0.0015);
    expect(estimateReviewsCost(100, 'standard')).toBe(0.0075);
    expect(estimateReviewsCost(100, 'priority')).toBe(0.015);
    expect(estimateReviewsCost(4490, 'standard')).toBe(0.33675);
  });

  it('rejects invalid input', () => {
    expect(() => estimateReviewsCost(-1, 'standard')).toThrow(RangeError);
    expect(() => estimateReviewsCost(2.5, 'standard')).toThrow(RangeError);
    expect(() => estimateReviewsCost(10, 'live' as DataForSeoQueueMode)).toThrow(RangeError);
  });
});

describe('serpUnits', () => {
  it('charges one base price per started block of 10 results', () => {
    expect(serpUnits(1)).toBe(1);
    expect(serpUnits(10)).toBe(1);
    expect(serpUnits(11)).toBe(2);
    expect(serpUnits(20)).toBe(2);
    expect(serpUnits(100)).toBe(10);
    expect(() => serpUnits(0)).toThrow(RangeError);
    expect(() => serpUnits(1.5)).toThrow(RangeError);
  });
});

describe('roundUsd', () => {
  it('rounds to 6 decimals', () => {
    expect(roundUsd(49 * 0.0006)).toBe(0.0294);
    expect(roundUsd(0.1 + 0.2)).toBe(0.3);
    expect(roundUsd(0.0000004)).toBe(0);
  });
});
