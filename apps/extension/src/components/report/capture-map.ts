import 'maplibre-gl/dist/maplibre-gl.css';
import { Map as MlMap } from 'maplibre-gl';
import { boundsOf } from '@/components/map/map-model';
import { baseMapOptions, setUpMapLibre } from '@/components/map/maplibre-setup';
import { BASE_MAP_PROVIDER, type BaseMapProvider } from '@/components/map/provider';
import type { FigurePoint, MapSnapshot } from './GeogridFigure';

/**
 * A still picture of the base map for a PDF report. The map is rendered once,
 * off screen, with `preserveDrawingBuffer` so its canvas can be copied into
 * an `<img>`; the pins are then drawn over it in SVG (see GeogridFigure).
 *
 * Loaded on demand by the report page: this is the only module of the page
 * that pulls MapLibre in. Same provider and same request rule as the maps of
 * the side panel; nothing is requested when the "Base map" setting is "None".
 */

/** The print waits this long for the map, then goes ahead with the plain grid. */
export const MAP_CAPTURE_TIMEOUT_MS = 6000;
const WIDTH = 720;
const HEIGHT = 560;

/** Credit to print when the tile source did not provide its own. */
export function fallbackAttribution(provider: BaseMapProvider): string {
  return provider.kind === 'public'
    ? 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap'
    : '© OpenStreetMap contributors · Protomaps';
}

/** `<a href="…">OpenFreeMap</a> © …` → plain text. */
export function plainAttribution(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&copy;/gi, '©')
    .replace(/&amp;/gi, '&')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sourceAttributions(map: MlMap): string[] {
  const out: string[] = [];
  for (const id of Object.keys(map.getStyle().sources ?? {})) {
    const source = map.getSource(id) as { attribution?: unknown } | undefined;
    if (typeof source?.attribution !== 'string') continue;
    const text = plainAttribution(source.attribution);
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

export interface CapturePoint {
  key: string;
  lat: number;
  lng: number;
}

/**
 * Renders the base map framed on `points` (and `center`) and returns it as a
 * picture with the pixel position of every point. Null when the map could
 * not be loaded in time: the caller then prints the plain grid.
 */
export function captureBaseMap(
  points: readonly CapturePoint[],
  center: { lat: number; lng: number } | null,
  timeoutMs = MAP_CAPTURE_TIMEOUT_MS,
): Promise<MapSnapshot | null> {
  return new Promise((resolve) => {
    let host: HTMLDivElement | null = null;
    let map: MlMap | null = null;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (snapshot: MapSnapshot | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        map?.remove();
      } catch {
        // Already gone.
      }
      host?.remove();
      resolve(snapshot);
    };

    try {
      setUpMapLibre();
      host = document.createElement('div');
      // Off screen but laid out: MapLibre needs a container with a size.
      Object.assign(host.style, {
        position: 'fixed',
        left: '-10000px',
        top: '0',
        width: `${WIDTH}px`,
        height: `${HEIGHT}px`,
        pointerEvents: 'none',
      });
      host.setAttribute('aria-hidden', 'true');
      document.body.append(host);

      const b = boundsOf(center ? [...points, center] : points, 0.08);
      const instance = new MlMap({
        container: host,
        ...baseMapOptions(),
        bounds: [
          [b.minLng, b.minLat],
          [b.maxLng, b.maxLat],
        ],
        fitBoundsOptions: { padding: 30 },
        interactive: false,
        // The credit is printed as text under the picture instead.
        attributionControl: false,
        fadeDuration: 0,
        pixelRatio: 2,
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
      map = instance;
      timer = setTimeout(() => finish(null), timeoutMs);

      let tileLoaded = false;
      instance.on('sourcedata', (e) => {
        if (e.tile && instance.getSource(e.sourceId)?.type === 'vector') tileLoaded = true;
      });
      instance.on('error', (e) => {
        // A secondary source (relief shading) failing does not decide anything.
        const sourceId = (e as { sourceId?: unknown }).sourceId;
        const source = typeof sourceId === 'string' ? instance.getSource(sourceId) : undefined;
        if (source && source.type !== 'vector') return;
        if (!tileLoaded) finish(null);
      });
      instance.on('idle', () => {
        if (settled || !tileLoaded) return;
        try {
          const project = (p: { lat: number; lng: number }): FigurePoint => {
            const at = instance.project([p.lng, p.lat]);
            return { x: at.x, y: at.y };
          };
          const positions: Record<string, FigurePoint> = {};
          for (const p of points) positions[p.key] = project(p);
          const image = instance.getCanvas().toDataURL('image/png');
          if (!image.startsWith('data:image/png') || image.length < 2000) {
            finish(null);
            return;
          }
          finish({
            image,
            width: WIDTH,
            height: HEIGHT,
            positions,
            marker: center ? project(center) : null,
            attribution:
              sourceAttributions(instance).join(' · ') || fallbackAttribution(BASE_MAP_PROVIDER),
          });
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}
