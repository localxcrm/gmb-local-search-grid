import { expect, installExtension, lateInstallTest, test } from '../src/harness';
import {
  EXPECTED_LIST_CATEGORIES,
  EXPECTED_PLACE,
  MAPS_HOME_URL,
  MAPS_SEARCH_URL,
  PLACE_DATA_PATH,
  PLACE_URL,
  placePageHtml,
} from '../src/pages';
import { readShadowHosts } from '../src/shadow';

const PROFILE_HOST = 'gbp-maps-extension-root';
const CHIP_HOST = 'gbp-maps-extension-chip';
const ALL_CATEGORIES = [
  `★ ${EXPECTED_PLACE.primaryCategory}`,
  ...EXPECTED_PLACE.categories.filter((c) => c !== EXPECTED_PLACE.primaryCategory),
];

const badge = async (page: Parameters<typeof readShadowHosts>[0]) =>
  (await readShadowHosts(page, PROFILE_HOST)).map((h) => h.roles.map((r) => r.text));

lateInstallTest(
  'a Maps tab opened before the extension was installed, and kept open across an update, works without reloading the tab',
  async ({ context, net }) => {
    // The user already has a profile open. No extension yet: nothing of ours in the page.
    const maps = await context.newPage();
    await maps.goto(PLACE_URL);
    await expect(maps.locator('body')).toHaveAttribute('data-place-loaded', /\d+/);
    await expect(maps.locator('body')).toHaveAttribute('data-list-loaded', /\d+/);
    expect(await maps.locator(PROFILE_HOST).count()).toBe(0);
    const loadedAt = await maps.evaluate(() => performance.timeOrigin);
    /** The page asks for its profile again, as Maps does on the next navigation. */
    const pageRequestsProfile = () =>
      maps.evaluate(
        (path) =>
          new Promise<void>((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', path);
            xhr.onloadend = () => resolve();
            xhr.send();
          }),
        `${PLACE_DATA_PATH}?authuser=0&hl=en&pb=again`,
      );

    // --- install -------------------------------------------------------------------------
    // Chrome does not inject the manifest's scripts into a document that is already loaded:
    // the service worker does it. The bridge arrives too late for the responses of the page
    // on screen, so the profile comes from the DOM: the primary category alone.
    const extensionId = await installExtension(context);
    await expect
      .poll(() => badge(maps), { message: 'badge from the DOM right after the install' })
      .toEqual([[`★ ${EXPECTED_PLACE.primaryCategory}`]]);

    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await maps.bringToFront();
    await expect(panel.getByText('Source: dom')).toBeVisible();
    await expect(panel.getByText(EXPECTED_PLACE.name).first()).toBeVisible();
    await expect(panel.getByTestId('stale-tab')).toHaveCount(0);
    await expect(panel.getByText('Waiting for a business profile')).toHaveCount(0);

    // From the page's next request on, the network is the source (the injected bridge reads it).
    await pageRequestsProfile();
    await expect.poll(() => badge(maps)).toEqual([ALL_CATEGORIES]);
    await expect(panel.getByText('Source: network')).toBeVisible();
    await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);

    // --- update --------------------------------------------------------------------------
    // The extension is reloaded with the tab still open: the content script in it is cut off.
    // The new one takes over and leaves nothing of the orphan behind: one badge, drawn again
    // from the DOM (a second badge, or the old one with every category, would show here).
    await maps.evaluate((tag) => {
      document.querySelector(tag)?.setAttribute('data-before-update', '');
    }, PROFILE_HOST);
    expect(await installExtension(context)).toBe(extensionId);
    await expect
      .poll(async () => ({
        badges: await badge(maps),
        old: await maps.locator(`${PROFILE_HOST}[data-before-update]`).count(),
      }))
      .toEqual({ badges: [[`★ ${EXPECTED_PLACE.primaryCategory}`]], old: 0 });
    // And the new bridge reads the page's next response; the retired one is silent.
    await pageRequestsProfile();
    await expect.poll(() => badge(maps)).toEqual([ALL_CATEGORIES]);
    expect(await maps.locator(PROFILE_HOST).count()).toBe(1);

    // The tab was never reloaded, and the extension made no request to Google of its own.
    expect(await maps.evaluate(() => performance.timeOrigin)).toBe(loadedAt);
    const google = net.log.filter((r) => r.host === 'www.google.com');
    expect(google.every((r) => !r.fromServiceWorker)).toBe(true);
    expect(google.every((r) => r.initiator === PLACE_URL || r.url === PLACE_URL)).toBe(true);
  },
);

test('the tab the toolbar icon opens for an unsupported page shows data on the next search, without a reload', async ({
  context,
  openExtensionPage,
}) => {
  // Mirrors what handleActionClick does when the current tab is not an allowed
  // page: open the panel, then send the tab to this exact URL (action-click.ts
  // MAPS_HOME_URL). A trailing-slash regression here would put the content
  // script outside its own `matches`, and nothing below would ever appear.
  const maps = await context.newPage();
  await maps.goto('https://www.google.com/maps/');
  const panel = await openExtensionPage('sidepanel.html');
  await maps.bringToFront();
  await expect(panel.getByTestId('maps-home')).toBeVisible();

  // The user searches next (a real navigation here; the content script is
  // the same one that handles in-page SPA route changes via its route watcher).
  await maps.goto(PLACE_URL);
  await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
  await expect(panel.getByTestId('stale-tab')).toHaveCount(0);
});

test('a tab the extension cannot get into shows "Reload tab" instead of waiting, and recovers on the click', async ({
  context,
  net,
  openExtensionPage,
}) => {
  // A supported URL whose page never loaded (error page): no content script can run there.
  const url = PLACE_URL.replace('Padaria+Lua+Inventada', 'Padaria+Lua+Inventada+Offline');
  let down = true;
  await net.serve(
    (u) => u.href === url,
    async (route) => {
      if (down) await route.abort('connectionfailed');
      else await route.fulfill({ status: 200, contentType: 'text/html', body: placePageHtml() });
    },
  );
  const maps = await context.newPage();
  await maps.goto(url).catch(() => undefined);

  const panel = await openExtensionPage('sidepanel.html');
  await maps.bringToFront();
  const notice = panel.getByTestId('stale-tab');
  await expect(notice).toContainText(
    'This tab was opened before the extension was installed or updated',
  );
  await expect(panel.getByText('Waiting for a business profile')).toHaveCount(0);

  down = false;
  await notice.getByRole('button', { name: 'Reload tab' }).click();
  await expect(notice).toHaveCount(0);
  await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
});

test('result list without an open profile: the panel lists the loaded results and a click opens that business; the map alone gets a short hint', async ({
  context,
  net,
  openExtensionPage,
}) => {
  void net;
  const maps = await context.newPage();
  await maps.goto(MAPS_SEARCH_URL);
  await expect(maps.locator('body')).toHaveAttribute('data-list-loaded', /\d+/);
  await expect
    .poll(async () => (await readShadowHosts(maps, CHIP_HOST)).length)
    .toBe(Object.keys(EXPECTED_LIST_CATEGORIES).length);

  const panel = await openExtensionPage('sidepanel.html');
  await maps.bringToFront();
  await expect(panel.getByText('Pick a business to see its details')).toBeVisible();
  await expect(panel.getByText('Waiting for a business profile')).toHaveCount(0);
  const rows = panel.getByTestId('listed-place');
  await expect(rows).toHaveCount(4);
  // Name, primary category, number of secondary categories, rating.
  await expect(rows.filter({ hasText: EXPECTED_PLACE.name })).toHaveText(
    `${EXPECTED_PLACE.name}★ ${EXPECTED_PLACE.primaryCategory} · +${EXPECTED_PLACE.categories.length - 1} secondary · 4.6 ★ (${EXPECTED_PLACE.reviewCount})`,
  );
  await expect(rows.filter({ hasText: 'Doceria Patrocinada Ficticia' })).toContainText(
    '★ Doceria · 4.8 ★',
  );

  // The click in the panel makes the content script click that result's own link on the page.
  await maps.evaluate(() => {
    document.body.dataset.followLinks = '1';
  });
  await rows.filter({ hasText: EXPECTED_PLACE.name }).click();
  await maps.waitForURL(/\/maps\/place\/Padaria\+Lua\+Inventada/);
  await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
  await expect(panel.getByText('Pick a business to see its details')).toHaveCount(0);

  // The map without a search: a hint, not "waiting".
  await maps.goto(MAPS_HOME_URL);
  await expect(panel.getByTestId('maps-home')).toHaveText(
    'Search for a business or open a profile on the map',
  );
  await expect(panel.getByText('Waiting for a business profile')).toHaveCount(0);
  await expect(panel.getByTestId('stale-tab')).toHaveCount(0);
});

test('a profile page that cannot be read: "waiting" for a few seconds only, then "Read this page again" works', async ({
  context,
  net,
  openExtensionPage,
}) => {
  // A profile URL whose page shows a panel that is not (yet) labelled with the business name,
  // and requests nothing: there is no profile to read.
  const name = 'Padaria Lua Inventada Slow';
  const url = PLACE_URL.replace('Padaria+Lua+Inventada', 'Padaria+Lua+Inventada+Slow');
  await net.serve(
    (u) => u.href === url,
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><html><head><link rel="icon" href="data:,"><title>slow</title></head><body><div role="main" id="pane" aria-label="Loading"><h1>${name}</h1><button jsaction="pane.x.category">Padaria</button></div></body></html>`,
      });
    },
  );
  const maps = await context.newPage();
  await maps.goto(url);
  const panel = await openExtensionPage('sidepanel.html');
  await maps.bringToFront();
  await expect(panel.getByTestId('profile-waiting')).toHaveText('Waiting for a business profile…');
  const timeout = panel.getByTestId('profile-timeout');
  await expect(timeout).toContainText('This profile could not be read yet.', { timeout: 12_000 });

  // The page finishes its panel by changing an attribute, which the content script does not
  // watch: nothing happens by itself, and the button makes it read the page again.
  await maps.locator('#pane').evaluate((el, label) => el.setAttribute('aria-label', label), name);
  await maps.waitForTimeout(1000);
  await expect(timeout).toBeVisible();
  await timeout.getByRole('button', { name: 'Read this page again' }).click();
  await expect(panel.getByText('Source: dom')).toBeVisible();
  await expect(panel.getByText(name).first()).toBeVisible();
  await expect(timeout).toHaveCount(0);
});
