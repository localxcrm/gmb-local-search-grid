import { describe, expect, it } from 'vitest';
import {
  candidatesFromDataForSeo,
  competitorId,
  matchTarget,
  normalizeName,
  type RankedCandidate,
} from './match';

const TARGET = {
  name: 'Joe’s Pizza & Pasta',
  cid: '1234567890',
  placeId: 'ChIJtarget',
  featureId: '0x89c2:0xabc',
  lat: 40.7,
  lng: -74.0,
};

const other = (rank: number, extra: Partial<RankedCandidate> = {}): RankedCandidate => ({
  rank,
  name: `Other ${rank}`,
  cid: `9${rank}`,
  lat: 40.7,
  lng: -74.0,
  ...extra,
});

describe('matchTarget', () => {
  it('matches by CID first, even when a weaker id matches earlier', () => {
    const list = [
      other(1, { placeId: 'ChIJtarget', cid: '111' }),
      other(2),
      other(3, { cid: '1234567890' }),
    ];
    const r = matchTarget(list, TARGET, 20);
    expect(r).toMatchObject({ rank: 3, matchedBy: 'cid' });
    expect(r.top3.map((c) => c.self ?? false)).toEqual([false, false, true]);
  });

  it('ignores leading zeros in CIDs', () => {
    expect(matchTarget([other(4, { cid: '001234567890' })], TARGET, 20).rank).toBe(4);
  });

  it('falls back to place id, then feature id', () => {
    expect(matchTarget([other(1), other(2, { placeId: 'ChIJtarget' })], TARGET, 20)).toMatchObject({
      rank: 2,
      matchedBy: 'place_id',
    });
    expect(
      matchTarget([other(1), other(5, { featureId: '0X89C2:0XABC' })], TARGET, 20),
    ).toMatchObject({ rank: 5, matchedBy: 'feature_id' });
  });

  it('matches by normalized name only within 200 m', () => {
    const near = { rank: 6, name: 'JOE’S PIZZA AND PASTA', lat: 40.7005, lng: -74.0 }; // ~55 m
    const far = { rank: 2, name: 'Joes Pizza & Pasta', lat: 40.71, lng: -74.0 }; // ~1.1 km
    expect(matchTarget([far], TARGET, 20).rank).toBeNull();
    expect(matchTarget([far, near], TARGET, 20)).toMatchObject({
      rank: 6,
      matchedBy: 'name_distance',
    });
  });

  it('never takes a sibling branch for the target: same name nearby, another id', () => {
    const near = { rank: 2, name: 'Joe’s Pizza & Pasta', lat: 40.7005, lng: -74.0 };
    // Each kind of id on its own is enough to tell the two places apart.
    expect(matchTarget([{ ...near, cid: '555' }], TARGET, 20).rank).toBeNull();
    expect(matchTarget([{ ...near, placeId: 'ChIJsibling' }], TARGET, 20).rank).toBeNull();
    expect(matchTarget([{ ...near, featureId: '0x89c2:0xdef' }], TARGET, 20).rank).toBeNull();
    // The sibling ranks above the real one: the real one is still found by its id.
    expect(
      matchTarget([{ ...near, cid: '555' }, other(7, { cid: '1234567890' })], TARGET, 20),
    ).toMatchObject({ rank: 7, matchedBy: 'cid' });
    // An id the target does not have says nothing: the name still decides.
    expect(matchTarget([{ ...near, cid: '555' }], { ...TARGET, cid: undefined }, 20)).toMatchObject(
      { rank: 2, matchedBy: 'name_distance' },
    );
    // The same id written another way is not a conflict.
    expect(
      matchTarget(
        [{ ...near, cid: '555' }],
        { name: TARGET.name, cid: '0555', lat: 40.7, lng: -74 },
        20,
      ).matchedBy,
    ).toBe('cid');
  });

  it('handles missing fields on both sides without matching', () => {
    const empty: RankedCandidate[] = [{ rank: 1 }, { rank: 2, name: 'Joe’s Pizza & Pasta' }];
    expect(matchTarget(empty, TARGET, 20).rank).toBeNull();
    expect(matchTarget([other(1)], { name: 'X' }, 20).rank).toBeNull();
    expect(matchTarget([], TARGET, 20)).toEqual({ rank: null, matchedBy: null, top3: [] });
  });

  it('counts only ranks within the depth but keeps the top 3', () => {
    const list = Array.from({ length: 25 }, (_, i) => other(i + 1));
    list[21] = other(22, { cid: '1234567890' });
    const r = matchTarget(list, TARGET, 20);
    expect(r.rank).toBeNull();
    expect(r.top3.map((c) => c.rank)).toEqual([1, 2, 3]);
    expect(matchTarget(list, TARGET, 30).rank).toBe(22);
  });

  it('gives competitors stable ids', () => {
    expect(competitorId({ rank: 1, cid: '0042' })).toBe('cid:42');
    expect(competitorId({ rank: 1, placeId: 'ChIJx' })).toBe('pid:ChIJx');
    expect(competitorId({ rank: 1, name: 'Café  Bom!' })).toBe('name:cafe bom');
    expect(normalizeName('  Ação & Cia. ')).toBe('acao and cia');
  });
});

describe('candidatesFromDataForSeo', () => {
  it('skips paid items, uses rank_group and tolerates nulls', () => {
    const c = candidatesFromDataForSeo([
      { type: 'maps_paid_item', rank_absolute: 1, title: 'Ad' },
      { type: 'maps_search', rank_group: 1, rank_absolute: 2, title: 'A', cid: '1', latitude: 1 },
      { type: 'maps_search', rank_group: null, rank_absolute: null, title: null, cid: null },
    ]);
    expect(c).toEqual([
      {
        rank: 1,
        name: 'A',
        cid: '1',
        placeId: undefined,
        featureId: undefined,
        lat: 1,
        lng: undefined,
      },
      {
        rank: 2,
        name: undefined,
        cid: undefined,
        placeId: undefined,
        featureId: undefined,
        lat: undefined,
        lng: undefined,
      },
    ]);
    expect(candidatesFromDataForSeo(null)).toEqual([]);
  });
});
