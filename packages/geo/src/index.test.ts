import { describe, expect, it } from 'vitest';
import {
  averageRankPosition,
  averageTotalRankPosition,
  computeGridMetrics,
  formatLocationCoordinate,
  generateGrid,
  haversineMeters,
  metersToMiles,
  milesToMeters,
  normalizeLng,
  offsetMeters,
  rankColorBucket,
  shareOfLocalVoice,
  topCompetitors,
  type GridPoint,
  type GridSize,
} from './index.js';

const at = (points: GridPoint[], row: number, col: number): GridPoint => {
  const point = points.find((p) => p.row === row && p.col === col);
  if (!point) throw new Error(`missing point ${row},${col}`);
  return point;
};

describe('unit helpers', () => {
  it('converts miles and meters', () => {
    expect(milesToMeters(1)).toBe(1609.344);
    expect(metersToMiles(1609.344)).toBe(1);
    expect(metersToMiles(milesToMeters(2.5))).toBeCloseTo(2.5, 12);
  });

  it('wraps longitudes into [-180, 180)', () => {
    expect(normalizeLng(181)).toBeCloseTo(-179, 9);
    expect(normalizeLng(-181)).toBeCloseTo(179, 9);
    expect(normalizeLng(180)).toBe(-180);
    expect(normalizeLng(12.5)).toBe(12.5);
  });
});

describe('haversineMeters', () => {
  it('is zero for identical points and symmetric', () => {
    const p = { lat: 41.7637, lng: -72.6851 };
    const q = { lat: 41.3083, lng: -72.9279 };
    expect(haversineMeters(p, p)).toBe(0);
    expect(haversineMeters(p, q)).toBeCloseTo(haversineMeters(q, p), 9);
  });

  it('matches known distances', () => {
    // One degree of latitude on the mean sphere: R * pi / 180.
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195.08, 1);
    // Hartford to New Haven is roughly 54 km.
    const d = haversineMeters({ lat: 41.7637, lng: -72.6851 }, { lat: 41.3083, lng: -72.9279 });
    expect(d).toBeGreaterThan(53_000);
    expect(d).toBeLessThan(56_000);
    // Across the antimeridian.
    expect(haversineMeters({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 })).toBeCloseTo(
      111_195.08,
      1,
    );
  });

  it('rejects invalid coordinates', () => {
    expect(() => haversineMeters({ lat: 91, lng: 0 }, { lat: 0, lng: 0 })).toThrow(RangeError);
    expect(() => haversineMeters({ lat: 0, lng: Number.NaN }, { lat: 0, lng: 0 })).toThrow(
      RangeError,
    );
  });
});

describe('offsetMeters', () => {
  it('moves the requested distance north and east', () => {
    const origin = { lat: 41.7637, lng: -72.6851 };
    const north = offsetMeters(origin, 1000, 0);
    const east = offsetMeters(origin, 0, 1000);
    expect(north.lng).toBe(origin.lng);
    expect(north.lat).toBeGreaterThan(origin.lat);
    expect(east.lat).toBe(origin.lat);
    expect(east.lng).toBeGreaterThan(origin.lng);
    expect(haversineMeters(origin, north)).toBeCloseTo(1000, 3);
    expect(Math.abs(haversineMeters(origin, east) - 1000)).toBeLessThan(0.01);
  });

  it('wraps across the antimeridian', () => {
    const p = offsetMeters({ lat: 0, lng: 179.999 }, 0, 1000);
    expect(p.lng).toBeLessThan(-179);
  });

  it('rejects out-of-range results and bad input', () => {
    expect(() => offsetMeters({ lat: 89.99, lng: 0 }, 10_000, 0)).toThrow(RangeError);
    expect(() => offsetMeters({ lat: 90, lng: 0 }, 0, 10)).toThrow(RangeError);
    expect(() => offsetMeters({ lat: 0, lng: 0 }, Number.POSITIVE_INFINITY, 0)).toThrow(RangeError);
  });
});

describe('generateGrid', () => {
  const latitudes = [0, 41.7637, 60, -33.8688];
  const sizes: GridSize[] = [3, 5, 7, 9, 11, 15, 21];
  const spacings = [500, milesToMeters(1), 5000];

  for (const lat of latitudes) {
    for (const spacingMeters of spacings) {
      it(`keeps adjacent spacing within 1% at lat ${lat}, spacing ${spacingMeters.toFixed(0)} m`, () => {
        const size = 9;
        const points = generateGrid({ center: { lat, lng: -72.6851 }, size, spacingMeters });
        let worst = 0;
        for (let row = 0; row < size; row++) {
          for (let col = 0; col < size; col++) {
            const p = at(points, row, col);
            if (col + 1 < size) {
              const err = Math.abs(
                haversineMeters(p, at(points, row, col + 1)) / spacingMeters - 1,
              );
              worst = Math.max(worst, err);
            }
            if (row + 1 < size) {
              const err = Math.abs(
                haversineMeters(p, at(points, row + 1, col)) / spacingMeters - 1,
              );
              worst = Math.max(worst, err);
            }
          }
        }
        expect(worst).toBeLessThan(0.01);
      });
    }
  }

  // The largest scans the extension offers: a 20 mile coverage radius, i.e. 20 miles from
  // the center to the edge, which is a spacing of 2·20/(size−1) miles.
  for (const lat of latitudes) {
    it.each(sizes)(`reaches 20 miles from the center at lat ${lat}, grid size %i`, (size) => {
      const radius = milesToMeters(20);
      const spacingMeters = (2 * radius) / (size - 1);
      const center = { lat, lng: -72.6851 };
      const points = generateGrid({ center, size, spacingMeters });
      const half = (size - 1) / 2;
      expect(points).toHaveLength(size * size);
      for (const [row, col] of [
        [0, half],
        [size - 1, half],
        [half, 0],
        [half, size - 1],
      ] as const) {
        const edge = haversineMeters(center, at(points, row, col));
        expect(Math.abs(edge / radius - 1)).toBeLessThan(0.01);
      }
      // Neighbours stay evenly spaced on the widest rows too.
      const first = haversineMeters(at(points, 0, 0), at(points, 0, 1));
      const last = haversineMeters(at(points, size - 1, 0), at(points, size - 1, 1));
      expect(Math.abs(first / spacingMeters - 1)).toBeLessThan(0.01);
      expect(Math.abs(last / spacingMeters - 1)).toBeLessThan(0.01);
    });
  }

  it.each(sizes)(
    'size %i has size^2 points, row-major, with the exact center in the middle',
    (size) => {
      const center = { lat: 41.7637, lng: -72.6851 };
      const points = generateGrid({ center, size, spacingMeters: 1000 });
      expect(points).toHaveLength(size * size);
      points.forEach((p, i) => {
        expect(p.row).toBe(Math.floor(i / size));
        expect(p.col).toBe(i % size);
      });
      const mid = (size - 1) / 2;
      const middle = points[(size * size - 1) / 2];
      expect(middle).toEqual({ row: mid, col: mid, lat: center.lat, lng: center.lng });
    },
  );

  it('orients row 0 north and col 0 west', () => {
    const points = generateGrid({ center: { lat: 10, lng: 20 }, size: 3, spacingMeters: 1000 });
    const center = at(points, 1, 1);
    expect(at(points, 0, 1).lat).toBeGreaterThan(center.lat);
    expect(at(points, 2, 1).lat).toBeLessThan(center.lat);
    expect(at(points, 1, 0).lng).toBeLessThan(center.lng);
    expect(at(points, 1, 2).lng).toBeGreaterThan(center.lng);
    // Center column shares the center longitude, center row the center latitude.
    expect(at(points, 0, 1).lng).toBe(center.lng);
    expect(at(points, 1, 0).lat).toBe(center.lat);
  });

  it('validates size, spacing and center', () => {
    const center = { lat: 41.7637, lng: -72.6851 };
    for (const size of [1, 2, 4, 10, 22, 23, 3.5]) {
      expect(() => generateGrid({ center, size: size as GridSize, spacingMeters: 100 })).toThrow(
        RangeError,
      );
    }
    for (const spacingMeters of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => generateGrid({ center, size: 3, spacingMeters })).toThrow(RangeError);
    }
    expect(() =>
      generateGrid({ center: { lat: 95, lng: 0 }, size: 3, spacingMeters: 100 }),
    ).toThrow(RangeError);
    expect(() =>
      generateGrid({ center: { lat: 0, lng: -181 }, size: 3, spacingMeters: 100 }),
    ).toThrow(RangeError);
    expect(() =>
      generateGrid({ center: { lat: 84.99, lng: 0 }, size: 9, spacingMeters: 10_000 }),
    ).toThrow(/latitude/);
  });
});

describe('grid metrics', () => {
  // Depth 20: 25 is beyond depth so it counts as not found.
  // found: 1, 2, 5, 3, 12, 1 -> 6 points, sum 24, ARP 4
  // ATRP: (24 + 3 * 21) / 9 = 87 / 9
  // top 3: 1, 2, 3, 1 -> 4 / 9 = 44.44%
  const ranks = [1, 2, 5, null, 25, 3, 12, null, 1].map((rank) => ({ rank }));

  it('computes ARP, ATRP and SoLV with the default depth', () => {
    const m = computeGridMetrics(ranks);
    expect(m.depth).toBe(20);
    expect(m.total).toBe(9);
    expect(m.found).toBe(6);
    expect(m.top3).toBe(4);
    expect(m.arp).toBe(4);
    expect(m.atrp).toBeCloseTo(87 / 9, 12);
    expect(m.solv).toBeCloseTo(400 / 9, 12);
    expect(averageRankPosition(ranks)).toBe(4);
    expect(averageTotalRankPosition(ranks)).toBeCloseTo(9.666667, 6);
    expect(shareOfLocalVoice(ranks)).toBeCloseTo(44.444444, 6);
  });

  it('honors a custom depth', () => {
    // Depth 10: 12 and 25 are not found. found 1, 2, 5, 3, 1 -> sum 12, ARP 2.4
    // ATRP: (12 + 4 * 11) / 9 = 56 / 9
    const m = computeGridMetrics(ranks, { depth: 10 });
    expect(m.found).toBe(5);
    expect(m.arp).toBeCloseTo(2.4, 12);
    expect(m.atrp).toBeCloseTo(56 / 9, 12);
    expect(m.solv).toBeCloseTo(400 / 9, 12);
  });

  it('handles never found and empty inputs', () => {
    const none = computeGridMetrics([{ rank: null }, { rank: null }, { rank: 30 }]);
    expect(none.arp).toBeNull();
    expect(none.atrp).toBe(21);
    expect(none.solv).toBe(0);

    const empty = computeGridMetrics([]);
    expect(empty).toMatchObject({ arp: null, atrp: null, solv: null, found: 0, total: 0 });
  });

  it('is perfect when ranked first everywhere', () => {
    const m = computeGridMetrics(Array.from({ length: 49 }, () => ({ rank: 1 })));
    expect(m).toMatchObject({ arp: 1, atrp: 1, solv: 100 });
  });

  it('rejects malformed ranks and depth', () => {
    expect(() => computeGridMetrics([{ rank: 0 }])).toThrow(RangeError);
    expect(() => computeGridMetrics([{ rank: 2.5 }])).toThrow(RangeError);
    expect(() => computeGridMetrics([{ rank: 1 }], { depth: 0 })).toThrow(RangeError);
    expect(() => computeGridMetrics([{ rank: 1 }], { depth: 7.5 })).toThrow(RangeError);
  });
});

describe('rankColorBucket', () => {
  it.each([
    [1, 'top3'],
    [3, 'top3'],
    [4, 'top10'],
    [10, 'top10'],
    [11, 'top20'],
    [20, 'top20'],
    [21, 'out'],
    [null, 'out'],
    [0, 'out'],
    [-1, 'out'],
    [Number.NaN, 'out'],
  ] as const)('rank %s -> %s', (rank, bucket) => {
    expect(rankColorBucket(rank)).toBe(bucket);
  });
});

describe('topCompetitors', () => {
  const a = { id: 'a', name: 'Alpha Dental' };
  const b = { id: 'b', name: 'Bravo Dental' };
  const c = { id: 'c', name: 'Charlie Dental' };
  const me = { id: 'me', name: 'My Business' };
  const d = { id: 'd', name: 'Delta Dental' };
  const points = [
    { top3: [a, b, c] },
    { top3: [b, a, me] },
    { top3: [me, b, d] },
    { top3: [a, a, c, d] }, // duplicate a counts once; 4th entry is ignored
  ];

  it('ranks by appearances, then average position', () => {
    const result = topCompetitors(points);
    // me and c both have 2 appearances; me wins on average position (2 vs 3). d appears once
    // because its second listing is the 4th entry of the last point.
    expect(result.map((r) => r.id)).toEqual(['a', 'b', 'me', 'c', 'd']);
    // a: positions 1, 2, 1 -> 3 appearances, avg 4/3. b: 2, 1, 2 -> avg 5/3.
    expect(result[0]).toMatchObject({ id: 'a', name: 'Alpha Dental', appearances: 3, share: 75 });
    expect(result[0]?.averagePosition).toBeCloseTo(4 / 3, 12);
    expect(result[1]).toMatchObject({ id: 'b', appearances: 3 });
    expect(result[1]?.averagePosition).toBeCloseTo(5 / 3, 12);
    expect(result[4]).toMatchObject({ id: 'd', appearances: 1, share: 25, averagePosition: 3 });
  });

  it('breaks equal appearances by better average position', () => {
    const result = topCompetitors(points);
    const c2 = result.find((r) => r.id === 'c');
    const me2 = result.find((r) => r.id === 'me');
    expect(c2?.appearances).toBe(2);
    expect(me2?.appearances).toBe(2);
    expect(me2?.averagePosition).toBe(2);
    expect(c2?.averagePosition).toBe(3);
  });

  it('supports exclusion and limit', () => {
    const result = topCompetitors(points, { excludeIds: ['me'], limit: 2 });
    expect(result.map((r) => r.id)).toEqual(['a', 'b']);
    expect(topCompetitors(points, { excludeIds: ['me'] }).map((r) => r.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(topCompetitors([])).toEqual([]);
    expect(() => topCompetitors(points, { limit: -1 })).toThrow(RangeError);
  });
});

describe('formatLocationCoordinate', () => {
  it('formats with 7 decimals and a z suffix', () => {
    expect(formatLocationCoordinate(41.763711, -72.685093, 15)).toBe('41.7637110,-72.6850930,15z');
    expect(formatLocationCoordinate(0, 0, 3)).toBe('0.0000000,0.0000000,3z');
    expect(formatLocationCoordinate(-0.00000001, 179.123456789, 21)).toBe(
      '0.0000000,179.1234568,21z',
    );
  });

  it('validates zoom and coordinates', () => {
    for (const zoom of [2, 22, 14.5, Number.NaN]) {
      expect(() => formatLocationCoordinate(41, -72, zoom)).toThrow(RangeError);
    }
    expect(() => formatLocationCoordinate(-91, 0, 10)).toThrow(RangeError);
    expect(() => formatLocationCoordinate(0, 200, 10)).toThrow(RangeError);
  });
});
