const ASSIGNMENT = /APP_INITIALIZATION_STATE\s*=(?!=)\s*/g;
/**
 * Assignments tried before giving up. Each try may scan (and parse) up to the
 * end of the text, so trying every one would be quadratic on hostile input.
 */
const MAX_ATTEMPTS = 8;

/**
 * Starting at `text[start] === '['`, returns the index just past the matching
 * `]`, or -1 if the array never closes. Brackets inside string literals (single
 * or double quoted, with backslash escapes) are ignored.
 */
export function scanArrayLiteral(text: string, start: number): number {
  if (text[start] !== '[') return -1;
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Finds `APP_INITIALIZATION_STATE=[...]` in HTML or script text and returns the
 * parsed array. Uses a bracket scanner + `JSON.parse` (no eval / new Function).
 * Tries the assignments in order (the first `MAX_ATTEMPTS` that start an
 * array), skipping ones that are unbalanced or not valid JSON. Returns `null`
 * when nothing usable is found. Never throws.
 */
export function extractAppInitializationState(htmlOrScriptText: string): unknown[] | null {
  if (typeof htmlOrScriptText !== 'string') return null;
  const text = htmlOrScriptText;
  const assignment = new RegExp(ASSIGNMENT.source, 'g');
  let attempts = 0;
  for (let m = assignment.exec(text); m !== null; m = assignment.exec(text)) {
    const start = m.index + m[0].length;
    if (text[start] !== '[') continue;
    if (++attempts > MAX_ATTEMPTS) break;
    const end = scanArrayLiteral(text, start);
    if (end === -1) continue;
    try {
      const value = JSON.parse(text.slice(start, end)) as unknown;
      if (Array.isArray(value)) return value as unknown[];
    } catch {
      // Not JSON (e.g. a JS expression); keep looking.
    }
  }
  return null;
}
