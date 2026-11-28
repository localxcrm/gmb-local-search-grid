import { describe, expect, it } from 'vitest';
import { MAX_PLACES_PER_MESSAGE, parseContentMessage } from './messages.js';
import {
  MAX_PLACE_CATEGORIES,
  MAX_PLACE_ID_CHARS,
  MAX_PLACE_NAME_CHARS,
  MAX_PLACE_WEBSITE_CHARS,
  PlaceDetailsSchema,
} from './place.js';

const url = 'https://www.google.com/maps/place/Example/@1,2,15z';
const place = {
  name: 'Padaria Lua Inventada',
  primaryCategory: 'Padaria',
  categories: ['Padaria', 'Cafeteria', 'Confeitaria'],
  placeId: 'ChIJ0000000000000000000000000',
  cid: '12345678901234567890',
  featureId: '0x94ce5a2b2ed7f3a1:0xab54a98ceb1f0ad2',
  kgId: '/g/11abcdefgh',
  lat: -23.5,
  lng: -46.6,
  address: 'Rua Inventada, 123 - Centro, São Paulo - SP, 01000-000',
  phone: '(11) 5555-0100',
  website: 'https://padaria-lua-inventada.example',
  rating: 4.7,
  reviewCount: 321,
};

describe('PlaceDetailsSchema size limits', () => {
  it('accepts an ordinary place, and values at the limits', () => {
    expect(PlaceDetailsSchema.parse(place)).toEqual(place);
    const atLimit = {
      ...place,
      name: 'n'.repeat(MAX_PLACE_NAME_CHARS),
      categories: Array.from({ length: MAX_PLACE_CATEGORIES }, (_, i) => `c${i}`),
      placeId: 'p'.repeat(MAX_PLACE_ID_CHARS),
      website: `https://x.example/${'w'.repeat(MAX_PLACE_WEBSITE_CHARS - 18)}`,
    };
    expect(PlaceDetailsSchema.safeParse(atLimit).success).toBe(true);
  });

  it('refuses oversized strings and lists in every field', () => {
    const huge = 'x'.repeat(1024 * 1024);
    const overrides: Array<Record<string, unknown>> = [
      { name: huge },
      { name: 'n'.repeat(MAX_PLACE_NAME_CHARS + 1) },
      { primaryCategory: huge },
      { categories: [huge] },
      { categories: Array.from({ length: MAX_PLACE_CATEGORIES + 1 }, (_, i) => `c${i}`) },
      { placeId: huge },
      { cid: huge },
      { featureId: huge },
      { kgId: huge },
      { address: huge },
      { phone: huge },
      { website: huge },
    ];
    for (const override of overrides) {
      const result = PlaceDetailsSchema.safeParse({ ...place, ...override });
      expect(result.success, Object.keys(override).join()).toBe(false);
    }
  });
});

describe('place messages size limits', () => {
  it('accepts a full list and refuses one past the limit', () => {
    const list = (n: number) => ({
      type: 'places/listed',
      url,
      source: 'network',
      places: Array.from({ length: n }, () => place),
    });
    expect(parseContentMessage(list(MAX_PLACES_PER_MESSAGE))).not.toBeNull();
    expect(parseContentMessage(list(MAX_PLACES_PER_MESSAGE + 1))).toBeNull();
  });

  it('refuses a place or a page URL that is megabytes long', () => {
    const huge = 'x'.repeat(1024 * 1024);
    const detected = { type: 'place/detected', url, source: 'network', place };
    expect(parseContentMessage(detected)).not.toBeNull();
    expect(parseContentMessage({ ...detected, place: { ...place, name: huge } })).toBeNull();
    expect(parseContentMessage({ ...detected, url: `${url}?x=${huge}` })).toBeNull();
    expect(
      parseContentMessage({ type: 'page/navigated', url: `${url}?x=${huge}`, pageKind: 'other' }),
    ).toBeNull();
  });
});

describe('review and post dates', () => {
  const review = (date: string) => ({
    type: 'reviews/loaded',
    url,
    reviews: [{ id: 'r1', rating: 5, date, dateApproximate: false }],
  });

  it('accepts calendar dates and timestamps', () => {
    for (const date of [
      '2026-01-02',
      '2026-12-31',
      '2026-10-20T10:00:00Z',
      '2026-09-30T10:00:00.000+02:00',
    ]) {
      expect(parseContentMessage(review(date)), date).not.toBeNull();
    }
  });

  it('refuses months outside 01-12 and days outside 01-31', () => {
    for (const date of [
      '2026-13-01',
      '2026-99-01',
      '2026-00-10',
      '2026-01-00',
      '2026-01-32',
      '2026-01-99',
    ]) {
      expect(parseContentMessage(review(date)), date).toBeNull();
    }
  });
});
