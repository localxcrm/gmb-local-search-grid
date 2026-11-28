interface ImportMetaEnv {
  /** Base URL of our API, e.g. `https://api.example.com`. Defaults to `http://localhost:8787`. */
  readonly WXT_API_BASE?: string;
  /**
   * Origin of our website, e.g. `https://app.example.com`. Defaults to `http://localhost:4321`.
   * Only used to keep the Website Audit off our own site.
   */
  readonly WXT_WEB_ORIGIN?: string;
  /**
   * PMTiles file served by our API at `/tiles/<file>`. Unset (the default): the base map
   * comes from a public key-less tile service instead (see components/map/provider.ts).
   */
  readonly WXT_TILES_FILE?: string;
}
