import { describe, expect, it } from 'vitest';
import { detectPageKind } from './urls';

describe('detectPageKind', () => {
  it('classifies Google surfaces', () => {
    expect(detectPageKind('https://www.google.com/maps/place/Foo/@1,2,15z')).toBe('maps_place');
    expect(detectPageKind('https://www.google.com/maps/search/bakery')).toBe('maps_search');
    expect(detectPageKind('https://www.google.com/search?q=bakery&tbm=lcl')).toBe('local_finder');
    expect(detectPageKind('https://www.google.com/search?q=bakery')).toBe('serp_pack');
  });

  it('takes only udm=1 and tbm=lcl for the Local Finder', () => {
    const base = 'https://www.google.com/search?q=bakery';
    expect(detectPageKind(`${base}&udm=1`)).toBe('local_finder');
    expect(detectPageKind(`${base}&udm=1&tbm=lcl`)).toBe('local_finder');
    // Image search (udm=2), web (udm=14) and an empty value are ordinary result pages.
    for (const query of ['&udm=2', '&udm=14', '&udm=', '&udm=10', '&tbm=isch']) {
      expect(detectPageKind(`${base}${query}`), query).toBe('serp_pack');
    }
  });

  it('rejects other hosts and garbage', () => {
    expect(detectPageKind('https://evil.example/maps/place/x')).toBe('other');
    expect(detectPageKind('not a url')).toBe('other');
  });
});
