import type { PostCta } from '@gbp/shared';
import type { DomElementLike } from './dom.js';

/** Shared helpers of the review and post parsers. */

/** An element that can be queried for descendants (a real `Element` satisfies it). */
export interface DomItemLike extends DomElementLike {
  querySelector(selectors: string): DomElementLike | null;
  querySelectorAll(selectors: string): ArrayLike<DomElementLike> | Iterable<DomElementLike>;
}

/** A root whose matches can be queried further (a real `Document`, `Element` or `ShadowRoot`). */
export interface DomItemsRootLike {
  querySelectorAll(selectors: string): ArrayLike<DomItemLike> | Iterable<DomItemLike>;
}

export interface ItemParseOptions {
  /** Reference time for relative dates ("3 weeks ago"). Default `Date.now()`. */
  now?: number;
}

/** Trims, collapses whitespace runs inside lines and cuts at `max` UTF-16 units without splitting a pair. */
export function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  let text = value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length === 0) return undefined;
  if (text.length > max) {
    text = text.slice(0, max);
    const last = text.charCodeAt(text.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) text = text.slice(0, -1);
  }
  return text;
}

export function idText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return v.length > 0 && v.length <= 200 ? v : undefined;
}

export function boolOf(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (value === 1) return true;
  if (value === 0) return false;
  return undefined;
}

export function countOf(value: unknown): number | undefined {
  if (typeof value === 'number')
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof value === 'string' && /^\d{1,9}$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

export function toArray<T>(list: ArrayLike<T> | Iterable<T> | null | undefined): T[] {
  if (!list) return [];
  try {
    return Array.from(list as ArrayLike<T>);
  } catch {
    return [];
  }
}

export function queryAll<T>(
  root: { querySelectorAll(s: string): ArrayLike<T> | Iterable<T> },
  selector: string,
): T[] {
  try {
    return toArray(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

export function queryOne(
  root: { querySelector(s: string): DomElementLike | null },
  selector: string,
): DomElementLike | null {
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}

export function textOf(el: DomElementLike | null | undefined): string | undefined {
  const t = el?.textContent?.replace(/\s+/g, ' ').trim();
  return t ? t : undefined;
}

export function attrOf(el: DomElementLike | null | undefined, name: string): string | undefined {
  try {
    const v = el?.getAttribute(name)?.trim();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

const CTA_RULES: ReadonlyArray<[RegExp, PostCta]> = [
  [/^(learn[ _]?more|saiba[ _]mais|m[aá]s[ _]informaci[oó]n|more[ _]info)$/, 'learn_more'],
  [/^(book|book[ _]now|reserve|reservar|agendar|reservar[ _]ahora)$/, 'book'],
  [/^(order|order[ _]online|pedir|fazer[ _]pedido|encomendar|pedir[ _]en[ _]l[ií]nea)$/, 'order'],
  [/^(buy|shop|comprar|compre[ _]agora|shop[ _]now|buy[ _]now)$/, 'buy'],
  [/^(sign[ _]?up|inscreva-se|cadastre-se|registrarse|reg[ií]strate)$/, 'sign_up'],
  [/^(call|call[ _]now|ligar|ligar[ _]agora|llamar|llamar[ _]ahora)$/, 'call'],
  [/^(get[ _]offer|ver[ _]oferta|obter[ _]oferta|obtener[ _]oferta)$/, 'get_offer'],
];

/**
 * Normalizes a call-to-action label or type ("Learn more", "LEARN_MORE",
 * "Saiba mais", "Reservar"...) to a `PostCta`. Unknown non-empty labels
 * become `other`; empty input gives undefined.
 */
export function normalizeCta(value: unknown): PostCta | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!v || v.length > 60) return undefined;
  for (const [re, cta] of CTA_RULES) if (re.test(v)) return cta;
  return 'other';
}

export function isHttpUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 2048) return false;
  return /^https?:\/\/[^\s]+$/i.test(value.trim());
}
