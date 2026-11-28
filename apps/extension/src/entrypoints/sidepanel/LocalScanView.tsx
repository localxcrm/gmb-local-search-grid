import type { PlaceDetails } from '@gbp/shared';
import { useMemo, useRef, useState } from 'react';
import { DataForSeoAudit } from '@/components/audits/DataForSeoAudit';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import {
  LANGUAGE_RE,
  NumberField,
  TextField,
  coordinateOf,
  dash,
  targetOf,
} from '@/components/audits/shared';
import { Notice } from '@/components/geogrid/common';
import {
  Button,
  DataTable,
  GlassCard,
  List,
  ListItem,
  Section,
  type DataTableColumn,
} from '@/components/ui';
import { defaultSearchLanguage, t } from '@/lib/i18n';
import { buildLocalScan, formatDistance, type LocalScanRow } from '@/lib/local-scan/scan';
import {
  MAX_ENRICH_TARGETS,
  type AuditJob,
  type AuditParams,
  type AuditTarget,
} from '@/lib/messaging/audit-messages';
import type { ModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { maybeDecimal } from '@/lib/i18n/format';

export interface LocalScanViewProps {
  /** Results of the Maps search the tab already loaded. */
  places: readonly PlaceDetails[];
  url: string | undefined;
  /** Business to highlight (the profile last opened in this tab), if any. */
  target: PlaceDetails | null;
  client: ModuleClient;
  vault: VaultStatus | null;
  openOptions: () => void;
  download: (fileName: string, text: string) => void;
  now?: () => number;
  pollMs?: number;
}

const UNITS = ['km', 'mi'] as const;

const yesNo = (v: boolean | undefined) =>
  v === undefined ? dash : v ? t('common.yes') : t('common.no');

/** A wide table scrolls sideways inside its frame; the frame takes the keyboard for that. */
const scrollFrame = (name: string) => ({ tabIndex: 0, role: 'region', 'aria-label': name });

/** A name keeps a readable width while the other columns shrink around it. */
const nameCell = (name: string) => <span className="block min-w-24">{name}</span>;

function EnrichedTable({ job }: { job: AuditJob }) {
  const infoOf = (index: number) => job.tasks.find((x) => x.index === index)?.info ?? null;
  const columns: ReadonlyArray<DataTableColumn<AuditTarget>> = [
    { id: 'position', header: '#', cell: (_target, i) => i + 1 },
    {
      id: 'name',
      header: t('localScan.name'),
      rowHeader: true,
      cell: (target, i) => nameCell(infoOf(i)?.title ?? target.name),
    },
    {
      id: 'categories',
      header: t('localScan.categories'),
      cell: (_target, i) => {
        const info = infoOf(i);
        return info
          ? [info.category, ...info.additionalCategories].filter(Boolean).join(', ') || dash
          : dash;
      },
    },
    {
      id: 'rating',
      header: t('localScan.rating'),
      numeric: true,
      cell: (_target, i) => maybeDecimal(infoOf(i)?.rating, 1) ?? dash,
    },
    {
      id: 'reviews',
      header: t('localScan.reviews'),
      numeric: true,
      cell: (_target, i) => infoOf(i)?.reviewsCount ?? dash,
    },
    {
      id: 'website',
      header: t('localScan.website'),
      cell: (_target, i) => {
        const info = infoOf(i);
        return info ? yesNo(Boolean(info.website)) : dash;
      },
    },
    {
      id: 'claimed',
      header: t('localScan.claimed'),
      cell: (_target, i) => yesNo(infoOf(i)?.isClaimed),
    },
  ];
  return (
    <DataTable
      data-testid="local-scan-enriched"
      caption={t('localScan.enrichedCaption')}
      columns={columns}
      rows={job.params.targets}
      getRowKey={(target, i) => `${target.name}-${i}`}
      {...scrollFrame(t('localScan.enrichedCaption'))}
    />
  );
}

/**
 * Local Scan: the competitors of the Maps search the tab already loaded
 * (nothing is scrolled or requested), with distances to the search center and
 * category gaps. The table is view only; the optional DataForSEO enrichment
 * can be saved and exported.
 */
export function LocalScanView({
  places,
  url,
  target,
  client,
  vault,
  openOptions,
  download,
  now = Date.now,
  pollMs,
}: LocalScanViewProps) {
  const [unit, setUnit] = useState<'km' | 'mi'>('km');
  const [enrichCount, setEnrichCount] = useState(Math.min(10, MAX_ENRICH_TARGETS));
  const [language, setLanguage] = useState<string>(defaultSearchLanguage);
  /** The finished DataForSEO enrichment shown below, if any. */
  const enrichedJobId = useRef<string | null>(null);
  const scan = useMemo(
    () => buildLocalScan({ places: [...places], url, ...(target ? { target } : {}) }),
    [places, url, target],
  );

  const location = coordinateOf(scan.center);
  const count = Math.min(enrichCount, scan.rows.length, MAX_ENRICH_TARGETS);
  const params = useMemo<AuditParams | null>(() => {
    if (!location || !LANGUAGE_RE.test(language) || !Number.isInteger(count) || count < 1)
      return null;
    return {
      kind: 'business_info',
      targets: scan.rows.slice(0, count).map((r) => targetOf(r.place)),
      locationCoordinate: location,
      languageCode: language.toLowerCase(),
      depth: 10,
    };
  }, [location, language, count, scan.rows]);

  if (places.length === 0) return <Notice>{t('localScan.noResults')}</Notice>;

  const columns: ReadonlyArray<DataTableColumn<LocalScanRow>> = [
    { id: 'position', header: '#', cell: (r) => r.position },
    {
      id: 'name',
      header: t('localScan.name'),
      rowHeader: true,
      cell: (r) => nameCell(r.place.name),
    },
    { id: 'primary', header: t('localScan.primary'), cell: (r) => r.place.primaryCategory },
    {
      id: 'secondary',
      header: t('localScan.secondary'),
      cell: (r) => r.secondary.join(', ') || dash,
    },
    {
      id: 'rating',
      header: t('localScan.rating'),
      numeric: true,
      cell: (r) => maybeDecimal(r.place.rating, 1) ?? dash,
    },
    {
      id: 'reviews',
      header: t('localScan.reviews'),
      numeric: true,
      cell: (r) => r.place.reviewCount ?? dash,
    },
    {
      id: 'distance',
      header: t('localScan.distance'),
      numeric: true,
      cell: (r) => formatDistance(r.distanceMeters, unit),
    },
    { id: 'website', header: t('localScan.website'), cell: (r) => yesNo(r.hasWebsite) },
  ];

  return (
    <>
      <Section
        title={t('localScan.title')}
        description={
          <>
            {scan.centerSource === 'url'
              ? t('localScan.centerUrl')
              : scan.centerSource === 'results'
                ? t('localScan.centerMean')
                : t('localScan.noCenter')}
            {target
              ? ` · ${
                  scan.targetPosition !== null
                    ? t('localScan.targetAt', { name: target.name, position: scan.targetPosition })
                    : t('localScan.targetAbsent', { name: target.name })
                }`
              : ''}
          </>
        }
      >
        <Notice>
          <p data-testid="local-scan-count">{t('localScan.loaded', { count: places.length })}</p>
          <p className="text-ink-3">{t('reviews.browserOnly')}</p>
        </Notice>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5" role="group" aria-label={t('localScan.unit')}>
            {UNITS.map((u) => (
              <Button key={u} size="sm" aria-pressed={unit === u} onClick={() => setUnit(u)}>
                {u}
              </Button>
            ))}
          </div>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {/* The table only exists in this panel: it is handed over as it is now. */}
            <PdfReportButton
              target={() => ({
                payload: {
                  type: 'local_scan',
                  places: [...places],
                  ...(url ? { url } : {}),
                  target,
                  unit,
                  ...(enrichedJobId.current ? { enrichJobId: enrichedJobId.current } : {}),
                },
              })}
            />
          </span>
        </div>
        <DataTable
          data-testid="local-scan-table"
          caption={t('localScan.caption')}
          columns={columns}
          rows={scan.rows}
          getRowKey={(r) => r.key}
          isHighlighted={(r) => r.isTarget}
          {...scrollFrame(t('localScan.caption'))}
        />
      </Section>

      <Section
        title={t('localScan.gaps')}
        level={3}
        card={scan.gaps.length === 0 ? true : { padding: 'none' }}
      >
        {scan.gaps.length === 0 ? (
          <p className="text-label text-ink-3">
            {target ? t('localScan.noGaps') : t('localScan.gapsNeedTarget')}
          </p>
        ) : (
          <List density="compact" data-testid="local-scan-gaps">
            {scan.gaps.map((g) => (
              <ListItem
                key={g.category}
                title={g.category}
                meta={t('localScan.gapShare', {
                  count: g.count,
                  total: scan.competitors,
                  pct: Math.round(g.share * 100),
                })}
              />
            ))}
          </List>
        )}
      </Section>

      <Section title={t('localScan.enrich')} level={3}>
        <GlassCard className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              name="enrich-count"
              label={t('localScan.enrichCount', {
                max: Math.min(MAX_ENRICH_TARGETS, scan.rows.length),
              })}
              value={enrichCount}
              min={1}
              max={MAX_ENRICH_TARGETS}
              onChange={setEnrichCount}
            />
            <TextField
              name="language"
              label={t('audits.language')}
              value={language}
              maxLength={8}
              onChange={setLanguage}
            />
          </div>
          <DataForSeoAudit
            kind="business_info"
            client={client}
            params={params}
            vault={vault}
            openOptions={openOptions}
            download={download}
            now={now}
            {...(pollMs ? { pollMs } : {})}
          >
            {(job) => {
              // Remembered so the PDF report of the scan can include this table.
              enrichedJobId.current = job.id;
              return <EnrichedTable job={job} />;
            }}
          </DataForSeoAudit>
        </GlassCard>
      </Section>
    </>
  );
}
