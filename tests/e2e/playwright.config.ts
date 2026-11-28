import { defineConfig } from '@playwright/test';

/**
 * E2E suite: Chromium with the unpacked extension built by
 * `pnpm --filter @gbp/extension build:e2e` (apps/extension/.output-e2e/chrome-mv3).
 * Every test launches its own persistent context (see src/harness.ts), so the
 * browser/channel options live there and not in `use`.
 */
export default defineConfig({
  testDir: './specs',
  // One persistent browser profile per test; extensions share the profile, so keep it serial.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : [['list']],
  use: {
    trace: 'retain-on-failure',
  },
  outputDir: 'test-results',
});
