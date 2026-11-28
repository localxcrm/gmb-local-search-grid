import { browser } from 'wxt/browser';
import {
  browserUiLanguage,
  getLocale,
  languageSettingOf,
  resolveLocale,
  setLocale,
  type Locale,
} from './locale';

/**
 * Locale bootstrap of each surface (side panel, options, report page, content
 * scripts, service worker). Reads the "Language" setting straight from the
 * settings record in `chrome.storage.sync`, without the settings schema, so the
 * content bundles stay small. Never throws: without storage it follows the browser.
 */

const SETTINGS_KEY = 'settings';

async function readLocale(): Promise<Locale> {
  let setting: unknown;
  try {
    const items = await browser.storage.sync.get(SETTINGS_KEY);
    setting = items[SETTINGS_KEY];
  } catch {
    setting = undefined;
  }
  return resolveLocale(languageSettingOf(setting), browserUiLanguage());
}

function applyToDocument(locale: Locale): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    // Content scripts share the page's document: only extension pages get `lang`.
    if (location.protocol === 'chrome-extension:') document.documentElement.lang = locale;
  }
}

/** Resolves and sets the locale of this context. Call before the first render. */
export async function initLocale(): Promise<Locale> {
  const locale = await readLocale();
  setLocale(locale);
  applyToDocument(locale);
  return locale;
}

/**
 * Calls `onChange` after the locale of this context changed because the
 * setting changed (options page). Returns the unsubscribe function.
 */
export function watchLocale(onChange: (locale: Locale) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'sync' || !(SETTINGS_KEY in changes)) return;
    const next = resolveLocale(
      languageSettingOf(changes[SETTINGS_KEY]?.newValue),
      browserUiLanguage(),
    );
    if (next === getLocale()) return;
    setLocale(next);
    applyToDocument(next);
    onChange(next);
  };
  try {
    browser.storage.onChanged.addListener(listener);
  } catch {
    return () => undefined;
  }
  return () => browser.storage.onChanged.removeListener(listener);
}
