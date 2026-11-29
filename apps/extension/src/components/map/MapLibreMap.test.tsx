// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, settle } from '@/test/react';
import type { MapPin } from './map-model';

/** What the map library was asked to do: no WebGL here, so it is a stand-in. */
const lib = vi.hoisted(() => {
  /** Pixels per degree of the stand-in map (its "zoom"). */
  const state = { created: 0, removed: 0, moved: 0, maps: 0, pxPerDegree: 100 };
  class Marker {
    readonly element: HTMLElement;
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
      state.created += 1;
    }
    getLngLat() {
      const [lng, lat] = (this.element.dataset.at ?? '').split(',').map(Number);
      return { lng, lat };
    }
    setLngLat(at: [number, number]) {
      this.element.dataset.at = at.join(',');
      state.moved += 1;
      return this;
    }
    addTo(map: { node: HTMLElement }) {
      map.node.append(this.element);
      return this;
    }
    remove() {
      this.element.remove();
      state.removed += 1;
      return this;
    }
  }
  class Map {
    readonly node: HTMLElement;
    private readonly canvas = document.createElement('canvas');
    constructor(options: { container: HTMLElement }) {
      this.node = options.container;
      state.maps += 1;
    }
    addControl() {}
    getCanvas() {
      return this.canvas;
    }
    getSource() {
      return undefined;
    }
    on() {}
    project([lng, lat]: [number, number]) {
      return { x: lng * state.pxPerDegree, y: -lat * state.pxPerDegree };
    }
    remove() {
      this.node.replaceChildren();
    }
  }
  class NavigationControl {}
  return { state, Marker, Map, NavigationControl };
});

vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('maplibre-gl', () => ({
  Map: lib.Map,
  Marker: lib.Marker,
  NavigationControl: lib.NavigationControl,
}));
vi.mock('./maplibre-setup', () => ({ setUpMapLibre: () => undefined, baseMapOptions: () => ({}) }));

const { default: MapLibreMap } = await import('./MapLibreMap');

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  Object.assign(lib.state, { created: 0, removed: 0, moved: 0, maps: 0, pxPerDegree: 100 });
});

const pin = (key: string, lat: number, lng: number, over: Partial<MapPin> = {}): MapPin => ({
  key,
  lat,
  lng,
  status: 'pending',
  rank: null,
  top3: [],
  ...over,
});
/** A 2 × 2 grid; `done` says how many of its points have an answer. */
const grid = (done: number): MapPin[] =>
  [pin('0:0', 0, 0), pin('0:1', 0, 1), pin('1:0', 1, 0), pin('1:1', 1, 1)].map((p, i) =>
    i < done ? { ...p, status: 'done', rank: i + 1 } : p,
  );

const button = (key: string) => view!.$<HTMLButtonElement>(`button[data-pin="${key}"]`)!;

describe('MapLibreMap markers', () => {
  it('keeps the markers of a scan in place while its points come in, and on selection', async () => {
    const onPinClick = vi.fn();
    const render = (pins: MapPin[], selectedKey: string | null = null) => (
      <MapLibreMap
        pins={pins}
        depth={20}
        // A new object on every render, like the callers pass it.
        marker={{ lat: 0.5, lng: 0.5 }}
        selectedKey={selectedKey}
        onPinClick={onPinClick}
        onFail={() => undefined}
      />
    );
    view = mount(render(grid(0)));
    await settle();
    // Four pins and the ring of the business.
    expect(lib.state).toMatchObject({ maps: 1, created: 5, removed: 0 });
    const first = button('0:0');
    expect(first.dataset.tone).toBe('pending');

    // The scan reports: same points, new results.
    view.rerender(render(grid(1)));
    view.rerender(render(grid(3)));
    await settle();
    expect(lib.state).toMatchObject({ maps: 1, created: 5, removed: 0 });
    expect(button('0:0')).toBe(first);
    expect(first.dataset.tone).toBe('green');
    expect(first.getAttribute('aria-label')).toContain('1');
    expect(first.textContent).toContain('1');

    // Selecting only restyles: no marker is made, moved or removed.
    const moved = lib.state.moved;
    first.click();
    expect(onPinClick).toHaveBeenCalledWith('0:0');
    view.rerender(render(grid(3), '0:0'));
    await settle();
    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(first.style.boxShadow).not.toBe('none');
    expect(button('0:1').getAttribute('aria-pressed')).toBe('false');
    view.rerender(render(grid(3), '0:1'));
    await settle();
    expect(first.getAttribute('aria-pressed')).toBe('false');
    expect(first.style.boxShadow).toBe('none');
    expect(button('0:1').getAttribute('aria-pressed')).toBe('true');
    expect(lib.state).toMatchObject({ maps: 1, created: 5, removed: 0, moved });
  });

  it('adds and removes only the markers of points that came or went', async () => {
    const render = (pins: MapPin[]) => (
      <MapLibreMap
        pins={pins}
        depth={20}
        area={[
          { lat: 0, lng: 0 },
          { lat: 1, lng: 1 },
        ]}
        onFail={() => undefined}
      />
    );
    view = mount(render(grid(4)));
    await settle();
    expect(lib.state).toMatchObject({ created: 4, removed: 0 });
    const kept = button('1:1');

    view.rerender(render([...grid(4).slice(1), pin('2:2', 0.5, 0.5)]));
    await settle();
    expect(lib.state).toMatchObject({ maps: 1, created: 5, removed: 1 });
    expect(view.$('button[data-pin="0:0"]')).toBeNull();
    expect(button('2:2').dataset.at).toBe('0.5,0.5');
    expect(button('1:1')).toBe(kept);
  });

  it('draws every marker again on the new map when the area changes', async () => {
    const render = (pins: MapPin[]) => (
      <MapLibreMap pins={pins} depth={20} selectedKey="0:0" onFail={() => undefined} />
    );
    view = mount(render(grid(4)));
    await settle();
    view.rerender(render(grid(4).map((p) => ({ ...p, lat: p.lat + 10 }))));
    await settle();
    expect(lib.state.maps).toBe(2);
    expect(view.container.querySelectorAll('button[data-pin]')).toHaveLength(4);
    expect(button('0:0').dataset.at).toBe('0,10');
    expect(button('0:0').getAttribute('aria-pressed')).toBe('true');
    expect(button('0:0').textContent).toContain('1');
  });

  it('shrinks the pins of a large grid to their band shape, without the number', async () => {
    // 21 × 21 points 0.1° apart, seen at 150 px per degree: 15 px between neighbours.
    lib.state.pxPerDegree = 150;
    const pins: MapPin[] = [];
    for (let row = 0; row < 21; row++) {
      for (let col = 0; col < 21; col++) {
        pins.push(pin(`${row}:${col}`, row / 10, col / 10, { status: 'done', rank: 7 }));
      }
    }
    view = mount(
      <MapLibreMap pins={pins} depth={20} selectedKey={null} onFail={() => undefined} />,
    );
    await settle();
    const small = button('10:10');
    expect(small.style.width).toBe('12px');
    expect(small.querySelector('text')).toBeNull();
    // Still named for screen readers.
    expect(small.getAttribute('aria-label')).toContain('7');
  });

  it('keeps full-size pins with their number when there is room', async () => {
    view = mount(
      <MapLibreMap pins={grid(4)} depth={20} selectedKey={null} onFail={() => undefined} />,
    );
    await settle();
    expect(button('0:0').style.width).toBe('28px');
    expect(button('0:0').querySelector('text')?.textContent).toBe('1');
  });
});
