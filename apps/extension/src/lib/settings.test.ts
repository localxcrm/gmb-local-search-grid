import { describe, expect, it } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import {
  DEFAULT_SETTINGS,
  MAX_KEYWORD_LENGTH,
  SETTINGS_KEY,
  loadSettings,
  migrateSettings,
  saveSettings,
} from './settings';

describe('settings', () => {
  it('defaults when nothing is stored', async () => {
    expect(await loadSettings(createStorageArea())).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({
      version: 1,
      enabled: true,
      clickOnly: false,
      defaultKeyword: '',
      collectReviewsLimit: 2000,
      collectPostsLimit: 300,
      listCategories: 'all',
      baseMap: 'public',
      language: 'auto',
    });
  });

  it('keeps the language choice, defaulting a missing or unknown one to auto', async () => {
    expect(migrateSettings({ language: 'pt-BR' }).language).toBe('pt-BR');
    expect(migrateSettings({ language: 'fr' }).language).toBe('auto');
    expect(migrateSettings({ enabled: false }).language).toBe('auto');
    const area = createStorageArea();
    expect((await saveSettings(area, { language: 'es' })).language).toBe('es');
    expect((await loadSettings(area)).language).toBe('es');
    expect((await saveSettings(area, { baseMap: 'none' })).language).toBe('es');
  });

  it('keeps the list and base map choices, defaulting unknown values', async () => {
    // A record saved before these settings existed gets the defaults.
    expect(
      migrateSettings({
        version: 1,
        enabled: true,
        clickOnly: false,
        defaultKeyword: '',
        collectReviewsLimit: 2000,
        collectPostsLimit: 300,
      }),
    ).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings({ listCategories: 'primary', baseMap: 'none' })).toMatchObject({
      listCategories: 'primary',
      baseMap: 'none',
    });
    expect(migrateSettings({ listCategories: 'everything', baseMap: 'satellite' })).toEqual(
      DEFAULT_SETTINGS,
    );
    const area = createStorageArea();
    expect(await saveSettings(area, { listCategories: 'off' })).toMatchObject({
      listCategories: 'off',
      baseMap: 'public',
    });
    expect(await saveSettings(area, { baseMap: 'none' })).toMatchObject({
      listCategories: 'off',
      baseMap: 'none',
    });
  });

  it('keeps the "Load all" limits within bounds', async () => {
    // A record saved before the limits existed gets the defaults.
    expect(
      migrateSettings({ version: 1, enabled: true, clickOnly: false, defaultKeyword: '' }),
    ).toEqual(DEFAULT_SETTINGS);
    expect(
      migrateSettings({ collectReviewsLimit: 99_999_999, collectPostsLimit: 1 }),
    ).toMatchObject({ collectReviewsLimit: 10_000, collectPostsLimit: 10 });
    expect(migrateSettings({ collectReviewsLimit: '500', collectPostsLimit: NaN })).toEqual(
      DEFAULT_SETTINGS,
    );
    const area = createStorageArea();
    expect(await saveSettings(area, { collectReviewsLimit: 750.4 })).toMatchObject({
      collectReviewsLimit: 750,
      collectPostsLimit: 300,
    });
    expect(await saveSettings(area, { collectPostsLimit: 5000 })).toMatchObject({
      collectReviewsLimit: 750,
      collectPostsLimit: 2000,
    });
  });

  it('migrates unversioned and future records field by field', () => {
    expect(migrateSettings({ enabled: false, defaultKeyword: '  pizza   near me ' })).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      defaultKeyword: 'pizza near me',
    });
    expect(migrateSettings({ version: 9, clickOnly: true, extra: 1 })).toEqual({
      ...DEFAULT_SETTINGS,
      clickOnly: true,
    });
  });

  it('drops invalid fields and garbage', () => {
    expect(migrateSettings({ enabled: 'yes', clickOnly: 1 })).toEqual(DEFAULT_SETTINGS);
    for (const raw of [null, 42, 'x', [true]])
      expect(migrateSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it('saves a patch at the current version', async () => {
    const area = createStorageArea({ [SETTINGS_KEY]: { enabled: false } });
    const saved = await saveSettings(area, { clickOnly: true, defaultKeyword: 'x'.repeat(500) });
    expect(saved).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      clickOnly: true,
      defaultKeyword: 'x'.repeat(MAX_KEYWORD_LENGTH),
    });
    expect(area.data.get(SETTINGS_KEY)).toEqual(saved);
  });

  it('returns defaults when storage throws', async () => {
    const area = createStorageArea();
    area.get = () => Promise.reject(new Error('boom'));
    expect(await loadSettings(area)).toEqual(DEFAULT_SETTINGS);
  });
});
