// Renders the extension mark into the PNG sizes required by the manifest.
// Run with: pnpm --filter @gbp/extension icons
//
// Two sources, both in src/assets/brand:
// - icon.svg        full drawing (glow, sheen, ringed centre) -> 48 and 128 px
// - icon-small.svg  fewer details, points on whole pixels     -> 16 and 32 px
// The file names in public/icon do not change, so the manifest stays the same.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const here = dirname(fileURLToPath(import.meta.url));
const brandDir = resolve(here, '../src/assets/brand');
const outDir = resolve(here, '../public/icon');

const targets = [
  { size: 16, source: 'icon-small.svg' },
  { size: 32, source: 'icon-small.svg' },
  { size: 48, source: 'icon.svg' },
  { size: 128, source: 'icon.svg' },
];

await mkdir(outDir, { recursive: true });

for (const { size, source } of targets) {
  const svg = await readFile(resolve(brandDir, source), 'utf8');
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  const png = resvg.render().asPng();
  await writeFile(resolve(outDir, `${size}.png`), png);
  console.log(`icon/${size}.png from ${source} (${png.length} bytes)`);
}
