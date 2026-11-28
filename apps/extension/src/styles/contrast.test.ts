import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  contrast,
  over,
  parseColor,
  parseTokens,
  resolveToken,
  stack,
  type Rgba,
  type ThemeMode,
} from './contrast';

/**
 * Worst cases of text and controls over the glass, computed from tokens.css.
 * Run with `CONTRAST_REPORT=1` to print the table quoted in docs/DESIGN_EXTENSION.md:
 *   CONTRAST_REPORT=1 pnpm --filter @gbp/extension exec vitest run src/styles/contrast.test.ts
 */

const tokens = parseTokens(
  readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8'),
);

const TEXT = 4.5;
const NON_TEXT = 3;
const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const STATES = ['ok', 'warn', 'error', 'info'] as const;

interface Row {
  mode: ThemeMode;
  group: string;
  what: string;
  ratio: number;
  min: number;
}

/** Keeps, for each (group, what), the lowest ratio over every backdrop tried. */
function collect(mode: ThemeMode): Row[] {
  const color = (name: string) => parseColor(resolveToken(tokens, `--${name}`, mode));
  const worst = new Map<string, Row>();
  const check = (group: string, what: string, fg: Rgba, bg: Rgba, min: number) => {
    const ratio = contrast(fg, bg);
    const key = `${group}|${what}`;
    const previous = worst.get(key);
    if (!previous || ratio < previous.ratio) worst.set(key, { mode, group, what, ratio, min });
  };

  // 1. Layers that blur whatever scrolls under them: any backdrop, black to white,
  //    with and without the sheen (it fades out down the surface).
  for (const backdrop of [BLACK, WHITE]) {
    for (const sheen of [color('glass-sheen'), parseColor('transparent')]) {
      const glass = stack(backdrop, color('glass-tint'), sheen);
      const group = 'Blurred glass over any backdrop (black to white)';
      check(group, 'ink', color('color-ink'), glass, TEXT);
      check(group, 'ink-2', color('color-ink-2'), glass, TEXT);
      const well = over(color('color-track'), glass);
      check(group, 'ink-2 on the tab track', color('color-ink-2'), well, TEXT);
      const hover = over(color('color-hover'), well);
      check(group, 'ink on a hovered tab', color('color-ink'), hover, TEXT);
      const thumb = over(color('color-thumb'), well);
      check(group, 'ink on the selected tab (thumb)', color('color-ink'), thumb, TEXT);
      check(group, 'action icon on the selected tab', color('color-action'), thumb, NON_TEXT);
      const control = over(color('color-control'), glass);
      check(group, 'ink on a glass control', color('color-ink'), control, TEXT);
    }
  }

  // 2. Frosted cards (no blur) over the page: plain canvas, each aurora at its peak,
  //    and the three stacked at full strength (stronger than the page ever gets).
  const canvas = color('color-canvas');
  const auroras = ['aurora-1', 'aurora-2', 'aurora-3'].map(color);
  const canvases = [canvas, ...auroras.map((a) => over(a, canvas)), stack(canvas, ...auroras)];
  for (const page of canvases) {
    const onPage = 'Text straight on the page backdrop';
    for (const name of ['ink', 'ink-2', 'ink-3', 'action-text']) {
      check(onPage, name, color(`color-${name}`), page, TEXT);
    }
    check(onPage, 'focus outline', color('color-focus'), page, NON_TEXT);

    const card = over(color('color-surface'), page);
    const onCard = 'Frosted card over the page backdrop';
    for (const name of ['ink', 'ink-2', 'ink-3', 'action-text', ...STATES]) {
      check(onCard, name, color(`color-${name}`), card, TEXT);
    }
    check(
      onCard,
      'action-fill (toggle, progress, check)',
      color('color-action-fill'),
      card,
      NON_TEXT,
    );
    check(onCard, 'focus outline', color('color-focus'), card, NON_TEXT);
    check(onCard, 'star', color('color-star'), card, NON_TEXT);

    for (const state of STATES) {
      const tinted = over(color(`color-${state}-bg`), card);
      check(onCard, `${state} text on its tint`, color(`color-${state}`), tinted, TEXT);
      check(onCard, `ink on the ${state} tint`, color('color-ink'), tinted, TEXT);
      check(onCard, `ink-2 on the ${state} tint`, color('color-ink-2'), tinted, TEXT);
    }
    const soft = over(color('color-action-soft'), card);
    check(onCard, 'action-text on action-soft', color('color-action-text'), soft, TEXT);

    const well = over(color('color-well'), card);
    check(onCard, 'ink-2 on a well', color('color-ink-2'), well, TEXT);
    check(onCard, 'ink-3 on a well', color('color-ink-3'), well, TEXT);
    const track = over(color('color-track'), card);
    check(onCard, 'ink-2 on a segmented track', color('color-ink-2'), track, TEXT);
    const thumb = over(color('color-thumb'), track);
    check(onCard, 'ink on a segmented thumb', color('color-ink'), thumb, TEXT);
    const zebra = over(color('color-zebra'), card);
    check(onCard, 'ink-2 on a zebra row', color('color-ink-2'), zebra, TEXT);
    const hovered = over(color('color-hover'), zebra);
    check(onCard, 'ink-2 on a hovered zebra row', color('color-ink-2'), hovered, TEXT);
    const control = over(color('color-control'), card);
    check(onCard, 'ink on a secondary button', color('color-ink'), control, TEXT);
    const field = over(color('color-field'), card);
    check(onCard, 'ink in a field', color('color-ink'), field, TEXT);
    check(onCard, 'placeholder (ink-3) in a field', color('color-ink-3'), field, TEXT);
    check(onCard, 'field border against the field', color('color-field-border'), field, NON_TEXT);
    check(onCard, 'field border against the card', color('color-field-border'), card, NON_TEXT);
  }

  // 3. Opaque fills that carry their own text colour.
  const fills = 'Solid fills';
  const pairs: Array<[string, string]> = [
    ['color-action-fill', 'color-on-action'],
    ['color-action-fill-hover', 'color-on-action'],
    ['color-danger-fill', 'color-on-danger'],
    ['color-danger-fill-hover', 'color-on-danger'],
    ['color-heat-top3', 'color-on-heat-top3'],
    ['color-heat-top10', 'color-on-heat-top10'],
    ['color-heat-top20', 'color-on-heat-top20'],
    ['color-heat-out', 'color-on-heat-out'],
    ['color-heat-none', 'color-on-heat-none'],
  ];
  for (const [fill, text] of pairs) {
    check(
      fills,
      `${text.replace('color-', '')} on ${fill.replace('color-', '')}`,
      color(text),
      color(fill),
      TEXT,
    );
  }

  // 4. Opaque fallbacks: no backdrop-filter, reduced transparency, more contrast.
  const solid = 'Opaque fallbacks';
  check(solid, 'ink on glass-tint-solid', color('color-ink'), color('glass-tint-solid'), TEXT);
  check(solid, 'ink-2 on glass-tint-solid', color('color-ink-2'), color('glass-tint-solid'), TEXT);
  for (const name of ['ink', 'ink-2', 'ink-3', 'action-text', ...STATES]) {
    check(
      solid,
      `${name} on surface-solid`,
      color(`color-${name}`),
      color('color-surface-solid'),
      TEXT,
    );
  }

  return [...worst.values()];
}

const rows = [...collect('light'), ...collect('dark')];

if (process.env.CONTRAST_REPORT) {
  const lines = [
    '| Theme | Surface | Foreground | Worst ratio | Minimum |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.mode} | ${row.group} | ${row.what} | ${row.ratio.toFixed(2)}:1 | ${row.min}:1 |`,
    );
  }
  process.stdout.write(`\n${lines.join('\n')}\n`);
}

describe('colour helpers', () => {
  it('parses the colour notations used in tokens.css', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#16a34a')).toEqual({ r: 22, g: 163, b: 74, a: 1 });
    expect(parseColor('rgb(16 24 20 / 0.1)')).toEqual({ r: 16, g: 24, b: 20, a: 0.1 });
    expect(parseColor('transparent').a).toBe(0);
    expect(() => parseColor('oklch(0.5 0.1 150)')).toThrow();
  });

  it('computes the WCAG ratio', () => {
    expect(contrast(BLACK, WHITE)).toBeCloseTo(21, 5);
    // White on the brand green is NOT enough for text: the reason `action-fill` exists.
    expect(contrast(WHITE, parseColor('#16a34a'))).toBeLessThan(TEXT);
    expect(contrast(WHITE, parseColor('#15803d'))).toBeGreaterThan(TEXT);
  });

  it('resolves var() and light-dark()', () => {
    const sample = parseTokens(':root { --a: #000; --b: light-dark(var(--a), rgb(1 2 3 / 0.5)); }');
    expect(resolveToken(sample, '--b', 'light')).toBe('#000');
    expect(resolveToken(sample, '--b', 'dark')).toBe('rgb(1 2 3 / 0.5)');
  });

  it('ignores the overrides inside at-rules', () => {
    const sample = parseTokens(':root { --a: #111; } @media print { :root { --a: #222; } }');
    expect(sample.get('--a')).toBe('#111');
  });
});

describe('contrast of the tokens (worst cases)', () => {
  it.each(rows.map((row) => [`${row.mode}: ${row.group}: ${row.what}`, row] as const))(
    '%s',
    (_name, row) => {
      expect(row.ratio).toBeGreaterThanOrEqual(row.min);
    },
  );
});
