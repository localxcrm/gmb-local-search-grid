import { addProtocol, setWorkerUrl } from 'maplibre-gl';
// The worker ships as its own file of the extension (same origin): no blob: or eval needed
// under the MV3 content security policy.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { buildMapStyle } from './map-model';
import { BASE_MAP_PROVIDER, BLOCKED_REQUEST_URL, isProviderUrl } from './provider';

/**
 * What every MapLibre map of the extension shares (side panel maps and the
 * map picture of a PDF report): the worker file, the PMTiles protocol of our
 * own tiles and the rule that keeps the public base map on its own host.
 */

let setUp = false;
export function setUpMapLibre(): void {
  if (setUp) return;
  setUp = true;
  setWorkerUrl(new URL(workerUrl, globalThis.location.href).href);
  if (BASE_MAP_PROVIDER.kind === 'own') addProtocol('pmtiles', new Protocol().tile);
}

/**
 * Removes the road number shields of the public style. Their filters compare
 * a field that most roads do not have, and MapLibre prints a console warning
 * for each of those layers on every map; Chrome then lists the warnings as
 * errors of the extension. The grid does not need the shields.
 */
export function dropRoadShields<T extends { layers: { id: string }[] }>(
  _previous: unknown,
  next: T,
): T {
  return { ...next, layers: next.layers.filter((layer) => !layer.id.startsWith('highway-shield')) };
}

/** `style` and, for the public provider, `transformRequest` of a new map. */
export function baseMapOptions() {
  const provider = BASE_MAP_PROVIDER;
  return {
    style:
      provider.kind === 'own' ? (buildMapStyle(provider.tilesUrl) as never) : provider.styleUrl,
    ...(provider.kind === 'public'
      ? {
          // Style, tiles, fonts and sprite images only ever come from the
          // provider's host; anything else is turned into a request that
          // fails locally, without leaving the browser.
          transformRequest: (url: string) => ({
            url: isProviderUrl(url, provider.host) ? url : BLOCKED_REQUEST_URL,
          }),
          transformStyle: dropRoadShields,
        }
      : {}),
  };
}
