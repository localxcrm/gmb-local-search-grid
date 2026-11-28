// Builds the extension for the Playwright E2E suite (tests/e2e) into .output-e2e/.
// Run with: pnpm --filter @gbp/extension build:e2e
//
// What differs from the production build (`pnpm build`, which writes .output/):
// - WXT_API_BASE / WXT_WEB_ORIGIN point at fixture hosts the tests intercept
//   (http://api.e2e.test and http://app.e2e.test); nothing reaches a real server.
// - The fixture hosts are written to .output-e2e/e2e-build.json (outside the
//   unpacked extension, git-ignored) so the suite can check it runs against them.
// - The unpacked manifest is patched after the build: the optional provider hosts
//   (not the per-site patterns of the Website Audit) are also listed in host_permissions, because a headless browser cannot click
//   the permissions.request() prompt. `scripting` is already in the production
//   manifest (content scripts for tabs that were already open); the suite also
//   uses it for the content isolation test. Only .output-e2e is touched.
// It is still a production-mode build (import.meta.env.DEV is false), as in the store build.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'wxt';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outBase = join(root, '.output-e2e');
const extensionDir = join(outBase, 'chrome-mv3');

const E2E_API_BASE = 'http://api.e2e.test';
const E2E_WEB_ORIGIN = 'http://app.e2e.test';

process.env.NODE_ENV = 'production';
process.env.WXT_API_BASE = E2E_API_BASE;
process.env.WXT_WEB_ORIGIN = E2E_WEB_ORIGIN;

await rm(outBase, { recursive: true, force: true });
await build({ root, outDir: outBase });

const manifestPath = join(extensionDir, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
// The broad patterns of the Website Audit (`https://*/*`, `http://*/*`) stay optional even
// here: only the fixed provider hosts are pre-granted, so the suite never runs with access
// to every site.
const optional = manifest.optional_host_permissions ?? [];
const isBroad = (pattern) => /^https?:\/\/\*\//.test(pattern);
manifest.host_permissions = [
  ...new Set([...(manifest.host_permissions ?? []), ...optional.filter((p) => !isBroad(p))]),
];
manifest.optional_host_permissions = optional.filter(isBroad);
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

await mkdir(outBase, { recursive: true });
await writeFile(
  join(outBase, 'e2e-build.json'),
  `${JSON.stringify({ apiBase: E2E_API_BASE, webOrigin: E2E_WEB_ORIGIN }, null, 2)}\n`,
);

console.log(`build-e2e: extension at ${extensionDir}`);
