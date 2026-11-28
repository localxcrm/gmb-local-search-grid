/**
 * Anti-XSSI prefixes that Google endpoints put in front of JSON bodies so the
 * response cannot be executed as a script. Checked in order, longest first.
 */
const XSSI_PREFIXES = [")]}'", ')]}', 'while(1);', 'for(;;);'] as const;

/**
 * Removes a leading anti-XSSI prefix (`)]}'`, `)]}'\n`, `)]}',`, `)]}`,
 * `while(1);`, `for(;;);`) plus a BOM and surrounding whitespace.
 * Text without a prefix is returned trimmed at the start.
 */
export function stripXssiPrefix(text: string): string {
  if (typeof text !== 'string') return '';
  let s = text.replace(/^\uFEFF/, '').trimStart();
  for (const prefix of XSSI_PREFIXES) {
    if (s.startsWith(prefix)) {
      s = s.slice(prefix.length);
      break;
    }
  }
  s = s.trimStart();
  // Some variants follow the prefix with a comma: `)]}',\n[...]`.
  if (s.startsWith(',')) s = s.slice(1).trimStart();
  return s;
}

/**
 * Parses JSON after stripping any anti-XSSI prefix. Never throws.
 * Returns `undefined` when the input is not a string or not valid JSON
 * (valid JSON can never produce `undefined`, so it is unambiguous).
 */
export function safeJsonParse(text: unknown): unknown {
  if (typeof text !== 'string') return undefined;
  const body = stripXssiPrefix(text);
  if (body.length === 0) return undefined;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}
