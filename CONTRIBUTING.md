# Contributing to GMB Local Search Grid

Thanks for helping. Bug fixes, parser fixes when Google changes the Maps page, translations, tests and new features are all welcome. For anything larger than a small fix, open an issue first so we can agree on the approach before you spend time on it.

## Workflow

1. Fork the repository and create a branch from `main` (`fix/review-dates`, `feat/new-audit`).
2. Install and run the extension (see [Development](README.md#development)): `pnpm install`, then `pnpm dev`.
3. Make the change, with tests.
4. Before opening the pull request, run:

   ```sh
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm format:check
   pnpm test:e2e   # when the change touches a flow covered by tests/e2e/specs
   ```

5. Open a pull request against `main` and fill in the template. CI runs the same checks, the secret scan and the e2e suite.

Keep pull requests focused: one problem per PR is much easier to review.

## Code style

- TypeScript in strict mode, ESLint and Prettier (`pnpm format` fixes formatting). No `any` to silence the compiler.
- Message contracts and shared types live in `packages/shared` as Zod schemas. Change the contract there instead of duplicating a type in the extension, and validate every boundary (page to content script, content script to service worker, extension pages to service worker).
- Every new function gets a Vitest test next to the file (`foo.ts` and `foo.test.ts`). If you change a flow that is visible in the side panel, check whether a spec in `tests/e2e/specs` covers it and update it.
- UI components come from the kit in `apps/extension/src/components/ui`; see [docs/DESIGN_EXTENSION.md](docs/DESIGN_EXTENSION.md).
- Comments explain why, not what.

## Translations (i18n)

The interface ships in English, Portuguese (Brazil) and Spanish. **Every new user-facing string must be added to all three dictionaries** in `apps/extension/src/lib/i18n/` (`en.ts` or `en-extra.ts`, `pt-BR.ts`, `es.ts`). TypeScript enforces it: `pt-BR.ts` and `es.ts` are typed as `Record<MessageKey, string>`, so a missing key fails `pnpm typecheck`, and `i18n.test.ts` checks placeholders. If you do not speak one of the languages, add your best attempt and say so in the PR. The service worker never produces UI text: it returns codes that the UI translates.

## Rules that keep users safe

These are not negotiable; a PR that breaks one will not be merged.

- **No new permissions without justification.** The manifest asks for `storage`, `sidePanel`, `scripting` and `alarms`, and only `https://www.google.com/maps/*` and `https://www.google.com/search*` as fixed hosts. Any other host goes in `optional_host_permissions` and is requested at run time. If your change needs a new permission, explain why in the issue first: it changes what users are asked to accept in the Chrome Web Store.
- **No new network calls** except to the user's own providers (DataForSEO, OpenAI, Anthropic) through the existing provider client. The extension never sends its own requests to Google: it only reads what the Maps page has already loaded. No analytics, no telemetry, no third-party scripts.
- **Keys never leave the vault except to their provider.** API keys, the DataForSEO password and the PIN are read only in the service worker, sent only to the matching provider, and never logged, never shown back in the UI, never put in error messages. Content scripts must not reach the vault (an ESLint rule enforces it).
- **Data stays on the device.** Data read from Maps, history and generated texts are stored only in the extension's storage. No author names or photos from reviews are read or exported.
- **No secrets or source maps in the build.** `pnpm build` runs `scripts/scan-secrets.mjs` and fails if it finds either.
- **Original work only.** Do not copy code, text or assets from other extensions or products.

## Reporting bugs and security issues

Use the issue templates for bugs and ideas. Never paste an API key, password or PIN in an issue. Security vulnerabilities go by e-mail, as described in [docs/SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability).

## License of contributions

By contributing to this repository, you agree that your contribution is licensed under the repository's [LICENSE](LICENSE) (MIT with the Commons Clause condition). Only submit work you have the right to license this way.

## Code of Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). By taking part you agree to uphold it.
