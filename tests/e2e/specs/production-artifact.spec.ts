import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { PRODUCTION_OUTPUT_DIR } from '../src/paths';
import { readZip } from '../src/zip';

// No browser here: inspects the store zip made by `pnpm build` (root `pnpm test:e2e` builds it first).
test('production zip carries nothing from the e2e build (fixture hosts, granted optional hosts) and asks for exactly four permissions', () => {
  const zips = readdirSync(PRODUCTION_OUTPUT_DIR).filter((f) =>
    /^gbp-maps-extension-.*-chrome\.zip$/.test(f),
  );
  expect(zips, 'production zip in apps/extension/.output (run `pnpm build`)').toHaveLength(1);
  const files = readZip(readFileSync(join(PRODUCTION_OUTPUT_DIR, zips[0] ?? '')));
  expect(files.size).toBeGreaterThan(5);

  const needles = ['api.e2e.test', 'app.e2e.test', 'e2e-build.json'];
  const hits: string[] = [];
  for (const [name, data] of files) {
    const text = data.toString('utf8');
    for (const needle of needles) if (text.includes(needle)) hits.push(`${name}: ${needle}`);
  }
  expect(hits).toEqual([]);

  const manifest = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? '{}') as {
    permissions?: string[];
    host_permissions?: string[];
    optional_host_permissions?: string[];
    externally_connectable?: unknown;
  };
  // Exactly these four. `scripting` puts our content scripts into Maps tabs that were already
  // open when the extension was installed or updated (lib/background/reinject.ts).
  expect([...(manifest.permissions ?? [])].sort()).toEqual([
    'alarms',
    'scripting',
    'sidePanel',
    'storage',
  ]);
  expect(manifest.host_permissions).toEqual([
    'https://www.google.com/maps/*',
    'https://www.google.com/search*',
  ]);
  expect(manifest.optional_host_permissions).toEqual([
    'https://api.dataforseo.com/*',
    'https://api.openai.com/*',
    'https://api.anthropic.com/*',
    // Website Audit: optional, asked per site at run time, never granted at install.
    'https://*/*',
    'http://*/*',
  ]);
  // No web page may message the extension: the old license connect flow is gone.
  expect(manifest.externally_connectable).toBeUndefined();

  // Name and description come from _locales: English by default, plus pt_BR and es.
  const localized = manifest as { name?: string; description?: string; default_locale?: string };
  expect(localized.default_locale).toBe('en');
  expect(localized.name).toBe('__MSG_extName__');
  expect(localized.description).toBe('__MSG_extDescription__');
  for (const locale of ['en', 'pt_BR', 'es']) {
    const messages = JSON.parse(
      files.get(`_locales/${locale}/messages.json`)?.toString('utf8') ?? '{}',
    ) as Record<string, { message?: string }>;
    expect(messages.extName?.message, locale).toBe('GMB Local Search Grid');
    expect(messages.extDescription?.message?.length ?? 0, locale).toBeGreaterThan(20);
    expect(messages.extDescription?.message?.length ?? 999, locale).toBeLessThanOrEqual(132);
  }
});
