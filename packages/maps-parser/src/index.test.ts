import { describe, expect, it } from 'vitest';
import {
  cidFromFeatureId,
  extractAppInitializationState,
  findFeatureId,
  findKgId,
  findPlaceId,
  getAtPath,
  kgSearchUrl,
  mapsCidUrl,
  PACKAGE_NAME,
  reviewsUrl,
  reviewWriteUrl,
  safeJsonParse,
  scanArrayLiteral,
  stripXssiPrefix,
} from './index.js';

describe('@gbp/maps-parser', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@gbp/maps-parser');
  });
});

describe('XSSI prefix and JSON', () => {
  it.each([
    [")]}'\n[1,2]"],
    [")]}'[1,2]"],
    [")]}',\n[1,2]"],
    [')]}\n[1,2]'],
    ["\uFEFF  )]}'\r\n[1,2]"],
    ['while(1);[1,2]'],
    ['[1,2]'],
  ])('strips variant %j', (input) => {
    expect(safeJsonParse(input)).toEqual([1, 2]);
  });

  it('keeps text without prefix', () => {
    expect(stripXssiPrefix('  {"a":1}')).toBe('{"a":1}');
  });

  it('returns undefined for invalid input instead of throwing', () => {
    expect(safeJsonParse(")]}'\n[1,")).toBeUndefined();
    expect(safeJsonParse('')).toBeUndefined();
    expect(safeJsonParse(42)).toBeUndefined();
    expect(safeJsonParse('null')).toBeNull();
  });
});

describe('getAtPath', () => {
  const root = [0, [1, [2, 'deep']], null];

  it('reads nested values', () => {
    expect(getAtPath(root, [1, 1, 1])).toBe('deep');
    expect(getAtPath(root, [])).toBe(root);
  });

  it('never throws on missing or malformed paths', () => {
    expect(getAtPath(root, [9])).toBeUndefined();
    expect(getAtPath(root, [2, 0])).toBeUndefined();
    expect(getAtPath(root, [0, 0])).toBeUndefined();
    expect(getAtPath(root, [-1])).toBeUndefined();
    expect(getAtPath(root, [1.5])).toBeUndefined();
    expect(getAtPath(null, [0])).toBeUndefined();
    expect(getAtPath(root, 'x' as unknown as number[])).toBeUndefined();
    expect(getAtPath({ 0: 'obj' }, [0])).toBeUndefined();
  });
});

describe('id heuristics', () => {
  const payload = [
    null,
    ['text', ['https://example.test/?placeid=ChIJAbcdefghijklmnopqrstuv&x=1']],
    [[['!1s0x89c259a61c75684f:0x79d31adb123348d2!8m2']]],
    ['/maps/place/x', '/g/11abc_def'],
    '/m/0xyz',
  ];

  it('finds a Place ID inside a URL', () => {
    expect(findPlaceId(payload)).toBe('ChIJAbcdefghijklmnopqrstuv');
  });

  it('finds a feature id inside a URL fragment', () => {
    expect(findFeatureId(payload)).toBe('0x89c259a61c75684f:0x79d31adb123348d2');
  });

  it('finds the first exact KG id (/g/ or /m/)', () => {
    expect(findKgId(payload)).toBe('/g/11abc_def');
    expect(findKgId(['/m/0xyz'])).toBe('/m/0xyz');
    expect(findKgId(['https://x.test/g/abc'])).toBeUndefined();
  });

  it('ignores short or embedded look-alikes', () => {
    expect(findPlaceId(['ChIJshort', 'xChIJAbcdefghijklmnopqrstuv'])).toBeUndefined();
  });

  it('respects depth and node limits', () => {
    let deep: unknown = 'ChIJAbcdefghijklmnopqrstuv';
    for (let i = 0; i < 60; i++) deep = [deep];
    expect(findPlaceId(deep)).toBeUndefined();
    expect(findPlaceId(deep, { maxDepth: 100 })).toBe('ChIJAbcdefghijklmnopqrstuv');
    const wide = [...new Array(100).fill(0), 'ChIJAbcdefghijklmnopqrstuv'];
    expect(findPlaceId(wide, { maxNodes: 50 })).toBeUndefined();
  });

  it('survives cyclic structures thanks to the limits', () => {
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    expect(findPlaceId(cyclic)).toBeUndefined();
  });
});

describe('derivations', () => {
  it('derives CID from the second half of the feature id', () => {
    expect(cidFromFeatureId('0x1:0x75bcd15')).toBe('123456789');
  });

  it('keeps CIDs above 2^53 exact', () => {
    expect(cidFromFeatureId('0x94ce59a1b2c3d4e5:0xe3b0c44298fc1c14')).toBe('16406829232824261652');
    expect(cidFromFeatureId('0x0:0xffffffffffffffff')).toBe('18446744073709551615');
    expect(BigInt(cidFromFeatureId('0x0:0x20000000000001') ?? '0')).toBe(2n ** 53n + 1n);
  });

  it('rejects malformed feature ids', () => {
    expect(cidFromFeatureId('0x1')).toBeNull();
    expect(cidFromFeatureId('0x1:0x0')).toBeNull();
    expect(cidFromFeatureId('0x1:0x1ffffffffffffffff')).toBeNull();
    expect(cidFromFeatureId('ChIJ:abc')).toBeNull();
  });

  it('builds links with encoding', () => {
    expect(reviewWriteUrl('ChIJAbc_-123')).toBe(
      'https://search.google.com/local/writereview?placeid=ChIJAbc_-123',
    );
    expect(reviewsUrl('ChIJ a&b')).toBe(
      'https://search.google.com/local/reviews?placeid=ChIJ%20a%26b',
    );
    expect(mapsCidUrl('16406829232824261652')).toBe(
      'https://maps.google.com/?cid=16406829232824261652',
    );
    expect(kgSearchUrl('/g/11abc')).toBe('https://www.google.com/search?kgmid=%2Fg%2F11abc');
  });
});

describe('extractAppInitializationState', () => {
  it('handles brackets and escaped quotes inside strings', () => {
    const script =
      'var a=1;window.APP_INITIALIZATION_STATE=[["x]y","q\\"]\\"","it\'s ]"],"\\\\",[[]]];window.B=[2];';
    expect(extractAppInitializationState(script)).toEqual([['x]y', 'q"]"', "it's ]"], '\\', [[]]]);
  });

  it('feature id heuristics ignore hex-adjacent look-alikes', () => {
    expect(findFeatureId(['ab0x1:0x2', '0x1:0x2f00000000000000000'])).toBeUndefined();
  });

  it('skips unbalanced or non-JSON assignments and keeps searching', () => {
    const text =
      'APP_INITIALIZATION_STATE=[foo(1)];x="APP_INITIALIZATION_STATE == y";APP_INITIALIZATION_STATE = [1,"]"]';
    expect(extractAppInitializationState(text)).toEqual([1, ']']);
  });

  it('returns null when absent or never closed', () => {
    expect(extractAppInitializationState('<html></html>')).toBeNull();
    expect(extractAppInitializationState('APP_INITIALIZATION_STATE=[1,[2')).toBeNull();
    expect(extractAppInitializationState(undefined as unknown as string)).toBeNull();
  });

  it('scanArrayLiteral reports the closing index', () => {
    expect(scanArrayLiteral('[1,"]",[2]] tail', 0)).toBe(11);
    expect(scanArrayLiteral("['a]\\'b'] tail", 0)).toBe(9);
    expect(scanArrayLiteral('x', 0)).toBe(-1);
  });
});
