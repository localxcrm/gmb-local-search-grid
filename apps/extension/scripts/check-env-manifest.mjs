// Proves that WXT_* values from a `.env` file in apps/extension reach the bundled
// code, not only shell env, and that the manifest lets no web page message the extension.
// Run with: pnpm --filter @gbp/extension check:env-manifest
//
// Writes a temporary apps/extension/.env with WXT_WEB_ORIGIN=https://app.example.com,
// builds into a temporary folder (never .output or .output-e2e), checks the
// manifest, then removes the .env and the folder. Refuses to run if a .env
// already exists, so a real one is never overwritten or deleted.
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'wxt';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env');
const ORIGIN = 'https://app.example.com';

if (existsSync(envFile)) {
  console.error(`check-env-manifest: ${envFile} already exists; move it away and run again.`);
  process.exit(1);
}

// WXT reads .env files relative to the working directory, and a value already in
// process.env wins over the file: run from the package root with a clean value.
process.chdir(root);
delete process.env.WXT_WEB_ORIGIN;
process.env.NODE_ENV = 'production';

const outBase = await mkdtemp(join(tmpdir(), 'gbp-env-manifest-'));
const failures = [];
try {
  await writeFile(envFile, `WXT_WEB_ORIGIN=${ORIGIN}\n`);
  await build({ root, outDir: outBase });

  const extensionDir = join(outBase, 'chrome-mv3');
  const manifest = JSON.parse(await readFile(join(extensionDir, 'manifest.json'), 'utf8'));
  if (manifest.externally_connectable !== undefined) {
    failures.push(
      `externally_connectable is set: ${JSON.stringify(manifest.externally_connectable)}`,
    );
  }

  // The value must reach the code (the hosts the Website Audit refuses).
  const files = await readdir(extensionDir, { recursive: true });
  let inCode = false;
  for (const file of files.filter((f) => f.endsWith('.js'))) {
    if ((await readFile(join(extensionDir, file), 'utf8')).includes(ORIGIN)) inCode = true;
  }
  if (!inCode) failures.push(`${ORIGIN} not found in any bundled .js file`);
} finally {
  await rm(envFile, { force: true });
  await rm(outBase, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`check-env-manifest: FAILED\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`check-env-manifest: ok (.env WXT_WEB_ORIGIN reached the code)`);
