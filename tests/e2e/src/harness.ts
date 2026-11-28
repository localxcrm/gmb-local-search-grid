import { existsSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  test as base,
  chromium,
  expect,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { installNetwork, type NetworkHarness } from './network';
import {
  BATCH_EXECUTE_PATH,
  LOCAL_FINDER_URL,
  OTHER_RPC_SECRET,
  PLACE_DATA_PATH,
  PLACE_RESPONSE,
  POSTS_DATA_PATH,
  POSTS_PAGES,
  REVIEWS_PAGES,
  REVIEWS_RPC,
  SEARCH_RESPONSE,
  localFinderPageHtml,
  mapsHomePageHtml,
  mapsSearchPageHtml,
  pageIndexOf,
  placePageHtml,
} from './pages';
import { E2E_EXTENSION_DIR, readE2eBuildInfo } from './paths';

export const API_BASE = 'http://api.e2e.test';
export const WEB_ORIGIN = 'http://app.e2e.test';
/** Host of the public base map of the default build. Never reached from this suite. */
export const BASE_MAP_HOST = 'tiles.openfreemap.org';

/** A batchexecute answer to an RPC the extension has no business reading. */
const OTHER_RPC_BODY = `)]}'\n\n${JSON.stringify([['wrb.fr', 'OtherRpc1', JSON.stringify([OTHER_RPC_SECRET])]])}\n`;

interface Fixtures {
  context: BrowserContext;
  net: NetworkHarness;
  serviceWorker: Worker;
  extensionId: string;
  /** Opens an extension page (`sidepanel.html`, `options.html`) in a new tab. */
  openExtensionPage: (path: string) => Promise<Page>;
}

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

/**
 * Chromium with the unpacked e2e build, a fresh profile per test, and every
 * http(s) request answered by a fixture. Google pages and their data
 * endpoints are served from synthetic fixtures; our API host is a stub the
 * spec may override; the public base map host is aborted (logged, expected);
 * anything else is aborted and fails the test.
 */
export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    if (!existsSync(join(E2E_EXTENSION_DIR, 'manifest.json'))) {
      throw new Error(
        `E2E extension build missing at ${E2E_EXTENSION_DIR}. Run: pnpm --filter @gbp/extension build:e2e`,
      );
    }
    const built = readE2eBuildInfo();
    if (built.apiBase !== API_BASE || built.webOrigin !== WEB_ORIGIN) {
      throw new Error('E2E build was made for other fixture hosts; rebuild it.');
    }
    const profile = mkdtempSync(join(tmpdir(), 'gbp-e2e-'));
    const context = await chromium.launchPersistentContext(profile, {
      // The "chromium" channel runs the new headless mode, which loads extensions.
      channel: 'chromium',
      headless: true,
      // English UI whatever the machine's language: the specs read English labels.
      locale: 'en-US',
      args: [
        `--disable-extensions-except=${E2E_EXTENSION_DIR}`,
        `--load-extension=${E2E_EXTENSION_DIR}`,
        '--lang=en-US',
      ],
    });
    try {
      await use(context);
    } finally {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    }
  },

  net: async ({ context }, use) => {
    const net = await installNetwork(context);

    // Google: synthetic pages and the data endpoints they call. Nothing reaches Google.
    await net.serve('https://www.google.com/maps/**', async (route, request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith(PLACE_DATA_PATH)) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: PLACE_RESPONSE });
      } else if (url.pathname.startsWith(POSTS_DATA_PATH)) {
        const index = pageIndexOf(url.search, POSTS_PAGES.length);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: POSTS_PAGES[index] ?? '',
        });
      } else if (url.pathname === BATCH_EXECUTE_PATH) {
        // Reviews pages by the token the page echoes; any other RPC gets a body nobody may read.
        const isReviews = url.searchParams.get('rpcids') === REVIEWS_RPC;
        const index = pageIndexOf(
          decodeURIComponent(request.postData() ?? ''),
          REVIEWS_PAGES.length,
        );
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: isReviews ? (REVIEWS_PAGES[index] ?? '') : OTHER_RPC_BODY,
        });
      } else if (url.pathname.startsWith('/maps/place/')) {
        await route.fulfill({ status: 200, contentType: 'text/html', body: placePageHtml() });
      } else if (url.pathname.startsWith('/maps/search/')) {
        await route.fulfill({ status: 200, contentType: 'text/html', body: mapsSearchPageHtml() });
      } else if (url.pathname.startsWith('/maps/@') || url.pathname === '/maps/') {
        // `/maps/` (no coordinates yet): where the toolbar icon sends a user who
        // was not already on an allowed page (see action-click.ts MAPS_HOME_URL).
        await route.fulfill({ status: 200, contentType: 'text/html', body: mapsHomePageHtml() });
      } else {
        await route.fulfill({ status: 404, body: '' });
      }
    });
    await net.serve('https://www.google.com/search**', async (route, request) => {
      if (request.resourceType() === 'document') {
        const url = new URL(request.url());
        const isFixture = url.href === LOCAL_FINDER_URL;
        await route.fulfill(
          isFixture
            ? { status: 200, contentType: 'text/html', body: localFinderPageHtml() }
            : { status: 404, body: '' },
        );
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: SEARCH_RESPONSE,
        });
      }
    });

    // Our API (stub). Specs register their own handlers on top for the flows they test.
    await net.serve(`${API_BASE}/**`, async (route) => {
      await route.fulfill(json({ error: 'not_found' }, 404));
    });

    // The public base map: aborted, as if the provider were down. The suite must not
    // depend on an outside network; the maps then show their plain-grid fallback.
    await net.serve(`https://${BASE_MAP_HOST}/**`, async (route) => {
      await route.abort('connectionfailed');
    });

    await use(net);

    expect(net.unexpected, 'requests to hosts without a fixture (aborted)').toEqual([]);
  },

  serviceWorker: async ({ context, net }, use) => {
    void net; // routes must be in place before the extension does anything
    const worker =
      context.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')) ??
      (await context.waitForEvent('serviceworker'));
    await use(worker);
  },

  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host);
  },

  openExtensionPage: async ({ context, extensionId }, use) => {
    await use(async (path) => {
      const page = await context.newPage();
      await page.goto(`chrome-extension://${extensionId}/${path}`);
      return page;
    });
  },
});

/**
 * Same network fixtures, but the browser starts WITHOUT the extension: a spec
 * opens its tabs first and installs the extension afterwards with
 * `installExtension`, like a user who already had Maps open. The
 * `serviceWorker`, `extensionId` and `openExtensionPage` fixtures are not
 * usable here (there is no extension when they would run).
 */
export const lateInstallTest = test.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    if (!existsSync(join(E2E_EXTENSION_DIR, 'manifest.json'))) {
      throw new Error(
        `E2E extension build missing at ${E2E_EXTENSION_DIR}. Run: pnpm --filter @gbp/extension build:e2e`,
      );
    }
    const profile = mkdtempSync(join(tmpdir(), 'gbp-e2e-late-'));
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      // Extensions stay enabled, and may be installed through the DevTools protocol.
      ignoreDefaultArgs: ['--disable-extensions'],
      locale: 'en-US',
      args: ['--enable-unsafe-extension-debugging', '--lang=en-US'],
    });
    try {
      await use(context);
    } finally {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    }
  },
});

/**
 * Installs the unpacked e2e build into a running browser (DevTools protocol,
 * `Extensions.loadUnpacked`), or reloads it when it is already installed: for
 * Chrome that is an update, and every content script already in a tab is cut
 * off from the extension. Returns the extension id.
 */
export async function installExtension(context: BrowserContext): Promise<string> {
  const browser = context.browser();
  if (!browser) throw new Error('no browser handle for this context');
  const session = await browser.newBrowserCDPSession();
  try {
    const { id } = (await session.send(
      'Extensions.loadUnpacked' as never,
      {
        path: E2E_EXTENSION_DIR,
      } as never,
    )) as { id: string };
    return id;
  } finally {
    await session.detach().catch(() => undefined);
  }
}

export { expect, json };
