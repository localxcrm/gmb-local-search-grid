import { useEffect, useState, type ReactNode } from 'react';
import { errorText } from '@/components/keys/messages';
import { Field, Input, Notice, Section, Select, Switch } from '@/components/ui';
import { LANGUAGE_SETTINGS, LOCALE_NAMES, t } from '@/lib/i18n';
import type { StorageAreaLike } from '@/lib/platform';
import { BASE_MAP_PROVIDER } from '@/components/map/provider';
import {
  BASE_MAP_MODES,
  LIST_CATEGORIES_MODES,
  MAX_COLLECT_POSTS_LIMIT,
  MAX_COLLECT_REVIEWS_LIMIT,
  MAX_KEYWORD_LENGTH,
  MIN_COLLECT_LIMIT,
  loadSettings,
  saveSettings,
  type Settings,
  type SettingsPatch,
} from '@/lib/settings';
import { SavedFlag } from './SavedFlag';

/**
 * "General" preferences, persisted in the given storage area (chrome.storage.sync).
 * `children` are more fields of the same card, each with its own storage.
 */
export function GeneralSettings({
  area,
  children,
}: {
  area: StorageAreaLike;
  children?: ReactNode;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [keyword, setKeyword] = useState('');
  const [saved, setSaved] = useState(false);
  // The storage did not answer (reading) or refused the change (saving).
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadSettings(area).then(
      (s) => {
        if (cancelled) return;
        setSettings(s);
        setKeyword(s.defaultKeyword);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [area]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 1500);
    return () => clearTimeout(timer);
  }, [saved]);

  const failure = failed ? (
    <Notice tone="error" data-testid="general-error">
      {errorText('internal_error')}
    </Notice>
  ) : null;

  if (!settings) {
    return failure ? (
      <Section size="lg" title={t('options.general')} titleId="general-title" card>
        {failure}
      </Section>
    ) : null;
  }

  const update = (patch: SettingsPatch) => {
    setFailed(false);
    saveSettings(area, patch).then(
      (next) => {
        setSettings(next);
        setKeyword(next.defaultKeyword);
        setSaved(true);
      },
      // Nothing was stored; what the user typed stays in its field to be tried again.
      () => setFailed(true),
    );
  };

  return (
    <Section
      size="lg"
      title={t('options.general')}
      titleId="general-title"
      actions={<SavedFlag shown={saved} />}
      card
    >
      <div className="grid gap-4">
        {failure}
        <Field label={t('options.language')} hint={t('options.languageHelp')} htmlFor="language">
          <Select
            name="language"
            value={settings.language}
            onChange={(e) => {
              const language = LANGUAGE_SETTINGS.find((l) => l === e.target.value);
              if (language) update({ language });
            }}
          >
            {LANGUAGE_SETTINGS.map((language) => (
              <option
                key={language}
                value={language}
                lang={language === 'auto' ? undefined : language}
              >
                {language === 'auto' ? t('options.language.auto') : LOCALE_NAMES[language]}
              </option>
            ))}
          </Select>
        </Field>

        <Switch
          layout="row"
          name="enabled"
          label={t('options.enabled')}
          hint={t('options.enabledHelp')}
          checked={settings.enabled}
          onChange={(e) => update({ enabled: e.target.checked })}
        />
        <Switch
          layout="row"
          name="clickOnly"
          label={t('options.clickOnly')}
          hint={t('options.clickOnlyHelp')}
          checked={settings.clickOnly}
          onChange={(e) => update({ clickOnly: e.target.checked })}
        />

        <hr className="ui-divider" />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            update({ defaultKeyword: keyword });
          }}
        >
          <Field
            label={t('options.defaultKeyword')}
            hint={t('options.defaultKeywordHelp')}
            htmlFor="defaultKeyword"
          >
            <Input
              name="defaultKeyword"
              maxLength={MAX_KEYWORD_LENGTH}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onBlur={() => {
                if (keyword !== settings.defaultKeyword) update({ defaultKeyword: keyword });
              }}
            />
          </Field>
        </form>

        <Section kind="eyebrow" level={3} title={t('options.collect')}>
          <div className="grid grid-cols-2 items-end gap-3">
            {(
              [
                ['collectReviewsLimit', 'options.collectReviews', MAX_COLLECT_REVIEWS_LIMIT],
                ['collectPostsLimit', 'options.collectPosts', MAX_COLLECT_POSTS_LIMIT],
              ] as const
            ).map(([name, label, max]) => (
              <Field key={name} label={t(label, { max })}>
                <Input
                  name={name}
                  type="number"
                  min={MIN_COLLECT_LIMIT}
                  max={max}
                  step={10}
                  defaultValue={settings[name]}
                  key={settings[name]}
                  onBlur={(e) => {
                    const value = Number(e.target.value);
                    if (Number.isFinite(value) && value !== settings[name]) {
                      update({ [name]: value });
                    }
                  }}
                />
              </Field>
            ))}
          </div>
          <p className="text-label text-ink-3">{t('options.collectHelp')}</p>
        </Section>

        <Field
          label={t('options.listCategories')}
          hint={t('options.listCategoriesHelp')}
          htmlFor="listCategories"
        >
          <Select
            name="listCategories"
            value={settings.listCategories}
            onChange={(e) => {
              const mode = LIST_CATEGORIES_MODES.find((m) => m === e.target.value);
              if (mode) update({ listCategories: mode });
            }}
          >
            {LIST_CATEGORIES_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(`options.listCategories.${mode}`)}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={t('options.baseMap')}
          htmlFor="baseMap"
          hint={
            <span data-testid="base-map-disclosure">
              {t(
                BASE_MAP_PROVIDER.kind === 'public'
                  ? 'options.baseMapHelpPublic'
                  : 'options.baseMapHelpOwn',
                { provider: BASE_MAP_PROVIDER.name, host: BASE_MAP_PROVIDER.host },
              )}
            </span>
          }
        >
          <Select
            name="baseMap"
            value={settings.baseMap}
            onChange={(e) => {
              const mode = BASE_MAP_MODES.find((m) => m === e.target.value);
              if (mode) update({ baseMap: mode });
            }}
          >
            {BASE_MAP_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(`options.baseMap.${mode}`)}
              </option>
            ))}
          </Select>
        </Field>

        {children}
      </div>
    </Section>
  );
}
