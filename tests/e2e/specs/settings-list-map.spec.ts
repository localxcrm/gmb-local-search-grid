import { serveOwnApi } from '../src/api';
import { BASE_MAP_HOST, expect, test } from '../src/harness';
import { EXPECTED_PLACE, MAPS_SEARCH_URL, PLACE_URL } from '../src/pages';
import { readShadowHosts } from '../src/shadow';

const CHIP_HOST = 'gbp-maps-extension-chip';

test('"Categories on the result list" setting: all, primary only, off; applied to an open tab without a reload', async ({
  context,
  net,
  openExtensionPage,
}) => {
  void net;
  const maps = await context.newPage();
  await maps.goto(MAPS_SEARCH_URL);
  await expect(maps.locator('body')).toHaveAttribute('data-list-loaded', /\d+/);
  const padaria = async () =>
    (await readShadowHosts(maps, CHIP_HOST)).find((h) =>
      (h.cardLabel ?? '').startsWith(EXPECTED_PLACE.name),
    );
  const all = [
    `★ ${EXPECTED_PLACE.primaryCategory}`,
    ...EXPECTED_PLACE.categories.filter((c) => c !== EXPECTED_PLACE.primaryCategory),
  ];
  // Default: every category and the shortcuts.
  await expect.poll(async () => (await padaria())?.roles.map((r) => r.text)).toEqual(all);
  expect((await padaria())?.views).toHaveLength(5);

  const options = await openExtensionPage('options.html');
  const select = options.locator('select[name="listCategories"]');
  await expect(select).toHaveValue('all');

  await select.selectOption('primary');
  await expect
    .poll(async () => (await padaria())?.roles.map((r) => r.text))
    .toEqual([`★ ${EXPECTED_PLACE.primaryCategory}`]);
  expect((await padaria())?.views).toEqual([]);

  await select.selectOption('off');
  await expect.poll(async () => (await readShadowHosts(maps, CHIP_HOST)).length).toBe(0);

  await select.selectOption('all');
  await expect.poll(async () => (await padaria())?.roles.map((r) => r.text)).toEqual(all);
});

test('base map: the public provider is the default and is disclosed; unreachable, the plain grid is shown; "none" makes no request at all', async ({
  context,
  net,
  openExtensionPage,
}) => {
  await serveOwnApi(net);

  const options = await openExtensionPage('options.html');
  const select = options.locator('select[name="baseMap"]');
  await expect(select).toHaveValue('public');
  await expect(select.locator('option')).toHaveText(['Public tiles', 'None (plain grid)']);
  const disclosure = options.getByTestId('base-map-disclosure');
  await expect(disclosure).toContainText(`OpenFreeMap (${BASE_MAP_HOST})`);
  await expect(disclosure).toContainText('sees the region shown and your IP address');
  await expect(disclosure).toContainText(
    'No business name, keyword, ranking or API key is sent to it',
  );

  const maps = await context.newPage();
  await maps.goto(PLACE_URL);
  const panel = await openExtensionPage('sidepanel.html');
  await maps.bringToFront();
  await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
  const nav = panel.getByRole('tablist', { name: 'Modules' });
  const toProvider = () => net.log.filter((r) => r.host === BASE_MAP_HOST);

  // The provider host is aborted by the harness (as if it were down): the map falls back.
  await nav.getByRole('tab', { name: 'Teleport' }).click();
  const fallback = panel.getByTestId('fallback-map');
  await expect(fallback.locator('figcaption')).toHaveText(
    'Base map unavailable: showing the grid on a plain background.',
  );
  await expect(panel.getByTestId('maplibre-map')).toHaveCount(0);
  // It did try: only the style, from the side panel page, with nothing of the user in it.
  const tried = toProvider();
  expect(tried.length).toBeGreaterThan(0);
  for (const request of tried) {
    expect(new URL(request.url).pathname).toBe('/styles/positron');
    expect(request.method).toBe('GET');
    expect(request.fromServiceWorker).toBe(false);
    expect(request.body).toBe('');
    expect(request.url).not.toContain(EXPECTED_PLACE.placeId);
    expect(decodeURIComponent(request.url)).not.toContain(EXPECTED_PLACE.name);
    expect(request.headers['cookie']).toBeUndefined();
    expect(request.headers['authorization']).toBeUndefined();
  }

  // "None": the plain grid at once in the open panel, and not one more request to the provider.
  await select.selectOption('none');
  await expect(fallback.locator('figcaption')).toHaveText(
    'Base map turned off in the settings: showing the grid on a plain background.',
  );
  const before = toProvider().length;
  await panel.reload();
  await nav.getByRole('tab', { name: 'Teleport' }).click();
  await expect(fallback.locator('figcaption')).toHaveText(
    'Base map turned off in the settings: showing the grid on a plain background.',
  );
  await nav.getByRole('tab', { name: 'Geogrid' }).click();
  await nav.getByRole('tab', { name: 'Teleport' }).click();
  await expect(fallback).toBeVisible();
  expect(toProvider().length).toBe(before);
});
