import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCALES, hasMessage, setLocale, t, type MessageKey } from '../i18n';
import { CONTENT_STRINGS, ct, type ContentMessageKey } from './strings';

const keys = Object.keys(CONTENT_STRINGS.en) as ContentMessageKey[];

describe('content strings', () => {
  afterEach(() => setLocale('en'));

  it('every value equals the one in lib/i18n, in every locale', () => {
    expect(keys.length).toBeGreaterThan(0);
    for (const locale of LOCALES) {
      setLocale(locale);
      expect(Object.keys(CONTENT_STRINGS[locale]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(hasMessage(key), key).toBe(true);
        expect(CONTENT_STRINGS[locale][key], `${locale} ${key}`).toBe(t(key as MessageKey));
      }
    }
  });

  it('fills placeholders like t()', () => {
    const params = { name: 'Alpha', section: 'Reviews', count: 3 };
    for (const locale of LOCALES) {
      setLocale(locale);
      for (const key of keys) expect(ct(key, params)).toBe(t(key as MessageKey, params));
    }
  });

  it('the modules drawn in the page do not import the full string table', () => {
    for (const file of [
      '../ui/badges.ts',
      '../ui/shadow.ts',
      './mounts.ts',
      './controller.ts',
      '../i18n/init.ts',
    ]) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(
        /from '(\.\.?\/)+(lib\/)?i18n(\/(index|en|en-extra|pt-BR|es|format))?'/,
      );
    }
  });
});
