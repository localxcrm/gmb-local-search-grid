# GMB Local Search Grid

[![CI](https://github.com/localxcrm/gmb-local-search-grid/actions/workflows/ci.yml/badge.svg)](https://github.com/localxcrm/gmb-local-search-grid/actions/workflows/ci.yml)
[![License: MIT + Commons Clause](https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-blue)](LICENSE)
[![Issues](https://img.shields.io/github/issues/localxcrm/gmb-local-search-grid)](https://github.com/localxcrm/gmb-local-search-grid/issues)

A free Chrome extension for local SEO on Google Maps. It reads what Google Maps has already loaded in your tab (categories, reviews, posts, search results) and adds audits, geogrid rank tracking, AI writing tools and PDF reports, with everything kept on your own device.

> Source-available: free to use, modify and contribute; selling it is not allowed. See [LICENSE](LICENSE).

**Website:** https://localxcrm.github.io/gmb-local-search-grid/ (English, Português, Español)

![The extension's side panel next to Google Maps, showing a geogrid heat map](site/assets/4-geogrid.webp)

## Features

- **Categories on Maps and Search.** Primary and secondary categories of every business, shown as small badges on Google Maps and in local results on Google Search.
- **Profile audit.** A quick checklist of the open Business Profile (categories, photos, hours, website, reviews and more).
- **Geogrid.** Rank of a business over a 3x3 to 21x21 grid of points (up to 441) for a keyword, with average rank, top-3 share and the competitors at every point. Uses your own DataForSEO account; the cost is estimated before you start.
- **Teleport.** Checks the rank at a single point, for free, by opening a normal Maps search there and reading the results Maps loads.
- **Reviews and posts.** Audits of the reviews and updates the profile has loaded (rating trends, response rate, keywords, posting frequency). "Load all" scrolls the panel for you, only after you click, and the set can be saved and exported to CSV or JSON. Author names and photos are never read.
- **Local Scan.** Compares the businesses of a Maps search: categories, reviews, distance and the gaps between them.
- **Website Audit.** Reads up to three pages of the profile's website (with your permission, one site at a time) and checks titles, headings, NAP consistency, schema and mobile basics.
- **AI tools.** Posts, review replies, business descriptions, FAQs, category and service ideas, image generation and an AI visibility check, using your own OpenAI or Anthropic key.
- **History and PDF reports.** Geogrid scans, audits and generated texts stay in a local history and can be printed as a PDF report with your own header.
- **Three languages.** English, Portuguese (Brazil) and Spanish.

## Install

- **Chrome Web Store:** _link coming soon_ (`https://chromewebstore.google.com/detail/<id>`).
- **Load unpacked (from a release):** download the `.zip` from the [latest release](https://github.com/localxcrm/gmb-local-search-grid/releases/latest), unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped folder.
- **Load unpacked (from source):**
  1. Clone the repository (`git clone https://github.com/localxcrm/gmb-local-search-grid.git`) and build it (see [Development](#development)): `pnpm install && pnpm build`.
  2. Open `chrome://extensions`, turn on **Developer mode**.
  3. Click **Load unpacked** and pick `apps/extension/.output/chrome-mv3`.
  4. Open Google Maps and click the extension icon to open the side panel.

Requires Chrome 114 or newer.

## Bring your own keys (BYOK)

The free features (categories, profile audit, Teleport, reviews and posts audits, Local Scan, Website Audit) need no account and no key. Paid third-party APIs are used only with your own keys:

| Provider       | Used for                                    | Get a key                                                                                  |
| -------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **DataForSEO** | Geogrid, DataForSEO audits, Local Scan data | [Sign up for DataForSEO](https://try.dataforseo.com/7z1w3brh6oaj) (API login and password) |
| **OpenAI**     | AI text tools, image generation             | [platform.openai.com](https://platform.openai.com/api-keys)                                |
| **Anthropic**  | AI text tools                               | [console.anthropic.com](https://console.anthropic.com/)                                    |

Keys are stored encrypted on your device (AES-GCM, optional PIN), read only by the extension's background service worker and sent only to the matching provider. They never reach any server of this project and are never logged. Each provider host is an optional permission that Chrome asks you to grant when you first save a key. Details in [docs/SECURITY.md](docs/SECURITY.md).

The DataForSEO link above is a referral link; using it supports the project at no extra cost to you.

## Privacy

- Data read from Google Maps, your history, audits and generated texts stay in the extension's storage on your device.
- The extension never sends its own requests to Google: it only reads responses the Maps page has already loaded.
- The only request to the project's server is a `GET` of the remote parser configuration (`/api/config`), which tells the parser where each field sits in Google's data. Nothing about you or your searches is sent.
- The base map of the geogrid uses the public [OpenFreeMap](https://openfreemap.org/) tiles, which can be turned off in the settings.

## Development

Requirements: **Node.js 22** or newer (see `.nvmrc`) and **pnpm 10** (the exact version is pinned in `package.json` under `packageManager`; `corepack enable` picks it up).

```sh
pnpm install          # install dependencies
pnpm dev              # run the extension in development mode (WXT opens a Chrome with it loaded)
pnpm build            # build every package and the extension zip (apps/extension/.output)
pnpm typecheck        # TypeScript
pnpm lint             # ESLint
pnpm test             # unit tests (Vitest)
pnpm test:e2e         # end-to-end tests (Playwright, extension loaded on fixture pages)
pnpm format           # Prettier
```

The first `pnpm test:e2e` needs Chromium for Playwright: `pnpm --filter @gbp/e2e exec playwright install chromium`. The e2e suite answers every request with a fixture: nothing reaches Google or a real API.

### Repository layout

| Path                   | What it is                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `apps/extension`       | The extension: WXT (Vite), React, Tailwind, Manifest V3, side panel, options page                             |
| `packages/maps-parser` | Parser of Google Maps data (network responses, page state, DOM)                                               |
| `packages/geo`         | Grid geometry and rank metrics                                                                                |
| `packages/shared`      | Zod schemas for messages and places, DataForSEO price table                                                   |
| `tests/e2e`            | Playwright suite                                                                                              |
| `site/`                | The product page on GitHub Pages (plain HTML, CSS and JS; no build)                                           |
| `docs/`                | [Architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), [design system](docs/DESIGN_EXTENSION.md) |

### Build settings (`WXT_API_BASE`)

The extension fetches the remote parser configuration from a hosted API. Copy `apps/extension/.env.example` to `apps/extension/.env` to point a build at it:

```sh
cp apps/extension/.env.example apps/extension/.env
```

Without that file the build uses `http://localhost:8787`, prints a warning and still works: the parser map request fails and the extension falls back to the parser map bundled in the build (it retries every 10 minutes). The base map does not depend on this setting. A store release sets `WXT_RELEASE=1`, which refuses to build without https values. All of these values are public; never put a secret in them.

## Languages

The interface follows the browser language (`pt-*` uses Portuguese (Brazil), `es-*` uses Spanish, anything else uses English) and can be fixed in the settings.

Dictionaries live in `apps/extension/src/lib/i18n/`: `en.ts` and `en-extra.ts` are the reference; `pt-BR.ts` and `es.ts` are typed as `Record<MessageKey, string>`, so a missing key fails `pnpm typecheck`, and `i18n.test.ts` checks keys and placeholders.

To add a language:

1. Add the locale to `LOCALES`, `LOCALE_NAMES` and `localeFromLanguageTag` in `src/lib/i18n/locale.ts`.
2. Create its dictionary (copy `es.ts`) and register it in `src/lib/i18n/index.ts`.
3. Add its `Intl` locale in `src/lib/i18n/format.ts` and its strings in `src/lib/content/strings.ts` (used by the content scripts).
4. Add `apps/extension/public/_locales/<locale>/messages.json` with the extension name and description.
5. Run `pnpm typecheck && pnpm test` and fix whatever they point at.

## Contributing

Contributions are welcome: [open an issue](https://github.com/localxcrm/gmb-local-search-grid/issues) or a [pull request](https://github.com/localxcrm/gmb-local-search-grid/pulls). Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) first. Security issues: see [docs/SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability), not a public issue.

## Support the project

The extension is free. If it saves you time, you can [buy me a coffee](https://buymeacoffee.com/rodrigocamposdigital).

## License

Source-available under the MIT License with the Commons Clause condition: you may use, copy, modify and share it and contribute back, but you may not sell it or a product or service whose value comes substantially from it. This is not an OSI-approved open source license. See [LICENSE](LICENSE).

## Disclaimer

Not affiliated with, endorsed or sponsored by Google LLC. Google and Google Maps are trademarks of Google LLC.
