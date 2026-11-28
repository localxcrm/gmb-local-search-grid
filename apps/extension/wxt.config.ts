import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

/**
 * Files copied as-is (the MapLibre worker, imported with `?url`) keep the
 * `sourceMappingURL` comment of their package. Strip it so no source map is
 * referenced by the build (no source maps in a release, see docs/SECURITY.md).
 */
type OutputFile =
  | { type: 'asset'; fileName: string; source: string | Uint8Array }
  | { type: 'chunk'; fileName: string };

function stripAssetSourceMapComments() {
  return {
    name: 'gbp:strip-asset-sourcemap-comments',
    apply: 'build' as const,
    generateBundle(_options: unknown, bundle: Record<string, OutputFile>) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !/\.(m?js|css)$/.test(file.fileName)) continue;
        const text =
          typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source);
        const stripped = text.replace(/\n?\/[/*][#@] sourceMappingURL=[^\n]*$/gm, '');
        if (stripped !== text) file.source = stripped;
      }
    },
  };
}

/**
 * A build without `WXT_API_BASE` / `WXT_WEB_ORIGIN` points at localhost: fine for development,
 * wrong for a release (map tiles and the parser config come from the API, and the Website
 * Audit refuses the project's own website). A store build (`WXT_RELEASE=1`) refuses to go on; other
 * production builds warn (the e2e build points at fixture hosts on purpose).
 */
function checkReleaseOrigins(mode: string): void {
  if (mode !== 'production') return;
  const problems = ['WXT_WEB_ORIGIN', 'WXT_API_BASE'].filter((name) => {
    const raw = process.env[name];
    try {
      return !raw || new URL(raw).protocol !== 'https:';
    } catch {
      return true;
    }
  });
  if (problems.length === 0) return;
  const message = `${problems.join(' and ')} must be set to an https URL for a release build`;
  if (process.env.WXT_RELEASE === '1') throw new Error(message);
  console.warn(`\n[gbp] ${message}; this build uses localhost.\n`);
}

// Manifest is fully declared here. Keep permissions minimal: no permission without
// code that uses it (the Chrome Web Store rejects unused ones). `scripting` is used
// by lib/background/reinject.ts to put our content scripts into Maps tabs that were
// already open when the extension was installed, updated or re-enabled.
//
// `manifest` is a function on purpose: WXT loads `.env`, `.env.[mode]` (and the
// `.local` variants) after evaluating this file but before calling this function,
// so WXT_* values from those files are seen by checkReleaseOrigins.
// Variables already set in the shell win over the files.
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  manifest: ({ mode }) => {
    checkReleaseOrigins(mode);
    return manifestFor();
  },
  zip: {
    artifactTemplate: 'gbp-maps-extension-{{version}}-{{browser}}.zip',
  },
  vite: () => ({
    plugins: [tailwindcss(), stripAssetSourceMapComments()],
    build: {
      // Never ship source maps in the extension (docs/SECURITY.md).
      sourcemap: false,
    },
  }),
});

function manifestFor() {
  return {
    // Name and description come from public/_locales/<locale>/messages.json: Chrome shows
    // the description in the browser language (en, pt_BR, es). The name is the same in all.
    name: '__MSG_extName__',
    default_locale: 'en',
    // sidePanel needs Chrome 114; MAIN-world content scripts need 111.
    minimum_chrome_version: '114',
    description: '__MSG_extDescription__',
    permissions: ['storage', 'sidePanel', 'alarms', 'scripting'],
    host_permissions: ['https://www.google.com/maps/*', 'https://www.google.com/search*'],
    optional_host_permissions: [
      'https://api.dataforseo.com/*',
      'https://api.openai.com/*',
      'https://api.anthropic.com/*',
      // Website Audit only. Never granted at install: the side panel asks Chrome for
      // one site at a time (the website of the open profile), from a user click, and
      // the service worker gives the access back when the audit ends.
      'https://*/*',
      'http://*/*',
    ],
    web_accessible_resources: [],
    action: {
      default_title: 'GMB Local Search Grid',
    },
  };
}
