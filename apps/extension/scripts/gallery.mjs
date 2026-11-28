// The design review gallery (design-gallery/): a development page that shows the
// tokens, every component of src/components/ui in every state and whole screens
// built with mock data. It is NOT an entrypoint of the extension: WXT only reads
// src/entrypoints, so nothing of it reaches .output/.
//
//   pnpm --filter @gbp/extension gallery          dev server (http://localhost:5199)
//   pnpm --filter @gbp/extension gallery build    static build in design-gallery/dist
//
// Vite is not a direct dependency of this package; the copy WXT already brings is used.
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const galleryDir = join(root, 'design-gallery');
export const galleryDist = join(galleryDir, 'dist');

/** The Vite that WXT depends on. */
export async function loadVite() {
  const fromWxt = createRequire(createRequire(import.meta.url).resolve('wxt'));
  const packagePath = fromWxt.resolve('vite/package.json');
  const entry = fromWxt(packagePath).exports['.'];
  return import(pathToFileURL(join(dirname(packagePath), entry)).href);
}

export function galleryConfig() {
  return {
    configFile: false,
    root: galleryDir,
    base: './',
    plugins: [tailwindcss()],
    resolve: { alias: { '@': join(root, 'src') } },
    build: { outDir: galleryDist, emptyOutDir: true, sourcemap: false },
    server: { port: 5199 },
    logLevel: 'info',
  };
}

/** Builds the static gallery and returns its directory. */
export async function buildGallery(overrides = {}) {
  const vite = await loadVite();
  await vite.build({ ...galleryConfig(), ...overrides });
  return galleryDist;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv[2] === 'build') {
    await buildGallery();
    console.log(`Gallery built in ${galleryDist}`);
  } else {
    const vite = await loadVite();
    const server = await vite.createServer(galleryConfig());
    await server.listen();
    server.printUrls();
  }
}
