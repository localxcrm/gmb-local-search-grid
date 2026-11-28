import { useCallback, useEffect, useState } from 'react';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import {
  Button,
  Checkbox,
  Field,
  GlassCard,
  Icon,
  IconButton,
  Input,
  List,
  Section,
} from '@/components/ui';
import { t } from '@/lib/i18n';
import type { LlmProvider } from '@/lib/messaging/ai-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import {
  VISIBILITY_DEFAULT_RUNS,
  VISIBILITY_MAX_RUNS,
  type VisibilityCheck,
  type VisibilityStats,
} from '@/lib/messaging/visibility-messages';
import { formatDate, formatDateTime } from '@/lib/i18n/format';

export interface VisibilityToolProps {
  client: ModuleClient;
  /** Business name typed in the AI tab. */
  profileName: string;
  city: string;
  /** LLM providers with a saved key. */
  configured: readonly LlmProvider[];
  locked: boolean;
  download: (fileName: string, text: string) => void;
  now?: () => number;
}

function statsText(stats: VisibilityStats): string {
  if (stats.completed === 0) return t('aiVisibility.noAnswers');
  const base = t('aiVisibility.mentions', { mentions: stats.mentions, total: stats.completed });
  return stats.avgPosition === null
    ? base
    : `${base} · ${t('aiVisibility.avgPosition', { position: stats.avgPosition })}`;
}

function CheckResult({ check }: { check: VisibilityCheck }) {
  return (
    <GlassCard tone="inset" className="grid gap-2" data-testid="ai-visibility-result">
      <p className="text-caption text-ink-3 wrap-anywhere">
        {check.profileName} · {check.keyword} · {check.city} · {formatDateTime(check.createdAt)}
      </p>
      <p className="text-body font-semibold text-ink" data-testid="ai-visibility-overall">
        {statsText(check.overall)}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {/* Every check is in the local history: the report page reads it by its id. */}
        <PdfReportButton target={() => ({ ref: { kind: 'visibility', id: check.id } })} />
      </div>
      <ul className="grid gap-1 text-label text-ink-2">
        {check.providers.map((p) => (
          <li key={p.provider} data-provider={p.provider}>
            <span className="font-semibold text-ink">{t(`ai.provider.${p.provider}`)}</span>
            {p.model ? <span className="text-ink-3"> ({p.model})</span> : null}:{' '}
            {statsText(p.stats)}
            {p.stats.completed < p.stats.runs ? (
              <span className="text-warn">
                {' '}
                · {t('aiVisibility.failed', { count: p.stats.runs - p.stats.completed })}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {check.competitors.length > 0 ? (
        <div className="grid gap-1">
          <p className="ui-eyebrow">{t('aiVisibility.competitors')}</p>
          <ol
            className="grid list-decimal gap-0.5 pl-5 text-label text-ink"
            data-testid="ai-visibility-competitors"
          >
            {check.competitors.map((c) => (
              <li key={c.name} className="wrap-anywhere">
                {c.name}{' '}
                <span className="text-ink-3">
                  {t('aiVisibility.competitorStats', {
                    count: c.count,
                    total: check.overall.completed,
                    position: c.avgPosition,
                  })}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </GlassCard>
  );
}

/**
 * AI visibility check: how often the configured models name the business
 * when asked for recommendations for a keyword in a city.
 */
export function VisibilityTool({
  client,
  profileName,
  city: initialCity,
  configured,
  locked,
  download,
  now = Date.now,
}: VisibilityToolProps) {
  const [keyword, setKeyword] = useState('');
  const [city, setCity] = useState(initialCity);
  const [runs, setRuns] = useState(VISIBILITY_DEFAULT_RUNS);
  const [picked, setPicked] = useState<LlmProvider[] | null>(null);
  const [result, setResult] = useState<VisibilityCheck | null>(null);
  const [history, setHistory] = useState<VisibilityCheck[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCity((v) => v || initialCity);
  }, [initialCity]);

  const reload = useCallback(
    () => client.aiVisibility.list().then(setHistory, () => undefined),
    [client],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const providers = (picked ?? [...configured]).filter((p) => configured.includes(p));
  const calls = providers.length * runs;
  const canRun =
    !busy &&
    !locked &&
    providers.length > 0 &&
    profileName.trim() !== '' &&
    keyword.trim() !== '' &&
    city.trim() !== '';
  const fail = (err: unknown) =>
    setError(moduleErrorText('ai', err instanceof ModuleError ? err.code : 'internal_error'));

  async function run() {
    setBusy(true);
    setError(null);
    try {
      setResult(
        await client.aiVisibility.run({
          profileName: profileName.trim(),
          keyword: keyword.trim(),
          city: city.trim(),
          runs,
          providers,
        }),
      );
      void reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function exportAll() {
    try {
      const data = await client.aiVisibility.export();
      const stamp = new Date(now()).toISOString().slice(0, 10);
      download(`ai-visibility-${stamp}.json`, JSON.stringify(data, null, 2));
    } catch (err) {
      fail(err);
    }
  }

  return (
    <div className="grid gap-3" data-testid="ai-visibility-tool">
      <Notice tone="warn">
        <p data-testid="ai-visibility-disclaimer">{t('aiVisibility.disclaimer')}</p>
      </Notice>
      <GlassCard
        as="form"
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (canRun) void run();
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('aiVisibility.keyword')}>
            <Input
              name="visibility-keyword"
              value={keyword}
              maxLength={100}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </Field>
          <Field label={t('ai.city')}>
            <Input
              name="visibility-city"
              value={city}
              maxLength={120}
              onChange={(e) => setCity(e.target.value)}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <Field label={t('aiVisibility.runs', { max: VISIBILITY_MAX_RUNS })}>
            <Input
              name="visibility-runs"
              type="number"
              className="w-20"
              min={1}
              max={VISIBILITY_MAX_RUNS}
              value={runs}
              onChange={(e) =>
                setRuns(
                  Math.min(
                    VISIBILITY_MAX_RUNS,
                    Math.max(1, Math.round(Number(e.target.value) || 1)),
                  ),
                )
              }
            />
          </Field>
          {configured.length > 0 ? (
            // As tall as the field next to it, so the boxes sit on the line of the input.
            <div
              className="flex min-h-[34px] flex-wrap items-center gap-x-4 gap-y-1"
              role="group"
              aria-label={t('ai.provider')}
            >
              {configured.map((p) => (
                <Checkbox
                  key={p}
                  name={`visibility-provider-${p}`}
                  label={t(`ai.provider.${p}`)}
                  checked={providers.includes(p)}
                  onChange={(e) =>
                    setPicked(
                      e.target.checked ? [...providers, p] : providers.filter((x) => x !== p),
                    )
                  }
                />
              ))}
            </div>
          ) : null}
        </div>
        <p className="text-caption text-ink-3" data-testid="ai-visibility-calls">
          {t('aiVisibility.calls', { calls, name: profileName.trim() || '…' })}
        </p>
        <Button type="submit" variant="primary" loading={busy} disabled={!canRun}>
          {busy ? t('aiVisibility.running') : t('aiVisibility.run')}
        </Button>
      </GlassCard>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {result ? <CheckResult check={result} /> : null}

      <Section
        title={t('aiVisibility.history', { count: history.length })}
        level={3}
        actions={
          <>
            <Button size="sm" disabled={history.length === 0} onClick={() => void exportAll()}>
              {t('ai.export')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              tone="neutral"
              disabled={history.length === 0}
              onClick={() => void client.aiVisibility.clear().then(reload, () => undefined)}
            >
              {t('ai.clear')}
            </Button>
          </>
        }
      >
        {history.length === 0 ? (
          <p className="px-1 text-label text-ink-3">{t('aiVisibility.historyEmpty')}</p>
        ) : (
          <GlassCard padding="none">
            <List density="compact" data-testid="ai-visibility-history">
              {history.map((c) => (
                // The row opens the check; its report and delete buttons sit next to it, not inside it.
                <li key={c.id} className="ui-list__item" data-interactive="">
                  <button type="button" className="ui-list__action" onClick={() => setResult(c)}>
                    <span className="ui-list__content">
                      <span className="ui-list__title truncate">
                        {c.keyword} · {c.city} · {formatDate(c.createdAt)}
                      </span>
                      <span className="ui-list__meta">{statsText(c.overall)}</span>
                    </span>
                  </button>
                  <span className="ui-list__trail pr-3">
                    <PdfReportButton
                      testId="pdf-report-row"
                      target={() => ({ ref: { kind: 'visibility', id: c.id } })}
                    />
                    <IconButton
                      size="sm"
                      label={t('aiVisibility.deleteCheck', { keyword: c.keyword, city: c.city })}
                      onClick={() =>
                        void client.aiVisibility.delete(c.id).then(reload, () => undefined)
                      }
                    >
                      <Icon name="trash" size={14} />
                    </IconButton>
                  </span>
                </li>
              ))}
            </List>
          </GlassCard>
        )}
      </Section>
    </div>
  );
}
