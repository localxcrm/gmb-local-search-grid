# Security

How the extension protects the user's keys and data, and what its known limits are. The overall design is in [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Reporting a vulnerability

E-mail **rodrigocamposdigital@gmail.com** with the subject "Security: GMB Local Search Grid". Include steps to reproduce, the extension version, the Chrome version and the impact you see. Please do not open a public issue for security problems, and do not include real API keys in the report. You will get an answer as soon as possible; once a fix is released, the reporter is credited in the release notes unless they prefer otherwise.

## Threat model

| Asset                                     | Where it lives                            | Threats considered                                                                                                                                              |
| ----------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BYOK keys (OpenAI, Anthropic, DataForSEO) | Extension vault                           | A Google page or a third-party script reading the key; a leak to any server other than the provider or to logs; another extension; a copy of the Chrome profile |
| Data read from Maps, history, AI texts    | Extension IndexedDB and `storage.session` | Sending it to a server; exporting review author names or photos; a collection that starts without a user click                                                  |

Out of scope: a compromised machine (malware with access to the Chrome profile or to memory) and a malicious extension with broad permissions that the user installed.

Attackers considered:

- **Hostile page**: scripts of Google, or injected into the page, where the content scripts run.
- **Any website**: tries to talk to the extension.
- **Network attacker**: every provider connection uses HTTPS.

## BYOK

### Storage

Code in `apps/extension/src/lib/vault/`.

- Each key is encrypted with **AES-GCM 256**, a random 12-byte IV per write and AAD bound to the provider name (`gbp-vault/v1/secret/<provider>`): a ciphertext only decrypts for its own provider. Ciphertexts live in `chrome.storage.local` (`vault:secret:<provider>`).
- **Without a PIN**: the master key is a **non-extractable** AES-GCM `CryptoKey`, stored as an object in the extension origin's IndexedDB (`gbp-vault`). The key bytes never exist in JavaScript.
- **With a PIN** (optional, 8 to 64 characters for a new PIN, NFKC-normalized): a DEK is wrapped with AES-KW by a key derived from the PIN with PBKDF2-HMAC-SHA-256, 600,000 iterations (records below 310,000 are refused) and a 16-byte salt. After the 5th wrong PIN, new attempts wait 30 s, doubling on each error up to 1 h. That delay depends on the system clock and on a counter stored in the profile: against a copy of the profile, what protects the keys is the PIN length and the PBKDF2 cost. Turning the PIN on or off first writes the master record with the previous key and only drops it after re-encrypting everything, so an interruption does not corrupt the vault.
- When unlocked, the vault keeps in `chrome.storage.session` the DEK **wrapped** by a non-extractable AES-KW session key from IndexedDB, never raw bytes. `storage.session` lives in memory only and is gone when the browser closes.
- Forgot the PIN: **Erase all keys** (`vault/wipe`) works with the vault locked.

### Who can read it

- At startup the service worker calls `setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })` for `storage.session` and `storage.local`: content scripts cannot access either.
- Only the service worker uses the vault. Extension pages (options, side panel) send `vault/*` messages; the router accepts them only from the extension's own pages (`chrome-extension://<id>/`, no tab). `vault/*` messages from content scripts are refused (`apps/extension/src/lib/background/byok.test.ts`).
- **Lint rule** (`apps/extension/eslint.config.js`): importing `vault` or `providers` outside `src/lib/background/**`, `src/entrypoints/background.ts`, `src/lib/vault/**` and `src/lib/providers/**` is an error.
- Content scripts run in the page origin and cannot open the extension's IndexedDB.
- The UI only receives a status (PIN on, locked, attempts, which providers are configured and since when), never the key or any part of it.

### Network guard

Every provider call goes through `createFetchProvider` (`src/lib/providers/fetch-provider.ts`), which:

- accepts only `https:` without a port, without user or password in the URL and with a host on the allowlist (`api.openai.com`, `api.anthropic.com`, `api.dataforseo.com`);
- refuses any request to the project API host (`credential_to_own_api` when it carries a credential);
- checks the optional host permission (`permissions.contains`) before each call;
- uses `redirect: 'error'`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, `cache: 'no-store'`, a 30 s timeout and a response size limit;
- never logs. OpenAI and Anthropic errors pass on only status and code, because the provider message can echo the masked key.

The test `never sends a key or Basic auth to our API during save, test and generate` (`byok.test.ts`) proves no request to the project API carries a key.

### AI tools and images

- Category Finder, Service Finder, social posts, the Website Audit title/description suggestion and the visibility check use the same `byok.generate` path as the text generators: the key is read only in the service worker and sent only to the provider.
- The image generator (`ai-image/*`) calls `POST https://api.openai.com/v1/images/generations` through the same `createFetchProvider`, with the user's OpenAI key. The approximate cost is shown first and the route refuses with `estimate_changed` if the confirmed value is no longer the estimate. The image comes back as base64, becomes a local blob in the side panel and is saved through a download link; it is not stored or sent anywhere else.
- The visibility check sends the provider only the keyword and the city; the profile name is compared locally with the answers.
- `src/lib/background/parity-routing.test.ts` checks, for every route: refused from content scripts, silence for web pages and other extensions, and no request to the project API.

### Prompt injection

Reviews, posts, profile data, competitor categories, the topic of a post or image, the keyword and city of the visibility check, the title and description read from a website and even the user's notes go into the prompt inside `<untrusted_data>` blocks. Any `<untrusted_data` or `</untrusted_data` in the text is escaped so it cannot close the block, each field is truncated, and the system prompt says nothing inside the blocks is an instruction (`src/lib/ai/prompt.ts`, `image.ts`, `visibility.ts`, `src/lib/website/meta-prompt.ts`). The output is text (or an image) shown to the user to review; nothing is executed or published automatically. List answers (category and service ideas, business names) are re-read line by line, with a size limit per item.

## Website Audit

The only route that fetches a host outside the provider allowlist is `website/run`, and it has its own network path (`src/lib/background/website-fetch.ts`), separate from `createFetchProvider` and without access to the vault:

- **Per-site permission.** The manifest has `https://*/*` and `http://*/*` only in `optional_host_permissions`. The side panel calls `chrome.permissions.request` inside the "Audit website" click, with the exact patterns for that site (the host and its with/without `www` pair, on https and http), never a wildcard. The service worker re-checks with `permissions.contains` before each page and calls `permissions.remove` for the site at the end of every audit, on success or error. On browser start, the service worker removes site origins an interrupted audit may have left behind. Provider hosts are never passed to `permissions.remove`.
- **Public sites only** (`src/lib/website/guard.ts`): `http:` or `https:` only, no user/password, no non-default port; refuses `localhost`, any IP literal, single-label names and internal suffixes (`.local`, `.internal`, `.lan`, `.home`, `.corp`, `.test` and others). It also refuses the project API and website hosts, the BYOK provider hosts and `google.com`, including subdomains and the trailing-dot form. The side panel applies the same list before asking for the permission.
- **Redirects.** After the response, the final URL goes through the guard again and must be on the same site and have permission; otherwise the response is dropped unread (`redirect_blocked`).
- **Minimal request.** `GET`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, `cache: 'no-store'`, only the `Accept` header. 15 s timeout per page. At most 3 pages per audit (home and up to 2 internal pages of the same site), one after the other.
- **Bounded response.** Only `text/html` or `application/xhtml+xml`, up to 2 MB (checks `Content-Length` and stops the streamed read past the limit).
- **Nothing from the page runs.** The HTML is read as text by a small tag reader (`src/lib/website/html.ts`) in the service worker: no DOM, no `innerHTML`, no `eval`. Only text snippets reach the UI, rendered by React as text.

Tests: `src/lib/website/website.test.ts` and `src/lib/background/website-setup.test.ts`.

## Page data capture

- The MAIN-world hook only **reads** same-origin responses (`https://www.google.com`) that match `CAPTURE_RULES`; it does not change responses or make requests. On the `batchexecute` endpoint, which serves every Maps RPC, only the response whose `rpcids` parameter holds just the reviews RPC is read.
- The MAIN to ISOLATED channel is a `MessagePort`: the ISOLATED side offers a port with a 128-bit nonce, the MAIN side accepts the first valid offer and answers through the port; bodies never go through `window.postMessage`. The ISOLATED side re-checks size (up to ~5 MB) and the URL against `CAPTURE_RULES`, and every payload goes through Zod with size limits. Known limit: when the script is re-injected into an already open tab (install or update), a page script that is already listening could intercept the offer; the channel is "first valid wins", not authentication. With the tab or the extension turned off, the hook reads nothing.
- Content scripts talk only to the service worker, which requires this extension as sender, the main frame and a URL on the fixed hosts. Module routes, the vault and AI refuse messages from content scripts.
- UI badges live in a closed Shadow DOM; `web_accessible_resources` is empty; there is no `externally_connectable`.

### "Load all" reviews and posts

The extension can scroll the Maps panel to load all reviews or posts of a profile, **only after a user click** in the side panel.

- **The page makes the requests.** The content script clicks the profile's "Reviews" tab (or the first post card) and adjusts the panel's `scrollTop`; Maps itself asks for the next pages and the hook only reads the responses. The extension still makes no request of its own to Google (`src/lib/content/collector.ts`).
- **Starts only on click.** The start is a `collect/start` message that only the `browser-data/collect` route sends, which only extension pages reach. Content scripts and web pages cannot trigger it.
- **Stops on its own.** Random 700 to 1500 ms pause between scrolls. Ends when everything is loaded, at the configurable cap (default 2000 reviews and 300 posts), after 3 scrolls in a row with nothing new, on Cancel, or when the tab navigates or is turned off. No automatic retry.
- **Save and export.** The user can save the set to the local history and export CSV or JSON. Columns are a fixed list and the JSON goes through a strict schema: the author's name, photo and profile link are never read by the parser and cannot reach the file; CSV cells starting with `=`, `+`, `-` or `@` are neutralized. None of it goes to a server.

## What never leaves the device

- BYOK keys (they go only to the matching provider).
- Data read from Maps: profiles, categories, reviews, posts, search results.
- Geogrid history, audits, AI texts, visibility checks and website audits.
- Teleport results.
- Generated images (kept in the side panel's memory until downloaded).

What goes to AI providers, only with the user's key and on their request: the profile's name, categories, city and services, the text the user types and, depending on the tool, the text of a review, competitor category names (not business names) or the title, description and H1 read from the website.

The extension only sends `GET` requests to the project API: `/api/config` (the parser map) and, in a build with `WXT_TILES_FILE`, `/tiles/*`. It sends no token, identifier or account data. On update, the service worker deletes what older versions of the extension kept for a license system that no longer exists (`src/lib/background/legacy-cleanup.ts`).

## Build and repository

- No source maps: `sourcemap: false` in Vite, and a plugin strips `sourceMappingURL` comments from copied assets.
- `scripts/scan-secrets.mjs` runs at the end of the extension build and in CI: it scans the output folder and the zip for key patterns (`sk-`, `sk-ant-`, and other common secret formats), `.map` files and `sourceMappingURL`.
- gitleaks runs in CI with `.gitleaks.toml` (default rules; the allowlist covers only tests, synthetic fixtures and the lockfile, never `src/`).
- Minimal manifest permissions: `storage`, `sidePanel`, `alarms`, `scripting`; fixed hosts only `https://www.google.com/maps/*` and `https://www.google.com/search*`; providers in `optional_host_permissions`, together with `https://*/*` and `http://*/*` (Website Audit, requested per site and given back at the end). Only the e2e build (`.output-e2e/`) gets the provider hosts as fixed; the production artifact test checks the store zip has exactly these permissions.
- **Tabs already open (`scripting`).** Chrome only injects manifest content scripts into documents loaded after install. On install, update, re-enable or browser start, the service worker finds tabs with `tabs.query({ url })` using the manifest patterns (works with host permissions, without the `tabs` permission) and injects, with `scripting.executeScript`, the same files in the same world (`ISOLATED`/`MAIN`) the manifest declares. No code from outside the package is injected and nothing is injected outside the two Google patterns.
- **Third-party base map.** Without `WXT_TILES_FILE`, the Geogrid/Teleport/History map loads style, tiles, fonts and icons from `tiles.openfreemap.org` (free, no account, no key). They are data only: MapLibre and its worker ship in the package, and a request filter (`transformRequest`) replaces any URL outside that host with one that fails locally. With the map on, that provider sees the displayed region and the user's IP; no business data, keyword, rank or key is sent. "Base map: None" in the settings turns off every third-party map request; if the provider fails, the local SVG map is used. The required attribution is always visible on the map.

## Known limitations

- Turning the PIN on or off writes in two places without a transaction; a failure in the middle requires typing the keys again (`vault_corrupted`).
- A service worker restart in the middle of a Live scan can charge one point twice at DataForSEO.
- Website Audit: the guard checks the host name, not the IP it resolves to (an extension cannot see DNS). A public domain pointed at an internal IP would be fetched, without cookies and only as HTML; the content would only show in the user's own panel. A redirect off the site is followed by the browser before the guard sees the final URL (the response is dropped, but the target receives a `GET` without credentials).
- Website Audit: pages built only by JavaScript look empty (nothing is executed).
- Image generator: Chrome can stop the service worker if a `fetch` response takes too long; there is a keep-alive during generation, but high-quality images can time out.
- Visibility check: names are matched by normalized text ("Joe's" and "Joes" do not match); it measures the model through its API, without web search.
- `CAPTURE_RULES`, DOM selectors and parser paths were calibrated against real Maps traffic and can break when Google changes the page. Parser fixes are a great first contribution.
- Someone with access to the unlocked Chrome profile (or with no PIN set) can use the keys through the extension UI; the PIN protects against a copy of the profile, not against someone already at the machine with the browser open and unlocked.
