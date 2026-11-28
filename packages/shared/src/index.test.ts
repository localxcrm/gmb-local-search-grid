import { describe, expect, it } from 'vitest';
import {
  ContentToBackgroundMessageSchema,
  ParserMapSchema,
  PlaceDetailsSchema,
  parseBackgroundMessage,
  parseContentMessage,
} from './index.js';

const place = {
  name: 'Padaria Exemplo',
  primaryCategory: 'Bakery',
  categories: ['Bakery', 'Cafe'],
};

describe('shared contracts', () => {
  it('validates place details with optional fields', () => {
    expect(
      PlaceDetailsSchema.parse({ ...place, cid: '12345678901234567890', lat: -23.5 }),
    ).toMatchObject(place);
    expect(PlaceDetailsSchema.safeParse({ ...place, rating: 7 }).success).toBe(false);
  });

  it('validates parser maps', () => {
    expect(ParserMapSchema.safeParse({ version: 1, paths: { name: [6, 11] } }).success).toBe(true);
    expect(ParserMapSchema.safeParse({ version: 1, paths: { name: [-1] } }).success).toBe(false);
  });

  it('discriminates messages', () => {
    const msg = {
      type: 'place/detected',
      url: 'https://www.google.com/maps/place/x',
      source: 'dom',
      place,
    };
    expect(ContentToBackgroundMessageSchema.parse(msg).type).toBe('place/detected');
    expect(parseContentMessage({ type: 'unknown' })).toBeNull();
    expect(parseBackgroundMessage({ type: 'tab/set-enabled', enabled: true })).toEqual({
      type: 'tab/set-enabled',
      enabled: true,
    });
  });
});
