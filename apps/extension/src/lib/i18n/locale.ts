/**
 * Which language the UI speaks. Kept free of imports (no dictionary, no Zod, no
 * `browser`) so the content scripts can use it without carrying the string table.
 *
 * The extension follows the browser language: any `pt-*` (pt-PT included) uses
 * Brazilian Portuguese, any `es-*` uses Spanish, everything else English. The
 * "Language" setting can pin one of them instead.
 */
export const LOCALES = ['en', 'pt-BR', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

/** Values of the "Language" setting: `auto` follows the browser. */
export const LANGUAGE_SETTINGS = ['auto', ...LOCALES] as const;
export type LanguageSetting = (typeof LANGUAGE_SETTINGS)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/** Each language by its own name, the same in every locale (the "Language" setting lists them). */
export const LOCALE_NAMES: Readonly<Record<Locale, string>> = {
  en: 'English',
  'pt-BR': 'Português (Brasil)',
  es: 'Español',
};

/** Maps a BCP 47 tag of the browser ("pt-PT", "es_MX", "fr") to a supported locale. */
export function localeFromLanguageTag(tag: string | null | undefined): Locale {
  const primary = (tag ?? '').trim().toLowerCase().split(/[-_]/)[0];
  if (primary === 'pt') return 'pt-BR';
  if (primary === 'es') return 'es';
  return 'en';
}

/** The locale for a setting: a pinned one wins, `auto` (or anything unknown) follows the browser. */
export function resolveLocale(
  setting: LanguageSetting | string | null | undefined,
  uiLanguage: string | null | undefined,
): Locale {
  if ((LOCALES as readonly string[]).includes(setting ?? '')) return setting as Locale;
  return localeFromLanguageTag(uiLanguage);
}

/** The browser UI language: `i18n.getUILanguage()` in the extension, `navigator.language` otherwise. */
export function browserUiLanguage(): string {
  try {
    const api = (globalThis as { chrome?: { i18n?: { getUILanguage?: () => string } } }).chrome
      ?.i18n;
    const fromApi = api?.getUILanguage?.();
    if (fromApi) return fromApi;
  } catch {
    // Not in an extension context (tests, design gallery).
  }
  return typeof navigator === 'undefined' ? DEFAULT_LOCALE : navigator.language || DEFAULT_LOCALE;
}

let current: Locale = DEFAULT_LOCALE;

/** The locale every `t()` and formatter of this page uses. English until a surface sets it. */
export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  current = locale;
}

/**
 * The language setting as stored in the settings record (`chrome.storage.sync`),
 * read without the settings schema so the content scripts stay small. Anything
 * unknown is `auto`.
 */
export function languageSettingOf(settingsRecord: unknown): LanguageSetting {
  const value = (settingsRecord as { language?: unknown } | null | undefined)?.language;
  return (LANGUAGE_SETTINGS as readonly unknown[]).includes(value)
    ? (value as LanguageSetting)
    : 'auto';
}

/**
 * Default language code of the searches sent to DataForSEO (Geogrid, audits,
 * Local Scan): the language of the UI, which the user can still change per run.
 */
export function defaultSearchLanguage(): 'en' | 'pt' | 'es' {
  const locale = getLocale();
  return locale === 'pt-BR' ? 'pt' : locale;
}
