import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { DataForSeoSignupLink } from '@/components/keys/DataForSeoSignupLink';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import {
  Badge,
  Button,
  CostEstimate,
  GlassCard,
  Icon,
  List,
  ListItem,
  Spinner,
  type BadgeTone,
} from '@/components/ui';
import { formatUsd } from '@/lib/history/metrics';
import { t } from '@/lib/i18n';
import {
  estimateAuditCost,
  type AuditJob,
  type AuditKind,
  type AuditParams,
  type AuditSummary,
} from '@/lib/messaging/audit-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { formatDateTime } from '@/lib/i18n/format';

/**
 * DataForSEO audit flow shared by Review Audit, Post Audit and the Local Scan
 * enrichment: estimated cost, explicit confirmation, start, polling of the
 * job every few seconds (the service worker collects results on an alarm),
 * real cost, saved results and JSON export. Only DataForSEO results pass
 * through here, so exporting them is allowed.
 */

export const AUDIT_POLL_MS = 5000;

export interface DataForSeoAuditProps {
  kind: AuditKind;
  client: ModuleClient;
  /** Request built from the form; null while the form is incomplete. */
  params: AuditParams | null;
  vault: VaultStatus | null;
  openOptions: () => void;
  download: (fileName: string, text: string) => void;
  /** Report of a finished job. */
  children: (job: AuditJob) => ReactNode;
  pollMs?: number;
  now?: () => number;
}

const errorText = (err: unknown) =>
  moduleErrorText('audits', err instanceof ModuleError ? err.code : 'internal_error');

const dateText = (ms: number) => formatDateTime(ms);

/** The badge says the status in words; the tone only repeats it. */
const STATUS_TONE: Record<AuditJob['status'], BadgeTone> = {
  waiting: 'info',
  done: 'ok',
  failed: 'error',
  cancelled: 'neutral',
};

export function auditTargetsText(summary: Pick<AuditSummary, 'params'>): string {
  const names = summary.params.targets.map((target) => target.name);
  return names.length > 2
    ? `${names.slice(0, 2).join(', ')} +${names.length - 2}`
    : names.join(', ');
}

export function DataForSeoAudit({
  kind,
  client,
  params,
  vault,
  openOptions,
  download,
  children,
  pollMs = AUDIT_POLL_MS,
  now = Date.now,
}: DataForSeoAuditProps) {
  const [confirming, setConfirming] = useState<{ params: AuditParams; cost: number } | null>(null);
  const [job, setJob] = useState<AuditJob | null>(null);
  const [saved, setSaved] = useState<AuditSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reloadSaved = useCallback(
    () => client.audits.list(kind).then(setSaved, () => undefined),
    [client, kind],
  );
  useEffect(() => {
    void reloadSaved();
  }, [reloadSaved]);

  // Poll the job while DataForSEO is still working on it.
  const waitingId = job?.status === 'waiting' ? job.id : null;
  // One request at a time: a tick that finds the previous answer still on its way is skipped.
  useEffect(() => {
    if (!waitingId) return;
    let alive = true;
    let asking = false;
    const timer = setInterval(() => {
      if (asking) return;
      asking = true;
      client.audits
        .get(waitingId)
        .then(
          (fresh) => {
            if (!alive) return;
            setJob(fresh);
            if (fresh.status === 'waiting') return;
            clearInterval(timer);
            void reloadSaved();
          },
          (err: unknown) => {
            if (alive) setError(errorText(err));
          },
        )
        .finally(() => {
          asking = false;
        });
    }, pollMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [client, waitingId, pollMs, reloadSaved]);

  const hasKey = vault?.configured.some((c) => c.provider === 'dataforseo') ?? false;
  const locked = Boolean(vault?.pinEnabled && vault.locked);
  const estimate = params ? estimateAuditCost(params) : null;

  async function start() {
    if (!confirming) return;
    setBusy(true);
    setError(null);
    try {
      setJob(await client.audits.start(confirming.params, confirming.cost));
      void reloadSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  async function act(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const open = (id: string) => act(async () => setJob(await client.audits.get(id)));
  const cancel = (id: string) =>
    act(async () => {
      setJob(await client.audits.cancel(id));
      await reloadSaved();
    });
  const remove = (id: string) =>
    act(async () => {
      await client.audits.delete(id);
      if (job?.id === id) setJob(null);
      await reloadSaved();
    });
  const exportJob = (id: string) =>
    act(async () => {
      const data = await client.audits.export(id);
      const stamp = new Date(now()).toISOString().slice(0, 10);
      download(`dataforseo-${kind}-${stamp}-${id}.json`, JSON.stringify(data, null, 2));
    });

  return (
    <section className="grid gap-3" data-testid={`audit-${kind}`}>
      <p className="text-caption text-ink-3">{t('audits.intro')}</p>
      {!hasKey ? (
        <Notice
          tone="warn"
          actions={
            <Button size="sm" iconStart={<Icon name="key" size={14} />} onClick={openOptions}>
              {t('geogrid.openKeys')}
            </Button>
          }
        >
          <span className="grid justify-items-start gap-1">
            {t('audits.needsKey')}
            <DataForSeoSignupLink />
          </span>
        </Notice>
      ) : locked ? (
        <Notice tone="warn">{t('geogrid.keysLocked')}</Notice>
      ) : null}

      {estimate !== null ? (
        // One sentence already says the tasks and the amount: it is the whole label.
        <CostEstimate
          data-testid="audit-estimate"
          estimatedLabel={t('audits.estimate', {
            tasks: params?.targets.length ?? 0,
            amount: formatUsd(estimate),
          })}
        />
      ) : null}

      {confirming ? (
        <Notice
          tone="warn"
          data-testid="audit-confirm"
          title={t('audits.confirmTitle')}
          actions={
            <>
              <Button variant="primary" size="sm" disabled={busy} onClick={() => void start()}>
                {t('audits.confirm')}
              </Button>
              <Button size="sm" onClick={() => setConfirming(null)}>
                {t('audits.cancel')}
              </Button>
            </>
          }
        >
          {t('audits.confirmBody', { amount: formatUsd(confirming.cost) })}
        </Notice>
      ) : (
        <Button
          variant="primary"
          block
          iconStart={<Icon name="play" />}
          disabled={!params || estimate === null || !hasKey || busy}
          onClick={() => params && estimate !== null && setConfirming({ params, cost: estimate })}
        >
          {t('audits.run')}
        </Button>
      )}

      {error ? <Notice tone="error">{error}</Notice> : null}

      {job ? (
        <div className="grid gap-3" data-testid="audit-job">
          <GlassCard className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[job.status]}>{t(`audits.status.${job.status}`)}</Badge>
              <span className="min-w-0 text-label break-words text-ink-2">
                {auditTargetsText(job)}
              </span>
            </div>
            <CostEstimate
              data-testid="audit-costs"
              estimatedLabel={t('audits.costs', {
                estimated: formatUsd(job.estimatedCost),
                actual: formatUsd(job.actualCost),
              })}
            />
            {job.status === 'waiting' ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex min-w-0 items-center gap-2 text-label text-ink-2">
                  <Spinner />
                  {t('audits.waiting', {
                    done: job.tasks.filter((task) => task.status === 'done').length,
                    total: job.tasks.length,
                  })}
                </p>
                <Button
                  size="sm"
                  iconStart={<Icon name="stop" size={14} />}
                  onClick={() => void cancel(job.id)}
                >
                  {t('audits.cancelJob')}
                </Button>
              </div>
            ) : null}
            {job.error ? (
              <Notice tone="error">{moduleErrorText('audits', job.error)}</Notice>
            ) : null}
            {job.status === 'done' ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  iconStart={<Icon name="download" size={14} />}
                  onClick={() => void exportJob(job.id)}
                >
                  {t('audits.export')}
                </Button>
                {/* Stored result: the report page reads it by its id. */}
                <PdfReportButton target={() => ({ ref: { kind: 'audit', id: job.id } })} />
              </div>
            ) : null}
          </GlassCard>
          {/* The report brings its own cards: it sits under the job card, not inside it. */}
          {job.status === 'done' ? children(job) : null}
        </div>
      ) : null}

      {saved.length > 0 ? (
        <details className="ui-disclosure" data-testid="audit-saved">
          <summary>{t('audits.saved', { count: saved.length })}</summary>
          <GlassCard padding="none">
            <List density="compact">
              {saved.map((s) => (
                <ListItem
                  key={s.id}
                  title={auditTargetsText(s)}
                  meta={`${dateText(s.createdAt)} · ${t(`audits.status.${s.status}`)} · ${formatUsd(s.actualCost)}`}
                >
                  <span className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button size="sm" onClick={() => void open(s.id)}>
                      {t('common.open')}
                    </Button>
                    {s.status === 'done' ? (
                      <>
                        <Button size="sm" onClick={() => void exportJob(s.id)}>
                          {t('audits.export')}
                        </Button>
                        <PdfReportButton
                          testId="pdf-report-row"
                          target={() => ({ ref: { kind: 'audit', id: s.id } })}
                        />
                      </>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-error"
                      iconStart={<Icon name="trash" size={14} />}
                      onClick={() => void remove(s.id)}
                    >
                      {t('audits.delete')}
                    </Button>
                  </span>
                </ListItem>
              ))}
            </List>
          </GlassCard>
        </details>
      ) : null}
    </section>
  );
}
