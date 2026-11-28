import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/** Proves the lint rule keeping the vault and provider clients inside the service worker. */

const extensionRoot = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: extensionRoot });

async function restrictedImports(filePath: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-imports').length;
}

const VAULT_IMPORTS = [
  "import { createVault } from '@/lib/vault';",
  "import type { Vault } from '@/lib/vault/vault';",
  "import { encryptText } from '../../lib/vault/crypto';",
  "import { createOpenAiClient } from '@/lib/providers/openai';",
];

describe('lint: BYOK isolation', () => {
  it.each([
    'src/entrypoints/options/Evil.tsx',
    'src/entrypoints/sidepanel/Evil.tsx',
    'src/entrypoints/maps.content/evil.ts',
    'src/lib/content/evil.ts',
  ])('forbids the vault and provider clients in %s', async (file) => {
    for (const code of VAULT_IMPORTS) {
      expect(await restrictedImports(file, `${code}\nexport {};\n`), code).toBe(1);
    }
    expect(await restrictedImports(file.replace(/[^/]+$/, 'x.ts'), "import '../vault';")).toBe(1);
  });

  it('allows them in the service worker', async () => {
    for (const file of ['src/entrypoints/background.ts', 'src/lib/background/new-module.ts']) {
      for (const code of VAULT_IMPORTS) {
        expect(await restrictedImports(file, `${code}\nexport {};\n`)).toBe(0);
      }
    }
  });

  it('allows the UI-safe contracts everywhere', async () => {
    const code = [
      "import { VaultStatusSchema } from '@/lib/messaging/vault-messages';",
      "import { PROVIDER_IDS } from '@/lib/byok/provider-meta';",
      'export { VaultStatusSchema, PROVIDER_IDS };',
    ].join('\n');
    expect(await restrictedImports('src/entrypoints/options/Ok.tsx', code)).toBe(0);
  });
});
