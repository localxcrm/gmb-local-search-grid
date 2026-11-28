// @vitest-environment happy-dom
import type { PlaceDetails } from '@gbp/shared';
import { describe, expect, it } from 'vitest';
import {
  fillFromItems,
  findMapsListItems,
  findSearchListItems,
  listItemName,
  matchPlace,
  type ListItem,
} from './lists';

const mount = document.createElement('div');
const alpha: PlaceDetails = {
  name: 'Alpha Bakery',
  primaryCategory: 'Bakery',
  categories: ['Bakery'],
  featureId: '0x1:0xff',
  placeId: 'ChIJAlpha00000000000000000',
};
const beta: PlaceDetails = { name: 'Beta Café', primaryCategory: 'Cafe', categories: ['Cafe'] };
const item = (extra: Partial<ListItem>): ListItem => ({ mount, attach: 'after', ...extra });

describe('matchPlace', () => {
  it('prefers ids, then exact names', () => {
    expect(matchPlace(item({ featureId: '0x1:0xFF', name: 'Other' }), [beta, alpha])).toBe(alpha);
    expect(matchPlace(item({ placeId: alpha.placeId }), [beta, alpha])).toBe(alpha);
    expect(matchPlace(item({ cid: '255' }), [beta, alpha])).toBe(alpha); // derived from feature id
    expect(matchPlace(item({ name: '  beta   CAFÉ ' }), [alpha, beta])).toBe(beta);
    expect(matchPlace(item({ name: 'Gamma' }), [alpha, beta])).toBeUndefined();
  });

  it('does not guess between same-name places without ids', () => {
    const twin = { ...beta, primaryCategory: 'Coffee shop' };
    expect(matchPlace(item({ name: 'Beta Café' }), [beta, twin])).toBeUndefined();
  });
});

describe('DOM adapters', () => {
  it('reads Maps result links', () => {
    document.body.innerHTML = `<div role="feed">
      <a aria-label="Alpha Bakery" href="https://www.google.com/maps/place/Alpha/data=!4m7!3m6!1s0x1:0xff!8m2!19sChIJAlpha00000000000000000"></a>
    </div><a aria-label="Outside" href="/maps/place/Out"></a>`;
    const items = findMapsListItems(document);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'Alpha Bakery',
      featureId: '0x1:0xff',
      placeId: 'ChIJAlpha00000000000000000',
      attach: 'after',
    });
    expect(items[0]?.link).toBe(items[0]?.mount);
  });

  it('mounts on the result card when there is one, and reads its rating label', () => {
    document.body.innerHTML = `<div role="feed">
      <div role="article" id="card" aria-label="Alpha Bakery">
        <a id="link" aria-label="Alpha Bakery" href="/maps/place/Alpha/data=!4m7!3m6!1s0x1:0xff!8m2"></a>
        <div><span role="img" aria-label="4.5 stars 1,234 Reviews"></span>
          <a href="/maps/place/Alpha/photos">Photos</a></div>
      </div>
      <div role="article" id="plain">
        <a aria-label="Beta Café" href="/maps/place/Beta"></a>
        <div><span role="img" aria-label="Wheelchair accessible"></span>
          <span role="img" aria-label="4.2 stars"></span></div>
      </div>
    </div>`;
    const items = findMapsListItems(document);
    // One item per card, for its first link.
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      mount: document.getElementById('card'),
      attach: 'append',
      link: document.getElementById('link'),
      name: 'Alpha Bakery',
      featureId: '0x1:0xff',
      rating: 4.5,
      reviewCount: 1234,
    });
    expect(items[1]).toMatchObject({ mount: document.getElementById('plain'), rating: 4.2 });
    expect(items[1]?.reviewCount).toBeUndefined();
  });

  it('fills a missing review count from the result card, never replacing one', () => {
    const noCount = { ...alpha, rating: 4.5 };
    const counted = { ...beta, rating: 4, reviewCount: 70 };
    const places = [noCount, counted];
    const filled = fillFromItems(places, [
      item({ featureId: '0x1:0xff', rating: 4.4, reviewCount: 72 }),
      item({ name: 'Beta Café', rating: 4.1, reviewCount: 5 }),
      item({ name: 'Gamma', reviewCount: 9 }),
    ]);
    expect(filled).toEqual([{ ...noCount, reviewCount: 72 }, counted]);
    expect(places[0]?.reviewCount).toBeUndefined(); // input untouched
    // Nothing to fill: the very same array.
    expect(fillFromItems(places, [item({ name: 'Beta Café', reviewCount: 5 })])).toBe(places);
    expect(fillFromItems(places, [item({ featureId: '0x1:0xff', rating: 4.4 })])).toBe(places);
  });

  it('drops the status suffix of a result label ("· Visited link")', () => {
    document.body.innerHTML = `<div role="feed">
      <a aria-label="Alpha Bakery · Visited link" href="/maps/place/Alpha/data=!4m7!3m6!1s0x1:0xff!8m2"></a>
      <a aria-label="  Beta   Café  " href="/maps/place/Beta"></a>
      <a aria-label=" · Visited link" href="/maps/place/Gamma"></a>
      <a href="/maps/place/Delta"></a>
    </div>`;
    const items = findMapsListItems(document);
    expect(items.map((i) => i.name)).toEqual(['Alpha Bakery', 'Beta Café', undefined, undefined]);
    expect(items[0]?.featureId).toBe('0x1:0xff');
    expect(listItemName('Alpha · Bakery · Visited link')).toBe('Alpha');
    expect(matchPlace(items[0]!, [beta, alpha])).toBe(alpha);
  });

  it('reads local results on Search, skipping nested items', () => {
    document.body.innerHTML = `
      <div data-cid="255"><div role="heading">Alpha Bakery</div><span data-cid="1">nested</span></div>
      <div data-cid="not-a-number"><div role="heading">Beta Café</div></div>`;
    const items = findSearchListItems(document);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ cid: '255', name: 'Alpha Bakery', attach: 'after' });
    expect(items[0]?.link).toBeUndefined();
    expect(items[1]).toMatchObject({ cid: undefined, name: 'Beta Café' });
  });
});
