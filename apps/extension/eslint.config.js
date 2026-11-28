// Extension ESLint config: the shared monorepo config plus BYOK isolation rules.
import root from '../../eslint.config.js';

/**
 * The key vault and the provider HTTP clients are service-worker only
 * (see docs/SECURITY.md). Extension pages and content scripts talk to them
 * through messages; importing them anywhere else is a lint error.
 */
const SW_ONLY_MESSAGE =
  'The BYOK vault and provider clients are service-worker only. Send a vault/* message to the service worker instead.';

export default [
  ...root,
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/lib/background/**',
      'src/entrypoints/background.ts',
      'src/lib/vault/**',
      'src/lib/providers/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            // Matches '@/lib/vault', '../vault', '../../lib/vault/crypto', ...
            // (UI-safe contracts live in lib/messaging/vault-messages and lib/byok/provider-meta).
            { regex: '(^|/)vault(/|$)', message: SW_ONLY_MESSAGE },
            { regex: '(^|/)providers(/|$)', message: SW_ONLY_MESSAGE },
          ],
        },
      ],
    },
  },
];
