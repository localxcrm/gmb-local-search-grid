import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import { ScanResults, pointKey } from '@/components/geogrid/ScanResults';
import type { MapPin } from '@/components/map/map-model';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  Field,
  GlassCard,
  Icon,
  List,
  ListItem,
  Section,
  Select,
  type DataTableColumn,
} from '@/components/ui';
import { scanRadiusText } from '@/lib/geogrid/radius';
import { compareScans, scanTimeline, type ScanComparison } from '@/lib/history/compare';
import { exportFileName } from '@/lib/history/exchange';
import { formatRankMetric, formatShare } from '@/lib/history/metrics';
import { keywordKey, placeKey, type ScanRecord, type ScanSummary } from '@/lib/history/schema';
import { t } from '@/lib/i18n';
import type { HistoryFacets } from '@/lib/messaging/history-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import { formatDate, formatDateTime, formatDecimal } from '@/lib/i18n/format';

export interface HistoryViewProps {
  client: ModuleClient;
  download: (fileName: string, text: string) => void;
  now?: () => number;
  readFile?: (file: File) => Promise<string>;
}

const dateText = (ms: number) => formatDateTime(ms);
const groupKey = (s: ScanSummary) => `${placeKey(s.place)}|${keywordKey(s.keyword)}`;
const errorText = (err: unknown) =>
  moduleErrorText('history', err instanceof ModuleError ? err.code : 'internal_error');

function signed(value: number | null, digits: number, suffix = ''): string {
  if (value === null) return '—';
  const v = formatDecimal(value, digits);
  return `${value > 0 ? '+' : ''}${v}${suffix}`;
}

const titleCls = 'text-title font-semibold tracking-tight break-words';

type TimelineEntry = ReturnType<typeof scanTimeline>[number];

/** Built on each render: the headers follow the UI language. */
function timelineColumns(): ReadonlyArray<DataTableColumn<TimelineEntry>> {
  return [
    {
      id: 'date',
      header: t('history.date'),
      rowHeader: true,
      cell: (e) => <span data-timeline-row={e.id}>{formatDate(e.createdAt)}</span>,
    },
    {
      id: 'arp',
      header: t('results.avgRank'),
      numeric: true,
      cell: (e) => formatRankMetric(e.arp),
    },
    {
      id: 'atrp',
      header: t('results.avgTotalRank'),
      numeric: true,
      cell: (e) => formatRankMetric(e.atrp),
    },
    {
      id: 'solv',
      header: t('results.top3Share'),
      numeric: true,
      cell: (e) => formatShare(e.solv),
    },
  ];
}

function Timeline({ scans }: { scans: readonly ScanSummary[] }) {
  const entries = scanTimeline(scans);
  const ranks = entries.map((e) => e.arp).filter((v): v is number => v !== null);
  const W = 300;
  const H = 80;
  const max = Math.max(1, ...ranks);
  const min = Math.min(max, ...ranks);
  const span = Math.max(1, max - min);
  const pts = entries
    .map((e, i) =>
      e.arp === null
        ? null
        : `${(i / Math.max(1, entries.length - 1)) * (W - 20) + 10},${((e.arp - min) / span) * (H - 20) + 10}`,
    )
    .filter(Boolean)
    .join(' ');
  return (
    <Section
      title={t('history.timeline')}
      description={t('history.timelineHint')}
      level={3}
      data-testid="timeline"
    >
      {/* The table below carries the same figures: the drawing is decoration. */}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full rounded-control border border-line bg-well"
        aria-hidden
      >
        <polyline
          points={pts}
          fill="none"
          stroke="var(--color-action)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <DataTable
        caption={t('history.timeline')}
        columns={timelineColumns()}
        rows={entries}
        getRowKey={(e) => e.id}
      />
    </Section>
  );
}

function ComparisonView({ comparison }: { comparison: ScanComparison }) {
  const { before, after, metrics } = comparison;
  const changes = useMemo(
    () => new Map<string, MapPin['change']>(comparison.points.map((p) => [pointKey(p), p.change])),
    [comparison],
  );
  const rows = [
    {
      label: t('results.avgRank'),
      b: formatRankMetric(before.metrics.arp),
      a: formatRankMetric(after.metrics.arp),
      d: signed(metrics.arp, 1),
    },
    {
      label: t('results.avgTotalRank'),
      b: formatRankMetric(before.metrics.atrp),
      a: formatRankMetric(after.metrics.atrp),
      d: signed(metrics.atrp, 1),
    },
    {
      label: t('results.top3Share'),
      b: formatShare(before.metrics.solv),
      a: formatShare(after.metrics.solv),
      d: signed(metrics.solv, 0, ' pp'),
    },
  ];
  return (
    <section
      className="grid gap-3"
      aria-labelledby="history-compare-title"
      data-testid="comparison"
    >
      <GlassCard className="grid gap-2">
        <div className="grid gap-1">
          <p className="ui-eyebrow">{t('compare.title')}</p>
          <h2 id="history-compare-title" className={titleCls}>
            {t('compare.title')} · {after.place.name} · {after.keyword}
          </h2>
          <p className="text-label text-ink-2">
            {t('compare.range', {
              before: dateText(before.createdAt),
              after: dateText(after.createdAt),
            })}
          </p>
        </div>
        <ul
          className="ui-num m-0 grid list-none gap-1 p-0 text-label text-ink"
          data-testid="compare-metrics"
        >
          {rows.map((r) => (
            <li key={r.label}>
              {t('compare.metric', { label: r.label, before: r.b, after: r.a, delta: r.d })}
            </li>
          ))}
        </ul>
        {comparison.sameGrid ? (
          <p className="flex flex-wrap gap-1.5">
            <Badge tone="ok" icon={<Icon name="arrowUp" size={12} />}>
              {t('compare.improved', { count: comparison.improved })}
            </Badge>
            <Badge tone="error" icon={<Icon name="arrowDown" size={12} />}>
              {t('compare.declined', { count: comparison.declined })}
            </Badge>
          </p>
        ) : null}
      </GlassCard>
      {comparison.sameGrid ? null : <Notice>{t('compare.gridDiffers')}</Notice>}
      <ScanResults
        place={after.place}
        points={after.points}
        depth={after.depth}
        {...(comparison.sameGrid ? { changes } : {})}
      />
    </section>
  );
}

export function HistoryView({
  client,
  download,
  now = Date.now,
  readFile = (file) => file.text(),
}: HistoryViewProps) {
  const [filter, setFilter] = useState<{ placeKey?: string; keywordKey?: string }>({});
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [facets, setFacets] = useState<HistoryFacets>({ places: [], keywords: [] });
  const [selected, setSelected] = useState<string[]>([]);
  const [opened, setOpened] = useState<ScanRecord | null>(null);
  const [comparison, setComparison] = useState<ScanComparison | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  // Only the answer to the last request is shown: an older one (another filter) may
  // arrive after it.
  const listSeq = useRef(0);
  const reload = useCallback(() => {
    const seq = ++listSeq.current;
    client.history.list(filter).then(
      (r) => {
        if (seq !== listSeq.current) return;
        setScans(r.scans);
        setFacets(r.facets);
        setSelected((sel) => sel.filter((id) => r.scans.some((s) => s.id === id)));
      },
      (err) => {
        if (seq === listSeq.current) setMessage({ tone: 'error', text: errorText(err) });
      },
    );
  }, [client, filter]);

  useEffect(() => {
    reload();
  }, [reload]);

  if (opened || comparison) {
    return (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            iconStart={<Icon name="chevronLeft" size={14} />}
            onClick={() => {
              setOpened(null);
              setComparison(null);
            }}
          >
            {t('history.back')}
          </Button>
          <PdfReportButton
            target={() =>
              comparison
                ? {
                    ref: { kind: 'compare', a: comparison.before.id, b: comparison.after.id },
                  }
                : opened
                  ? { ref: { kind: 'scan', id: opened.id } }
                  : null
            }
          />
        </div>
        {comparison ? (
          <ComparisonView comparison={comparison} />
        ) : opened ? (
          <section
            className="grid gap-3"
            aria-labelledby="history-scan-title"
            data-testid="history-scan"
          >
            <div className="grid gap-1">
              <h2 id="history-scan-title" className={titleCls}>
                {opened.place.name} · {opened.keyword}
              </h2>
              <p className="text-label text-ink-2">
                {t('history.scanMeta', {
                  grid: opened.gridSize,
                  mode: t(`history.mode.${opened.mode}`),
                  date: dateText(opened.createdAt),
                })}{' '}
                · {t('results.radius', { radius: scanRadiusText(opened.spacing, opened.gridSize) })}
              </p>
            </div>
            <ScanResults
              place={opened.place}
              points={opened.points}
              depth={opened.depth}
              estimatedCost={opened.estimatedCost}
              actualCost={opened.actualCost}
            />
          </section>
        ) : null}
      </div>
    );
  }

  async function exportScans(ids?: string[]) {
    setMessage(null);
    try {
      const data = await client.history.export(ids);
      const single = ids?.length === 1 ? data.scans[0] : undefined;
      download(exportFileName(now(), single), JSON.stringify(data, null, 2));
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    }
  }

  async function importFile(file: File) {
    setMessage(null);
    try {
      const { imported } = await client.history.import(await readFile(file));
      setMessage({ tone: 'ok', text: t('history.imported', { count: imported }) });
      reload();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    }
  }

  async function open(id: string) {
    setMessage(null);
    try {
      setOpened(await client.history.get(id));
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    }
  }

  async function remove(id: string) {
    setConfirmDelete(null);
    try {
      await client.history.delete(id);
      reload();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    }
  }

  async function compare() {
    const [a, b] = selected;
    if (!a || !b) return;
    setMessage(null);
    try {
      const [x, y] = await Promise.all([client.history.get(a), client.history.get(b)]);
      setComparison(compareScans(x, y));
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    }
  }

  const byId = new Map(scans.map((s) => [s.id, s]));
  const [selA, selB] = selected.map((id) => byId.get(id));
  const comparable = Boolean(selA && selB && groupKey(selA) === groupKey(selB));
  const groups = new Set(scans.map(groupKey));
  const showTimeline = scans.length >= 3 && groups.size === 1;

  return (
    <section className="grid gap-3" aria-labelledby="history-title">
      <div className="grid gap-1">
        <h2 id="history-title" className={titleCls}>
          {t('history.title')}
        </h2>
        <p className="text-label text-ink-2">{t('history.intro')}</p>
      </div>

      <GlassCard className="grid gap-3">
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('history.filterPlace')}>
            <Select
              name="placeFilter"
              size="sm"
              value={filter.placeKey ?? ''}
              onChange={(e) => {
                const { placeKey: _p, ...rest } = filter;
                setFilter(e.target.value ? { ...rest, placeKey: e.target.value } : rest);
              }}
            >
              <option value="">{t('history.all')}</option>
              {facets.places.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('history.filterKeyword')}>
            <Select
              name="keywordFilter"
              size="sm"
              value={filter.keywordKey ?? ''}
              onChange={(e) => {
                const { keywordKey: _k, ...rest } = filter;
                setFilter(e.target.value ? { ...rest, keywordKey: e.target.value } : rest);
              }}
            >
              <option value="">{t('history.all')}</option>
              {facets.keywords.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.keyword}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            iconStart={<Icon name="download" size={14} />}
            disabled={scans.length === 0}
            onClick={() =>
              void exportScans(
                filter.placeKey || filter.keywordKey ? scans.map((s) => s.id) : undefined,
              )
            }
          >
            {t('history.exportAll')}
          </Button>
          <Button
            size="sm"
            iconStart={<Icon name="upload" size={14} />}
            onClick={() => importInput.current?.click()}
          >
            {t('history.import')}
          </Button>
          {/* Opened by the button above, which is the one in the tab order. */}
          <input
            ref={importInput}
            type="file"
            accept="application/json,.json"
            hidden
            tabIndex={-1}
            data-testid="import-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void importFile(file);
            }}
          />
        </div>
      </GlassCard>

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {scans.length === 0 ? (
        <GlassCard padding="none">
          <EmptyState icon="history" title={t('history.empty')} />
        </GlassCard>
      ) : (
        <>
          <Section title={t('history.scans')} level={3}>
            <div className="grid justify-items-start gap-1">
              <Button variant="primary" disabled={!comparable} onClick={() => void compare()}>
                {t('history.compare')}
              </Button>
              {!comparable ? (
                <p className="text-caption text-ink-3">{t('history.compareHint')}</p>
              ) : null}
            </div>
            <GlassCard padding="none">
              <List data-testid="history-list">
                {scans.map((s) => (
                  <ListItem key={s.id} data-scan={s.id}>
                    <Checkbox
                      checked={selected.includes(s.id)}
                      onChange={(e) =>
                        setSelected((sel) =>
                          e.target.checked
                            ? [...sel.filter((id) => id !== s.id), s.id].slice(-2)
                            : sel.filter((id) => id !== s.id),
                        )
                      }
                      label={
                        <span className="font-semibold break-words text-ink">
                          <span className="sr-only">{t('history.select')}: </span>
                          {s.place.name} · {s.keyword}
                        </span>
                      }
                      hint={
                        <>
                          <span className="block">
                            {t('history.scanMeta', {
                              grid: s.gridSize,
                              mode: t(`history.mode.${s.mode}`),
                              date: dateText(s.createdAt),
                            })}
                          </span>
                          <span className="ui-num block text-ink-2">
                            {t('results.avgRank')} {formatRankMetric(s.metrics.arp)} ·{' '}
                            {t('results.top3Share')} {formatShare(s.metrics.solv)}
                          </span>
                        </>
                      }
                    />
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Button size="sm" onClick={() => void open(s.id)}>
                        {t('history.open')}
                      </Button>
                      <Button size="sm" onClick={() => void exportScans([s.id])}>
                        {t('history.exportOne')}
                      </Button>
                      <PdfReportButton
                        testId="pdf-report-row"
                        target={() => ({ ref: { kind: 'scan', id: s.id } })}
                      />
                      {confirmDelete === s.id ? (
                        <Button size="sm" variant="danger" onClick={() => void remove(s.id)}>
                          {t('history.confirmDelete')}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          tone="neutral"
                          iconStart={<Icon name="trash" size={14} />}
                          onClick={() => setConfirmDelete(s.id)}
                        >
                          {t('history.delete')}
                        </Button>
                      )}
                    </span>
                  </ListItem>
                ))}
              </List>
            </GlassCard>
          </Section>
          {showTimeline ? <Timeline scans={scans} /> : null}
        </>
      )}
    </section>
  );
}
