// Service worker and extension pages only (in builds with `WXT_TILES_FILE` the side panel
// fetches map tiles from `${API_BASE}/tiles/`); never import it from content scripts.

/** Default base URL of our API (overridden at build time with `WXT_API_BASE`). */
export const DEFAULT_API_BASE = 'http://localhost:8787';

/** Base URL of our API, without a trailing slash. Used for `/api/*` and `/tiles/*`. */
export const API_BASE: string = (import.meta.env?.WXT_API_BASE || DEFAULT_API_BASE).replace(
  /\/+$/,
  '',
);
