import { afterEach, describe, expect, it } from 'vitest';
import {
  DICTIONARIES,
  LOCALES,
  getLocale,
  languageSettingOf,
  localeFromLanguageTag,
  resolveLocale,
  setLocale,
  t,
} from '.';
import { formatDecimal, formatNumber } from './format';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => setLocale('en'));

describe('locale resolution', () => {
  it('maps any Portuguese to pt-BR, any Spanish to es, the rest to English', () => {
    expect(localeFromLanguageTag('pt-BR')).toBe('pt-BR');
    expect(localeFromLanguageTag('pt-PT')).toBe('pt-BR');
    expect(localeFromLanguageTag('pt')).toBe('pt-BR');
    expect(localeFromLanguageTag('es')).toBe('es');
    expect(localeFromLanguageTag('es-MX')).toBe('es');
    expect(localeFromLanguageTag('es_419')).toBe('es');
    expect(localeFromLanguageTag('en-GB')).toBe('en');
    expect(localeFromLanguageTag('fr')).toBe('en');
    expect(localeFromLanguageTag('')).toBe('en');
    expect(localeFromLanguageTag(undefined)).toBe('en');
  });

  it('a pinned language wins over the browser; auto and unknown values follow it', () => {
    expect(resolveLocale('auto', 'pt-PT')).toBe('pt-BR');
    expect(resolveLocale('auto', 'es-MX')).toBe('es');
    expect(resolveLocale('auto', 'fr')).toBe('en');
    expect(resolveLocale('en', 'pt-BR')).toBe('en');
    expect(resolveLocale('es', 'fr-FR')).toBe('es');
    expect(resolveLocale('pt-BR', 'en-US')).toBe('pt-BR');
    expect(resolveLocale('de', 'es-AR')).toBe('es');
    expect(resolveLocale(undefined, 'pt')).toBe('pt-BR');
  });

  it('reads the setting from a stored settings record, defaulting to auto', () => {
    expect(languageSettingOf({ language: 'es' })).toBe('es');
    expect(languageSettingOf({ language: 'klingon' })).toBe('auto');
    expect(languageSettingOf({})).toBe('auto');
    expect(languageSettingOf(undefined)).toBe('auto');
  });

  it('t() and the formatters follow the current locale; English is the default', () => {
    expect(getLocale()).toBe('en');
    expect(t('options.title')).toBe('Settings');
    expect(formatDecimal(4.5, 1)).toBe('4.5');
    setLocale('pt-BR');
    expect(t('options.title')).toBe(DICTIONARIES['pt-BR']['options.title']);
    expect(formatDecimal(4.5, 1)).toBe('4,5');
    expect(formatNumber(12345)).toBe('12.345');
    setLocale('es');
    expect(t('options.title')).toBe(DICTIONARIES.es['options.title']);
  });
});

describe('dictionaries', () => {
  const keys = Object.keys(DICTIONARIES.en).sort();

  it.each(LOCALES)('%s has exactly the English keys', (locale) => {
    expect(Object.keys(DICTIONARIES[locale]).sort()).toEqual(keys);
  });

  it.each(LOCALES)('%s keeps the placeholders of every message', (locale) => {
    const dict = DICTIONARIES[locale];
    const wrong = keys.filter(
      (key) =>
        placeholders(dict[key as keyof typeof dict]).join() !==
        placeholders(DICTIONARIES.en[key as keyof typeof dict]).join(),
    );
    expect(wrong).toEqual([]);
  });

  it.each(LOCALES)('%s has no empty message', (locale) => {
    const dict = DICTIONARIES[locale];
    expect(keys.filter((key) => !dict[key as keyof typeof dict].trim())).toEqual([]);
  });
});
