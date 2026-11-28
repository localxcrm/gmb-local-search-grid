import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // happy-dom tests run on the Google origin so history/postMessage behave like the real page.
    environmentOptions: { happyDOM: { url: 'https://www.google.com/maps/' } },
  },
});
