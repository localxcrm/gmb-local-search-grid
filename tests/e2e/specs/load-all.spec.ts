import type { Page } from '@playwright/test';
import { serveOwnApi } from '../src/api';
import { expect, test } from '../src/harness';
import {
  BATCH_EXECUTE_PATH,
  EXPECTED_PLACE,
  PLACE_URL,
  POSTS_DATA_PATH,
  POSTS_FIRST_PAGE,
  POSTS_TOTAL,
  REVIEWS_RPC,
  REVIEWS_TOTAL,
} from '../src/pages';

/**
 * "Load all": the user clicks in the side panel; the content script opens the
 * reviews (or the updates viewer) of the profile and scrolls; the PAGE loads
 * its own data, page by page; the extension only observes the responses.
 */
test.describe('Load all reviews and posts (user-started, local only)', () => {
  test('three pages of reviews loaded by scrolling, live progress, final state, save and export', async ({
    context,
    net,
    openExtensionPage,
  }) => {
    test.setTimeout(90_000);
    await serveOwnApi(net);

    const maps = await context.newPage();
    await maps.goto(PLACE_URL);
    await expect(maps.locator('body')).toHaveAttribute('data-place-loaded', /\d+/);
    const panel = await openExtensionPage('sidepanel.html');
    await maps.bringToFront();
    await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
    const nav = panel.getByRole('tablist', { name: 'Modules' });
    await nav.getByRole('tab', { name: 'Reviews' }).click();

    const reviews = panel.getByTestId('load-all-reviews');
    const start = reviews.getByTestId('load-all-start');
    await expect(start).toHaveText(`Load all reviews (${EXPECTED_PLACE.reviewCount} expected)`);
    await expect(panel.getByTestId('reviews-loaded-count')).toContainText('0 reviews loaded');

    // Until the click nothing was opened or scrolled: no review was requested.
    expect(await maps.locator('body').getAttribute('data-reviews-pages')).toBeNull();
    expect(await maps.locator('#tab-reviews').getAttribute('aria-selected')).toBe('false');
    const reviewRequests = () =>
      net.log.filter(
        (r) =>
          r.host === 'www.google.com' &&
          new URL(r.url).pathname === BATCH_EXECUTE_PATH &&
          new URL(r.url).searchParams.get('rpcids') === REVIEWS_RPC,
      );
    expect(reviewRequests()).toHaveLength(0);

    await start.click();
    // Live progress while the pane is being scrolled ("16 of 128"...).
    await expect(reviews.getByTestId('load-all-state')).toHaveAttribute('data-status', 'running');
    await expect(reviews.getByTestId('load-all-cancel')).toBeVisible();
    await expect(reviews.getByTestId('load-all-progress')).toHaveText(
      new RegExp(`^\\d+ of ${EXPECTED_PLACE.reviewCount}$`),
    );

    // The page loaded its three pages itself; the last one has no next-page token.
    await expect(maps.locator('body')).toHaveAttribute('data-reviews-pages', '3', {
      timeout: 30_000,
    });
    await expect(reviews.getByTestId('load-all-state')).toHaveAttribute('data-status', 'complete', {
      timeout: 30_000,
    });
    await expect(reviews.getByTestId('load-all-final')).toHaveText(
      `Complete: ${REVIEWS_TOTAL} of ${EXPECTED_PLACE.reviewCount} — Google Maps has no more to load`,
    );
    await expect(reviews.getByTestId('load-all-cancel')).toHaveCount(0);
    await expect(panel.getByTestId('reviews-loaded-count')).toContainText(
      `${REVIEWS_TOTAL} reviews loaded`,
    );
    expect(await maps.locator('#tab-reviews').getAttribute('aria-selected')).toBe('true');
    // The page rendered every entry it got (one of them has no valid rating and is not a review).
    expect(await maps.locator('[data-review-id]').count()).toBe(REVIEWS_TOTAL + 1);

    // Exactly the page's own three requests, all from the page, none from the extension.
    const requests = reviewRequests();
    expect(requests).toHaveLength(3);
    expect(requests.every((r) => r.method === 'POST' && r.initiator === PLACE_URL)).toBe(true);
    expect(requests.every((r) => !r.fromServiceWorker)).toBe(true);
    // It stopped: no further scrolling or requests afterwards.
    await maps.waitForTimeout(2500);
    expect(reviewRequests()).toHaveLength(3);

    // The full set is in the extension's IndexedDB, not in storage.session.
    const stored = await panel.evaluate(async () => {
      const session = await chrome.storage.session.get(null);
      const databases = (await indexedDB.databases()).map((d) => d.name);
      return { session: JSON.stringify(session), databases };
    });
    expect(stored.databases).toContain('gbp-browser-data');
    expect(stored.session).toContain('"reviewCount":21');
    expect(stored.session).not.toContain('SyntheticReview0001');

    // Save to the local history, then export: no author name or photo anywhere.
    await reviews.getByTestId('load-all-save').click();
    await expect(reviews.getByTestId('load-all-saved').locator('tbody tr')).toHaveCount(1);
    await expect(reviews.getByTestId('load-all-saved')).toContainText(
      `${REVIEWS_TOTAL} / ${EXPECTED_PLACE.reviewCount}`,
    );
    for (const format of ['csv', 'json'] as const) {
      const exported = (await panel.evaluate((message) => chrome.runtime.sendMessage(message), {
        type: 'browser-data/export',
        kind: 'reviews',
        format,
        snapshotId: await snapshotId(panel),
      })) as { ok: boolean; data: { fileName: string; text: string } };
      expect(exported.ok).toBe(true);
      expect(exported.data.fileName).toMatch(
        new RegExp(`^reviews-padaria-lua-inventada-.*\\.${format}$`),
      );
      expect(exported.data.text).toContain('SyntheticReview0001');
      expect(exported.data.text).toContain('SyntheticReview0025');
      for (const leaked of [
        'Autora Inventada Um',
        'Autor Ficticio',
        'synthetic-photo',
        'lh3.example.invalid',
        '/maps/contrib/',
      ]) {
        expect(exported.data.text).not.toContain(leaked);
      }
    }
    // The export button hands the user a file.
    const pending = panel.waitForEvent('download');
    await reviews.getByTestId('load-all-export-csv').click();
    const download = await pending;
    expect(download.suggestedFilename()).toMatch(/^reviews-padaria-lua-inventada-.*\.csv$/);
    // Let the file finish and drop it, so closing the browser does not wait on it.
    expect(await download.failure()).toBeNull();
    await download.delete();

    // Nothing of this went to our server (it only serves the parser map).
    const own = net.log.filter((r) => r.host === 'api.e2e.test');
    expect(
      own.map((r) => new URL(r.url).pathname).every((p) => !/review|post|export/.test(p)),
    ).toBe(true);
    expect(own.some((r) => r.body.includes('SyntheticReview'))).toBe(false);
  });

  test('Cancel stops the scrolling; all posts are loaded through the updates viewer', async ({
    context,
    net,
    openExtensionPage,
  }) => {
    test.setTimeout(90_000);
    await serveOwnApi(net);

    const maps = await context.newPage();
    await maps.goto(PLACE_URL);
    await expect(maps.locator('body')).toHaveAttribute('data-posts-pages', '1');
    const panel = await openExtensionPage('sidepanel.html');
    await maps.bringToFront();
    await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
    const nav = panel.getByRole('tablist', { name: 'Modules' });

    // Reviews: start, then cancel right away.
    await nav.getByRole('tab', { name: 'Reviews' }).click();
    const reviews = panel.getByTestId('load-all-reviews');
    await reviews.getByTestId('load-all-start').click();
    await reviews.getByTestId('load-all-cancel').click();
    await expect(reviews.getByTestId('load-all-state')).toHaveAttribute('data-status', 'stopped');
    await expect(reviews.getByTestId('load-all-final')).toContainText('you cancelled');
    const pagesAtCancel = Number(await maps.locator('body').getAttribute('data-reviews-pages'));
    expect(pagesAtCancel).toBeLessThan(3);
    await maps.waitForTimeout(2500);
    expect(Number(await maps.locator('body').getAttribute('data-reviews-pages'))).toBe(
      pagesAtCancel,
    );

    // Posts: the first page came with the profile; "Load all posts" opens the viewer and scrolls it.
    await nav.getByRole('tab', { name: 'Posts' }).click();
    const posts = panel.getByTestId('load-all-posts');
    await expect(panel.getByTestId('posts-loaded-count')).toContainText(
      `${POSTS_FIRST_PAGE} updates loaded`,
    );
    expect(await maps.locator('body').getAttribute('data-viewer-open')).toBeNull();
    await posts.getByTestId('load-all-start').click();
    await expect(maps.locator('body')).toHaveAttribute('data-viewer-open', '1');
    await expect(posts.getByTestId('load-all-state')).toHaveAttribute('data-status', 'complete', {
      timeout: 30_000,
    });
    await expect(panel.getByTestId('posts-loaded-count')).toContainText(
      `${POSTS_TOTAL} updates loaded`,
    );
    await expect(panel.getByTestId('posts-timeline').locator('li')).toHaveCount(POSTS_TOTAL);
    const postRequests = net.log.filter(
      (r) => r.host === 'www.google.com' && new URL(r.url).pathname === POSTS_DATA_PATH,
    );
    expect(postRequests).toHaveLength(2);
    expect(postRequests.every((r) => r.initiator === PLACE_URL && !r.fromServiceWorker)).toBe(true);
  });
});

/** Id of the only saved set, read through the extension's own route. */
async function snapshotId(panel: Page): Promise<string> {
  const reply = (await panel.evaluate((message) => chrome.runtime.sendMessage(message), {
    type: 'browser-data/snapshots',
    kind: 'reviews',
  })) as { ok: boolean; data: Array<{ id: string }> };
  expect(reply.ok).toBe(true);
  expect(reply.data).toHaveLength(1);
  return reply.data[0]!.id;
}
