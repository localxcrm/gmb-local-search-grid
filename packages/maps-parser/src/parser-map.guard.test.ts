import type { ParserMap } from '@gbp/shared';
import { describe, expect, it } from 'vitest';
import appStateHtml from '../fixtures/app-state.html?raw';
import expectedJson from '../fixtures/place-network.expected.json?raw';
import placePayload from '../fixtures/place-network.txt?raw';
import reviewsPage2 from '../fixtures/reviews-network-page2.txt?raw';
import reviewsPage3 from '../fixtures/reviews-network-page3.txt?raw';
import reviewsPayload from '../fixtures/reviews-network.txt?raw';
import searchPayload from '../fixtures/search-results.txt?raw';
import updatesPage2 from '../fixtures/updates-network-page2.txt?raw';
import updatesPayload from '../fixtures/updates-network.txt?raw';
import {
  DEFAULT_PARSER_MAP,
  extractAppInitializationState,
  getAtPath,
  parsePlaceFromArray,
  parsePostsPage,
  parseReviewsPage,
  parseSearchResults,
  parseSearchResultsFromAppState,
  placeNodeFromAppState,
  placeNodeFromNetwork,
  safeJsonParse,
} from './index.js';

/**
 * Safety net for the POSITIONS in the bundled parser map.
 *
 * Some fields have a second way of being read (id heuristics, the author
 * label, the formatted post date). With the fixtures as they are, that second
 * way gives the same value, so a wrong position for those keys went unnoticed
 * by every other test. Here each of them is read with its fallback turned off.
 */

const NOW = Date.UTC(2026, 10, 18, 12);
const expected = JSON.parse(expectedJson) as Record<string, unknown>;

function without(...keys: string[]): ParserMap {
  const paths = { ...DEFAULT_PARSER_MAP.paths };
  for (const key of keys) delete paths[key];
  return { version: DEFAULT_PARSER_MAP.version, paths };
}

describe('positions that a fallback would otherwise hide', () => {
  it('featureId [10], placeId [78] and kgId [89] are read by path, without heuristics', () => {
    const node = placeNodeFromNetwork(safeJsonParse(placePayload), DEFAULT_PARSER_MAP);
    const place = parsePlaceFromArray(node, DEFAULT_PARSER_MAP, { heuristics: false });
    expect(place).toEqual(expected);
    // The CID only exists because the feature id was found.
    expect(place.cid).toBe('16406829232824261652');
  });

  it('a result list entry gives its ids by path too', () => {
    // Third entry of the list: the organic "Cafe Cometa Imaginario".
    const node = getAtPath(safeJsonParse(searchPayload), [64, 2, 1]);
    const place = parsePlaceFromArray(node, DEFAULT_PARSER_MAP, {
      heuristics: false,
      overridePrefix: 'search.',
    });
    expect(place).toMatchObject({
      name: 'Cafe Cometa Imaginario',
      placeId: 'ChIJSyntheticCafeCometa0003',
      featureId: '0x94ce59ffff000001:0x0000000000000abc',
      cid: '2748',
    });
  });

  it('reviews.authorReviewCount [0,1,4,5,5] is read without the author label', () => {
    const { reviews } = parseReviewsPage(reviewsPayload, without('reviews.authorLabel'), {
      now: NOW,
    });
    expect(reviews.map((r) => [r.id, r.authorReviewCount])).toEqual([
      ['SyntheticReview0001', 57],
      ['SyntheticReview0002', 3],
      ['SyntheticReview0003', undefined],
      // Its count only exists in the label, which this map does not read.
      ['SyntheticReview0008', undefined],
      ['SyntheticReview0009', 8],
      ['SyntheticReview0010', 4],
    ]);
  });

  it('posts.time [2,0] is read without the formatted date', () => {
    const map = without('posts.relativeDate');
    const first = parsePostsPage(updatesPayload, map, { now: NOW }).posts;
    expect(first.map((p) => [p.id, p.date, p.dateApproximate])).toEqual([
      ['7000000000000000001', '2026-11-01', false],
      // Only has a formatted date, which this map does not read.
      ['7000000000000000002', undefined, false],
      ['7000000000000000003', '2026-08-20', false],
    ]);
    // The second page carries the epoch alone.
    const second = parsePostsPage(updatesPage2, DEFAULT_PARSER_MAP, { now: NOW }).posts;
    expect(second.map((p) => p.date)).toEqual([
      '2026-01-04',
      '2026-02-07',
      '2026-03-10',
      '2026-04-13',
    ]);
  });
});

/** Everything the fixtures give, each fallback also read on its own. */
function readFixtures(map: ParserMap): unknown {
  const opts = { now: NOW };
  const dropFrom = (key: string): ParserMap => {
    const paths = { ...map.paths };
    delete paths[key];
    return { version: map.version, paths };
  };
  const noLabel = dropFrom('reviews.authorLabel');
  const noFormatted = dropFrom('posts.relativeDate');
  return {
    place: parsePlaceFromArray(placeNodeFromNetwork(safeJsonParse(placePayload), map), map, {
      heuristics: false,
    }),
    appStatePlace: parsePlaceFromArray(
      placeNodeFromAppState(extractAppInitializationState(appStateHtml), map),
      map,
      { heuristics: false },
    ),
    appStateList: parseSearchResultsFromAppState(appStateHtml, map),
    search: parseSearchResults(searchPayload, map),
    reviews: [reviewsPayload, reviewsPage2, reviewsPage3].map((body) => [
      parseReviewsPage(body, map, opts),
      parseReviewsPage(body, noLabel, opts),
    ]),
    posts: [updatesPayload, updatesPage2].map((body) => [
      parsePostsPage(body, map, opts),
      parsePostsPage(body, noFormatted, opts),
    ]),
  };
}

describe('every position of the bundled map is held by a fixture', () => {
  /**
   * Keys no fixture file exercises. The single-place search layout is only
   * tested with arrays built inside parser.test.ts. When a fixture for it is
   * added, this list must shrink (the test below fails until it does).
   */
  const WITHOUT_FIXTURE = ['search.listAlt', 'search.listAltItemPlace'];

  const baseline = JSON.stringify(readFixtures(DEFAULT_PARSER_MAP));

  it('the fixtures give data to compare', () => {
    expect(baseline).toContain('Padaria Lua Inventada');
    expect(baseline).toContain('SyntheticReview0001');
    expect(baseline).toContain('7000000000000000001');
  });

  it('pointing any key at a dead position changes what the fixtures give', () => {
    const unnoticed = Object.keys(DEFAULT_PARSER_MAP.paths).filter((key) => {
      const broken: ParserMap = {
        version: DEFAULT_PARSER_MAP.version,
        paths: { ...DEFAULT_PARSER_MAP.paths, [key]: [9999] },
      };
      return JSON.stringify(readFixtures(broken)) === baseline;
    });
    expect(unnoticed.sort()).toEqual([...WITHOUT_FIXTURE].sort());
  });
});
