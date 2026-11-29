# Architecture

How the pieces of the extension fit together. Security details are in [`SECURITY.md`](SECURITY.md); the visual system is in [`DESIGN_EXTENSION.md`](DESIGN_EXTENSION.md).

## Principles

- **Local-first.** Data read from Maps, history, audit results and the user's keys stay in the browser. The only request to the project's API is a `GET` of the remote parser configuration (and map tiles, in a build with `WXT_TILES_FILE`).
- **Only what Maps already loaded.** The extension reads network responses and page state that the Google page itself downloaded. It never sends its own requests to Google (Teleport opens a normal search tab, as the user would).
- **BYOK.** Calls to OpenAI, Anthropic and DataForSEO leave from the service worker, straight from the browser to the provider, with the user's key.
- **Everything validated.** Every boundary (page to content script, content script to service worker, extension pages to service worker, extension to API) goes through a Zod schema.

## Components

```mermaid
flowchart LR
  subgraph Page["Google tab (www.google.com/maps, /search)"]
    MAIN["network-bridge<br/>MAIN world content script<br/>fetch/XHR hook (read only)"]
    ISO["maps / search<br/>ISOLATED content scripts<br/>parser, Shadow DOM, badges"]
    MAIN -- "MessagePort + per-tab nonce" --> ISO
  end

  subgraph Ext["Extension (chrome-extension://id origin)"]
    SW["Service worker<br/>router, vault, providers,<br/>geogrid, audits, AI"]
    SP["Side panel<br/>React"]
    OPT["Options<br/>React"]
    VAULT[("Vault<br/>IndexedDB gbp-vault +<br/>encrypted storage.local")]
    IDB[("IndexedDB<br/>gbp-history, gbp-audits, gbp-ai,<br/>gbp-browser-data")]
    SESS[("storage.session<br/>TRUSTED_CONTEXTS")]
  end

  ISO -- "runtime.sendMessage (Zod)" --> SW
  SP -- "runtime.sendMessage / Port (Zod)" --> SW
  OPT -- "runtime.sendMessage (Zod)" --> SW
  SW --- VAULT
  SW --- IDB
  SW --- SESS

  SW -- "GET /api/config" --> API["Project API<br/>(WXT_API_BASE)"]
  SP -. "/tiles/:file (only with WXT_TILES_FILE)" .-> API
  SP -- "base map: style, tiles, fonts" --> OFM["OpenFreeMap<br/>tiles.openfreemap.org"]

  SW -- "user's key (BYOK)" --> DFS["DataForSEO"]
  SW -- "user's key (BYOK)" --> OAI["OpenAI"]
  SW -- "user's key (BYOK)" --> ANT["Anthropic"]
```

### Extension (`apps/extension`)

| Piece                      | Files                                                                          | Role                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network hook (MAIN)        | `src/entrypoints/network-bridge.content.ts`, `src/lib/bridge/main-hooks.ts`    | On `/maps/*` and `/search*`, at `document_start`, in the `MAIN` world. Wraps `fetch` and `XMLHttpRequest` to **read** (never change) same-origin responses that match `CAPTURE_RULES`. Makes no request. |
| Content scripts (ISOLATED) | `src/entrypoints/maps.content/`, `src/entrypoints/search.content/`             | Receive responses from MAIN, run the parser, watch the DOM (`MutationObserver`) and SPA navigation, draw category badges in a closed Shadow DOM. Talk only to the service worker.                        |
| Service worker             | `src/entrypoints/background.ts`, `src/lib/background/*`                        | Message router, BYOK vault, provider clients, geogrid, Teleport, history, DataForSEO audits, data read from the browser, AI, parser map cache, alarms.                                                   |
| Side panel                 | `src/entrypoints/sidepanel/`                                                   | Tabs Audit, Geogrid, Teleport, AI, Reviews, Posts, Local Scan, Website and History. Footer with the key status and support links. Opens from the toolbar icon.                                           |
| Options                    | `src/entrypoints/options/`                                                     | BYOK keys with connection test, DataForSEO balance, PIN, general preferences (on/off, "only on click" mode, default keyword, language), report header and support links.                                 |
| PDF report                 | `src/entrypoints/report/`, `src/components/report/`                            | Printable report of an audit or scan, opened from the side panel and printed by Chrome.                                                                                                                  |
| Vault                      | `src/lib/vault/*`                                                              | AES-GCM with a non-extractable key; optional PIN. Only the service worker imports it (lint rule). See [`SECURITY.md`](SECURITY.md#byok).                                                                 |
| IndexedDB                  | `gbp-vault`, `gbp-history`, `gbp-audits`, `gbp-ai`, `gbp-browser-data` (Dexie) | Vault key material; scan history; DataForSEO audit jobs; history of AI texts; reviews and posts read from each tab and the sets the user saved. Separate databases, in the extension origin.             |
| `storage.local` / `sync`   | `chrome.storage`                                                               | `local`: vault ciphertexts (`vault:secret:<provider>`), parser map cache (`parserMapCache`). `sync`: preferences (`settings`).                                                                           |
| `storage.session`          | memory, `TRUSTED_CONTEXTS`                                                     | Unlocked (wrapped) DEK, per-tab state, counts and state of the review/post collection per tab (the items live in IndexedDB), Teleport result.                                                            |

**Languages.** The interface follows the browser language (`chrome.i18n.getUILanguage()`): any `pt-*` uses pt-BR, any `es-*` uses es, everything else uses English. The "Language" option (`settings.language` in `storage.sync`: `auto`, `en`, `pt-BR`, `es`) pins one. Dictionaries live in `src/lib/i18n/` (`en.ts` + `en-extra.ts` are the reference; `pt-BR.ts` and `es.ts` are `Record<MessageKey, string>`, so a missing key breaks `tsc`, and `i18n.test.ts` checks keys and placeholders). Each surface calls `initLocale()` (`src/lib/i18n/init.ts`) before rendering: side panel, options and the PDF report remount the React tree when the preference changes (`LocaleRoot`), without a reload; content scripts read the preference from `storage.sync` and redraw the badges at once. Content scripts do not load the whole dictionary: they use the small copy in `src/lib/content/strings.ts` (a test checks it matches the dictionaries). Dates, numbers and currency go through `src/lib/i18n/format.ts` (`Intl` with `en-US`, `pt-BR` or `es-419`). The manifest name and description come from `public/_locales/{en,pt_BR,es}/messages.json`. The service worker does not produce UI text: it sends codes that the UI translates.

Packages used by the extension: `@gbp/maps-parser` (parser), `@gbp/geo` (grid and metrics), `@gbp/shared` (schemas and DataForSEO prices). Map: MapLibre GL with a bundled worker. Default base map: the "positron" style of OpenFreeMap (`tiles.openfreemap.org`, public, no key), restricted to that host by a request filter; with `WXT_TILES_FILE`, PMTiles from `${WXT_API_BASE}/tiles/<file>`. If the user picks "Base map: None" or the provider fails, a local SVG map is drawn. Tabs that were already open at install or update get the manifest content scripts through `scripting.executeScript` (`lib/background/reinject.ts`).

## Flows

### Capture and parse

```mermaid
sequenceDiagram
  participant P as Maps page
  participant M as MAIN (network-bridge)
  participant I as ISOLATED (maps/search)
  participant S as Service worker
  participant A as API /api/config

  I->>P: offers a MessagePort with a 128-bit nonce
  M->>M: accepts the first valid offer
  P->>P: Maps runs fetch/XHR as usual
  M->>M: response matches CAPTURE_RULES? (same origin, path, params)
  M->>I: {url, body} through the port (up to ~5 MB)
  I->>I: validates with Zod, checks nonce, URL and capture kind
  I->>S: config/get-parser-map
  S->>A: GET /api/config (at most every 24 h; failure waits 10 min)
  S-->>I: parser map (cache, remote, stale cache or bundled)
  I->>I: parser: network, then APP_INITIALIZATION_STATE, then DOM
  I->>S: place/detected, places/listed, reviews/loaded, posts/loaded
  S->>S: per-tab state in storage.session, reviews and posts in IndexedDB
```

- The parser (`packages/maps-parser`) tries three sources in order: network response, `APP_INITIALIZATION_STATE` and DOM. Merging only fills empty fields and drops sources with mismatching IDs. Without a primary category the result is `place: null` with `partial`.
- Per-tab control (on/off, "only on click") lives in the service worker; in "only on click" mode the content script processes nothing until the user opens the side panel or clicks the button, and earlier responses are dropped.
- Reviews and posts read from the tab go to the `gbp-browser-data` IndexedDB, without author name or photo, and are cleared when the tab moves to another place or closes. "Load all" (only from a click in the side panel) scrolls the Maps panel so the page loads the rest; the user can save the set and export CSV or JSON (see [`SECURITY.md`](SECURITY.md)).

### Geogrid (BYOK DataForSEO)

1. The side panel builds the grid (3x3 to 21x21, configurable spacing) with `@gbp/geo` and asks for a cost estimate (`@gbp/shared` pricing).
2. The user confirms; the service worker refuses with `estimate_changed` if the price changed since the confirmation.
3. **Live**: `POST /v3/serp/google/maps/live/advanced` per point, concurrency 8, with retry; a timer calls a cheap extension API to keep the service worker alive.
4. **Economy**: `task_post` for all points; `chrome.alarms` (`geogrid-poll`) checks `tasks_ready` and fetches each result with `task_get/advanced`; tasks that do not show up as ready after a while are requested directly. Survives a browser restart (`onStartup` resumes).
5. Each point finds the rank of the target profile; the result has ARP, ATRP, SoLV, top 3 per point, estimated cost and real cost. Progress goes to the side panel through `runtime.connect` (Port).
6. A finished scan goes to `gbp-history`; a fatal error saves the partial result; a cancelled scan is not saved. At most 3 scans at once, 12 h deadline per scan.

**Teleport** (one point, no key) navigates the user's tab to a normal Maps search centred on the point, reads only the results Maps loaded and keeps the result in `storage.session`.

### Audits

- **Local** (Review Audit, Post Audit, Local Scan): run in the side panel over what the tab already loaded (reviews, posts, the search result list). Local Scan compares categories, reviews, distance, attributes and website and highlights the gaps.
- **Through DataForSEO** (optional, BYOK): Standard queue with `task_post` and `task_get` per task every minute (audits alarm), jobs in `gbp-audits`, real cost summed from the responses, at most 3 at once. Local Scan enriches up to 20 results (10 by default) with `my_business_info`.
- **Website Audit**: reads up to 3 pages of the profile's website with a per-site optional permission; see [`SECURITY.md`](SECURITY.md#website-audit).

### AI

1. The side panel sends `ai/generate` (post, review reply, description or FAQ) with provider, tone and options.
2. The service worker builds the prompt (`src/lib/ai/prompt.ts`): every piece of third-party or user context goes inside `<untrusted_data>` blocks with the closing tag escaped, and the system prompt says nothing in there is an instruction.
3. It calls OpenAI or Anthropic through the provider client with the key decrypted at that moment, and caps the output size.
4. Only the generated text and the options are stored in `gbp-ai`.

## Messages and validation

- **MAIN to ISOLATED**: a `MessagePort` handed over with a 128-bit nonce; bodies never go through `window.postMessage`. The ISOLATED side checks size and matches the URL against `CAPTURE_RULES` again.
- **Content script to service worker**: schemas in `packages/shared/src/messages.ts` (`ping`, `page/navigated`, `place/detected`, `places/listed`, `reviews/loaded`, `posts/loaded`, `sidepanel/open`, `config/get-parser-map`, `tab/*`). The sender must be this extension, main frame, on a URL of the fixed hosts (`trustedContentSender`).
- **Extension pages to service worker**: accepted only from `chrome-extension://<id>/` without a tab (`isTrustedExtensionPage`). `vault/*` messages go to the vault; the rest go to modules by prefix (for example `geogrid/`, `history/`, `teleport/`, `audits/`, `browser-data/`, `ai/`), each with its own Zod schema; the right prefix with the wrong shape is refused. Content scripts never reach these modules.
- **Web pages**: the manifest has no `externally_connectable`, so no web page can message the extension.

## Remote parser map

The parser map (`ParserMap` in `@gbp/shared`) says where each field sits in each Maps payload, with locator keys (`network.place`, `appState.place`, `search.list` and so on) and paths relative to the place node. Google changes its page from time to time; the remote map lets the parser follow without a new store release.

1. The extension bundles a map calibrated against the real layout (`DEFAULT_PARSER_MAP`); a remote map older than it is ignored.
2. `GET ${WXT_API_BASE}/api/config` returns `{ parserMap, source }`.
3. The service worker caches the map in `storage.local` for 24 h; an invalid, oversized (> 512 KiB) or unreachable response falls back to the stale cache and then to the bundled map. A valid remote map replaces the bundled one entirely.

The parser map covers payload paths only. Capture rules (`CAPTURE_RULES` in `src/lib/bridge/constants.ts`) and DOM selectors live in the code and only change with a new extension version.
