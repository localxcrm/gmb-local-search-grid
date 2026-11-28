## What and why

<!-- What this PR changes and the problem it solves. Link the issue: "Closes #123". -->

## How it was tested

<!-- Which flows you exercised in Chrome (load unpacked), and on which Maps pages. -->

## Checklist

- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm format:check` pass
- [ ] `pnpm test:e2e` passes (or the change does not touch a flow covered by `tests/e2e/specs`)
- [ ] New logic has Vitest tests next to the file
- [ ] Every new UI string is in `en`, `pt-BR` and `es`
- [ ] No new permission or host in the manifest (or the reason is explained above)
- [ ] No new network request except to the user's own providers; no key, password or PIN is logged
- [ ] Docs updated if behavior changed (`README.md`, `docs/`)

By opening this pull request I agree that my contribution is licensed under the repository's [LICENSE](../LICENSE).
