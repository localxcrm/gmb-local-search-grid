import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const EXTENSION_ROOT = join(REPO_ROOT, 'apps/extension');
/** Unpacked e2e build (`pnpm --filter @gbp/extension build:e2e`). */
export const E2E_EXTENSION_DIR = join(EXTENSION_ROOT, '.output-e2e/chrome-mv3');
/** Fixture hosts the e2e build was made for, written next to (not inside) the extension. */
export const E2E_BUILD_INFO_FILE = join(EXTENSION_ROOT, '.output-e2e/e2e-build.json');
/** Production build output (`pnpm build`). */
export const PRODUCTION_OUTPUT_DIR = join(EXTENSION_ROOT, '.output');
export const PARSER_FIXTURES_DIR = join(REPO_ROOT, 'packages/maps-parser/fixtures');

/** Fixture hosts of the current e2e build (rewritten on every build). */
export function readE2eBuildInfo(): { apiBase: string; webOrigin: string } {
  return JSON.parse(readFileSync(E2E_BUILD_INFO_FILE, 'utf8')) as {
    apiBase: string;
    webOrigin: string;
  };
}

export function readParserFixture(name: string): string {
  return readFileSync(join(PARSER_FIXTURES_DIR, name), 'utf8');
}
