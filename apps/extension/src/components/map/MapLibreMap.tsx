import 'maplibre-gl/dist/maplibre-gl.css';
import { Map as MlMap, Marker, NavigationControl } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RankPin, rankPinLabel } from '@/components/ui';
import type { MapViewProps } from './FallbackMap';
import {
  PIN_LABEL_MIN_SIZE,
  PIN_MAX_SIZE,
  boundsOf,
  changeArrow,
  gridSide,
  pinSizeFor,
  pinStatus,
  pinTone,
  type MapPin,
} from './map-model';
import { baseMapOptions, setUpMapLibre } from './maplibre-setup';
import { BASE_MAP_PROVIDER } from './provider';

/** No style and no tile after this long: the provider is unreachable, show the plain grid. */
const LOAD_TIMEOUT_MS = 15_000;
/** Room kept around the framed area, so the pins on the edge of a grid are drawn whole. */
/**
 * Room around the framed area. The bottom is larger: at side panel width the
 * map credit takes two lines there and would cover the last row of pins.
 */
const FIT_PADDING_PX = { top: 26, right: 26, bottom: 60, left: 26 } as const;

/**
 * The dark theme of the base map. The style of the provider (and of our own tiles) is a
 * light one and stays as it is: its drawing and its controls are shown inverted, with the
 * hues turned back, so land becomes dark, labels light and water stays blue. Nothing else
 * is requested, and the pins and the business ring are not touched.
 */
const DARK_BASEMAP_FILTER = 'invert(0.92) hue-rotate(180deg)';

/** True when the colour scheme in use at `node` is the dark one (see `tokens.css`). */
function usesDarkScheme(node: Element): boolean {
  const schemes = getComputedStyle(node).colorScheme.split(/\s+/);
  if (!schemes.includes('dark')) return false;
  return !schemes.includes('light') || matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * The button a pin stands on. MapLibre places it; its face (the kit's rank pin, with the
 * shape and colour of its band) is drawn into it by React, see `PinFace`.
 */
function pinElement(pin: MapPin, depth: number, selected: boolean, size: number): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.dataset.pin = pin.key;
  Object.assign(el.style, {
    display: 'grid',
    placeItems: 'center',
    width: `${size}px`,
    height: `${size}px`,
    padding: '0',
    border: '0',
    borderRadius: '50%',
    background: 'transparent',
    cursor: 'pointer',
  });
  describePin(el, pin, depth);
  markSelected(el, selected);
  return el;
}

/** What a pin's button says about its point; set again when the point's result changes. */
function describePin(el: HTMLElement, pin: MapPin, depth: number): void {
  const arrow = changeArrow(pin.change);
  el.dataset.tone = pinTone(pin);
  el.setAttribute(
    'aria-label',
    `${rankPinLabel(pin.rank, pinStatus(pin), depth)}${arrow ? ` ${arrow}` : ''}`,
  );
}

/** The selected pin gets a ring in the text colour, with the pin's own ring between. */
function markSelected(el: HTMLElement, selected: boolean): void {
  el.setAttribute('aria-pressed', String(selected));
  el.style.boxShadow = selected
    ? '0 0 0 2px var(--color-pin-ring), 0 0 0 4px var(--color-ink)'
    : 'none';
}

/** What is drawn inside a pin's button: the rank pin and, in a comparison, its arrow. */
function PinFace({ pin, depth, size }: { pin: MapPin; depth: number; size: number }) {
  const arrow = changeArrow(pin.change);
  return (
    <>
      <RankPin
        rank={pin.rank}
        status={pinStatus(pin)}
        depth={depth}
        size={size}
        showText={size >= PIN_LABEL_MIN_SIZE}
        // The button carries the name.
        role={undefined}
        aria-label={undefined}
        aria-hidden="true"
      />
      {arrow ? (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '-7px',
            right: '-7px',
            display: 'grid',
            placeItems: 'center',
            width: '15px',
            height: '15px',
            borderRadius: '50%',
            background: 'var(--color-surface-solid)',
            color: pin.change === 'up' ? 'var(--color-ok)' : 'var(--color-error)',
            font: '700 11px/1 var(--font-ui, system-ui), sans-serif',
          }}
        >
          {arrow}
        </span>
      ) : null}
    </>
  );
}

/**
 * Base map (the public provider's style, or our PMTiles) plus HTML pins.
 * Calls `onFail` when the base map cannot be loaded; the caller then shows
 * the SVG grid. `data-basemap` on the container says where it stands
 * (`loading`, then `loaded` once a tile of the base map has arrived).
 */
export default function MapLibreMap({
  pins,
  depth,
  marker,
  selectedKey,
  area,
  onPinClick,
  onMapClick,
  onFail,
}: MapViewProps & { onFail: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  /** The markers on the map, by pin key: kept across updates, see the effect below. */
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLElement; pin: MapPin }>());
  const ring = useRef<Marker | null>(null);
  /** The map the markers above were added to. */
  const markersOn = useRef<MlMap | null>(null);
  const selected = useRef(selectedKey);
  selected.current = selectedKey;
  const [pinFaces, setPinFaces] = useState<Array<{ pin: MapPin; el: HTMLElement }>>([]);
  /**
   * Side of the pins, from the distance between two neighbouring points on screen: a
   * 21×21 grid seen whole has points about 15px apart, so its pins shrink to coloured
   * shapes and grow back (with their number) as the user zooms in.
   */
  const [pinSize, setPinSize] = useState(PIN_MAX_SIZE);
  const pinSizeRef = useRef(pinSize);
  pinSizeRef.current = pinSize;
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const resizePinsRef = useRef<() => void>(() => {});
  const handlers = useRef({ onPinClick, onMapClick, onFail });
  handlers.current = { onPinClick, onMapClick, onFail };
  const areaPoints = area ?? (marker ? [...pins, marker] : pins);
  const boundsKey = JSON.stringify(boundsOf(areaPoints));

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    setUpMapLibre();
    const b = boundsOf(areaPoints, 0.1);
    node.dataset.basemap = 'loading';
    const instance = new MlMap({
      container: node,
      ...baseMapOptions(),
      // Opens framed on the whole area (every pin of the grid, whatever its radius). The
      // user may then zoom and drag freely: nothing limits the map to this area.
      bounds: [
        [b.minLng, b.minLat],
        [b.maxLng, b.maxLat],
      ],
      fitBoundsOptions: { padding: FIT_PADDING_PX },
      // Always spelled out, never folded behind a button: the provider and the
      // map data require the credit (it comes from the tile source itself).
      attributionControl: { compact: false },
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
    });
    // Zoom buttons: zooming out past the opening area is not obvious without them.
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    // The theme of the base map, kept in step with the system setting and with `data-theme`.
    // The filter goes on each control, not on their container: a filtered box becomes the
    // containing block of what it holds, and the credit at the bottom would leave the map.
    const applyScheme = () => {
      const filter = usesDarkScheme(node) ? DARK_BASEMAP_FILTER : '';
      instance.getCanvas().style.filter = filter;
      for (const control of node.querySelectorAll<HTMLElement>('.maplibregl-ctrl')) {
        control.style.filter = filter;
        // The credit's plain words take the colour of the page, which is light in the dark
        // theme and would be flipped to dark on dark. Black is what the library draws its
        // own text with, so every word of the credit flips together.
        control.style.color = filter ? '#000' : '';
      }
    };
    applyScheme();
    const systemScheme = matchMedia('(prefers-color-scheme: dark)');
    systemScheme.addEventListener('change', applyScheme);
    const themeObserver = new MutationObserver(applyScheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    // Fall back only while the base map has shown nothing: once a tile arrived,
    // a later hiccup (one tile, a font range) must not swap the map away.
    let tileLoaded = false;
    let failed = false;
    const fail = () => {
      if (failed || tileLoaded) return;
      failed = true;
      handlers.current.onFail();
    };
    const timer = setTimeout(fail, LOAD_TIMEOUT_MS);
    instance.on('sourcedata', (e) => {
      if (tileLoaded || !e.tile || instance.getSource(e.sourceId)?.type !== 'vector') return;
      tileLoaded = true;
      clearTimeout(timer);
      node.dataset.basemap = 'loaded';
    });
    instance.on('error', (e) => {
      // Errors of a secondary source (the relief shading) do not decide anything.
      const sourceId = (e as { sourceId?: unknown }).sourceId;
      const source = typeof sourceId === 'string' ? instance.getSource(sourceId) : undefined;
      if (source && source.type !== 'vector') return;
      fail();
    });
    instance.on('click', (e) => handlers.current.onMapClick?.(e.lngLat.lat, e.lngLat.lng));
    const resizePins = () => {
      const current = pinsRef.current;
      const side = gridSide(current.length);
      if (side < 2) return setPinSize(PIN_MAX_SIZE);
      const pb = boundsOf(current, 0);
      const west = instance.project([pb.minLng, pb.maxLat]);
      const east = instance.project([pb.maxLng, pb.maxLat]);
      const south = instance.project([pb.minLng, pb.minLat]);
      const spacing = Math.max(east.x - west.x, south.y - west.y) / (side - 1);
      setPinSize(pinSizeFor(spacing));
    };
    resizePinsRef.current = resizePins;
    instance.on('load', resizePins);
    instance.on('zoom', resizePins);
    instance.on('resize', resizePins);
    resizePins();
    map.current = instance;
    return () => {
      clearTimeout(timer);
      systemScheme.removeEventListener('change', applyScheme);
      themeObserver.disconnect();
      failed = true;
      instance.remove();
      map.current = null;
    };
    // Re-create only when the area changes; pins are updated below.
  }, [boundsKey]);

  // A scan reports its points one by one (several times a second): the markers already on
  // the map are kept and updated, only new points get one and only gone points lose theirs.
  const markerLat = marker?.lat;
  const markerLng = marker?.lng;
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const shown = markers.current;
    if (markersOn.current !== instance) {
      // A new map (the area changed): nothing of the previous one is on it.
      for (const entry of shown.values()) entry.marker.remove();
      shown.clear();
      ring.current?.remove();
      ring.current = null;
      markersOn.current = instance;
    }
    const keys = new Set<string>();
    for (const pin of pins) {
      keys.add(pin.key);
      const entry = shown.get(pin.key);
      if (!entry) {
        const el = pinElement(pin, depth, pin.key === selected.current, pinSizeRef.current);
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          handlers.current.onPinClick?.(pin.key);
        });
        const added = new Marker({ element: el }).setLngLat([pin.lng, pin.lat]).addTo(instance);
        shown.set(pin.key, { marker: added, el, pin });
        continue;
      }
      if (entry.pin.lat !== pin.lat || entry.pin.lng !== pin.lng) {
        entry.marker.setLngLat([pin.lng, pin.lat]);
      }
      describePin(entry.el, pin, depth);
      entry.pin = pin;
    }
    for (const [key, entry] of shown) {
      if (keys.has(key)) continue;
      entry.marker.remove();
      shown.delete(key);
    }
    // The faces are drawn by React into the same buttons, so they are updated in place too.
    setPinFaces(
      pins.flatMap((pin) => {
        const el = shown.get(pin.key)?.el;
        return el ? [{ pin, el }] : [];
      }),
    );

    if (markerLat === undefined || markerLng === undefined) {
      ring.current?.remove();
      ring.current = null;
    } else if (ring.current) {
      const at = ring.current.getLngLat();
      if (at.lng !== markerLng || at.lat !== markerLat) {
        ring.current.setLngLat([markerLng, markerLat]);
      }
    } else {
      const el = document.createElement('div');
      Object.assign(el.style, {
        width: '34px',
        height: '34px',
        borderRadius: '17px',
        border: '2px dashed var(--color-info)',
        pointerEvents: 'none',
      });
      ring.current = new Marker({ element: el }).setLngLat([markerLng, markerLat]).addTo(instance);
    }
  }, [pins, depth, markerLat, markerLng, boundsKey]);

  // Pins that arrive or leave change the grid the size is worked out from.
  useEffect(() => resizePinsRef.current(), [pins.length]);

  // A new pin size (zoom, or a grid of another size) resizes the buttons in place.
  useEffect(() => {
    for (const entry of markers.current.values()) {
      entry.el.style.width = `${pinSize}px`;
      entry.el.style.height = `${pinSize}px`;
    }
  }, [pinSize, pins, boundsKey]);

  // Selecting a pin only moves the ring of the selection: no marker is touched.
  useEffect(() => {
    for (const [key, entry] of markers.current) markSelected(entry.el, key === selectedKey);
  }, [selectedKey, pins, boundsKey]);

  return (
    <>
      <div
        ref={container}
        className="h-80 w-full overflow-hidden rounded-control border border-line"
        // Shown until the first tiles are drawn.
        style={{ background: 'var(--color-map-land)' }}
        data-testid="maplibre-map"
        data-provider={BASE_MAP_PROVIDER.kind}
      />
      {pinFaces.map(({ pin, el }) =>
        createPortal(<PinFace pin={pin} depth={depth} size={pinSize} />, el, pin.key),
      )}
    </>
  );
}
