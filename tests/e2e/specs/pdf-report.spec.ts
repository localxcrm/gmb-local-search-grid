import { expect, test } from '../src/harness';
import { PLACE_URL } from '../src/pages';
import { readParserFixture } from '../src/paths';

/** The synthetic profile the place fixture describes (packages/maps-parser/fixtures). */
const PLACE = JSON.parse(readParserFixture('place-network.expected.json')) as {
  name: string;
  primaryCategory: string;
  categories: string[];
  placeId: string;
  cid: string;
  featureId: string;
  kgId: string;
  lat: number;
  lng: number;
  address: string;
  phone: string;
  website: string;
  rating: number;
  reviewCount: number;
};

declare global {
  interface Window {
    __printCalls?: number;
  }
}

/** `YYYY-MM-DD` in the time zone of the machine (the browser runs on the same one). */
function localIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Pages of a PDF, counted from its page objects (Chromium writes them uncompressed). */
function pdfPageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

test('PDF report: the Basic Audit opens report.html from the side panel, renders the profile, opens the print dialog once and prints to a real PDF', async ({
  context,
  net,
  extensionId,
  openExtensionPage,
}) => {
  void net;
  // The print dialog cannot be driven in a headless browser: count the calls instead.
  await context.addInitScript(() => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls = (window.__printCalls ?? 0) + 1;
    };
  });

  const maps = await context.newPage();
  await maps.goto(PLACE_URL);
  const panel = await openExtensionPage('sidepanel.html');
  await maps.bringToFront();
  await expect(panel.locator('[data-field="placeId"] dd')).toHaveText(PLACE.placeId);

  // The Basic Audit: printed straight from the side panel.
  const button = panel.getByTestId('pdf-report');
  await expect(button).toHaveText('PDF report');
  const before = new Date();
  const [report] = await Promise.all([context.waitForEvent('page'), button.click()]);
  await report.waitForLoadState('domcontentloaded');

  // Only a random key travels in the address; the report itself went through the service worker.
  expect(report.url()).toMatch(
    new RegExp(`^chrome-extension://${extensionId}/report\\.html#kind=temp&key=[a-f0-9]{32}$`),
  );
  expect(decodeURIComponent(report.url())).not.toContain(PLACE.name);
  const stored = await panel.evaluate(() => chrome.storage.session.get('report:index'));
  const index = stored['report:index'] as Array<{ key: string; expiresAt: number }>;
  expect(index).toHaveLength(1);
  expect(report.url().endsWith(index[0]!.key)).toBe(true);
  // Kept for ten minutes.
  expect(index[0]!.expiresAt - before.getTime()).toBeGreaterThan(9 * 60_000);
  expect(index[0]!.expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60_000);

  const page = report.getByTestId('report-page');
  await expect(page).toHaveAttribute('data-state', 'ready');
  await expect(report.getByTestId('report-business')).toHaveText(PLACE.name);
  await expect(report.getByTestId('report-address')).toHaveText(PLACE.address);
  await expect(report.getByTestId('report-type')).toHaveText('Basic Audit');

  const field = (id: string) => report.locator(`[data-field="${id}"] td`);
  await expect(field('name')).toHaveText(PLACE.name);
  await expect(field('primaryCategory')).toHaveText(PLACE.primaryCategory);
  await expect(field('secondaryCategories')).toHaveText(PLACE.categories.slice(1).join(', '));
  await expect(field('placeId')).toHaveText(PLACE.placeId);
  await expect(field('cid')).toHaveText(PLACE.cid);
  await expect(field('kgId')).toHaveText(PLACE.kgId);
  await expect(field('featureId')).toHaveText(PLACE.featureId);
  await expect(field('coordinates')).toHaveText(`${PLACE.lat}, ${PLACE.lng}`);
  await expect(field('address')).toHaveText(PLACE.address);
  await expect(field('phone')).toHaveText(PLACE.phone);
  await expect(field('website')).toContainText(PLACE.website);
  await expect(field('rating')).toHaveText(String(PLACE.rating));
  await expect(field('reviewCount')).toHaveText(String(PLACE.reviewCount));
  await expect(report.locator('[data-link]')).toHaveCount(4);
  await expect(report.locator('[data-link="reviews"] a')).toHaveAttribute(
    'href',
    new RegExp(PLACE.placeId),
  );
  await expect(report.getByTestId('report-audit-score')).toContainText('checks passed');
  await expect(report.getByTestId('report-non-affiliation')).toContainText(
    'Not affiliated with, endorsed or sponsored by Google LLC',
  );

  // The document title is what Chrome proposes as the file name.
  const days = [localIsoDate(before), localIsoDate(new Date())];
  expect(days.map((day) => `${PLACE.name} – Basic Audit – ${day}`)).toContain(await report.title());

  // The print dialog opened by itself, exactly once.
  await expect.poll(() => report.evaluate(() => window.__printCalls)).toBe(1);
  await expect(page).toHaveAttribute('data-printed', 'yes');
  await report.waitForTimeout(600);
  expect(await report.evaluate(() => window.__printCalls)).toBe(1);

  // On screen: the bar with Print, Close and the hint. On paper: none of it.
  const toolbar = report.getByTestId('report-toolbar');
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Print / Save as PDF' })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(report.getByTestId('report-hint')).toHaveText(
    'Choose "Save as PDF" as the destination.',
  );
  await toolbar.getByRole('button', { name: 'Print / Save as PDF' }).click();
  await expect.poll(() => report.evaluate(() => window.__printCalls)).toBe(2);
  await report.emulateMedia({ media: 'print' });
  await expect(toolbar).toBeHidden();
  await expect(report.getByTestId('report-business')).toBeVisible();

  // A real PDF, with the page size of the document's own @page rule: not blank.
  const letter = await report.pdf({ preferCSSPageSize: true });
  expect(letter.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(letter.byteLength).toBeGreaterThan(8_000);
  expect(pdfPageCount(letter)).toBeGreaterThanOrEqual(1);
  expect(pdfPageCount(letter)).toBeLessThanOrEqual(3);

  // A4 is one click away and gives another valid document.
  await report.emulateMedia({ media: 'screen' });
  await report.locator('[data-paper="a4"]').click();
  const a4 = await report.pdf({ preferCSSPageSize: true });
  expect(a4.byteLength).toBeGreaterThan(8_000);
  expect(pdfPageCount(a4)).toBeGreaterThanOrEqual(1);
  // Letter is 612 pt wide, A4 595 pt: the page boxes of the two files differ.
  const mediaBox = (pdf: Buffer) => /\/MediaBox\s*\[([^\]]+)\]/.exec(pdf.toString('latin1'))?.[1];
  expect(mediaBox(letter)).toMatch(/\b612\b/);
  expect(mediaBox(a4)).toMatch(/\b59[45](\.\d+)?\b/);

  // The report page asked nothing of the network (the harness fails on any unknown host).
  const fromReport = net.log.filter((r) => r.initiator?.includes('/report.html'));
  expect(fromReport).toEqual([]);
});

test('PDF report: a link that is not a report, or an expired one, prints nothing and says why', async ({
  context,
  net,
  openExtensionPage,
}) => {
  void net;
  await context.addInitScript(() => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls = (window.__printCalls ?? 0) + 1;
    };
  });
  for (const [hash, message] of [
    ['', 'This link does not point to a report'],
    [`#kind=temp&key=${'0'.repeat(32)}`, 'This report is no longer available'],
    // Stored reports go through the routes of the side panel: an unknown id is not found.
    ['#kind=scan&id=whatever', 'This report is no longer available'],
  ] as const) {
    const report = await openExtensionPage(`report.html${hash}`);
    await expect(report.getByTestId('report-page')).toHaveAttribute('data-state', 'error');
    await expect(report.getByTestId('report-error')).toContainText(message);
    await expect(report.getByTestId('report-document')).toHaveCount(0);
    await report.waitForTimeout(500);
    expect(await report.evaluate(() => window.__printCalls)).toBe(0);
    await report.close();
  }
});
