import type { PlaceDetails } from '@gbp/shared';
import { describe, expect, it } from 'vitest';
import {
  buildLocalScan,
  categoryGaps,
  centerFromUrl,
  formatDistance,
  meanCenter,
  samePlace,
} from './scan';

const place = (
  name: string,
  categories: string[],
  extra: Partial<PlaceDetails> = {},
): PlaceDetails => ({
  name,
  primaryCategory: categories[0] as string,
  categories,
  ...extra,
});

describe('category gaps', () => {
  const competitors = [
    { categories: ['Bakery', 'Café', 'Breakfast restaurant'] },
    { categories: ['Bakery', 'Cafe'] },
    { categories: ['Bakery', 'Pastry shop'] },
    { categories: ['Bakery', 'Coffee shop', 'Pastry shop'] },
    { categories: ['Bakery'] },
    { categories: ['Bakery'] },
    { categories: ['Bakery'] },
    { categories: ['Bakery'] },
    { categories: ['Bakery'] },
    { categories: ['Bakery'] },
  ];

  it('lists categories at least 30% of competitors have and the target lacks', () => {
    // Café/Cafe: 2/10 (20%), Pastry shop 2/10 (20%): below the threshold.
    expect(categoryGaps(['Bakery'], competitors)).toEqual([]);
    const more = [...competitors.slice(0, 9), { categories: ['Bakery', 'Café'] }];
    // Café now 3/10 = 30%: included, accent-insensitive grouping keeps the first label.
    expect(categoryGaps(['bakery'], more)).toEqual([{ category: 'Café', count: 3, share: 0.3 }]);
    expect(categoryGaps(['Bakery', 'CAFE'], more)).toEqual([]);
  });

  it('counts a category once per competitor and sorts by frequency', () => {
    const gaps = categoryGaps(
      ['Bakery'],
      [
        { categories: ['Bakery', 'Café', 'Cafe'] },
        { categories: ['Pastry shop', 'Café'] },
        { categories: ['Pastry shop'] },
      ],
    );
    expect(gaps.map((g) => [g.category, g.count])).toEqual([
      ['Café', 2],
      ['Pastry shop', 2],
    ]);
    expect(categoryGaps(['Bakery'], [])).toEqual([]);
  });
});

describe('search center and distances', () => {
  it('reads @lat,lng from the URL', () => {
    expect(
      centerFromUrl('https://www.google.com/maps/search/bakery/@-23.5617,-46.6559,15z?hl=en'),
    ).toEqual({ lat: -23.5617, lng: -46.6559 });
    expect(centerFromUrl('https://www.google.com/maps/search/bakery')).toBeNull();
    expect(centerFromUrl('https://www.google.com/maps/@95,10,3z')).toBeNull();
    expect(centerFromUrl(undefined)).toBeNull();
  });

  it('never takes an "@" in a business name for the center', () => {
    for (const name of ['Bar+@12,34', 'Bar+%4012,34', 'Bar+%2F%4012,34', 'Bar+%252F%4012,34']) {
      expect(centerFromUrl(`https://www.google.com/maps/place/${name}/data=!4m2`)).toBeNull();
      expect(
        centerFromUrl(`https://www.google.com/maps/place/${name}/@-23.5,-46.6,17z/data=!4m2`),
      ).toEqual({ lat: -23.5, lng: -46.6 });
    }
    expect(centerFromUrl('https://www.google.com/maps/@40.7,-74,12z')).toEqual({
      lat: 40.7,
      lng: -74,
    });
    expect(centerFromUrl('not a url @12,34')).toBeNull();
  });

  it('averages longitudes across the ±180° meridian', () => {
    const fiji = meanCenter([
      place('a', ['x'], { lat: -17, lng: 179.5 }),
      place('b', ['x'], { lat: -16, lng: -179.5 }),
    ]);
    expect(fiji?.lat).toBe(-16.5);
    expect(Math.abs(fiji?.lng ?? 0)).toBeCloseTo(180, 6);
    const three = meanCenter([
      place('a', ['x'], { lat: 0, lng: 179 }),
      place('b', ['x'], { lat: 0, lng: -179 }),
      place('c', ['x'], { lat: 0, lng: -178 }),
    ]);
    expect(three?.lng).toBeCloseTo(-179.3333, 3);
    // Away from the meridian: the plain mean.
    expect(
      meanCenter([
        place('a', ['x'], { lat: -23.5, lng: -46.7 }),
        place('b', ['x'], { lat: -23.6, lng: -46.6 }),
      ])?.lng,
    ).toBeCloseTo(-46.65, 6);
  });

  it('falls back to the mean of the results', () => {
    expect(
      meanCenter([place('a', ['x'], { lat: 0, lng: 0 }), place('b', ['x'], { lat: 2, lng: 4 })]),
    ).toEqual({
      lat: 1,
      lng: 2,
    });
    expect(meanCenter([place('a', ['x'])])).toBeNull();
  });

  it('computes the distance of each result to the center', () => {
    const scan = buildLocalScan({
      places: [
        place('Near', ['Bakery'], { lat: 0, lng: 0 }),
        place('Far', ['Bakery'], { lat: 0, lng: 1 }),
        place('Unknown', ['Bakery']),
      ],
      url: 'https://www.google.com/maps/search/bakery/@0,0,14z',
    });
    expect(scan.centerSource).toBe('url');
    expect(scan.rows[0]?.distanceMeters).toBe(0);
    // One degree of longitude at the equator ≈ 111.2 km.
    expect(scan.rows[1]?.distanceMeters).toBeGreaterThan(111_000);
    expect(scan.rows[1]?.distanceMeters).toBeLessThan(111_400);
    expect(scan.rows[2]?.distanceMeters).toBeNull();
    expect(formatDistance(scan.rows[1]?.distanceMeters ?? null, 'km')).toBe('111 km');
    expect(formatDistance(1609.344 * 2.5, 'mi')).toBe('2.5 mi');
    expect(formatDistance(null, 'km')).toBe('—');
  });
});

describe('local scan table', () => {
  const places = [
    place('Padaria Sol', ['Bakery', 'Café'], {
      cid: '1',
      website: 'https://sol.example',
      rating: 4.6,
      reviewCount: 120,
      lat: 0,
      lng: 0,
    }),
    place('Padaria Lua', ['Bakery'], { cid: '2', lat: 0.01, lng: 0 }),
    place('Pão Bom', ['Bakery', 'Café', 'Pastry shop'], { cid: '3', lat: 0, lng: 0.01 }),
  ];

  it('highlights the target, ranks by list position and finds its gaps', () => {
    const scan = buildLocalScan({ places, target: place('Padaria Lua', ['Bakery'], { cid: '2' }) });
    expect(scan.centerSource).toBe('results');
    expect(scan.targetPosition).toBe(2);
    expect(scan.rows.map((r) => [r.position, r.isTarget, r.hasWebsite])).toEqual([
      [1, false, true],
      [2, true, false],
      [3, false, false],
    ]);
    expect(scan.rows[2]?.secondary).toEqual(['Café', 'Pastry shop']);
    expect(scan.competitors).toBe(2);
    expect(scan.gaps.map((g) => g.category)).toEqual(['Café', 'Pastry shop']);
  });

  it('a sponsored result without a website is unknown, not "no website"', () => {
    const scan = buildLocalScan({
      places: [
        place('Ad Bakery', ['Bakery'], { cid: '7', partial: true }),
        place('Ad With Site', ['Bakery'], {
          cid: '8',
          partial: true,
          website: 'https://ad.example',
        }),
        place('Organic Bakery', ['Bakery'], { cid: '9' }),
      ],
    });
    expect(scan.rows.map((r) => r.hasWebsite)).toEqual([undefined, true, false]);
  });

  it('uses the open profile when it is not in the list', () => {
    const scan = buildLocalScan({
      places,
      target: place('Elsewhere', ['Bakery', 'Café'], { cid: '9' }),
    });
    expect(scan.targetPosition).toBeNull();
    expect(scan.competitors).toBe(3);
    expect(scan.gaps.map((g) => g.category)).toEqual(['Pastry shop']);
    expect(buildLocalScan({ places }).gaps).toEqual([]);
  });

  it('matches places by id first, then by name', () => {
    expect(samePlace(place('A', ['x'], { cid: '1' }), place('B', ['x'], { cid: '1' }))).toBe(true);
    expect(samePlace(place('A', ['x'], { cid: '1' }), place('A', ['x'], { cid: '2' }))).toBe(false);
    expect(samePlace(place('Pão Bom', ['x']), place('pao bom', ['x']))).toBe(true);
  });

  it('compares Place IDs exactly (they are case-sensitive) and feature ids without case', () => {
    const a = place('A', ['x'], { placeId: 'ChIJabcDEFghiJKLmnoPQRstu1' });
    expect(samePlace(a, place('B', ['x'], { placeId: 'ChIJabcDEFghiJKLmnoPQRstu1' }))).toBe(true);
    expect(samePlace(a, place('A', ['x'], { placeId: 'ChIJABCdefGHIjklMNOpqrSTU1' }))).toBe(false);
    expect(
      samePlace(
        place('A', ['x'], { featureId: '0xABC:0xDEF' }),
        place('B', ['x'], { featureId: '0xabc:0xdef' }),
      ),
    ).toBe(true);
  });

  it('without an id in common marks at most one result of the same name as the target', () => {
    const chain = [
      place('Other', ['Bakery'], { cid: '1' }),
      place('Padaria Lua', ['Bakery'], { cid: '2' }),
      place('Padaria Lua', ['Bakery'], { cid: '3' }),
      place('Padaria Lua', ['Bakery'], { cid: '4' }),
    ];
    // The profile read from the page has no id: only the first namesake is taken.
    const byName = buildLocalScan({ places: chain, target: place('padaria lua', ['Bakery']) });
    expect(byName.rows.map((r) => r.isTarget)).toEqual([false, true, false, false]);
    expect(byName.targetPosition).toBe(2);
    expect(byName.competitors).toBe(3);
    // With an id, the id decides and the namesakes are competitors.
    const byId = buildLocalScan({
      places: chain,
      target: place('Padaria Lua', ['Bakery'], { cid: '4' }),
    });
    expect(byId.rows.map((r) => r.isTarget)).toEqual([false, false, false, true]);
  });
});
