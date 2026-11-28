import { SUGGESTION_LIMITS, SUGGESTION_MAX, type SuggestionKind } from '../messaging/ai-messages';

/**
 * Suggestions of the Category Finder and the Service Finder (pure).
 *
 * The model is asked for one `Name :: detail` line per suggestion, but its
 * answer is still model output: bullets, numbering, bold marks and other
 * separators are tolerated, every item is cut to its own size cap, repeats
 * are dropped, and what the profile already has is filtered out.
 */

export interface Suggestion {
  name: string;
  /** Reason (categories) or description (services). May be empty. */
  detail: string;
}

export const SUGGESTION_SEPARATOR = ' :: ';

const SEPARATORS = [' :: ', '::', ' | ', ' — ', ' – ', ' - ', ': '];

/** Lowercase, no accents, no punctuation: the key used to spot repeats. */
export function suggestionKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cut(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('').trimEnd();
}

function splitLine(line: string): Suggestion | null {
  const body = line
    .replace(/^\s*(?:[-*•·]+|\d{1,2}\s*[.)])\s*/, '')
    .replace(/\*\*|__|`/g, '')
    .trim();
  if (!body) return null;
  for (const sep of SEPARATORS) {
    const at = body.indexOf(sep);
    if (at > 0) {
      return { name: body.slice(0, at).trim(), detail: body.slice(at + sep.length).trim() };
    }
  }
  return { name: body, detail: '' };
}

export interface ParseSuggestionsOptions {
  /** Names the profile already has (current categories or services): never suggested back. */
  exclude?: readonly string[];
  maxItems?: number;
}

/** Suggestions found in the model's text, cleaned and capped. */
export function parseSuggestions(
  kind: SuggestionKind,
  text: string,
  options: ParseSuggestionsOptions = {},
): Suggestion[] {
  const limits = SUGGESTION_LIMITS[kind];
  const maxItems = Math.min(options.maxItems ?? SUGGESTION_MAX, SUGGESTION_MAX);
  const seen = new Set((options.exclude ?? []).map(suggestionKey).filter(Boolean));
  const out: Suggestion[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (out.length >= maxItems) break;
    const item = splitLine(line);
    if (!item) continue;
    const name = item.name.replace(/[\s:;,.–—-]+$/u, '').replace(/^["'“”]+|["'“”]+$/g, '');
    // A line with no detail that reads like a sentence is a preamble, not a suggestion.
    if (!name || (!item.detail && name.split(/\s+/).length > 6)) continue;
    if (Array.from(name).length > limits.name) continue;
    const key = suggestionKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, detail: cut(item.detail.replace(/\s+/g, ' '), limits.detail) });
  }
  return out;
}

/** The canonical text kept in the history: one `Name :: detail` per line. */
export function formatSuggestions(items: readonly Suggestion[]): string {
  return items
    .map((s) => (s.detail ? `${s.name}${SUGGESTION_SEPARATOR}${s.detail}` : s.name))
    .join('\n');
}
