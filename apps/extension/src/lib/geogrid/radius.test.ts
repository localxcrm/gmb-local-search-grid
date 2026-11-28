import { generateGrid, haversineMeters } from '@gbp/geo';
import { describe, expect, it } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import { GRID_SIZES, MAX_SPACING, MIN_SPACING, SpacingSchema } from '../history/schema';
import { t } from '../i18n';
import { ScanParamsSchema, spacingMeters } from '../messaging/geogrid-messages';
import {
  DEFAULT_RADIUS,
  GEOGRID_PREFS_KEY,
  RADIUS_PRESETS,
  ZOOM_RULE,
  coverageSummary,
  fieldNumber,
  isRadiusAllowed,
  loadGeogridPrefs,
  radiusFromSpacing,
  radiusLimits,
  saveGeogridPrefs,
  scanRadiusText,
  shortNumber,
  spacingFromRadius,
  suggestZoom,
  toMeters,
} from './radius';

describe('radius and spacing', () => {
  it('converts both ways: spacing = 2·radius/(n−1)', () => {
    expect(spacingFromRadius(10, 7)).toBeCloseTo(10 / 3, 10);
    expect(spacingFromRadius(1, 5)).toBe(0.5);
    expect(spacingFromRadius(20, 3)).toBe(20);
    expect(spacingFromRadius(20, 9)).toBe(5);
    expect(radiusFromSpacing(0.5, 5)).toBe(1);
    expect(radiusFromSpacing(5, 9)).toBe(20);
    for (const size of GRID_SIZES) {
      for (const radius of [0.3, 1, 2.5, 10, 20]) {
        expect(radiusFromSpacing(spacingFromRadius(radius, size), size)).toBeCloseTo(radius, 10);
      }
    }
  });

  it('keeps the default scan of the form: 1 mi is 5×5 at 0.5 mi', () => {
    expect(DEFAULT_RADIUS).toEqual({ value: 1, unit: 'mi' });
    expect(spacingFromRadius(DEFAULT_RADIUS.value, 5)).toBe(0.5);
  });

  it('offers the presets 1, 2, 3, 5, 10, 15 and 20, all valid on every grid size', () => {
    expect([...RADIUS_PRESETS]).toEqual([1, 2, 3, 5, 10, 15, 20]);
    for (const size of GRID_SIZES) {
      for (const preset of RADIUS_PRESETS) {
        expect(isRadiusAllowed(preset, size), `${preset} on ${size}×${size}`).toBe(true);
        for (const unit of ['mi', 'km'] as const) {
          const spacing = { value: Number(fieldNumber(spacingFromRadius(preset, size))), unit };
          expect(SpacingSchema.safeParse(spacing).success).toBe(true);
        }
      }
    }
  });

  it('derives the radius limits of a grid size from the spacing limits', () => {
    expect(radiusLimits(3)).toEqual({ min: MIN_SPACING, max: MAX_SPACING });
    expect(radiusLimits(9)).toEqual({ min: MIN_SPACING * 4, max: MAX_SPACING * 4 });
    expect(isRadiusAllowed(25, 3)).toBe(true);
    expect(isRadiusAllowed(25.5, 3)).toBe(false);
    expect(isRadiusAllowed(100, 9)).toBe(true);
    expect(isRadiusAllowed(101, 9)).toBe(false);
    // 9×9 cannot be tighter than 0.05 between points.
    expect(isRadiusAllowed(0.1, 9)).toBe(false);
    expect(isRadiusAllowed(0.2, 9)).toBe(true);
    expect(isRadiusAllowed(0, 5)).toBe(false);
    expect(isRadiusAllowed(Number.NaN, 5)).toBe(false);
  });

  it('accepts a 20 mile radius on every grid size, end to end', () => {
    const center = { lat: 40.7128, lng: -74.006 };
    for (const gridSize of GRID_SIZES) {
      const spacing = {
        value: Number(fieldNumber(spacingFromRadius(20, gridSize))),
        unit: 'mi' as const,
      };
      const params = ScanParamsSchema.safeParse({
        target: { name: 'Joe Pizza', ...center },
        keywords: ['pizza'],
        gridSize,
        spacing,
        zoom: suggestZoom(spacing.value, spacing.unit),
        mode: 'live',
        languageCode: 'en',
        device: 'desktop',
        depth: 20,
      });
      expect(params.success, `${gridSize}×${gridSize}`).toBe(true);
      // The grid the engine builds really reaches 20 miles from the center.
      const grid = generateGrid({ center, size: gridSize, spacingMeters: spacingMeters(spacing) });
      const half = (gridSize - 1) / 2;
      const north = grid.find((p) => p.row === 0 && p.col === half)!;
      const east = grid.find((p) => p.row === half && p.col === gridSize - 1)!;
      for (const edge of [north, east]) {
        const miles = haversineMeters(center, edge) / 1609.344;
        expect(Math.abs(miles - 20) / 20).toBeLessThan(0.01);
      }
    }
  });

  it('formats numbers for fields and for sentences', () => {
    expect(fieldNumber(10 / 3)).toBe('3.3333');
    expect(fieldNumber(0.5)).toBe('0.5');
    expect(fieldNumber(20)).toBe('20');
    expect(fieldNumber(Number.NaN)).toBe('');
    expect(shortNumber(10 / 3)).toBe('3.33');
    expect(shortNumber(1.666666)).toBe('1.67');
    expect(shortNumber(9.9999)).toBe('10');
    expect(toMeters(1, 'mi')).toBeCloseTo(1609.344, 6);
    expect(toMeters(2, 'km')).toBe(2000);
  });
});

describe('zoom suggestion', () => {
  it('follows the documented rule in miles', () => {
    expect(ZOOM_RULE.map((r) => [r.minMiles, r.zoom])).toEqual([
      [10, 11],
      [5, 12],
      [2, 13],
      [1, 14],
      [0, 15],
    ]);
    expect(suggestZoom(0.5, 'mi')).toBe(15);
    expect(suggestZoom(0.99, 'mi')).toBe(15);
    expect(suggestZoom(1, 'mi')).toBe(14);
    expect(suggestZoom(1.99, 'mi')).toBe(14);
    expect(suggestZoom(2, 'mi')).toBe(13);
    expect(suggestZoom(4.9, 'mi')).toBe(13);
    expect(suggestZoom(5, 'mi')).toBe(12);
    expect(suggestZoom(9.9, 'mi')).toBe(12);
    expect(suggestZoom(10, 'mi')).toBe(11);
    expect(suggestZoom(25, 'mi')).toBe(11);
  });

  it('compares kilometres as the distance they are', () => {
    expect(suggestZoom(1, 'km')).toBe(15); // 0.62 mi
    expect(suggestZoom(2, 'km')).toBe(14); // 1.24 mi
    expect(suggestZoom(3.3, 'km')).toBe(13); // 2.05 mi
    expect(suggestZoom(8.1, 'km')).toBe(12); // 5.03 mi
    expect(suggestZoom(20, 'km')).toBe(11); // 12.4 mi
  });

  it('gives a zoom the scan accepts for every preset and grid size', () => {
    for (const size of GRID_SIZES) {
      for (const preset of RADIUS_PRESETS) {
        for (const unit of ['mi', 'km'] as const) {
          const zoom = suggestZoom(spacingFromRadius(preset, size), unit);
          expect(zoom).toBeGreaterThanOrEqual(11);
          expect(zoom).toBeLessThanOrEqual(15);
        }
      }
    }
    // 20 mi radius: 3×3 has points 20 mi apart, 9×9 has them 5 mi apart.
    expect(suggestZoom(spacingFromRadius(20, 3), 'mi')).toBe(11);
    expect(suggestZoom(spacingFromRadius(20, 9), 'mi')).toBe(12);
    expect(suggestZoom(Number.NaN, 'mi')).toBe(15);
  });
});

describe('coverage summary', () => {
  it('describes the grid in one line', () => {
    const summary = coverageSummary(7, 10, 'mi')!;
    expect(summary).toEqual({ gridSize: 7, points: 49, spacing: '3.33', side: '20', unit: 'mi' });
    expect(
      t('geogrid.summary', {
        grid: summary.gridSize,
        spacing: summary.spacing,
        side: summary.side,
        unit: summary.unit,
      }),
    ).toBe('7×7 grid · points every 3.33 mi · covers 20 × 20 mi');
    // The example of the brief: 7×7 with points every 1.67 mi covers 10 × 10 mi (radius 5).
    const five = coverageSummary(7, 5, 'mi')!;
    expect(
      t('geogrid.summary', {
        grid: five.gridSize,
        spacing: five.spacing,
        side: five.side,
        unit: five.unit,
      }),
    ).toBe('7×7 grid · points every 1.67 mi · covers 10 × 10 mi');
    expect(coverageSummary(5, 1, 'km')).toMatchObject({ spacing: '0.5', side: '2', unit: 'km' });
    expect(coverageSummary(5, 0, 'mi')).toBeNull();
    expect(coverageSummary(5, Number.NaN, 'mi')).toBeNull();
  });

  it('reads the radius back from a saved scan', () => {
    expect(scanRadiusText({ value: 0.5, unit: 'mi' }, 5)).toBe('1 mi');
    expect(scanRadiusText({ value: 3.3333, unit: 'mi' }, 7)).toBe('10 mi');
    expect(scanRadiusText({ value: 5, unit: 'km' }, 9)).toBe('20 km');
  });
});

describe('preferred radius', () => {
  it('is remembered on the device and read back', async () => {
    const local = createStorageArea();
    expect(await loadGeogridPrefs(local)).toBeNull();
    await saveGeogridPrefs(local, { radius: 10, unit: 'mi' });
    expect(local.data.get(GEOGRID_PREFS_KEY)).toEqual({ radius: 10, unit: 'mi' });
    expect(await loadGeogridPrefs(local)).toEqual({ radius: 10, unit: 'mi' });
  });

  it('ignores what is not a valid radius', async () => {
    const local = createStorageArea({ [GEOGRID_PREFS_KEY]: { radius: -3, unit: 'mi' } });
    expect(await loadGeogridPrefs(local)).toBeNull();
    await saveGeogridPrefs(local, { radius: 5000, unit: 'km' });
    expect(local.data.get(GEOGRID_PREFS_KEY)).toEqual({ radius: -3, unit: 'mi' });
    await saveGeogridPrefs(local, { radius: 5, unit: 'yd' } as never);
    expect(local.data.get(GEOGRID_PREFS_KEY)).toEqual({ radius: -3, unit: 'mi' });
    const broken = {
      get: async () => {
        throw new Error('no storage');
      },
      set: async () => {
        throw new Error('no storage');
      },
      remove: async () => undefined,
    };
    expect(await loadGeogridPrefs(broken)).toBeNull();
    await expect(saveGeogridPrefs(broken, { radius: 2, unit: 'km' })).resolves.toBeUndefined();
  });
});
