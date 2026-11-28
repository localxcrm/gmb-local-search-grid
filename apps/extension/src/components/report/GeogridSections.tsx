import type { MapPin } from '@/components/map/map-model';
import { radiusFromSpacing, scanRadiusText, shortNumber } from '@/lib/geogrid/radius';
import type { ScanComparison } from '@/lib/history/compare';
import {
  formatRankMetric,
  formatShare,
  formatUsd,
  scanCompetitors,
  scanMetrics,
} from '@/lib/history/metrics';
import { t } from '@/lib/i18n';
import type { ReportScan, ReportScanPoint } from '@/lib/messaging/report-messages';
import { scanFromRecord } from '@/lib/report/model';
import { DataTable, KeyValues, Note, Section, StatGrid, dash } from './blocks';
import { GeogridFigure, type MapSnapshot } from './GeogridFigure';
import { formatDateTime, formatDecimal } from '@/lib/i18n/format';

const pointKey = (p: { row: number; col: number }) => `${p.row}:${p.col}`;
const dateTime = (ms: number) => formatDateTime(ms);

export function scanPins(
  points: readonly ReportScanPoint[],
  changes?: ReadonlyMap<string, MapPin['change']>,
): MapPin[] {
  return points.map((p) => ({
    key: pointKey(p),
    lat: p.lat,
    lng: p.lng,
    status: p.status,
    rank: p.rank,
    top3: p.top3,
    ...(changes?.get(pointKey(p)) ? { change: changes.get(pointKey(p)) } : {}),
  }));
}

/** What a pin says, in words: "#4", "not in the top 20", "no result", "not answered yet". */
export function rankText(p: Pick<ReportScanPoint, 'status' | 'rank'>, depth: number): string {
  if (p.status === 'failed' || p.status === 'cancelled') return t('report.geogrid.noResult');
  if (p.status !== 'done') return t('report.geogrid.pending');
  return p.rank === null ? t('results.notFound', { depth }) : `#${p.rank}`;
}

function Metrics({ scan }: { scan: ReportScan }) {
  const m = scanMetrics(scan.points, scan.depth);
  const failed = scan.points.filter((p) => p.status === 'failed').length;
  return (
    <Section testId="report-metrics">
      <StatGrid
        columns={3}
        stats={[
          { id: 'arp', label: t('results.avgRank'), value: formatRankMetric(m.arp) },
          { id: 'atrp', label: t('results.avgTotalRank'), value: formatRankMetric(m.atrp) },
          { id: 'solv', label: t('results.top3Share'), value: formatShare(m.solv) },
        ]}
      />
      <p>
        {t('results.found', { found: m.found, total: m.total, depth: scan.depth })}
        {failed > 0 ? ` · ${t('report.geogrid.failed', { count: failed })}` : ''}
      </p>
      <p className="ui-report__small">{t('report.geogrid.metricsHelp')}</p>
      {scan.complete ? null : (
        <Note testId="report-incomplete">{t('report.geogrid.incomplete')}</Note>
      )}
    </Section>
  );
}

function Parameters({ scan }: { scan: ReportScan }) {
  const radius = radiusFromSpacing(scan.spacing.value, scan.gridSize);
  const side = shortNumber(radius * 2);
  const rows = [
    { id: 'keyword', label: t('report.geogrid.keyword'), value: scan.keyword },
    {
      id: 'grid',
      label: t('report.geogrid.grid'),
      value: t('report.geogrid.gridValue', {
        grid: scan.gridSize,
        points: scan.gridSize * scan.gridSize,
      }),
    },
    {
      id: 'radius',
      label: t('report.geogrid.radius'),
      value: t('report.geogrid.radiusValue', {
        radius: scanRadiusText(scan.spacing, scan.gridSize),
        spacing: shortNumber(scan.spacing.value),
        side,
        unit: scan.spacing.unit,
      }),
    },
    {
      id: 'center',
      label: t('report.geogrid.center'),
      value: `${scan.place.lat.toFixed(5)}, ${scan.place.lng.toFixed(5)}`,
    },
    { id: 'mode', label: t('geogrid.mode'), value: t(`history.mode.${scan.mode}`) },
    {
      id: 'search',
      label: t('report.geogrid.search'),
      value: t('report.geogrid.searchValue', {
        zoom: scan.zoom,
        language: scan.languageCode,
        device: t(`geogrid.device.${scan.device}`),
        depth: scan.depth,
      }),
    },
    { id: 'date', label: t('report.geogrid.date'), value: dateTime(scan.createdAt) },
    ...(scan.estimatedCost !== undefined || scan.actualCost !== undefined
      ? [
          {
            id: 'cost',
            label: t('report.geogrid.cost'),
            value: [
              scan.estimatedCost !== undefined
                ? t('results.costEstimated', { amount: formatUsd(scan.estimatedCost) })
                : null,
              scan.actualCost !== undefined
                ? t('results.costActual', { amount: formatUsd(scan.actualCost) })
                : null,
            ]
              .filter(Boolean)
              .join(' · '),
          },
        ]
      : []),
  ];
  return (
    <Section title={t('results.params')} testId="report-params">
      <KeyValues rows={rows} />
    </Section>
  );
}

function Competitors({ scan }: { scan: ReportScan }) {
  const competitors = scanCompetitors(scan.points, scan.place, 10);
  return (
    <Section title={t('results.competitors')} testId="report-competitors">
      {competitors.length === 0 ? (
        <p>{t('results.noCompetitors')}</p>
      ) : (
        <DataTable
          head={[
            '#',
            t('report.geogrid.business'),
            t('report.geogrid.pointsShare'),
            t('report.geogrid.avgPosition'),
          ]}
        >
          {competitors.map((c, i) => (
            <tr key={c.id}>
              <td>{i + 1}</td>
              <td>{c.name || c.id}</td>
              <td>
                {formatShare(c.share)} ({c.appearances})
              </td>
              <td>{formatDecimal(c.averagePosition, 1)}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </Section>
  );
}

function top3Text(p: ReportScanPoint): string {
  if (p.top3.length === 0) return dash;
  return p.top3
    .map((c) => `#${c.rank} ${c.name || c.id}${c.self ? ` (${t('results.self')})` : ''}`)
    .join(' · ');
}

function PointsTable({ scan }: { scan: ReportScan }) {
  return (
    <Section title={t('report.geogrid.points')} testId="report-points" flow>
      <p className="ui-report__small">{t('report.geogrid.pointsHelp')}</p>
      <DataTable
        head={[
          t('report.geogrid.point'),
          t('audit.field.coordinates'),
          t('report.geogrid.rank'),
          t('results.top3'),
        ]}
      >
        {scan.points.map((p) => (
          <tr key={pointKey(p)} data-point={pointKey(p)}>
            <td className="whitespace-nowrap">
              {p.row + 1}·{p.col + 1}
            </td>
            <td className="whitespace-nowrap">
              {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
            </td>
            <td className="whitespace-nowrap font-semibold">{rankText(p, scan.depth)}</td>
            <td>{top3Text(p)}</td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

/** One scan: metrics, the grid picture, its settings, the competitors and every point. */
export function GeogridReport({
  scan,
  snapshot,
}: {
  scan: ReportScan;
  snapshot?: MapSnapshot | null;
}) {
  return (
    <>
      <Metrics scan={scan} />
      <Section title={t('report.geogrid.map')}>
        <GeogridFigure
          pins={scanPins(scan.points)}
          depth={scan.depth}
          center={{ lat: scan.place.lat, lng: scan.place.lng }}
          snapshot={snapshot ?? null}
        />
      </Section>
      <Parameters scan={scan} />
      <Competitors scan={scan} />
      <PointsTable scan={scan} />
    </>
  );
}

function signed(value: number | null, digits: number, suffix = ''): string {
  if (value === null) return dash;
  return `${value > 0 ? '+' : ''}${formatDecimal(value, digits)}${suffix}`;
}

const changeText = (change: 'up' | 'down' | 'same' | 'na', delta: number | null): string => {
  if (change === 'up') return `↑ ${t('report.compare.up', { count: delta ?? 0 })}`;
  if (change === 'down') return `↓ ${t('report.compare.down', { count: Math.abs(delta ?? 0) })}`;
  if (change === 'same') return `= ${t('report.compare.same')}`;
  return dash;
};

/** Two scans of the same business and keyword: metrics side by side, the newer grid with ↑ / ↓. */
export function GeogridCompareReport({
  comparison,
  snapshot,
}: {
  comparison: ScanComparison;
  snapshot?: MapSnapshot | null;
}) {
  const { before, after, metrics } = comparison;
  const older = scanFromRecord(before);
  const newer = scanFromRecord(after);
  const changes = new Map<string, MapPin['change']>(
    comparison.points.map((p) => [pointKey(p), p.change]),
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
    <>
      <Section testId="report-compare-metrics">
        <p>
          <span className="font-semibold">{after.keyword}</span> ·{' '}
          {t('compare.range', {
            before: dateTime(before.createdAt),
            after: dateTime(after.createdAt),
          })}
        </p>
        <DataTable
          head={[
            t('report.compare.metric'),
            t('report.compare.before'),
            t('report.compare.after'),
            t('report.compare.change'),
          ]}
        >
          {rows.map((r) => (
            <tr key={r.label} data-metric={r.label}>
              <th scope="row" className="font-medium">
                {r.label}
              </th>
              <td>{r.b}</td>
              <td className="font-semibold">{r.a}</td>
              <td>{r.d}</td>
            </tr>
          ))}
        </DataTable>
        <p className="ui-report__small">{t('report.compare.help')}</p>
        {comparison.sameGrid ? (
          <p data-testid="report-compare-summary">
            ↑ {t('compare.improved', { count: comparison.improved })} · ↓{' '}
            {t('compare.declined', { count: comparison.declined })}
          </p>
        ) : (
          <Note>{t('compare.gridDiffers')}</Note>
        )}
      </Section>

      <Section title={t('report.compare.map', { date: dateTime(after.createdAt) })}>
        <GeogridFigure
          pins={scanPins(newer.points, comparison.sameGrid ? changes : undefined)}
          depth={newer.depth}
          center={{ lat: newer.place.lat, lng: newer.place.lng }}
          snapshot={snapshot ?? null}
          compare={comparison.sameGrid}
        />
      </Section>

      <Section title={t('report.compare.scans')} testId="report-compare-params">
        <DataTable
          head={[
            '',
            t('report.geogrid.date'),
            t('report.geogrid.grid'),
            t('report.geogrid.radius'),
            t('geogrid.mode'),
            t('report.geogrid.cost'),
          ]}
        >
          {(
            [
              [t('report.compare.before'), older],
              [t('report.compare.after'), newer],
            ] as const
          ).map(([label, s]) => (
            <tr key={label}>
              <th scope="row" className="font-medium">
                {label}
              </th>
              <td>{dateTime(s.createdAt)}</td>
              <td>
                {s.gridSize}×{s.gridSize}
              </td>
              <td>{scanRadiusText(s.spacing, s.gridSize)}</td>
              <td>{t(`history.mode.${s.mode}`)}</td>
              <td>{s.actualCost !== undefined ? formatUsd(s.actualCost) : dash}</td>
            </tr>
          ))}
        </DataTable>
      </Section>

      {comparison.sameGrid ? (
        <Section title={t('report.compare.points')} testId="report-compare-points" flow>
          <DataTable
            head={[
              t('report.geogrid.point'),
              t('report.compare.before'),
              t('report.compare.after'),
              t('report.compare.change'),
              t('report.compare.top3After'),
            ]}
          >
            {comparison.points.map((p) => {
              const now = newer.points.find((x) => x.row === p.row && x.col === p.col);
              const was = older.points.find((x) => x.row === p.row && x.col === p.col);
              return (
                <tr key={pointKey(p)} data-point={pointKey(p)} data-change={p.change}>
                  <td className="whitespace-nowrap">
                    {p.row + 1}·{p.col + 1}
                  </td>
                  <td className="whitespace-nowrap">{was ? rankText(was, older.depth) : dash}</td>
                  <td className="whitespace-nowrap font-semibold">
                    {now ? rankText(now, newer.depth) : dash}
                  </td>
                  <td className="whitespace-nowrap">{changeText(p.change, p.delta)}</td>
                  <td>{now ? top3Text(now) : dash}</td>
                </tr>
              );
            })}
          </DataTable>
        </Section>
      ) : (
        <PointsTable scan={newer} />
      )}
      <Competitors scan={newer} />
    </>
  );
}
