/**
 * Colour maths for the design tokens: reads `tokens.css`, resolves a token for one
 * theme and computes WCAG contrast over stacked translucent layers. Used by
 * contrast.test.ts (the numbers quoted in docs/DESIGN_EXTENSION.md come from it).
 */

export type ThemeMode = 'light' | 'dark';

/** sRGB channels 0-255 and alpha 0-1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Splits `a, b` on commas that are not inside parentheses. */
function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === separator && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Custom properties declared by the unconditional `:root` rules of a stylesheet.
 * Rules inside at-rules (`@media`, `@theme`) are skipped, so what comes back is the
 * default theme, without the reduced-transparency and more-contrast overrides.
 */
export function parseTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>();
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let index = 0;
  while (index < source.length) {
    const open = source.indexOf('{', index);
    if (open === -1) break;
    const prelude = source.slice(index, open).trim();
    let depth = 1;
    let close = open + 1;
    while (close < source.length && depth > 0) {
      if (source[close] === '{') depth += 1;
      if (source[close] === '}') depth -= 1;
      close += 1;
    }
    const body = source.slice(open + 1, close - 1);
    if (!prelude.startsWith('@') && /(^|,)\s*:root\s*(,|$)/.test(prelude)) {
      for (const declaration of splitTopLevel(body, ';')) {
        const colon = declaration.indexOf(':');
        if (colon === -1) continue;
        const name = declaration.slice(0, colon).trim();
        if (!name.startsWith('--') || tokens.has(name)) continue;
        tokens.set(
          name,
          declaration
            .slice(colon + 1)
            .replace(/\s+/g, ' ')
            .trim(),
        );
      }
    }
    index = close;
  }
  return tokens;
}

/** Replaces `light-dark(a, b)` (not nested) with the side of the theme. */
function pickSide(value: string, mode: ThemeMode): string {
  let out = value;
  for (;;) {
    const start = out.indexOf('light-dark(');
    if (start === -1) return out;
    let depth = 0;
    let end = start + 'light-dark'.length;
    for (; end < out.length; end++) {
      if (out[end] === '(') depth += 1;
      if (out[end] === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const [light, dark] = splitTopLevel(out.slice(start + 'light-dark('.length, end), ',');
    if (light === undefined || dark === undefined) throw new Error(`Bad light-dark() in ${value}`);
    out = out.slice(0, start) + (mode === 'light' ? light : dark) + out.slice(end + 1);
  }
}

/** Value of a token for one theme, with `var()` and `light-dark()` resolved. */
export function resolveToken(tokens: Map<string, string>, name: string, mode: ThemeMode): string {
  const raw = tokens.get(name);
  if (raw === undefined) throw new Error(`Unknown token ${name}`);
  const withVars = raw.replace(/var\((--[\w-]+)\)/g, (_match, inner: string) =>
    resolveToken(tokens, inner, mode),
  );
  return pickSide(withVars, mode);
}

/** Parses `#rgb`, `#rrggbb`, `rgb(r g b)`, `rgb(r g b / a)` and `transparent`. */
export function parseColor(value: string): Rgba {
  const text = value.trim().toLowerCase();
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
  if (hex?.[1]) {
    const digits =
      hex[1].length === 3
        ? hex[1]
            .split('')
            .map((d) => d + d)
            .join('')
        : hex[1];
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgb = /^rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)\s*)?\)$/.exec(text);
  if (rgb) {
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: rgb[4] === undefined ? 1 : Number(rgb[4]),
    };
  }
  throw new Error(`Unsupported colour: ${value}`);
}

/** `top` painted over `bottom` (plain source-over in sRGB, as the browser does). */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
}

/** Paints the layers bottom to top. The first one has to be opaque. */
export function stack(...layers: Rgba[]): Rgba {
  const [base, ...rest] = layers;
  if (!base) throw new Error('stack() needs a layer');
  return rest.reduce((below, layer) => over(layer, below), base);
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 relative luminance of an opaque colour. */
export function luminance(color: Rgba): number {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG 2 contrast ratio between a foreground and the opaque colour behind it. */
export function contrast(foreground: Rgba, background: Rgba): number {
  const fg = luminance(over(foreground, background));
  const bg = luminance(background);
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}
