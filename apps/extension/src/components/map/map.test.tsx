// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { mount, settle } from '@/test/react';
import { BaseMapModeContext } from './base-map-context';
import { FallbackMap } from './FallbackMap';
import { GridMap } from './GridMap';
import {
  areaAround,
  boundsOf,
  buildMapStyle,
  changeArrow,
  pinLabel,
  pinTone,
  type MapPin,
} from './map-model';
import baseStyle from './basemap-style.json';
import {
  BASE_MAP_PROVIDER,
  OPENFREEMAP_HOST,
  isProviderUrl,
  resolveBaseMapProvider,
  tilesFile,
} from './provider';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const pin = (key: string, lat: number, lng: number, over: Partial<MapPin> = {}): MapPin => ({
  key,
  lat,
  lng,
  status: 'done',
  rank: 1,
  top3: [],
  ...over,
});

describe('map model', () => {
  it('colors pins in four rank bands, grey when failed', () => {
    expect(pinTone({ status: 'done', rank: 3 })).toBe('green');
    expect(pinTone({ status: 'done', rank: 4 })).toBe('yellow');
    expect(pinTone({ status: 'done', rank: 10 })).toBe('yellow');
    expect(pinTone({ status: 'done', rank: 11 })).toBe('orange');
    expect(pinTone({ status: 'done', rank: 20 })).toBe('orange');
    expect(pinTone({ status: 'done', rank: 21 })).toBe('red');
    expect(pinTone({ status: 'done', rank: null })).toBe('red');
    expect(pinTone({ status: 'failed', rank: null })).toBe('grey');
    expect(pinTone({ status: 'pending', rank: null })).toBe('pending');
  });

  it('labels pins with the rank', () => {
    expect(pinLabel({ status: 'done', rank: 7 }, 20)).toBe('7');
    expect(pinLabel({ status: 'done', rank: null }, 20)).toBe('20+');
    expect(pinLabel({ status: 'failed', rank: null }, 20)).toBe('×');
    expect(pinLabel({ status: 'posted', rank: null }, 20)).toBe('…');
    expect(changeArrow('up')).toBe('↑');
    expect(changeArrow('down')).toBe('↓');
    expect(changeArrow('same')).toBe('');
  });

  it('accepts only plain .pmtiles file names', () => {
    expect(tilesFile(undefined)).toBeNull();
    expect(tilesFile('')).toBeNull();
    expect(tilesFile('us-2026.pmtiles')).toBe('us-2026.pmtiles');
    expect(tilesFile('../secret.pmtiles')).toBeNull();
    expect(tilesFile('https://evil.example/x.pmtiles')).toBeNull();
    expect(tilesFile('basemap.mbtiles')).toBeNull();
  });

  it('uses the public key-less provider unless a tiles file is configured', () => {
    // This build (tests, e2e, the default store build) sets no WXT_TILES_FILE.
    expect(BASE_MAP_PROVIDER).toEqual({
      kind: 'public',
      name: 'OpenFreeMap',
      host: 'tiles.openfreemap.org',
      styleUrl: 'https://tiles.openfreemap.org/styles/positron',
    });
    expect(resolveBaseMapProvider(undefined, 'https://api.example')).toEqual(BASE_MAP_PROVIDER);
    // An invalid name never becomes a request to our API.
    expect(resolveBaseMapProvider('../x.pmtiles', 'https://api.example').kind).toBe('public');
    expect(resolveBaseMapProvider('us-2026.pmtiles', 'https://api.example')).toEqual({
      kind: 'own',
      name: 'PMTiles',
      host: 'api.example',
      tilesUrl: 'https://api.example/tiles/us-2026.pmtiles',
    });
  });

  it('lets the public base map request its own host only', () => {
    const ok = (url: string) => isProviderUrl(url, OPENFREEMAP_HOST);
    expect(ok('https://tiles.openfreemap.org/styles/positron')).toBe(true);
    expect(ok('https://tiles.openfreemap.org/planet/20261115_080022_pt/14/1/2.pbf')).toBe(true);
    expect(ok('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf')).toBe(true);
    expect(ok('http://tiles.openfreemap.org/styles/positron')).toBe(false);
    expect(ok('https://tiles.openfreemap.org.evil.example/x')).toBe(false);
    expect(ok('https://fonts.example/Noto/0-255.pbf')).toBe(false);
    expect(ok('https://evil.example/?u=https://tiles.openfreemap.org/')).toBe(false);
    expect(ok('not a url')).toBe(false);
  });

  it('builds a style with only our tiles: no glyphs, sprites or labels', () => {
    const style = buildMapStyle('https://api.example/tiles/basemap.pmtiles');
    expect(style.sources.basemap.url).toBe('pmtiles://https://api.example/tiles/basemap.pmtiles');
    expect(baseStyle.sources.basemap.url).toBe('pmtiles://TILES_URL');
    expect(style).not.toHaveProperty('glyphs');
    expect(style).not.toHaveProperty('sprite');
    expect(style.layers.some((l) => l.type === 'symbol')).toBe(false);
  });

  it('frames a whole grid whatever its radius, and a square area around a point', () => {
    // A 9×9 grid 20 miles from its center: about 0.29° of latitude each way.
    const wide = boundsOf(
      [
        { lat: 40.42, lng: -74.38 },
        { lat: 41.0, lng: -73.62 },
      ],
      0.1,
    );
    expect(wide.minLat).toBeLessThan(40.42);
    expect(wide.maxLat).toBeGreaterThan(41.0);
    expect(wide.minLng).toBeLessThan(-74.38);
    expect(wide.maxLng).toBeGreaterThan(-73.62);

    const [sw, ne] = areaAround({ lat: 40.71, lng: -73.99 }, 25);
    expect((ne.lat - 40.71) * 111.32).toBeCloseTo(25, 6);
    expect((40.71 - sw.lat) * 111.32).toBeCloseTo(25, 6);
    // East-west it is the same distance on the ground, so more degrees than north-south.
    const kmEast = (ne.lng + 73.99) * 111.32 * Math.cos((40.71 * Math.PI) / 180);
    expect(kmEast).toBeCloseTo(25, 6);
    expect(ne.lng - sw.lng).toBeGreaterThan(ne.lat - sw.lat);
  });

  it('pads the bounds around the points', () => {
    const b = boundsOf([
      { lat: 10, lng: 20 },
      { lat: 10.1, lng: 20.2 },
    ]);
    expect(b.minLat).toBeLessThan(10);
    expect(b.maxLat).toBeGreaterThan(10.1);
    expect(b.minLng).toBeLessThan(20);
    expect(b.maxLng).toBeGreaterThan(20.2);
  });
});

describe('FallbackMap', () => {
  const pins = [
    pin('0:0', 40.0, -74.0, { rank: 2 }),
    pin('0:1', 40.0, -73.99, { rank: 15 }),
    pin('1:0', 40.01, -74.0, { status: 'failed', rank: null }),
    pin('1:1', 40.01, -73.99, { rank: null, change: 'down' }),
  ];

  it('draws every pin with its tone and label, plus the marker', () => {
    view = mount(<FallbackMap pins={pins} depth={20} marker={{ lat: 40.005, lng: -73.995 }} />);
    const tones = [...view.container.querySelectorAll('[data-pin]')].map((g) =>
      g.getAttribute('data-tone'),
    );
    expect(tones).toEqual(['green', 'orange', 'grey', 'red']);
    expect(view.$('[data-pin="1:1"]')?.textContent).toContain('20+');
    expect(view.$('[data-pin="1:1"]')?.textContent).toContain('↓');
    expect(view.$('[data-testid="map-marker"]')).not.toBeNull();
    expect(view.container.querySelectorAll('line').length).toBeGreaterThan(0);
  });

  it('reports pin clicks', async () => {
    const onPinClick = vi.fn();
    view = mount(<FallbackMap pins={pins} depth={20} onPinClick={onPinClick} />);
    await act(async () => {
      view!.$('[data-pin="0:1"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onPinClick).toHaveBeenCalledWith('0:1');
  });
});

describe('GridMap', () => {
  it('uses the SVG fallback with a note when WebGL is missing', async () => {
    // happy-dom has no WebGL context.
    view = mount(<GridMap pins={[pin('0:0', 1, 2)]} depth={20} />);
    await settle();
    expect(view.$('[data-testid="fallback-map"]')).not.toBeNull();
    expect(view.container.textContent).toContain('Base map unavailable');
  });

  it('draws the plain grid, with a note, when the base map is turned off', async () => {
    view = mount(
      <BaseMapModeContext.Provider value="none">
        <GridMap pins={[pin('0:0', 1, 2)]} depth={20} />
      </BaseMapModeContext.Provider>,
    );
    await settle();
    expect(view.$('[data-testid="fallback-map"]')).not.toBeNull();
    expect(view.$('[data-testid="maplibre-map"]')).toBeNull();
    expect(view.container.textContent).toContain('Base map turned off in the settings');
    expect(view.container.textContent).not.toContain('Base map unavailable');
  });

  it('waits on the plain grid, without a note, while the setting is being read', async () => {
    view = mount(
      <BaseMapModeContext.Provider value={null}>
        <GridMap pins={[pin('0:0', 1, 2)]} depth={20} />
      </BaseMapModeContext.Provider>,
    );
    await settle();
    expect(view.$('[data-testid="fallback-map"]')).not.toBeNull();
    expect(view.$('figcaption')).toBeNull();
  });
});
