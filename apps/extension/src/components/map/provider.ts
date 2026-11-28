import { API_BASE } from '@/lib/background/api-base';

/**
 * Where the base map of the grid maps comes from, decided at build time.
 *
 * Default (no `WXT_TILES_FILE`): OpenFreeMap's public instance, checked on
 * 2026-11-18 against https://openfreemap.org/ (FAQ), /quick_start/, /tos/ and
 * /privacy/: free, no account, no API key, no request limit and nothing that
 * can be billed; commercial use allowed; attribution required ("OpenFreeMap
 * © OpenMapTiles Data from OpenStreetMap", which MapLibre shows by itself
 * from the tile source). Nothing of ours is involved: no API, no bucket.
 *
 * With `WXT_TILES_FILE`: a PMTiles file served by our API (`/tiles/<file>`).
 *
 * Either way only DATA is fetched (style, tiles, fonts, sprite images):
 * MapLibre and its worker ship inside the extension. Extension pages only;
 * never import this from a content script.
 */

/** The only host the public base map may talk to. */
export const OPENFREEMAP_HOST = 'tiles.openfreemap.org';
/** "Positron": light and quiet, so the colored pins stand out. */
export const OPENFREEMAP_STYLE_URL = `https://${OPENFREEMAP_HOST}/styles/positron`;

const TILE_FILE_RE = /^[a-z0-9][a-z0-9._-]{0,99}\.pmtiles$/;

/** `WXT_TILES_FILE` when it is a plain `.pmtiles` file name, else null. */
export function tilesFile(raw: string | undefined): string | null {
  return raw && TILE_FILE_RE.test(raw) ? raw : null;
}

export type BaseMapProvider =
  | { kind: 'public'; name: string; host: string; styleUrl: string }
  | { kind: 'own'; name: string; host: string; tilesUrl: string };

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Our PMTiles when a valid file is configured; otherwise the public provider. */
export function resolveBaseMapProvider(
  tilesFileEnv: string | undefined,
  apiBase: string,
): BaseMapProvider {
  const file = tilesFile(tilesFileEnv);
  if (file) {
    return {
      kind: 'own',
      name: 'PMTiles',
      host: hostOf(apiBase),
      tilesUrl: `${apiBase}/tiles/${file}`,
    };
  }
  return {
    kind: 'public',
    name: 'OpenFreeMap',
    host: OPENFREEMAP_HOST,
    styleUrl: OPENFREEMAP_STYLE_URL,
  };
}

export const BASE_MAP_PROVIDER: BaseMapProvider = resolveBaseMapProvider(
  import.meta.env?.WXT_TILES_FILE,
  API_BASE,
);

/** Where a request of the public base map goes when it is not for the provider's host. */
export const BLOCKED_REQUEST_URL = 'about:blank#blocked';

/**
 * True for the URLs the public base map may request: https on the provider's
 * host, nothing else. A style that one day pointed at another host (fonts on
 * a CDN, say) would otherwise show the user's IP to a party the settings page
 * never mentioned.
 */
export function isProviderUrl(rawUrl: string, host: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && url.host === host;
  } catch {
    return false;
  }
}
