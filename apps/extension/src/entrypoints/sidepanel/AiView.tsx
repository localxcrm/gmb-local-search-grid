import type { PlaceDetails } from '@gbp/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ImageTool } from '@/components/ai/ImageTool';
import { VisibilityTool } from '@/components/ai/VisibilityTool';
import { CopyButton } from '@/components/CopyButton';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import {
  Button,
  Field,
  GlassCard,
  Icon,
  IconButton,
  Input,
  List,
  ListItem,
  Section,
  Select,
  TabBar,
  Textarea,
  tabId,
  tabPanelId,
} from '@/components/ui';
import { parseSuggestions } from '@/lib/ai/suggestions';
import { t } from '@/lib/i18n';
import {
  AI_KINDS,
  FAQ_MAX,
  FAQ_MIN,
  LLM_PROVIDERS,
  OUTPUT_LIMITS,
  SOCIAL_NETWORKS,
  SUGGESTION_LIMITS,
  SUGGESTION_MAX,
  SUGGESTION_MIN,
  isSuggestionKind,
  type AiGenerateParams,
  type AiGeneration,
  type AiKind,
  type AiLanguage,
  type AiTone,
  type LlmProvider,
  type SocialNetwork,
} from '@/lib/messaging/ai-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { formatDateTime } from '@/lib/i18n/format';

/** A review handed over from Review Audit to answer with AI. */
export interface ReplySeed {
  text?: string;
  rating: number;
  /** Changes on each hand-over so the same review can be sent again. */
  nonce: number;
}

/** A generator picked from another view (the "Find more categories" shortcut). */
export interface KindPreset {
  kind: AiKind;
  nonce: number;
}

/** Distinct categories of the loaded results, most used first, minus the profile's own. */
export function competitorCategoriesOf(
  places: readonly PlaceDetails[],
  own: readonly string[],
  max = 20,
): string[] {
  const mine = new Set(own.map((c) => c.trim().toLowerCase()));
  const counts = new Map<string, { label: string; count: number }>();
  for (const place of places) {
    for (const category of new Set(place.categories.map((c) => c.trim()).filter(Boolean))) {
      const key = category.toLowerCase();
      if (mine.has(key)) continue;
      const entry = counts.get(key) ?? { label: category, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, max)
    .map((e) => e.label);
}

export interface AiViewProps {
  place: PlaceDetails | null;
  client: ModuleClient;
  vault: VaultStatus | null;
  openOptions: () => void;
  download: (fileName: string, text: string) => void;
  seed?: ReplySeed | null;
  /** Results loaded in the tab: only their category names are offered to the Category Finder. */
  places?: readonly PlaceDetails[];
  preset?: KindPreset | null;
  now?: () => number;
}

const list = (text: string) =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const AI_TOOLS = ['text', 'image', 'visibility'] as const;
export type AiTool = (typeof AI_TOOLS)[number];

const TONES: readonly AiTone[] = ['friendly', 'professional', 'apologetic'];
const LANGUAGES: readonly AiLanguage[] = ['auto', 'en', 'pt', 'es'];

/** Prefix of the ids that tie each tool tab to the panel under it. */
const TOOL_TABS = 'ai-tool';

function Choice<T extends string>({
  label,
  name,
  value,
  options,
  text,
  onChange,
}: {
  label: string;
  name: string;
  value: T;
  options: readonly T[];
  text: (v: T) => string;
  onChange: (v: T) => void;
}) {
  return (
    <Field label={label}>
      <Select name={name} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {text(o)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function Area({
  label,
  name,
  value,
  onChange,
  max,
  rows = 3,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  rows?: number;
}) {
  return (
    <Field label={label}>
      <Textarea
        name={name}
        rows={rows}
        value={value}
        maxLength={max}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

function Output({ gen }: { gen: AiGeneration }) {
  return (
    <GlassCard tone="inset" className="grid gap-2" data-testid="ai-output">
      <div className="flex items-center gap-2 text-caption text-ink-2">
        <span className="ui-num flex-none" data-testid="ai-chars">
          {t('ai.chars', { chars: gen.chars, limit: gen.limit })}
        </span>
        <span className="min-w-0 truncate">
          {gen.provider} · {gen.model}
        </span>
        <span className="ml-auto flex flex-none">
          <CopyButton value={gen.text} label={t(`ai.kind.${gen.kind}`)} />
        </span>
      </div>
      {gen.warnings.map((w) => (
        <Notice key={w} tone="warn">
          {t(`ai.warning.${w}`, { limit: gen.limit, min: FAQ_MIN })}
        </Notice>
      ))}
      {isSuggestionKind(gen.kind) ? (
        <>
          <ul className="grid gap-2" data-testid="ai-suggestions">
            {parseSuggestions(gen.kind, gen.text).map((s) => (
              <li key={s.name} className="flex items-start gap-2 text-label">
                <span className="min-w-0 flex-1 wrap-anywhere">
                  <span className="font-semibold text-ink">{s.name}</span>
                  {s.detail ? <span className="block text-ink-2">{s.detail}</span> : null}
                </span>
                <CopyButton
                  value={gen.kind === 'service_finder' && s.detail ? s.detail : s.name}
                  label={s.name}
                />
              </li>
            ))}
          </ul>
          <Notice tone="warn">
            <span data-testid="ai-suggestion-notice">
              {gen.kind === 'category_finder'
                ? t('ai.categoryNotice')
                : t('ai.serviceNotice', { limit: SUGGESTION_LIMITS.service_finder.detail })}
            </span>
          </Notice>
        </>
      ) : (
        <p className="text-body whitespace-pre-line text-ink wrap-anywhere">{gen.text}</p>
      )}
    </GlassCard>
  );
}

/**
 * AI generators. Runs in the service worker with the user's OpenAI or
 * Anthropic key (never through our backend); the last 20 generations stay in
 * this browser and can be exported (they are the user's own content).
 */
export function AiView({
  place,
  client,
  vault,
  openOptions,
  download,
  seed,
  places = [],
  preset,
  now = Date.now,
}: AiViewProps) {
  const configured = LLM_PROVIDERS.filter((p) => vault?.configured.some((c) => c.provider === p));
  const locked = Boolean(vault?.pinEnabled && vault.locked);
  const [tool, setTool] = useState<AiTool>('text');
  const [kind, setKind] = useState<AiKind>('post');
  const [provider, setProvider] = useState<LlmProvider | ''>('');
  const [tone, setTone] = useState<AiTone>('friendly');
  const [language, setLanguage] = useState<AiLanguage>('auto');
  const [name, setName] = useState(place?.name ?? '');
  const [categories, setCategories] = useState(place?.categories.join(', ') ?? '');
  const [city, setCity] = useState('');
  const [services, setServices] = useState('');
  const [brief, setBrief] = useState('');
  const [review, setReview] = useState('');
  const [rating, setRating] = useState(5);
  const [website, setWebsite] = useState('');
  const [competitors, setCompetitors] = useState('');
  const [faqCount, setFaqCount] = useState(6);
  const [competitorCategories, setCompetitorCategories] = useState('');
  const [suggestionCount, setSuggestionCount] = useState(8);
  const [network, setNetwork] = useState<SocialNetwork>('facebook');
  const [result, setResult] = useState<AiGeneration | null>(null);
  const [history, setHistory] = useState<AiGeneration[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Follow the profile open in the tab. Keyed on the identity of the place, so what the
  // user typed is kept while the same profile stays open, and nothing of one business is
  // left in the form (and sent to the provider) once the tab shows another one.
  const placeRef = useRef(place);
  placeRef.current = place;
  const placeKey = place ? `${place.cid ?? ''}|${place.placeId ?? ''}|${place.name}` : null;
  const filledFor = useRef(placeKey);
  useEffect(() => {
    const current = placeRef.current;
    if (!current || placeKey === filledFor.current) return;
    const previous = filledFor.current;
    filledFor.current = placeKey;
    if (previous === null) {
      // The first profile of this panel: only what is still empty is filled.
      setName((v) => v || current.name);
      setCategories((v) => v || current.categories.join(', '));
      return;
    }
    setName(current.name);
    setCategories(current.categories.join(', '));
    setCity('');
    setServices('');
    setWebsite('');
  }, [placeKey]);

  // A review sent from Review Audit.
  useEffect(() => {
    if (!seed) return;
    setTool('text');
    setKind('review_reply');
    setReview(seed.text ?? '');
    setRating(seed.rating);
    if (seed.rating <= 2) setTone('apologetic');
  }, [seed]);

  // A generator chosen elsewhere (Audit: "Find more categories").
  useEffect(() => {
    if (!preset) return;
    setTool('text');
    setKind(preset.kind);
  }, [preset]);

  const reloadHistory = useCallback(
    () => client.ai.history().then(setHistory, () => undefined),
    [client],
  );
  useEffect(() => {
    void reloadHistory();
  }, [reloadHistory]);

  const chosen = provider && configured.includes(provider) ? provider : configured[0];
  const hasOpenAi = Boolean(vault?.configured.some((c) => c.provider === 'openai'));
  const profile = name.trim()
    ? {
        name: name.trim(),
        categories: list(categories).slice(0, 20),
        ...(city.trim() ? { city: city.trim() } : {}),
        ...(list(services).length ? { services: list(services).slice(0, 30) } : {}),
      }
    : null;
  const canRun = Boolean(chosen) && !locked && name.trim() !== '' && !busy;

  const showCompetitorNames = kind !== 'review_reply' && !isSuggestionKind(kind);
  const loadedCategories = competitorCategoriesOf(places, list(categories));

  async function generate() {
    setBusy(true);
    setError(null);
    const params: AiGenerateParams = {
      kind,
      ...(chosen ? { provider: chosen } : {}),
      profile: profile ?? { name: name.trim(), categories: [] },
      tone,
      language,
      ...(brief.trim() ? { brief: brief.trim() } : {}),
      ...(kind === 'review_reply' ? { review: { text: review, rating } } : {}),
      ...((kind === 'description' || kind === 'faq') && website.trim()
        ? { websiteText: website }
        : {}),
      ...(showCompetitorNames && list(competitors).length
        ? { competitors: list(competitors).slice(0, 10) }
        : {}),
      ...(kind === 'faq' ? { faqCount } : {}),
      ...(kind === 'category_finder' && list(competitorCategories).length
        ? { competitorCategories: list(competitorCategories).slice(0, 40) }
        : {}),
      ...(isSuggestionKind(kind) ? { suggestionCount } : {}),
      ...(kind === 'social_post' ? { network } : {}),
    };
    try {
      setResult(await client.ai.generate(params));
      void reloadHistory();
    } catch (err) {
      setError(moduleErrorText('ai', err instanceof ModuleError ? err.code : 'internal_error'));
    } finally {
      setBusy(false);
    }
  }

  async function exportHistory() {
    try {
      const data = await client.ai.exportHistory();
      const stamp = new Date(now()).toISOString().slice(0, 10);
      download(`ai-generations-${stamp}.json`, JSON.stringify(data, null, 2));
    } catch (err) {
      setError(moduleErrorText('ai', err instanceof ModuleError ? err.code : 'internal_error'));
    }
  }

  return (
    <section className="grid gap-3" aria-labelledby="ai-title">
      <header className="grid gap-1 px-1">
        <h2 id="ai-title" className="text-title font-semibold tracking-tight text-ink">
          {t('ai.title')}
        </h2>
        <p className="text-label text-ink-2">{t('ai.intro')}</p>
      </header>
      {configured.length === 0 ? (
        <Notice
          tone="warn"
          actions={
            <Button size="sm" onClick={openOptions}>
              {t('geogrid.openKeys')}
            </Button>
          }
        >
          <p data-testid="ai-no-key">{t('ai.needsKey')}</p>
        </Notice>
      ) : locked ? (
        <Notice tone="warn">{t('byok.error.vault_locked')}</Notice>
      ) : null}

      <TabBar
        label={t('ai.tool')}
        idPrefix={TOOL_TABS}
        variant="fill"
        items={AI_TOOLS.map((id) => ({ id, label: t(`ai.tool.${id}`) }))}
        value={tool}
        onChange={setTool}
      />

      <div
        role="tabpanel"
        id={tabPanelId(TOOL_TABS, tool)}
        aria-labelledby={tabId(TOOL_TABS, tool)}
        className="grid gap-3"
      >
        <GlassCard
          as="form"
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (tool === 'text' && canRun) void generate();
          }}
        >
          {tool === 'text' ? (
            <div className="grid grid-cols-2 gap-2">
              <Choice
                label={t('ai.kind')}
                name="kind"
                value={kind}
                options={AI_KINDS}
                text={(k) => t(`ai.kind.${k}`)}
                onChange={setKind}
              />
              {configured.length > 0 ? (
                <Choice
                  label={t('ai.provider')}
                  name="provider"
                  value={chosen as LlmProvider}
                  options={configured}
                  text={(p) => t(`ai.provider.${p}`)}
                  onChange={setProvider}
                />
              ) : null}
              <Choice
                label={t('ai.tone')}
                name="tone"
                value={tone}
                options={TONES}
                text={(x) => t(`ai.tone.${x}`)}
                onChange={setTone}
              />
              <Choice
                label={t('ai.language')}
                name="language"
                value={language}
                options={LANGUAGES}
                text={(x) => t(`ai.language.${x}`)}
                onChange={setLanguage}
              />
            </div>
          ) : null}

          <Section kind="eyebrow" title={t('ai.profile')} level={3} card={{ tone: 'inset' }}>
            <Field label={t('ai.name')}>
              <Input
                name="name"
                value={name}
                maxLength={300}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label={t('ai.categories')}>
              <Input
                name="categories"
                value={categories}
                maxLength={1000}
                onChange={(e) => setCategories(e.target.value)}
              />
            </Field>
            {/* Side by side only where the longer label still fits on one line. */}
            <div className="grid gap-2 min-[440px]:grid-cols-2">
              <Field label={t('ai.city')}>
                <Input
                  name="city"
                  value={city}
                  maxLength={120}
                  onChange={(e) => setCity(e.target.value)}
                />
              </Field>
              <Field label={t('ai.services')}>
                <Input
                  name="services"
                  value={services}
                  maxLength={1000}
                  onChange={(e) => setServices(e.target.value)}
                />
              </Field>
            </div>
          </Section>

          {tool === 'text' ? (
            <>
              {kind === 'review_reply' ? (
                <>
                  <Area
                    label={t('ai.review')}
                    name="review"
                    value={review}
                    onChange={setReview}
                    max={10_000}
                  />
                  <Field label={t('ai.rating')}>
                    <Select
                      name="rating"
                      value={rating}
                      onChange={(e) => setRating(Number(e.target.value))}
                    >
                      {[5, 4, 3, 2, 1].map((r) => (
                        <option key={r} value={r}>
                          {r}★
                        </option>
                      ))}
                    </Select>
                  </Field>
                </>
              ) : null}
              {kind === 'description' || kind === 'faq' ? (
                <Area
                  label={t('ai.website')}
                  name="website"
                  value={website}
                  onChange={setWebsite}
                  max={20_000}
                />
              ) : null}
              {showCompetitorNames ? (
                <Field label={t('ai.competitors')}>
                  <Input
                    name="competitors"
                    value={competitors}
                    maxLength={2000}
                    onChange={(e) => setCompetitors(e.target.value)}
                  />
                </Field>
              ) : null}
              {kind === 'faq' ? (
                <Field label={t('ai.faqCount', { min: FAQ_MIN, max: FAQ_MAX })}>
                  <Input
                    name="faq-count"
                    type="number"
                    className="w-24"
                    min={FAQ_MIN}
                    max={FAQ_MAX}
                    value={faqCount}
                    onChange={(e) =>
                      setFaqCount(
                        Math.min(
                          FAQ_MAX,
                          Math.max(FAQ_MIN, Math.round(Number(e.target.value) || FAQ_MIN)),
                        ),
                      )
                    }
                  />
                </Field>
              ) : null}
              {kind === 'category_finder' ? (
                <div className="grid gap-2">
                  <Field label={t('ai.competitorCategories')}>
                    <Input
                      name="competitor-categories"
                      value={competitorCategories}
                      maxLength={3000}
                      onChange={(e) => setCompetitorCategories(e.target.value)}
                    />
                  </Field>
                  {loadedCategories.length > 0 ? (
                    <Button
                      size="sm"
                      className="max-w-full justify-self-start"
                      data-testid="ai-fill-categories"
                      onClick={() => setCompetitorCategories(loadedCategories.join(', '))}
                    >
                      <span className="min-w-0 truncate">
                        {t('ai.competitorCategoriesFill', { count: places.length })}
                      </span>
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {isSuggestionKind(kind) ? (
                <Field
                  label={t('ai.suggestionCount', { min: SUGGESTION_MIN, max: SUGGESTION_MAX })}
                >
                  <Input
                    name="suggestion-count"
                    type="number"
                    className="w-24"
                    min={SUGGESTION_MIN}
                    max={SUGGESTION_MAX}
                    value={suggestionCount}
                    onChange={(e) =>
                      setSuggestionCount(
                        Math.min(
                          SUGGESTION_MAX,
                          Math.max(
                            SUGGESTION_MIN,
                            Math.round(Number(e.target.value) || SUGGESTION_MIN),
                          ),
                        ),
                      )
                    }
                  />
                </Field>
              ) : null}
              {kind === 'social_post' ? (
                <Choice
                  label={t('ai.network')}
                  name="network"
                  value={network}
                  options={SOCIAL_NETWORKS}
                  text={(n) => t(`ai.network.${n}`)}
                  onChange={setNetwork}
                />
              ) : null}
              <Area
                label={kind === 'social_post' ? t('ai.topic') : t('ai.brief')}
                name="brief"
                value={brief}
                onChange={setBrief}
                max={1500}
              />
              <p className="text-caption text-ink-3">
                {t('ai.limit', { limit: OUTPUT_LIMITS[kind] })}
              </p>
              <Button
                type="submit"
                variant="primary"
                iconStart={<Icon name="ai" size={14} />}
                loading={busy}
                disabled={!canRun}
              >
                {busy ? t('ai.generating') : t('ai.generate')}
              </Button>
            </>
          ) : null}
        </GlassCard>

        {tool === 'image' ? (
          <ImageTool
            client={client}
            profile={profile}
            openAi={hasOpenAi}
            locked={locked}
            openOptions={openOptions}
          />
        ) : null}

        {tool === 'visibility' ? (
          <VisibilityTool
            client={client}
            profileName={name}
            city={city}
            configured={configured}
            locked={locked}
            download={download}
            now={now}
          />
        ) : null}

        {tool === 'text' && error ? <Notice tone="error">{error}</Notice> : null}
        {tool === 'text' && result ? <Output gen={result} /> : null}

        {tool === 'text' ? (
          <Section
            title={t('ai.history', { count: history.length })}
            level={3}
            actions={
              <>
                <Button
                  size="sm"
                  disabled={history.length === 0}
                  onClick={() => void exportHistory()}
                >
                  {t('ai.export')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  tone="neutral"
                  disabled={history.length === 0}
                  onClick={() => void client.ai.clearHistory().then(reloadHistory, () => undefined)}
                >
                  {t('ai.clear')}
                </Button>
              </>
            }
          >
            {history.length === 0 ? (
              <p className="px-1 text-label text-ink-3">{t('ai.historyEmpty')}</p>
            ) : (
              <GlassCard padding="none">
                <List density="compact" data-testid="ai-history">
                  {history.map((g) => {
                    const kindName = t(`ai.kind.${g.kind}`);
                    const date = formatDateTime(g.createdAt);
                    return (
                      <ListItem
                        key={g.id}
                        meta={
                          <span className="ui-num">
                            {kindName} · {date} · {g.chars}/{g.limit}
                          </span>
                        }
                        trail={
                          <>
                            <CopyButton value={g.text} label={kindName} />
                            <IconButton
                              size="sm"
                              label={t('ai.deleteGeneration', { kind: kindName, date })}
                              onClick={() =>
                                void client.ai
                                  .deleteGeneration(g.id)
                                  .then(reloadHistory, () => undefined)
                              }
                            >
                              <Icon name="trash" size={14} />
                            </IconButton>
                          </>
                        }
                      >
                        <span className="line-clamp-2 text-label whitespace-pre-line text-ink wrap-anywhere">
                          {g.text}
                        </span>
                      </ListItem>
                    );
                  })}
                </List>
              </GlassCard>
            )}
          </Section>
        ) : null}
      </div>
    </section>
  );
}
