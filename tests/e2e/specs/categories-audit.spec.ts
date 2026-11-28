import { serveOwnApi } from '../src/api';
import { expect, test } from '../src/harness';
import {
  BATCH_EXECUTE_PATH,
  EXPECTED_LIST_CATEGORIES,
  EXPECTED_PLACE,
  LIST_SHORTCUTS,
  LOCAL_FINDER_URL,
  MAPS_SEARCH_URL,
  OTHER_RPC_SECRET,
  PLACE_DATA_PATH,
  PLACE_URL,
  POSTS_DATA_PATH,
  POSTS_FIRST_PAGE,
  REVIEWS_FIRST_PAGE,
  SEARCH_DATA_PATH,
} from '../src/pages';
import { readShadowHosts, shadowPoint } from '../src/shadow';

const PROFILE_HOST = 'gbp-maps-extension-root';
const CHIP_HOST = 'gbp-maps-extension-chip';

/** Categories by business name; a visited result is labelled "Name · Visited link". */
async function chipsByName(page: Parameters<typeof readShadowHosts>[0]) {
  const hosts = await readShadowHosts(page, CHIP_HOST);
  return Object.fromEntries(
    hosts.map((h) => [(h.cardLabel ?? '').split(' · ')[0], h.roles.map((r) => r.text)]),
  );
}

/** Every category on each result: the primary with a star, then the secondary ones. */
const EXPECTED_CHIPS = Object.fromEntries(
  Object.entries(EXPECTED_LIST_CATEGORIES).map(([name, [primary, ...rest]]) => [
    name,
    [`★ ${primary}`, ...rest],
  ]),
);

test.describe('categories and Basic Audit on fixture pages (real Maps layout)', () => {
  test('profile beside the result list: detected, every category in the badge, chips on the list, Basic Audit in the side panel', async ({
    context,
    net,
    openExtensionPage,
  }) => {
    const maps = await context.newPage();
    await maps.goto(PLACE_URL);
    // The page requested its data itself; the extension only observed it.
    await expect(maps.locator('body')).toHaveAttribute('data-place-loaded', /\d+/);
    await expect(maps.locator('body')).toHaveAttribute('data-list-loaded', /\d+/);
    await expect(maps.locator('body')).toHaveAttribute('data-posts-pages', '1');
    await expect(maps.locator('body')).toHaveAttribute('data-other-rpc', /\d+/);
    // The first h1 of this page is the list's, not the business name.
    expect(await maps.locator('h1').first().textContent()).toBe('Results');

    await expect
      .poll(async () => (await readShadowHosts(maps, PROFILE_HOST)).map((h) => h.roles), {
        message: 'profile badge with categories inside the closed shadow root',
      })
      .toEqual([
        [
          { role: 'primary', text: `★ ${EXPECTED_PLACE.primaryCategory}` },
          ...EXPECTED_PLACE.categories
            .filter((c) => c !== EXPECTED_PLACE.primaryCategory)
            .map((text) => ({ role: 'secondary', text })),
        ],
      ]);
    expect(EXPECTED_PLACE.categories.length).toBeGreaterThan(2);
    const [host] = await readShadowHosts(maps, PROFILE_HOST);
    expect(host?.shadowRootType).toBe('closed');
    // Mounted right after the business name heading, not after "Results" or "Sponsored".
    expect(host?.anchor).toBe(EXPECTED_PLACE.name);

    // The page itself cannot see inside: no category text leaks into the light DOM.
    const lightText = await maps.evaluate(
      (tag) => document.querySelector(tag)?.textContent,
      PROFILE_HOST,
    );
    expect(lightText).toBe('');

    // Every category on the result list, sponsored item and visited link included.
    await expect.poll(() => chipsByName(maps)).toEqual(EXPECTED_CHIPS);

    // Side panel page in a tab; bring the Maps tab to the front so it becomes "the active tab".
    const panel = await openExtensionPage('sidepanel.html');
    await maps.bringToFront();
    const field = (id: string) => panel.locator(`[data-field="${id}"] dd`);
    await expect(field('placeId')).toHaveText(EXPECTED_PLACE.placeId);
    await expect(field('cid')).toHaveText(EXPECTED_PLACE.cid);
    await expect(field('coordinates')).toHaveText(`${EXPECTED_PLACE.lat}, ${EXPECTED_PLACE.lng}`);
    await expect(field('featureId')).toHaveText(EXPECTED_PLACE.featureId);
    await expect(field('kgId')).toHaveText(EXPECTED_PLACE.kgId);
    await expect(field('secondaryCategories')).toHaveText(
      EXPECTED_PLACE.categories.slice(1).join(', '),
    );
    // No confirmed position for "claimed" in the payload: unknown, never "No".
    await expect(field('claimed')).toHaveText('Unknown');
    await expect(panel.locator('[data-check="claimed"]')).toHaveAttribute('data-status', 'unknown');
    // Parsed from the captured network response (first source), i.e. the MAIN-world bridge worked.
    await expect(panel.getByText('Source: network')).toBeVisible();

    // No extra request to Google: only the page's own document and data requests.
    const google = net.log.filter((r) => r.host === 'www.google.com');
    expect(google.map((r) => `${r.method} ${new URL(r.url).pathname}`).sort()).toEqual(
      [
        `GET ${new URL(PLACE_URL).pathname}`,
        `GET ${PLACE_DATA_PATH}`,
        `GET ${SEARCH_DATA_PATH}`,
        `GET ${POSTS_DATA_PATH}`,
        `POST ${BATCH_EXECUTE_PATH}`,
      ].sort(),
    );
    expect(google.every((r) => !r.fromServiceWorker)).toBe(true);
    expect(google.every((r) => r.initiator === PLACE_URL || r.url === PLACE_URL)).toBe(true);

    // The other RPC on the batchexecute endpoint was answered to the page and never read by us.
    const stored = await panel.evaluate(async () =>
      JSON.stringify([
        await chrome.storage.session.get(null),
        await chrome.storage.local.get(null),
      ]),
    );
    expect(stored).toContain(EXPECTED_PLACE.placeId);
    expect(stored).not.toContain(OTHER_RPC_SECRET);
  });

  test('reviews (fetch POST batchexecute) and updates (XHR localposts) the page loaded show in the Reviews and Posts tabs', async ({
    context,
    net,
    openExtensionPage,
  }) => {
    await serveOwnApi(net);

    const maps = await context.newPage();
    await maps.goto(PLACE_URL);
    await expect(maps.locator('body')).toHaveAttribute('data-posts-pages', '1');
    const panel = await openExtensionPage('sidepanel.html');
    await maps.bringToFront();
    const nav = panel.getByRole('tablist', { name: 'Modules' });
    await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);

    // Updates arrive with the profile.
    await nav.getByRole('tab', { name: 'Posts' }).click();
    await expect(panel.getByTestId('posts-loaded-count')).toContainText(
      `${POSTS_FIRST_PAGE} updates loaded`,
    );
    await expect(panel.getByTestId('posts-timeline').locator('li')).toHaveCount(POSTS_FIRST_PAGE);
    await expect(panel.getByTestId('posts-ctas')).toContainText('Learn more (1)');

    // Nothing was scrolled or opened for the user: no review request yet.
    await nav.getByRole('tab', { name: 'Reviews' }).click();
    await expect(panel.getByTestId('reviews-loaded-count')).toContainText('0 reviews loaded');
    expect(await maps.locator('body').getAttribute('data-reviews-pages')).toBeNull();

    // The user opens the Reviews tab of the profile: the page loads the first page.
    await maps.locator('#tab-reviews').click();
    await expect(maps.locator('body')).toHaveAttribute('data-reviews-pages', '1');
    await expect(panel.getByTestId('reviews-loaded-count')).toContainText(
      `${REVIEWS_FIRST_PAGE} reviews loaded`,
    );
    await expect(panel.getByTestId('reviews-list').locator('li')).toHaveCount(REVIEWS_FIRST_PAGE);
    // Fields only the captured response has (the fixture DOM shows none of them).
    await expect(panel.getByTestId('reviews-with-photos')).toContainText('2');
    await expect(panel.getByTestId('reviews-local-guides')).toContainText('2 of 5');
    await expect(panel.getByTestId('reviews-no-text')).toContainText('1');
    // Author names and photos never reach the panel.
    const text = (await panel.locator('body').textContent()) ?? '';
    for (const leaked of ['Autora Inventada Um', 'Guia Imaginaria Nove', 'synthetic-photo']) {
      expect(text).not.toContain(leaked);
    }

    // The user scrolls the pane; the next page shows up too.
    await maps.locator('#pane-scroller').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(maps.locator('body')).toHaveAttribute('data-reviews-pages', '2');
    await expect(panel.getByTestId('reviews-loaded-count')).toContainText(
      `${REVIEWS_FIRST_PAGE + 10} reviews loaded`,
    );
  });

  test('Maps result list alone: every category and the shortcuts inside each result card; only the buttons take clicks', async ({
    context,
    net,
    openExtensionPage,
  }) => {
    const maps = await context.newPage();
    await maps.goto(MAPS_SEARCH_URL);
    await expect(maps.locator('body')).toHaveAttribute('data-list-loaded', /\d+/);

    await expect.poll(() => chipsByName(maps)).toEqual(EXPECTED_CHIPS);
    expect(await readShadowHosts(maps, PROFILE_HOST)).toEqual([]);

    // Inside the card, after its content (never next to the covering link), closed, with shortcuts.
    const blocks = await readShadowHosts(maps, CHIP_HOST);
    expect(blocks).toHaveLength(Object.keys(EXPECTED_CHIPS).length);
    for (const block of blocks) {
      expect(block.parentRole).toBe('article');
      expect(block.lastChild).toBe(true);
      expect(block.placement).toBe('card');
      expect(block.shadowRootType).toBe('closed');
      expect(block.views).toEqual(LIST_SHORTCUTS);
      // Right before it: the card's content, not the link.
      expect(block.anchor).toContain('Synthetic street');
    }
    // The list keeps its children (one wrapper per result) and nothing leaks into the light DOM.
    expect(await maps.locator('[role="feed"] > div').count()).toBe(5);
    expect(
      await maps.evaluate(
        (tag) => Array.from(document.querySelectorAll(tag), (h) => h.textContent).join(''),
        CHIP_HOST,
      ),
    ).toBe('');
    // The block is in the flow of the card: it does not cover the card's own text.
    const overlap = await maps.evaluate((tag) => {
      const card = document.querySelector('[role="article"]')!;
      const content = card.querySelector('.content')!.getBoundingClientRect();
      const host = card.querySelector(tag)!.getBoundingClientRect();
      return host.top >= content.bottom - 5 && host.height > 0;
    }, CHIP_HOST);
    expect(overlap).toBe(true);

    // A click on the block outside its buttons falls through to the result, like any click on the card.
    const cafe = 'Cafe Cometa Imaginario';
    const chip = await shadowPoint(maps, CHIP_HOST, cafe, { attr: 'data-role', value: 'primary' });
    await maps.mouse.click(chip.x, chip.y);
    await expect(maps.locator('body')).toHaveAttribute('data-opened', cafe);
    await expect(maps.locator('body')).toHaveAttribute('data-card-clicks', '1');

    // A shortcut: the page never sees that click; the extension opens the result by its own
    // link and asks for the section in the side panel.
    const confeitaria = 'Confeitaria Nuvem Ficticia';
    const button = await shadowPoint(maps, CHIP_HOST, confeitaria, {
      attr: 'data-view',
      value: 'reviews',
    });
    await maps.mouse.click(button.x, button.y);
    await expect(maps.locator('body')).toHaveAttribute('data-opened', confeitaria);
    // One more click reached the page: the one the extension made on the result's link.
    await expect(maps.locator('body')).toHaveAttribute('data-card-clicks', '2');

    const panel = await openExtensionPage('sidepanel.html');
    await maps.bringToFront();
    // The section asked for by the shortcut.
    await expect(
      panel.getByRole('tablist', { name: 'Modules' }).getByRole('tab', { name: 'Reviews' }),
    ).toHaveAttribute('aria-selected', 'true');

    const google = net.log.filter((r) => r.host === 'www.google.com');
    expect(google.map((r) => new URL(r.url).pathname)).toEqual([
      new URL(MAPS_SEARCH_URL).pathname,
      SEARCH_DATA_PATH,
    ]);
  });

  test('Local Finder (google.com/search): result cards get category chips', async ({
    context,
    net,
  }) => {
    void net;
    const serp = await context.newPage();
    await serp.goto(LOCAL_FINDER_URL);
    await expect(serp.locator('body')).toHaveAttribute('data-list-loaded', /\d+/);

    await expect
      .poll(async () => {
        const hosts = await readShadowHosts(serp, CHIP_HOST);
        return Object.fromEntries(hosts.map((h) => [h.anchor, h.roles.map((r) => r.text)]));
      })
      .toEqual({
        [EXPECTED_PLACE.name]: EXPECTED_CHIPS[EXPECTED_PLACE.name],
        'Cafe Cometa Imaginario': EXPECTED_CHIPS['Cafe Cometa Imaginario'],
      });
    // No link to open on these cards: categories only, right after the heading.
    for (const block of await readShadowHosts(serp, CHIP_HOST)) {
      expect(block.views).toEqual([]);
      expect(block.placement).toBe('inline');
    }
  });
});
