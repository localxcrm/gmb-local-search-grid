// Screenshots of the design gallery, for visual review.
//
//   pnpm --filter @gbp/extension gallery:shots            every capture
//   pnpm --filter @gbp/extension gallery:shots audit      only the captures whose name has "audit"
//
// Builds the gallery (design-gallery/dist), serves it on a local port and drives the
// Chromium that the e2e suite already installed. Playwright is not a dependency of this
// package: it is resolved from tests/e2e. The images land in apps/extension/.design-shots/
// (ignored by git).
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGallery } from './gallery.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.design-shots');
const filter = process.argv[2];
/** Tallest viewport, in CSS px, that Chromium still composites whole at 2× (16 384 device px). */
const MAX_SECTION_HEIGHT = 8000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

/** A static file server for one directory, on a free local port. */
async function serve(directory) {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const relative = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
    const file = join(directory, relative === '' ? 'index.html' : relative);
    if (file !== directory && !file.startsWith(directory + sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      response.writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/**
 * name: file name without extension. query: the gallery route. width/height: the viewport.
 * theme: the colour scheme the page is forced to. media: extra emulation for the page.
 * scroll: capture one screenful at that scroll position. fullPage: false keeps the
 * viewport (dialogs). Otherwise the whole page is captured. scale: device pixel ratio
 * (default 2). sections: a selector; one image per match instead of the page.
 */
function shots() {
  const list = [];
  for (const theme of ['light', 'dark']) {
    for (const screen of ['audit', 'geogrid', 'reviews']) {
      for (const width of [360, 520]) {
        list.push({ name: `${screen}-${width}-${theme}`, query: `screen=${screen}`, width, theme });
      }
    }
    // As the panel really looks: one screenful, content scrolled under the glass header.
    list.push({
      name: `geogrid-360-${theme}-scrolled`,
      query: 'screen=geogrid',
      width: 360,
      height: 720,
      theme,
      scroll: 668,
    });
    list.push({ name: `options-900-${theme}`, query: 'screen=options', width: 900, theme });
    list.push({
      name: `options-confirm-900-${theme}`,
      query: 'screen=options-confirm',
      width: 900,
      theme,
      fullPage: false,
    });
    // The overview is some 12 000 px tall: whole at 1× (a 2× capture passes the largest
    // texture Chromium composites and comes out with holes), and section by section at 2×.
    list.push({
      name: `overview-1280-${theme}`,
      query: '',
      width: 1280,
      theme,
      settle: 1500,
      scale: 1,
    });
    list.push({
      name: `overview-${theme}`,
      query: '',
      width: 1280,
      theme,
      settle: 1500,
      sections: '.ui-page__main > .ui-section',
    });
  }
  list.push(
    { name: 'report-860-screen', query: 'screen=report', width: 860, theme: 'light' },
    {
      name: 'report-860-print',
      query: 'screen=report',
      width: 860,
      theme: 'light',
      media: { media: 'print' },
    },
    { name: 'content-1100', query: 'screen=content', width: 1100, theme: 'light' },
    // The fallbacks: no transparency, more contrast, no blur support is covered by the same rules.
    {
      name: 'audit-360-light-contrast-more',
      query: 'screen=audit',
      width: 360,
      theme: 'light',
      media: { contrast: 'more' },
    },
    {
      name: 'geogrid-360-dark-contrast-more',
      query: 'screen=geogrid',
      width: 360,
      theme: 'dark',
      media: { contrast: 'more' },
    },
  );
  return filter ? list.filter((shot) => shot.name.includes(filter)) : list;
}

const requireFromE2e = createRequire(join(root, '..', '..', 'tests', 'e2e', 'package.json'));
const { chromium } = requireFromE2e('@playwright/test');

await buildGallery({ logLevel: 'warn' });
await mkdir(outDir, { recursive: true });
const { server, origin } = await serve(join(root, 'design-gallery', 'dist'));
// The full Chromium build, not the default headless shell: the shell's renderer skips
// `backdrop-filter: blur()` on the sticky header, so its captures show glass without blur.
const browser = await chromium.launch({ channel: 'chromium' });
const problems = [];

try {
  for (const shot of shots()) {
    const context = await browser.newContext({
      viewport: { width: shot.width, height: shot.height ?? 800 },
      deviceScaleFactor: shot.scale ?? 2,
      colorScheme: shot.theme,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`${shot.name}: ${message.text()}`);
    });
    page.on('pageerror', (error) => problems.push(`${shot.name}: ${error.message}`));
    if (shot.media) await page.emulateMedia({ colorScheme: shot.theme, ...shot.media });
    const query = [shot.query, `theme=${shot.theme}`].filter(Boolean).join('&');
    await page.goto(`${origin}/index.html?${query}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    if (shot.settle) await page.waitForTimeout(shot.settle);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (overflow > 0) problems.push(`${shot.name}: the page overflows sideways by ${overflow}px`);
    if (shot.sections) {
      // The sticky header would sit on top of every section.
      await page.addStyleTag({ content: '.ui-page__bar { position: static !important; }' });
      const sections = page.locator(shot.sections);
      const count = await sections.count();
      for (let index = 0; index < count; index += 1) {
        const section = sections.nth(index);
        const heading = await section.locator('h1, h2, h3').first().textContent();
        const slug = (heading ?? 'section')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const path = join(outDir, `${shot.name}-${index + 1}-${slug}.png`);
        // The backdrop is `position: fixed`: it only covers the viewport, so the viewport
        // is made as tall as the section (up to what one 2× texture can hold).
        const box = await section.boundingBox();
        const height = Math.min(Math.ceil(box?.height ?? 800) + 48, MAX_SECTION_HEIGHT);
        await page.setViewportSize({ width: shot.width, height });
        await section.scrollIntoViewIfNeeded();
        await page.waitForTimeout(100);
        await section.screenshot({ path });
        console.log(path);
      }
      await context.close();
      continue;
    }
    if (shot.scroll) {
      await page.evaluate((top) => window.scrollTo(0, top), shot.scroll);
    } else if (shot.fullPage ?? true) {
      // Grow the viewport to the document instead of stitching a full-page capture:
      // the backdrop is `position: fixed` and would only cover the first screenful.
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: shot.width, height });
    }
    await page.waitForTimeout(100);
    const path = join(outDir, `${shot.name}.png`);
    await page.screenshot({ path });
    console.log(path);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exitCode = 1;
}
