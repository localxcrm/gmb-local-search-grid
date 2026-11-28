# Extension design system

This document describes the visual system of the extension pages (side panel, options and report), the blocks injected into Google Maps and Google Search, and the tooling around them: tokens, the Tailwind theme, the React component kit, print styles, icon and logo, the review gallery and the screenshot script.

All paths below are relative to `apps/extension/` unless stated otherwise.

## 1. Principles

1. **Glass on a budget.** A page has at most two layers with `backdrop-filter`: the fixed top bar and the backdrop of an open dialog. Everything that repeats (cards, rows, chips) is "frosted": a translucent fill without blur, over a fixed aurora.
2. **Contrast proven, not estimated.** The opacity of the glass tint layer was chosen to keep text at AA over any background, from black to white. `src/styles/contrast.test.ts` reads `tokens.css` and fails if any pair drops below 4.5:1 (text) or 3:1 (non-text).
3. **Never colour alone.** A state has an icon or text; a rank band has a shape; a pressed button has a double line; a highlighted row has `aria-current`.
4. **360 px panel first.** Type from 11 to 22 px, controls of 28/34/40 px, a 4 px grid. Wide pages use the `comfortable` density with the same components.
5. **MV3, no exceptions.** Nothing inline or remote: no external fonts (system stack), no background images (the aurora is three gradients), icons as SVG inside the bundle.
6. **Original.** Brand, icons and drawings are our own. No "G", no Google Maps pin, no Google palette.

## 2. Files

| Path                                    | What it is                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `src/styles/tokens.css`                 | Tokens, theme switching, system preferences and the Tailwind `@theme`                         |
| `src/styles/base.css`                   | `ui-app` and `ui-page` roots, aurora, `.ui-glass`, focus and small utilities                  |
| `src/styles/ui-shell.css`               | Panel and page shell, tabs, card, section                                                     |
| `src/styles/ui-controls.css`            | Buttons, fields, checkbox, radio, switch, segmented control, dialog                           |
| `src/styles/ui-data.css`                | Notice, badge, pill, stat, table, list, checklist, progress, cost, rank pin, disclosure       |
| `src/styles/index.css`                  | Imports the five files above, in that order                                                   |
| `src/styles/print.css`                  | Report and print styles (imported by the report page, `src/entrypoints/report/main.tsx`)      |
| `src/styles/content-next.css`           | Blocks injected into Maps and Search (imported by the content scripts with `?raw`)            |
| `src/styles/contrast.ts` and `.test.ts` | Contrast calculation and proof                                                                |
| `src/assets/tailwind.css`               | Single entry: `tailwindcss` + `../styles/index.css` + `@source not '../../design-gallery'`    |
| `src/components/ui/*.tsx`               | The kit, one file per component with its test next to it; `index.ts` re-exports everything    |
| `src/assets/brand/icon.svg`             | Full mark (source for 48 and 128 px)                                                          |
| `src/assets/brand/icon-small.svg`       | Simplified mark (source for 16 and 32 px)                                                     |
| `public/icon/{16,32,48,128}.png`        | Manifest icons                                                                                |
| `scripts/generate-icons.mjs`            | `pnpm --filter @gbp/extension icons`                                                          |
| `design-gallery/**`                     | Review gallery; outside `src/entrypoints`, not part of the production build                   |
| `scripts/gallery.mjs`                   | `pnpm --filter @gbp/extension gallery` (dev at `http://localhost:5199`) and `gallery build`   |
| `scripts/gallery-shots.mjs`             | `pnpm --filter @gbp/extension gallery:shots [filter]`, saves to `.design-shots/` (not in git) |
| `src/test/kit.ts`                       | Kit test helpers: `render`, `press`, `choose`, `referencedText`                               |

## 3. Light and dark theme

- Each themed colour is written once, as `light-dark(<light>, <dark>)`, in `:root, [data-theme]`.
- `:root` has `color-scheme: light`, so a page **without** `data-theme` stays light only.
- The extension pages (`src/entrypoints/sidepanel/index.html`, `options/index.html`, `report/index.html`) set `<html data-theme="auto">`, which follows the system. `data-theme="light"` and `data-theme="dark"` force one side, on the page or on any subtree (the gallery shows both side by side this way).
- `:root[data-theme]` paints `--color-canvas` before React mounts, so dark mode does not flash white.
- System preferences, handled in `tokens.css`:
  - `prefers-reduced-transparency: reduce`: glass and card switch to their opaque twins (`--glass-tint-solid`, `--color-surface-solid`), without sheen.
  - `prefers-contrast: more`: the same, plus real borders, secondary text as strong as primary text, and the aurora turned off.
  - `prefers-reduced-motion: reduce`: the three durations become 0.01 ms.
  - No `backdrop-filter` support: `@supports` keeps the tint opaque.

Because dark mode is on, screens must not use fixed palette colours (`gray-*`, `green-*`, `red-*`) or hard-coded hex values; use the token utilities from section 5.

## 4. Glass rules

1. `.ui-glass` (20 px blur, 180% saturation) is only for a layer that floats over scrolling content: the bar of `AppShell` and of `PageShell`. Do not apply it to a card, row, chip or anything inside a list.
2. The second and last layer is `dialog::backdrop` (6 px blur). It does not scroll.
3. A card is `.ui-card`: `--color-surface` (white at 66% in light, graphite at 58% in dark), a light border, a 1 px specular highlight and `--shadow-raised`. No `backdrop-filter`.
4. The aurora (`.ui-app::before`, `.ui-page::before`) is a `position: fixed` layer with three radial gradients. It is painted once and does not scroll.
5. On blurred glass, text uses `ink` or `ink-2`. Action colour on glass is only for marks that are not text (the selected tab icon). That is why the header ghost button uses `tone="neutral"`.
6. Tertiary text (`ink-3`) may sit directly on the page background (4.64:1 in the worst case), but prefer it inside a card.
7. A button gradient darkens downwards, never lightens: the label keeps AA across the whole button.

## 5. Tokens

Values from `src/styles/tokens.css`. Where there are two values, the order is light / dark.

### Brand and neutrals (same in both themes)

| Scale                | 50        | 100       | 200       | 300       | 400       | 500       | 600       | 700       | 800       | 900       | 950       |
| -------------------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| `--color-brand-*`    | `#f0fdf4` | `#dcfce7` | `#bbf7d0` | `#86efac` | `#4ade80` | `#22c55e` | `#16a34a` | `#15803d` | `#166534` | `#14532d` | `#052e16` |
| `--color-graphite-*` | `#f5f7f6` | `#eaeeec` | `#d7dedb` | `#b9c3bf` | `#8f9c97` | `#6a7772` | `#4f5b57` | `#3a4541` | `#252e2b` | `#161d1b` | `#0a0e0d` |

`--color-graphite-0` is `#ffffff`. The brand green is 600 (`#16a34a`). White on 600 gives 3.30:1, so the fill that carries text in the light theme is 700.

### Page and text

| Token                  | Light                     | Dark                     | Use                        |
| ---------------------- | ------------------------- | ------------------------ | -------------------------- |
| `--color-canvas`       | `#eef2f0`                 | `#0a0e0d`                | Page background            |
| `--aurora-1`           | `rgb(134 239 172 / 0.5)`  | `rgb(22 163 74 / 0.2)`   | Green glow, top left       |
| `--aurora-2`           | `rgb(125 211 252 / 0.38)` | `rgb(13 148 136 / 0.16)` | Blue glow, right           |
| `--aurora-3`           | `rgb(253 230 138 / 0.34)` | `rgb(101 163 13 / 0.08)` | Warm glow, bottom          |
| `--color-ink`          | `#101614`                 | `#f1f5f3`                | Primary text               |
| `--color-ink-2`        | `#3a4541`                 | `#bcc6c2`                | Secondary text             |
| `--color-ink-3`        | `#56625d`                 | `#a1ada8`                | Hint, caption, placeholder |
| `--color-ink-disabled` | `#8f9c97`                 | `#5d6964`                | Disabled (exempt from AA)  |

### Action and focus

| Token                       | Light                   | Dark                     | Use                                         |
| --------------------------- | ----------------------- | ------------------------ | ------------------------------------------- |
| `--color-action`            | `#16a34a`               | `#22c55e`                | Non-text accent (tab icon, logo)            |
| `--color-action-fill`       | `#15803d`               | `#22c55e`                | Primary button, checked state, progress bar |
| `--color-action-fill-hover` | `#166534`               | `#4ade80`                | Fill hover                                  |
| `--color-on-action`         | `#ffffff`               | `#04210f`                | Text on the fill                            |
| `--color-action-text`       | `#166534`               | `#4ade80`                | Link, ghost button                          |
| `--color-action-soft`       | `rgb(22 163 74 / 0.12)` | `rgb(74 222 128 / 0.14)` | Soft background (ghost hover, pressed)      |
| `--color-action-glow`       | `rgb(22 163 74 / 0.45)` | `rgb(34 197 94 / 0.4)`   | Coloured shadow of the primary button       |
| `--color-focus`             | `#15803d`               | `#4ade80`                | Focus outline (2 px, offset 2 px)           |
| `--color-focus-ring`        | `rgb(22 163 74 / 0.28)` | `rgb(74 222 128 / 0.32)` | Field focus halo, text selection            |

### Surfaces and lines

| Token                    | Light                     | Dark                      | Use                                    |
| ------------------------ | ------------------------- | ------------------------- | -------------------------------------- |
| `--color-surface`        | `rgb(255 255 255 / 0.66)` | `rgb(13 18 16 / 0.58)`    | Frosted card                           |
| `--color-surface-solid`  | `#ffffff`                 | `#151b19`                 | Opaque twin; dialog                    |
| `--color-surface-border` | `rgb(255 255 255 / 0.8)`  | `rgb(255 255 255 / 0.1)`  | Card border                            |
| `--color-well`           | `rgb(16 24 20 / 0.055)`   | `rgb(255 255 255 / 0.07)` | Recessed area (`inset` card)           |
| `--color-track`          | `rgb(16 24 20 / 0.055)`   | `rgb(0 0 0 / 0.3)`        | Tab track, segmented control, progress |
| `--color-thumb`          | `rgb(255 255 255 / 0.94)` | `rgb(255 255 255 / 0.14)` | Selected option on the track           |
| `--color-control`        | `rgb(255 255 255 / 0.72)` | `rgb(255 255 255 / 0.08)` | Secondary button                       |
| `--color-control-hover`  | `rgb(255 255 255 / 0.95)` | `rgb(255 255 255 / 0.13)` | Secondary hover                        |
| `--color-field`          | `rgb(255 255 255 / 0.82)` | `rgb(0 0 0 / 0.26)`       | Field background                       |
| `--color-field-border`   | `#7f8b86`                 | `#7b8782`                 | Field border (3:1)                     |
| `--color-line`           | `rgb(16 24 20 / 0.1)`     | `rgb(255 255 255 / 0.1)`  | Divider                                |
| `--color-line-strong`    | `rgb(16 24 20 / 0.2)`     | `rgb(255 255 255 / 0.2)`  | Secondary button border                |
| `--color-zebra`          | `rgb(16 24 20 / 0.028)`   | `rgb(255 255 255 / 0.03)` | Alternating table row                  |
| `--color-hover`          | `rgb(16 24 20 / 0.05)`    | `rgb(255 255 255 / 0.07)` | Neutral hover                          |
| `--color-scrim`          | `rgb(10 14 13 / 0.32)`    | `rgb(0 0 0 / 0.55)`       | Dialog backdrop                        |

### States

Each state has three tokens: the text (`--color-<state>`), the soft background (`-bg`) and the border (`-border`).

| State   | Text (light / dark)   | Background (light / dark)                           | Border (light / dark)                              |
| ------- | --------------------- | --------------------------------------------------- | -------------------------------------------------- |
| `ok`    | `#166534` / `#86efac` | `rgb(22 163 74 / 0.12)` / `rgb(74 222 128 / 0.13)`  | `rgb(22 163 74 / 0.4)` / `rgb(74 222 128 / 0.35)`  |
| `warn`  | `#8a4b0b` / `#fcd34d` | `rgb(245 158 11 / 0.15)` / `rgb(251 191 36 / 0.13)` | `rgb(217 119 6 / 0.45)` / `rgb(251 191 36 / 0.35)` |
| `error` | `#b91c1c` / `#fca5a5` | `rgb(220 38 38 / 0.1)` / `rgb(248 113 113 / 0.14)`  | `rgb(220 38 38 / 0.4)` / `rgb(248 113 113 / 0.38)` |
| `info`  | `#0e6680` / `#7dd3e8` | `rgb(8 145 178 / 0.1)` / `rgb(103 232 249 / 0.12)`  | `rgb(8 145 178 / 0.4)` / `rgb(103 232 249 / 0.32)` |

Others: `--color-danger-fill` `#b91c1c` / `#f87171`, `--color-danger-fill-hover` `#991b1b` / `#fca5a5`, `--color-on-danger` `#ffffff` / `#450a0a`, `--color-star` `#b45309` / `#fbbf24`, `--color-pin-ring` `#ffffff` / `#0a0e0d`.

### Rank bands (heat map)

The same in both themes: they are data, not chrome. Each band has its own text colour and a shape, so it does not depend on colour.

| Band              | Fill                           | Text on it | Shape          | Contrast |
| ----------------- | ------------------------------ | ---------- | -------------- | -------- |
| Top 3             | `--color-heat-top3` `#15803d`  | `#ffffff`  | Circle         | 5.02     |
| 4 to 10           | `--color-heat-top10` `#facc15` | `#3a2a00`  | Rounded square | 9.07     |
| 11 to 20          | `--color-heat-top20` `#f97316` | `#3b1202`  | Hexagon        | 5.88     |
| 21+ or not found  | `--color-heat-out` `#dc2626`   | `#ffffff`  | Diamond        | 4.83     |
| Failed or pending | `--color-heat-none` `#b9c3bf`  | `#161d1b`  | Dashed circle  | 9.48     |

The top 3 band and the primary button use the 700 green (`#15803d`) in the light theme, not the brand green (`#16a34a`), so white text reaches 5.02:1.

Fallback SVG map: `--color-map-land` `#e9efec` / `#131a18`, `--color-map-block` `#dde6e1` / `#19221f`, `--color-map-park` `#cfe8d6` / `#17301f`, `--color-map-water` `#cfe3ee` / `#14262e`, `--color-map-road` `#ffffff` / `#27322e`, `--color-map-label` `#56625d` / `#96a39e`.

### Glass, shadows, radii, spacing, type and motion

| Token                               | Value                                                                                                |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `--glass-blur`                      | `20px`                                                                                               |
| `--glass-saturate`                  | `180%`                                                                                               |
| `--glass-backdrop-blur`             | `6px` (dialog backdrop)                                                                              |
| `--glass-tint`                      | `rgb(255 255 255 / 0.76)` / `rgb(17 23 21 / 0.8)`                                                    |
| `--glass-tint-solid`                | `#f7f9f8` / `#121816`                                                                                |
| `--glass-border`                    | `rgb(255 255 255 / 0.7)` / `rgb(255 255 255 / 0.12)`                                                 |
| `--glass-edge`                      | `rgb(16 24 20 / 0.08)` / `rgb(0 0 0 / 0.55)`                                                         |
| `--glass-specular`                  | `inset 0 1px 0 0` white at 90% / 13%                                                                 |
| `--glass-sheen`                     | `rgb(255 255 255 / 0.4)` / `rgb(255 255 255 / 0.05)`                                                 |
| `--shadow-raised`                   | Card: 1 px contact + ambient `0 6px 16px -6px`                                                       |
| `--shadow-floating`                 | Glass bar: `0 2px 4px` + `0 14px 32px -10px`                                                         |
| `--shadow-overlay`                  | Dialog: `0 4px 10px` + `0 28px 64px -16px`                                                           |
| `--radius-*`                        | `tiny` 6, `inner` 8, `control` 12, `card` 16, `panel` 20, `sheet` 24, `pill` 999 (px)                |
| `--space-1` to `--space-8`          | 4, 8, 12, 16, 20, 24, 32 px (`--space-7` does not exist)                                             |
| `--space-gutter`, `-stack`, `-card` | 12 px in the panel; 24, 16 and 16 px with `data-density="comfortable"`                               |
| `--size-control-*`                  | `sm` 28, `md` 34, `lg` 40 px                                                                         |
| `--text-*`                          | `caption` 11/1.35, `label` 12/1.4, `body` 13/1.5, `title` 15/1.3, `heading` 18/1.25, `metric` 22/1.1 |
| `--font-weight-*`                   | `regular` 400, `medium` 500, `strong` 600, `heavy` 700                                               |
| `--font-ui`, `--font-code`          | System stacks (`ui-sans-serif, system-ui…`, `ui-monospace…`)                                         |
| `--duration-*`                      | `fast` 120 ms, `base` 180 ms, `slow` 320 ms                                                          |
| `--ease-standard`, `--ease-spring`  | `cubic-bezier(0.2, 0.7, 0.2, 1)`, `cubic-bezier(0.3, 1.4, 0.5, 1)`                                   |

### Tailwind utilities

`tokens.css` ends with `@theme inline reference { … }`, which gives the tokens utility names without declaring them again:

- Colour (`bg-`, `text-`, `border-`, `fill-`, `stroke-`…): `canvas`, `ink`, `ink-2`, `ink-3`, `ink-disabled`, `action`, `action-fill`, `action-text`, `action-soft`, `on-action`, `focus`, `surface`, `surface-solid`, `surface-border`, `well`, `track`, `control`, `field`, `field-border`, `line`, `line-strong`, `hover`, `ok`, `warn`, `error`, `info` (each with `-bg` and `-border`), `star`, `heat-top3`, `heat-top10`, `heat-top20`, `heat-out`, `heat-none`, `brand-50` to `brand-950`, `graphite-0` to `graphite-950`.
- Radius: `rounded-tiny`, `rounded-inner`, `rounded-control`, `rounded-card`, `rounded-panel`, `rounded-sheet`, `rounded-pill`.
- Shadow: `shadow-raised`, `shadow-floating`, `shadow-overlay`.
- Text: `text-caption`, `text-label`, `text-body`, `text-title`, `text-heading`, `text-metric` (including line height).

None of these names exist in the default Tailwind theme. Default utilities (`text-gray-900`, `rounded`, `shadow`, `text-xs`…) keep their usual meaning.

## 6. Components

Import from `@/components/ui`. Common rules:

- Every component forwards `...rest` to its root element and accepts `className`. `data-testid` and `aria-*` pass straight through.
- Variants are data attributes (`data-variant`, `data-tone`, `data-size`), not classes.
- The kit **does not import i18n**. Visible text arrives through props; the defaults are in English (`'Settings'`, `'Modules'`, `'Close'`, `'Copy'`…). Screens pass `t('…')`.
- One visible focus style: a 2 px outline in `--color-focus`, offset 2 px. Fields use border + halo.

### Shell

| Component   | Main props                                                                                                                                                                                                                                   | Markup and accessibility                                                                                                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppShell`  | `title`, `logo?`, `tabs`, `activeTab`, `onTabChange`, `tabsLabel = 'Modules'`, `tabToggle?: { label, checked, disabled?, onChange }`, `onOpenSettings?`, `settingsLabel = 'Settings'`, `toolbar?`, `footer?`, `idPrefix = 'app'`, `children` | `div.ui-app > header.ui-app__bar.ui-glass` (brand, `h1`, `Switch`, settings button, `TabBar`) `+ main.ui-app__main` (`div.ui-app__toolbar?`, `div[role=tabpanel].ui-app__panel`) `+ footer.ui-app__footer?` |
| `TabBar`    | `label`, `items: { id, label, icon?, disabled? }[]`, `value`, `onChange`, `idPrefix` (required), `variant?: 'scroll' \| 'fill'`                                                                                                              | `div.ui-tabs > div[role=tablist][aria-label] > button[role=tab][aria-selected][aria-controls]`. Roving tabindex; arrows, Home and End select and focus. `tabId()` and `tabPanelId()` return the ids.        |
| `PageShell` | `title`, `subtitle?`, `logo?`, `actions?`, `footer?`, `width = 860`, `children`                                                                                                                                                              | `div.ui-page[data-density=comfortable]` with a glass bar, `h1` and `main`                                                                                                                                   |
| `GlassCard` | `as?: 'div' \| 'section' \| 'article' \| 'li' \| 'form' \| 'aside'`, `tone?: 'frost' \| 'inset' \| 'solid' \| 'accent'`, `padding?: 'none' \| 'md' \| 'lg'`                                                                                  | `.ui-card`. Does not accept `fieldset`: for a radio group use `RadioGroup` or `Segmented`.                                                                                                                  |
| `Section`   | `title`, `description?`, `actions?`, `kind?: 'title' \| 'eyebrow'`, `size?: 'md' \| 'lg'`, `level?: 2 \| 3 \| 4`, `card?: boolean \| { tone, padding }`, `titleId?`                                                                          | `section[aria-labelledby]` with `h2`–`h4`                                                                                                                                                                   |

The panel bar is a container (`container-type: inline-size`). Below 380 px the switch label is hidden visually (it stays in the accessible name) so the title does not truncate.

### Controls

| Component             | Main props                                                                                                                                                                                                    | Notes                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`              | `variant?: 'primary' \| 'secondary' \| 'ghost' \| 'danger'` (default `secondary`), `size?: 'sm' \| 'md' \| 'lg'`, `tone?: 'action' \| 'neutral'` (ghost only), `loading?`, `block?`, `iconStart?`, `iconEnd?` | `loading` sets `aria-busy` and blocks clicks. With `aria-pressed` it becomes a toggle (section 7).                                                                        |
| `IconButton`          | `label` (required: name and tooltip), `children`, `variant?: 'ghost' \| 'secondary'`, `size?: 'sm' \| 'md'`                                                                                                   |                                                                                                                                                                           |
| `Field`               | `label`, `hint?`, `error?`, `required?`, `htmlFor?`, `group?`, `children` (one control)                                                                                                                       | Wires `id`, `aria-describedby`, `aria-invalid` and `required` to the child. `error` is `role="alert"`. `group` for a child that names itself (`Segmented`, `RadioGroup`). |
| `Input`               | `size?: 'sm' \| 'md'`, `mono?`, `start?`, `end?` + native attributes                                                                                                                                          | `start`/`end` are an icon or a unit inside the field                                                                                                                      |
| `Select`              | `size?` + native attributes                                                                                                                                                                                   | Native `select` with a custom arrow                                                                                                                                       |
| `Textarea`            | native attributes                                                                                                                                                                                             |                                                                                                                                                                           |
| `Checkbox`            | `label`, `hint?`, `indeterminate?`                                                                                                                                                                            | Native `input[type=checkbox]`                                                                                                                                             |
| `Radio`, `RadioGroup` | `label`, `hint?`; `legend`                                                                                                                                                                                    | `fieldset` + `legend`                                                                                                                                                     |
| `Switch`              | `label`, `hint?`, `layout?: 'inline' \| 'row'`, `labelFirst?`, `labelClassName?`                                                                                                                              | `input[type=checkbox][role=switch]`                                                                                                                                       |
| `Segmented`           | `label`, `options: { value, label, disabled? }[]`, `value`, `onChange`, `name?`                                                                                                                               | Native radios in a `fieldset`; for 2 to 5 short options                                                                                                                   |
| `Dialog`              | `open`, `onClose`, `title`, `actions?`, `closeLabel?`, `dismissable?`, `children`                                                                                                                             | Native `<dialog>` with `showModal()`; `data-autofocus` picks the initial focus                                                                                            |
| `ConfirmDialog`       | `open`, `title`, `description?`, `confirmLabel`, `cancelLabel?`, `tone?: 'default' \| 'danger'`, `loading?`, confirm and cancel callbacks                                                                     | `role="alertdialog"`; focus starts on Cancel                                                                                                                              |

### Data and feedback

| Component                                  | Main props                                                                                                                                                                       | Notes                                                                                                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Notice`                                   | `tone?: 'neutral' \| 'info' \| 'ok' \| 'warn' \| 'error'`, `title?`, `actions?`, `onDismiss?`, `dismissLabel?`, `icon?`                                                          | `error` → `role="alert"`; `ok`, `warn`, `info` → `role="status"`; `neutral` has no role. `role` overrides.                                                                |
| `Badge`                                    | `tone?`, `icon?`                                                                                                                                                                 | Short state label                                                                                                                                                         |
| `Pill`, `CategoryPills`                    | `as?: 'span' \| 'li'`, `primary?`, `primaryLabel?`, `muted?`; `label`, `primary?`, `secondary?`, `primaryLabel?`, `emptyLabel?`                                                  | The primary category has a star and hidden text, not only colour                                                                                                          |
| `Stat`, `StatGrid`                         | `label`, `value`, `unit?`, `hint?`, `delta?: { value, trend, label? }`, `tone?`, `flat?`; `columns?: 2 \| 3 \| 4`                                                                | In the 360 px panel use `columns={2}`                                                                                                                                     |
| `DataTable`                                | `caption`, `captionVisible?`, `columns: { id, header, cell, numeric?, align?, rowHeader?, width? }[]`, `rows`, `getRowKey`, `isHighlighted?`, `density?`, `maxHeight?`, `empty?` | `...rest` goes on `div.ui-table-wrap`. A highlighted row gets `data-highlight` and `aria-current="true"`. With `maxHeight` the wrapper becomes a focusable, named region. |
| `List`, `ListItem`                         | `density?`; `title?`, `meta?`, `lead?`, `trail?`, `onClick?`, `href?`, `actionTitle?`, `children?`                                                                               | An item with `onClick` or `href` is a full-row button or link                                                                                                             |
| `CheckList`, `CheckItem`                   | `status: 'pass' \| 'fail' \| 'unknown'`, `statusText?`, `note?`                                                                                                                  | Icon + state text for screen readers                                                                                                                                      |
| `CopyField`, `CopyFieldList`, `CopyButton` | `label`, `value?`, `href?`, `missing?`, `plain?`; `value`, `label`, `copyLabel?`, `copiedLabel?`, `onCopy?`, `feedbackMs?`                                                       | `dl.ui-kv`. The button is icon-only, named "Copy <label>", with a `role="status"` region for the confirmation. `copyText(text)` is exported.                              |
| `CostEstimate`                             | `estimated?`, `actual?`, `currency?`, `estimatedLabel?`, `actualLabel?`, `detail?`                                                                                               | Estimated is dashed; actual is solid. `formatCost(amount, currency)`.                                                                                                     |
| `Progress`                                 | `label`, `labelHidden?`, `value?` (no value = indeterminate), `max?`, `count?: boolean \| string`, `tone?`, `size?`                                                              | `div[role=progressbar]` with `aria-valuenow`. `formatCount()` returns "320 of 881".                                                                                       |
| `Skeleton`, `SkeletonLines`, `Spinner`     | `width?`, `height?`, `shape?`; `count = 3`; `size?`, `label?`                                                                                                                    |                                                                                                                                                                           |
| `EmptyState`                               | `icon?`, `title`, `description?`, `action?`                                                                                                                                      |                                                                                                                                                                           |
| `RankPin`, `RankPinShape`, `RankLegend`    | `rank: number \| null`, `status?: 'done' \| 'failed' \| 'pending'`, `depth?`, `size?`, `label?`                                                                                  | `RankPinShape` is a `<g>` for the caller's SVG (map). `rankBand`, `rankPinText`, `rankPinLabel` are exported.                                                             |
| `KeyStatus`                                | `label`, `items: { id, name, configured }[]`, `configuredText?`, `missingText?`                                                                                                  | `div[role=group] > ul > li.ui-key[data-provider][data-configured][title]`                                                                                                 |
| `Rating`                                   | `value`, `max?`, `count?`, `showValue?`, `size?`, `label?`                                                                                                                       |                                                                                                                                                                           |
| `Logo`                                     | `size = 24`, `title?`                                                                                                                                                            | Below 28 px it uses the simplified cut                                                                                                                                    |
| `Icon`                                     | `name`, `size = 16`, `title?`                                                                                                                                                    | 45 names in `ICON_NAMES`; 1.6 stroke on a 20 grid; decorative without `title`                                                                                             |

Available icons: `audit`, `geogrid`, `teleport`, `ai`, `reviews`, `posts`, `localScan`, `website`, `history`, `settings`, `copy`, `check`, `close`, `chevronDown`, `chevronRight`, `chevronLeft`, `external`, `refresh`, `download`, `upload`, `play`, `stop`, `trash`, `search`, `plus`, `minus`, `reply`, `printer`, `eye`, `arrowUp`, `arrowDown`, `more`, `info`, `ok`, `warn`, `error`, `help`, `lock`, `key`, `shield`, `star`, `pin`, `cost`, `sun`, `moon`.

## 7. Classes without a component

For patterns too small for a component:

| Class or attribute               | What it does                                                                                                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `aria-pressed` on a `Button`     | Toggle (quick filter). Pressed: soft background, border and inner line in `action-fill`. Works for `secondary` and `ghost`. |
| `details.ui-disclosure`          | Native `details`/`summary` with a CSS-drawn arrow (rotates when open) and the standard focus.                               |
| `.ui-eyebrow`                    | Small uppercase label with letter spacing, `ink-3`.                                                                         |
| `.ui-link`                       | Link in `action-text` with underline.                                                                                       |
| `.ui-mono`, `.ui-num`            | Code font; tabular figures.                                                                                                 |
| `.ui-divider`                    | 1 px line in `--color-line`.                                                                                                |
| `.ui-glass`                      | The blurred glass. Bars only (rule 1 of section 4).                                                                         |
| `.ui-legend`, `.ui-legend__item` | Map legend (what `RankLegend` uses).                                                                                        |
| `data-theme`, `data-density`     | Theme and density on a subtree.                                                                                             |

## 8. Using the kit

General rules:

- Keep every `data-testid`, `data-provider`, `data-configured`, `data-link` and similar attribute; the kit forwards `...rest`.
- Pass translated text through props (`label`, `title`, `settingsLabel`, `closeLabel`, `copyLabel`…).
- Do not add new colour classes. If something is missing, use a token utility (`text-ink-2`, `bg-well`, `border-line`) or extend the kit.
- Fine layout stays in Tailwind (`flex`, `gap-2`, `grid-cols-2`). Only colour, radius, shadow and type come from the tokens.

| Instead of                                                     | Use                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `section` + a hand-styled `h2`                                 | `Section title=…` (with `card` when the content is a block)                    |
| Small uppercase `h3` label                                     | `Section kind="eyebrow" level={3}` or `p.ui-eyebrow`                           |
| `label` + raw `input` / `select` / `textarea`                  | `Field label=…` + `Input` / `Select` / `Textarea`                              |
| Hand-styled primary / secondary buttons                        | `Button variant="primary"` / `Button size="sm"`                                |
| Borderless green text button                                   | `Button variant="ghost"`                                                       |
| `rounded border p-2` box                                       | `GlassCard`                                                                    |
| Grey recessed block                                            | `GlassCard tone="inset"`                                                       |
| `fieldset` + `legend` with radios                              | `RadioGroup` or `Segmented`                                                    |
| `fieldset` + `legend` with fields                              | `Section kind="eyebrow" card`                                                  |
| Buttons with `role="radio"` in a `role="radiogroup"`           | `Segmented`                                                                    |
| Hand-made `role="tablist"` or `nav` with `aria-current="page"` | `TabBar` (with its own `idPrefix`)                                             |
| Filter chips with `aria-pressed`                               | `Button size="sm" aria-pressed={…}` inside the same `role="group"`             |
| `details` / `summary`                                          | `className="ui-disclosure"`                                                    |
| Raw `table`                                                    | `DataTable`                                                                    |
| `<progress>`                                                   | `Progress`                                                                     |
| `dl` with a "Copy" button per row                              | `CopyFieldList` + `CopyField`                                                  |
| List of coloured `✓` / `✗` / `?`                               | `CheckList` + `CheckItem`                                                      |
| Coloured message boxes (amber, red, green)                     | `Notice tone=…`                                                                |
| "Loading…" as text                                             | `Spinner label=…` or `SkeletonLines`                                           |
| "Nothing here yet" text                                        | `EmptyState`                                                                   |
| Estimated and actual cost as text                              | `CostEstimate`                                                                 |
| Delete button                                                  | `Button variant="danger" size="sm"` (optionally `ConfirmDialog tone="danger"`) |
| `text-gray-900` / `-700` / `-600` / `-500`                     | `text-ink` / `text-ink-2` / `text-ink-2` / `text-ink-3`                        |
| `border-gray-200` / `-300`                                     | `border-line` / `border-line-strong`                                           |
| `text-green-700`, `text-red-700`, `text-amber-700`             | `text-ok` (or `text-action-text` for an action), `text-error`, `text-warn`     |
| Hard-coded hex in SVG (`stroke="#16a34a"`)                     | `var(--color-action)` or a `fill-*` / `stroke-*` token utility                 |

Semantics to keep in mind:

- `TabBar` uses `tablist` + `tab` + `aria-selected`, not `navigation` + `button` + `aria-current="page"`.
- `Switch` is a native checkbox with `role="switch"`: selectors on `input[type=checkbox]` still match, `getByRole('checkbox')` does not.
- `Progress` is `div[role=progressbar]` with `aria-valuenow`, not a `<progress>` element with `value`.
- `Segmented` renders native `input[type=radio]`, not buttons with `role="radio"`.
- The kit `CopyButton` is icon-only and announces "Copied" in a `role="status"` region, not in the button text.
- `Field error` and `Notice tone="error"` both have `role="alert"`; render only one alert per error.
- MapLibre needs resolved colours: read the band tokens with `getComputedStyle(document.documentElement).getPropertyValue('--color-heat-top3')` (and again when the theme changes) instead of hard-coding them.

## 9. Contrast

Worst ratio of each pair, computed by `src/styles/contrast.ts` from `tokens.css`. Minimums: 4.5:1 for text, 3:1 for non-text. "Blurred glass" is the glass tint over **any** background, from black to white; "page background" includes the most saturated point of the aurora.

| Surface          | Foreground                                                          | Light                            | Dark                                 |
| ---------------- | ------------------------------------------------------------------- | -------------------------------- | ------------------------------------ |
| Blurred glass    | `ink`                                                               | 10.26                            | 7.61                                 |
| Blurred glass    | `ink-2`                                                             | 5.58                             | 4.78                                 |
| Blurred glass    | `ink-2` on the tab track                                            | 5.04                             | 6.87                                 |
| Blurred glass    | `ink` on a hovered tab                                              | 8.47                             | 8.80                                 |
| Blurred glass    | `ink` on the selected tab                                           | 17.66                            | 7.06                                 |
| Blurred glass    | action icon on the selected tab (3:1)                               | 3.18                             | 3.41                                 |
| Blurred glass    | `ink` on a glass control                                            | 15.76                            | 6.10                                 |
| Page background  | `ink` / `ink-2` / `ink-3`                                           | 13.37 / 7.27 / 4.64              | 10.03 / 6.30 / 4.76                  |
| Page background  | `action-text`                                                       | 5.20                             | 6.33                                 |
| Page background  | focus outline (3:1)                                                 | 3.66                             | 6.33                                 |
| Frosted card     | `ink` / `ink-2` / `ink-3`                                           | 16.49 / 8.98 / 5.73              | 14.35 / 9.01 / 6.81                  |
| Frosted card     | `action-text`                                                       | 6.42                             | 9.06                                 |
| Frosted card     | `ok` / `warn` / `error` / `info`                                    | 6.42 / 6.12 / 5.83 / 5.86        | 11.24 / 10.94 / 8.31 / 9.28          |
| Frosted card     | `action-fill`, focus outline, star (3:1)                            | 4.52 / 4.52 / 4.52               | 6.93 / 9.06 / 9.45                   |
| Frosted card     | `ok` / `warn` / `error` / `info` text on its own background         | 5.68 / 5.52 / 5.01 / 5.24        | 8.41 / 8.28 / 6.89 / 6.89            |
| Frosted card     | `ink-2` on `ok` / `warn` / `error` / `info` background              | 7.93 / 8.10 / 7.71 / 8.04        | 6.74 / 6.82 / 7.47 / 6.69            |
| Frosted card     | `action-text` on `action-soft`                                      | 5.68                             | 6.61                                 |
| Frosted card     | `ink-2` / `ink-3` in a recessed area                                | 8.04 / 5.14                      | 7.35 / 5.55                          |
| Frosted card     | `ink-2` on the segmented track / `ink` on the checked option        | 8.04 / 18.08                     | 10.13 / 10.64                        |
| Frosted card     | `ink-2` on a zebra row / hovered row                                | 8.49 / 7.69                      | 8.30 / 6.72                          |
| Frosted card     | `ink` on a secondary button                                         | 17.79                            | 11.34                                |
| Frosted card     | `ink` in a field / placeholder                                      | 17.97 / 6.24                     | 15.90 / 7.54                         |
| Frosted card     | field border against the field / against the card (3:1)             | 3.47 / 3.18                      | 4.69 / 4.23                          |
| Fills            | `on-action` on `action-fill` / hover                                | 5.02 / 7.13                      | 7.50 / 9.80                          |
| Fills            | `on-danger` on `danger-fill` / hover                                | 6.47 / 8.31                      | 5.84 / 8.51                          |
| Fills            | bands top 3 / top 10 / top 20 / out / no data                       | 5.02 / 9.07 / 5.88 / 4.83 / 9.48 | same                                 |
| Opaque fallbacks | `ink` / `ink-2` on `glass-tint-solid`                               | 17.32 / 9.42                     | 16.35 / 10.27                        |
| Opaque fallbacks | `ink` / `ink-2` / `ink-3` on `surface-solid`                        | 18.31 / 9.96 / 6.36              | 15.88 / 9.97 / 7.53                  |
| Opaque fallbacks | `action-text` / `ok` / `warn` / `error` / `info` on `surface-solid` | 7.13 / 7.13 / 6.79 / 6.47 / 6.50 | 10.02 / 12.44 / 12.11 / 9.20 / 10.27 |

- Lowest text ratio: **4.64:1** (light, `ink-3` directly on the page background).
- Lowest non-text ratio: **3.18:1** (light, selected tab icon on glass; field border against the card).
- Injected blocks (`content-next.css`), on white: text `#101614` 18.3:1, secondary `#56625d` 6.4:1, action `#166534` 7.1:1, white on `#15803d` 5.0:1.

To see all 132 rows:

```sh
CONTRAST_REPORT=1 pnpm --filter @gbp/extension exec vitest run src/styles/contrast.test.ts
```

When changing a colour in `tokens.css`, run this test. It fails if any pair drops below the minimum. Colours must stay in hex or `rgb(r g b / a)`, which is what the test parser understands.

## 10. Print styles: `src/styles/print.css`

Imported by the report page (`src/entrypoints/report/main.tsx`), after the kit CSS.

- Part 1, `ui-report*` classes for a report document: `.ui-report`, `__header`, `__title`, `__subtitle`, `__meta`, `__kpis`, `__kpi`, `__kpi-label`, `__kpi-value`, `__figure` (limited to 120 mm by default so the map fits on one page), `__footer`, plus tables, headings and links inside `.ui-report`. They look like the printed page on screen too, so the preview matches what gets saved.
- Part 2, `@media print` for any kit page: removes aurora, blur and shadows, forces a white background, hides tabs, buttons and dialogs, avoids breaks inside cards and table rows, and repeats the table header on each page.
- Markers: `data-print="hide"` (or the `screen-only` class) hides an element on paper; `data-print="only"` shows it only on paper.
- The paper size and margins come from the `@page` rule the report document writes (Letter or A4); the one in `print.css` is a fallback for other kit pages.
- Everything essential is text, a border or an SVG shape. Nothing depends on a CSS background (Chrome omits backgrounds unless "Background graphics" is ticked) or on colour alone.

## 11. Injected blocks: `src/styles/content-next.css`

Styles for the blocks rendered inside a closed Shadow DOM on Google Maps and Google Search.

- Imported as text by `src/entrypoints/maps.content/index.ts` and `src/entrypoints/search.content/index.ts` (`@/styles/content-next.css?raw`). `?raw` is used instead of `?inline` because `?inline` rewrites `light-dark()` into variables that only exist when the sheet itself defines `color-scheme`.
- Classes and host attributes: `.gme-card`, `.gme-cats`, `.gme-chip`, `.gme-primary`, `.gme-muted`, `.gme-actions`, `.gme-action`, `.gme-list`, `.gme-more`, `.gme-analyze`; `:host([data-variant='profile'|'chip'|'analyze'])`, `[data-floating]`, `[data-placement='card'|'inline']`. The markup is built by `src/lib/ui/badges.ts`.
- Light theme only (the host page is light), no `backdrop-filter` and no animation (Maps is already heavy), colours in hex, and a `forced-colors` block.
- After changing it, run `content-isolation.spec.ts` (in `tests/e2e`).

## 12. Icon and logo

- **Design:** a rank grid on dark glass. Nine dots, heat rising towards the centre, where the tracked position has a ring. Original; it uses no letter, pin or third-party colours.
- **Sources:** `src/assets/brand/icon.svg` (full: sheen, reflection, ringed centre) and `icon-small.svg` (less detail, dots on whole pixels).
- **PNGs:** `pnpm --filter @gbp/extension icons` generates `public/icon/16.png` and `32.png` from the small source, `48.png` and `128.png` from the full one.
- **In React:** `Logo` draws the same mark as inline SVG (simplified cut below 28 px). If the drawing changes, keep all three in sync: the two SVGs and `Logo.tsx`.

## 13. Gallery and screenshots

```sh
pnpm --filter @gbp/extension gallery              # dev server at http://localhost:5199
pnpm --filter @gbp/extension gallery build        # static build in design-gallery/dist
pnpm --filter @gbp/extension gallery:shots        # all screenshots, in apps/extension/.design-shots/
pnpm --filter @gbp/extension gallery:shots audit  # only those with "audit" in the name
```

- The gallery shows tokens, brand and icons, every component in every state (light and dark side by side) and full screens with fictitious data: Audit, Geogrid, Reviews, Options, the print report and the injected blocks.
- It lives in `apps/extension/design-gallery/`, outside `src/entrypoints`, so WXT does not see it and nothing from it reaches `.output/`. `tailwind.css` has `@source not '../../design-gallery'` so gallery classes stay out of the production CSS.
- It is linted (`eslint src scripts design-gallery`) and type-checked.
- Its data (`design-gallery/data.ts`) is invented: names, IDs and numbers do not reflect real screen behaviour.
- The screenshot script uses the Chromium that the e2e suite already installs (Playwright is resolved from `tests/e2e`; no extra dependency).

## 14. Design decisions and limitations

- **Two levels of glass, not "everything glass".** `backdrop-filter` on every card of a long list costs compositing on each scroll in a narrow panel and makes contrast impossible to guarantee. The liquid-glass effect comes from the blurred bar, the specular highlight, the light borders and the aurora under translucent cards.
- **`light-dark()`** requires Chrome 123+. This is an MV3 extension for current Chrome; there is no fallback for older browsers.
- **Chromium "headless shell" does not render `backdrop-filter: blur()`.** The screenshot script uses `channel: 'chromium'` (the full browser in headless mode). If screenshots show the bar without blur, this is why.
- **Chromium texture limit (about 16,384 device pixels).** The full overview is captured at 1×; each section at 2×, with the window resized to the section height (the aurora is `fixed` and must cover the whole section).
- **Kit default strings are in English** and the kit has no i18n dependency; screens pass translated strings through props.
- **Not verified:** real screen readers (tests cover roles, names and keyboard in happy-dom), and Windows high contrast mode (`forced-colors`) on kit pages, which only handle `prefers-contrast`. The injected blocks do have a `forced-colors` block.
