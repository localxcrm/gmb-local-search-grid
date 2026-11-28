import { en } from './en';
import { es } from './es';
import { getLocale, type Locale } from './locale';
import { ptBR } from './pt-BR';

export * from './locale';

export type MessageKey = keyof typeof en;

/** A translation: every key of the English dictionary, nothing more (a missing key fails `tsc`). */
export type Dictionary = Readonly<Record<MessageKey, string>>;

export const DICTIONARIES: Readonly<Record<Locale, Dictionary>> = {
  en,
  'pt-BR': ptBR,
  es,
};

/** True when `key` is a known message (for keys built at runtime, like error codes). */
export function hasMessage(key: string): key is MessageKey {
  return Object.hasOwn(en, key);
}

/** Replaces each `{name}` of `text` by `params.name`. */
export function fill(text: string, params?: Record<string, string | number>): string {
  if (!params) return text;
  let out = text;
  for (const [name, value] of Object.entries(params)) {
    out = out.replaceAll(`{${name}}`, String(value));
  }
  return out;
}

/** The message `key` in the locale of this page (see `setLocale`), English when missing. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const text = DICTIONARIES[getLocale()][key] ?? en[key];
  return fill(text, params);
}
