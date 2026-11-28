import { serveOwnApi } from '../src/api';
import { expect, test } from '../src/harness';
import { EXPECTED_PLACE, MAPS_SEARCH_URL, PLACE_URL } from '../src/pages';
import { readShadowHosts } from '../src/shadow';

const CHIP_HOST = 'gbp-maps-extension-chip';

test('"Language" setting: English by default (browser in English), then Portuguese and Spanish on every surface without a reload', async ({
  context,
  net,
  openExtensionPage,
}) => {
  await serveOwnApi(net);

  const maps = await context.newPage();
  await maps.goto(MAPS_SEARCH_URL);
  await expect(maps.locator('body')).toHaveAttribute('data-list-loaded', /\d+/);
  const chipLabels = async () =>
    (await readShadowHosts(maps, CHIP_HOST)).find((h) =>
      (h.cardLabel ?? '').startsWith(EXPECTED_PLACE.name),
    )?.viewLabels;
  await expect.poll(chipLabels).toContain('Reviews');

  const options = await openExtensionPage('options.html');
  await expect(options.getByRole('heading', { level: 1 })).toHaveText('Settings');
  const select = options.locator('select[name="language"]');
  await expect(select).toHaveValue('auto');
  await expect(select.locator('option')).toHaveText([
    'Automatic (browser language)',
    'English',
    'Português (Brasil)',
    'Español',
  ]);
  await expect(options.locator('html')).toHaveAttribute('lang', 'en');

  const place = await context.newPage();
  await place.goto(PLACE_URL);
  const panel = await openExtensionPage('sidepanel.html');
  await place.bringToFront();
  await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
  await expect(panel.getByRole('tablist', { name: 'Modules' })).toBeVisible();

  // Portuguese: the options page, the open side panel and the chips on Maps follow at once.
  await options.bringToFront();
  await select.selectOption('pt-BR');
  await expect(options.getByRole('heading', { level: 1 })).toHaveText('Configurações');
  await expect(options.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await expect(options.locator('select[name="language"]')).toHaveValue('pt-BR');
  const navPt = panel.getByRole('tablist', { name: 'Módulos' });
  await expect(navPt.getByRole('tab', { name: 'Avaliações' })).toBeVisible();
  // The panel was drawn again: with the profile tab in front it reads it as before.
  await place.bringToFront();
  await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(EXPECTED_PLACE.placeId);
  await expect(panel.getByRole('heading', { name: 'Dados do perfil' })).toBeVisible();
  await expect.poll(chipLabels).toContain('Avaliações');

  // Spanish.
  await options.locator('select[name="language"]').selectOption('es');
  await expect(options.getByRole('heading', { level: 1 })).toHaveText('Configuración');
  await expect(
    panel.getByRole('tablist', { name: 'Módulos' }).getByRole('tab', { name: 'Reseñas' }),
  ).toBeVisible();
  await expect.poll(chipLabels).toContain('Reseñas');

  // Back to automatic: the browser runs in English.
  await options.locator('select[name="language"]').selectOption('auto');
  await expect(options.getByRole('heading', { level: 1 })).toHaveText('Settings');
  await expect.poll(chipLabels).toContain('Reviews');
});
