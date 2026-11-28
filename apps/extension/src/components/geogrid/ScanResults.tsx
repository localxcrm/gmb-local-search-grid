import { useMemo, useState } from 'react';
import { GridMap } from '@/components/map/GridMap';
import { pinStatus, type MapPin } from '@/components/map/map-model';
import {
  CostEstimate,
  DataTable,
  GlassCard,
  RankLegend,
  RankPin,
  Section,
  Stat,
  StatGrid,
  type DataTableColumn,
} from '@/components/ui';
import {
  formatRankMetric,
  formatShare,
  formatUsd,
  scanCompetitors,
  scanMetrics,
} from '@/lib/history/metrics';
import type { Competitor, ScanPlace } from '@/lib/history/schema';
import { t } from '@/lib/i18n';
import { formatDecimal } from '@/lib/i18n/format';

export interface ResultPoint {
  row: number;
  col: number;
  lat: number;
  lng: number;
  status: MapPin['status'];
  rank: number | null;
  top3: readonly Competitor[];
}

export const pointKey = (p: { row: number; col: number }) => `${p.row}:${p.col}`;

function Metric({ label, value }: { label: string; value: string }) {
  return <Stat label={label} value={<span data-metric={label}>{value}</span>} />;
}

export function MetricsRow({ points, depth }: { points: readonly ResultPoint[]; depth: number }) {
  const m = scanMetrics(points, depth);
  const failed = points.filter((p) => p.status === 'failed').length;
  return (
    <div className="grid gap-1.5">
      <StatGrid>
        <Metric label={t('results.avgRank')} value={formatRankMetric(m.arp)} />
        <Metric label={t('results.avgTotalRank')} value={formatRankMetric(m.atrp)} />
        <Metric label={t('results.top3Share')} value={formatShare(m.solv)} />
      </StatGrid>
      <p className="text-label text-ink-2">
        {t('results.found', { found: m.found, total: m.total, depth })}
      </p>
      {failed > 0 ? (
        <p className="text-caption text-ink-3">{t('results.failedPoints', { count: failed })}</p>
      ) : null}
    </div>
  );
}

type CompetitorRow = ReturnType<typeof scanCompetitors>[number];

/** Built on each render: the headers follow the UI language. */
function competitorColumns(): ReadonlyArray<DataTableColumn<CompetitorRow>> {
  return [
    {
      id: 'name',
      header: t('geogrid.col.business'),
      rowHeader: true,
      cell: (c) => <span className="break-words">{c.name || c.id}</span>,
    },
    {
      id: 'share',
      header: t('geogrid.col.share'),
      numeric: true,
      cell: (c) => formatShare(c.share),
    },
    {
      id: 'position',
      header: t('geogrid.col.position'),
      numeric: true,
      cell: (c) => formatDecimal(c.averagePosition, 1),
    },
  ];
}

/** Map, metrics, the clicked point's top 3 and the competitor list of one scan. */
export function ScanResults({
  place,
  points,
  depth,
  estimatedCost,
  actualCost,
  changes,
}: {
  place: ScanPlace;
  points: readonly ResultPoint[];
  depth: number;
  estimatedCost?: number;
  actualCost?: number;
  /** Comparison: ↑ / ↓ per point key. */
  changes?: ReadonlyMap<string, MapPin['change']>;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const pins = useMemo<MapPin[]>(
    () =>
      points.map((p) => ({
        key: pointKey(p),
        lat: p.lat,
        lng: p.lng,
        status: p.status,
        rank: p.rank,
        top3: p.top3,
        ...(changes?.get(pointKey(p)) ? { change: changes.get(pointKey(p)) } : {}),
      })),
    [points, changes],
  );
  const competitors = useMemo(() => scanCompetitors(points, place, 10), [points, place]);
  const point = points.find((p) => pointKey(p) === selected);

  return (
    <div className="grid gap-3">
      <MetricsRow points={points} depth={depth} />

      <GlassCard className="grid gap-2">
        <GridMap
          pins={pins}
          depth={depth}
          marker={{ lat: place.lat, lng: place.lng }}
          selectedKey={selected}
          onPinClick={setSelected}
        />
        <RankLegend depth={depth} />
        <p className="text-caption text-ink-3">{t('results.legend')}</p>
      </GlassCard>

      <GlassCard as="section" tone="inset" className="text-label" aria-live="polite">
        {point ? (
          <div className="grid gap-1.5" data-testid="point-details">
            <h3 className="flex items-center gap-2 font-semibold text-ink">
              <RankPin
                rank={point.rank}
                status={pinStatus(point)}
                depth={depth}
                size={20}
                aria-hidden="true"
              />
              <span>
                {t('results.point', { row: point.row + 1, col: point.col + 1 })} ·{' '}
                {point.status === 'done'
                  ? t('results.rankHere', {
                      rank:
                        point.rank === null ? t('results.notFound', { depth }) : `#${point.rank}`,
                    })
                  : t('results.noResult')}
              </span>
            </h3>
            {point.top3.length > 0 ? (
              <>
                <p className="text-caption text-ink-3">{t('results.top3')}</p>
                <ol className="m-0 grid list-none gap-1 p-0">
                  {point.top3.map((c) => (
                    <li
                      key={`${c.rank}-${c.id}`}
                      className={`break-words ${c.self ? 'font-semibold text-ink' : 'text-ink-2'}`}
                    >
                      <span className="ui-num">#{c.rank}</span> {c.name || c.id}
                      {c.self ? ` (${t('results.self')})` : ''}
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
          </div>
        ) : (
          <p className="text-ink-3">{t('results.selectPoint')}</p>
        )}
      </GlassCard>

      <Section title={t('results.competitors')} level={3}>
        <DataTable
          caption={t('results.competitors')}
          columns={competitorColumns()}
          rows={competitors}
          getRowKey={(c) => c.id}
          empty={t('results.noCompetitors')}
          data-testid="competitors"
        />
      </Section>

      {estimatedCost !== undefined || actualCost !== undefined ? (
        <CostEstimate
          {...(estimatedCost !== undefined ? { estimated: formatUsd(estimatedCost) } : {})}
          {...(actualCost !== undefined ? { actual: formatUsd(actualCost) } : {})}
          estimatedLabel={t('geogrid.cost.estimated')}
          actualLabel={t('geogrid.cost.actual')}
        />
      ) : null}
    </div>
  );
}
