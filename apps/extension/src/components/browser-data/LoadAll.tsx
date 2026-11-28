import type { CollectKind } from '@gbp/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { dash, numText } from '@/components/audits/shared';
import { Notice } from '@/components/geogrid/common';
import {
  Button,
  DataTable,
  GlassCard,
  Icon,
  Progress,
  Section,
  type DataTableColumn,
} from '@/components/ui';
import { hasMessage, t, type MessageKey } from '@/lib/i18n';
import type {
  ExportFormat,
  LoadedStatus,
  Snapshot,
  SnapshotSummary,
} from '@/lib/messaging/browser-data-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';

/**
 * "Load all" for the reviews or updates of the profile in the tab, plus what
 * the user may do with the loaded set: save it to the local history and
 * export it (CSV / JSON). Everything happens on this device; the collection
 * only ever starts from the button below.
 */

export interface LoadAllProps {
  kind: CollectKind;
  tabId: number;
  client: ModuleClient;
  /** Counts and collection state of the tab (null while unknown). */
  status: LoadedStatus | null;
  /** Asks the parent to read the status (and the items) again. */
  refresh: () => void;
  download: (fileName: string, text: string, type?: string) => void;
  /** Saved set being shown instead of the tab's data, if any. */
  viewing: Snapshot | null;
  onView: (snapshot: Snapshot | null) => void;
}

const errorText = (error: unknown): string => {
  const code = error instanceof ModuleError ? error.code : 'failed';
  const key = `loadAll.error.${code}`;
  return hasMessage(key) ? t(key) : t('loadAll.error.failed');
};

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A row action of the saved sets: text sized, with a 24 px target. */
const rowActionCls = 'ui-link inline-flex min-h-6 items-center px-0.5';

export function LoadAll({
  kind,
  tabId,
  client,
  status,
  refresh,
  download,
  viewing,
  onView,
}: LoadAllProps) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SnapshotSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const placeKey = status?.placeKey ?? null;

  const reloadSaved = useCallback(() => {
    if (!placeKey) {
      setSaved([]);
      return;
    }
    client.browserData.snapshots(kind, placeKey).then(setSaved, () => setSaved([]));
  }, [client, kind, placeKey]);
  useEffect(reloadSaved, [reloadSaved]);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const collect = status?.collect ?? null;
  const running = collect?.status === 'running';
  const count = status?.count ?? 0;
  const expected = collect?.expected ?? status?.expected ?? null;
  const noun = t(`loadAll.noun.${kind}`);
  const savedTitle = t('loadAll.saved', { noun });

  const save = (file: { fileName: string; text: string; mime: string }) =>
    download(file.fileName, file.text, file.mime);
  const exportTab = (format: ExportFormat) =>
    run(async () => save(await client.browserData.exportTab(tabId, kind, format)));
  const exportSaved = (id: string, format: ExportFormat) =>
    run(async () => save(await client.browserData.exportSnapshot(id, kind, format)));

  const columns: DataTableColumn<SnapshotSummary>[] = [
    {
      id: 'savedAt',
      header: t('loadAll.savedAt'),
      rowHeader: true,
      cell: (s) => <span className="ui-num whitespace-nowrap">{day(s.savedAt)}</span>,
    },
    {
      id: 'count',
      header: t('loadAll.count'),
      cell: (s) => (
        <span className="ui-num whitespace-nowrap">
          {s.count}
          {s.expected ? ` / ${s.expected}` : ''}
        </span>
      ),
    },
  ];
  if (kind === 'reviews') {
    columns.push({
      id: 'avgRating',
      // The header may wrap, so the column stays as narrow as its numbers.
      header: <span className="whitespace-normal">{t('reviews.avgRating')}</span>,
      numeric: true,
      cell: (s) => numText(s.avgRating ?? null, 2),
    });
  }
  columns.push(
    {
      id: 'change',
      header: t('loadAll.change'),
      numeric: true,
      cell: (s, i) => {
        const older = saved[i + 1];
        const delta = older ? s.count - older.count : null;
        return delta === null ? dash : delta > 0 ? `+${delta}` : String(delta);
      },
    },
    {
      id: 'actions',
      header: <span className="sr-only">{t('loadAll.actions')}</span>,
      align: 'end',
      cell: (s) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <button
            type="button"
            className={rowActionCls}
            onClick={() => void run(async () => onView(await client.browserData.snapshot(s.id)))}
          >
            {t('loadAll.view')}
          </button>
          <button
            type="button"
            className={rowActionCls}
            onClick={() => void exportSaved(s.id, 'csv')}
          >
            CSV
          </button>
          <button
            type="button"
            className={rowActionCls}
            onClick={() => void exportSaved(s.id, 'json')}
          >
            JSON
          </button>
          <button
            type="button"
            className={`${rowActionCls} text-error`}
            onClick={() =>
              void run(async () => {
                await client.browserData.deleteSnapshot(s.id);
                if (viewing?.id === s.id) onView(null);
                reloadSaved();
              })
            }
          >
            {t('loadAll.delete')}
          </button>
        </span>
      ),
    },
  );

  return (
    <div className="grid gap-3" data-testid={`load-all-${kind}`}>
      <GlassCard className="grid gap-3" aria-busy={running || undefined}>
        <Button
          variant="primary"
          block
          iconStart={<Icon name="download" />}
          data-testid="load-all-start"
          disabled={running || busy || !placeKey}
          // The click is the user's request: nothing else starts a collection.
          onClick={() => void run(() => client.browserData.collect(tabId, kind))}
        >
          {expected !== null && expected > 0
            ? t(`loadAll.start.${kind}.expected`, { expected })
            : t(`loadAll.start.${kind}`)}
        </Button>
        <p className="text-caption text-ink-3">
          {t('loadAll.help', { noun, limit: status?.limit ?? dash })}
        </p>

        {collect ? (
          <div
            role="status"
            className="grid gap-1.5"
            data-testid="load-all-state"
            data-status={collect.status}
          >
            {running ? (
              <>
                <div className="flex items-baseline justify-between gap-2 text-label">
                  {/* The bar below carries the same words as its name. */}
                  <span className="font-semibold text-ink" aria-hidden="true">
                    {t('loadAll.status.running')}
                  </span>
                  <span className="ui-num text-ink-2" data-testid="load-all-progress">
                    {collect.expected
                      ? t('loadAll.progress', {
                          loaded: collect.loaded,
                          expected: collect.expected,
                        })
                      : t('loadAll.progressUnknown', { loaded: collect.loaded, noun })}
                  </span>
                </div>
                <Progress
                  label={t('loadAll.status.running')}
                  labelHidden
                  {...(collect.expected
                    ? { value: Math.min(collect.loaded, collect.expected), max: collect.expected }
                    : {})}
                />
              </>
            ) : (
              // Already inside the status region: the notice is not a second one.
              <Notice
                tone={collect.status === 'complete' ? 'ok' : 'warn'}
                role={undefined}
                data-testid="load-all-final"
              >
                <span className="font-semibold">{t(`loadAll.status.${collect.status}`)}</span>{' '}
                {collect.expected
                  ? t('loadAll.progress', { loaded: collect.loaded, expected: collect.expected })
                  : t('loadAll.progressUnknown', { loaded: collect.loaded, noun })}
                {collect.reason && hasMessage(`loadAll.reason.${collect.reason}`)
                  ? ` — ${t(`loadAll.reason.${collect.reason}` as MessageKey, { limit: collect.limit ?? dash })}`
                  : ''}
              </Notice>
            )}
          </div>
        ) : null}
        {running ? (
          <div className="flex justify-end">
            <Button
              size="sm"
              iconStart={<Icon name="stop" size={14} />}
              data-testid="load-all-cancel"
              onClick={() => void run(() => client.browserData.cancel(tabId, kind))}
            >
              {t('loadAll.cancel')}
            </Button>
          </div>
        ) : null}
        {error ? <Notice tone="warn">{error}</Notice> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            data-testid="load-all-save"
            disabled={count === 0 || running || busy}
            onClick={() =>
              void run(async () => {
                await client.browserData.save(tabId, kind);
                reloadSaved();
              })
            }
          >
            {t('loadAll.save')}
          </Button>
          {(['csv', 'json'] as const).map((format) => (
            <Button
              key={format}
              size="sm"
              data-testid={`load-all-export-${format}`}
              disabled={count === 0 || running || busy}
              onClick={() => void exportTab(format)}
            >
              {t(`loadAll.export.${format}`)}
            </Button>
          ))}
        </div>
        <p className="text-caption text-ink-3">{t('loadAll.privacy')}</p>
      </GlassCard>

      {saved.length > 0 ? (
        <Section title={savedTitle} level={3}>
          <DataTable
            data-testid="load-all-saved"
            caption={savedTitle}
            columns={columns}
            rows={saved}
            getRowKey={(s) => s.id}
            isHighlighted={(s) => viewing?.id === s.id}
          />
        </Section>
      ) : null}
      {viewing ? (
        <Notice
          data-testid="load-all-viewing"
          actions={
            <Button size="sm" onClick={() => onView(null)}>
              {t('loadAll.backToTab')}
            </Button>
          }
        >
          {t('loadAll.viewing', { date: day(viewing.savedAt), count: viewing.count })}
        </Notice>
      ) : null}
    </div>
  );
}

/**
 * The tab reports a change for every batch the page loads: the changes of one burst are
 * read once, this long after the last of them.
 */
export const LOADED_DEBOUNCE_MS = 150;

/**
 * Status (cheap) and items of what the tab loaded. While a collection is
 * running only the status is read, so thousands of items are not shipped to
 * the panel on every progress tick; the items are read once it stops, and
 * again only when the profile or the count changed (or the caller asks).
 * What is returned always belongs to `tabId`: nothing of the previous tab is
 * handed out while the first answer of a new one is on its way.
 */
export function useLoaded<T>(
  tabId: number,
  kind: CollectKind,
  client: ModuleClient,
  subscribeLoaded: (tabId: number, onChange: () => void) => () => void,
  readItems: () => Promise<T[]>,
): { status: LoadedStatus | null; items: T[]; refresh: () => void } {
  const [none] = useState<T[]>([]);
  const [state, setState] = useState<{ tabId: number; status: LoadedStatus | null; items: T[] }>({
    tabId,
    status: null,
    items: none,
  });
  const [tick, setTick] = useState(0);
  // An explicit refresh (after an action of the user) reads the items whatever the count.
  const forced = useRef(false);
  const refresh = useCallback(() => {
    forced.current = true;
    setTick((n) => n + 1);
  }, []);
  // Callers pass a new closure on every render; `tick` is what drives the reads.
  const read = useRef(readItems);
  read.current = readItems;
  /** What the items held were read for: tab, kind, profile and count. */
  const readFor = useRef<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeLoaded(tabId, () => {
      clearTimeout(timer);
      timer = setTimeout(() => setTick((n) => n + 1), LOADED_DEBOUNCE_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [subscribeLoaded, tabId]);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const next = await client.browserData.status(tabId, kind).catch(() => null);
      if (stale) return;
      // The items of another tab are dropped here, also when this one is mid "Load all".
      setState((s) =>
        s.tabId === tabId ? { ...s, status: next } : { tabId, status: next, items: none },
      );
      if (next?.collect?.status === 'running') return;
      const key = next ? `${tabId}|${kind}|${next.placeKey ?? ''}|${next.count}` : null;
      if (!forced.current && key !== null && key === readFor.current) return;
      const list = await read.current().catch(() => null);
      if (stale) return;
      forced.current = false;
      readFor.current = list ? key : null;
      setState({ tabId, status: next, items: list ?? none });
    })();
    return () => {
      stale = true;
    };
  }, [client, tabId, kind, tick, none]);

  const mine = state.tabId === tabId;
  return { status: mine ? state.status : null, items: mine ? state.items : none, refresh };
}
