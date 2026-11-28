import { useState } from 'react';
import { DataTable, Progress, type DataTableColumn } from '@/components/ui';
import { t } from '@/lib/i18n';
import { formatDecimal } from '@/lib/i18n/format';

/**
 * Small SVG charts for monthly series (no chart library). Volume and mean
 * rating have different scales, so they are two charts sharing the same
 * month axis, never one chart with two y-axes. Each chart has a hover
 * readout, per-mark titles and a table view.
 */

export interface MonthPoint {
  month: string;
  count: number;
  avgRating?: number | null;
}

const W = 320;
const H = 110;
const PAD = { top: 8, right: 4, bottom: 16, left: 22 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

function monthLabel(month: string): string {
  const [y, m] = month.split('-');
  return `${m}/${y?.slice(2)}`;
}

/** Bar with a 4px-rounded top, anchored to the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  if (h <= 0) return '';
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function AxisLabels({ data, step }: { data: MonthPoint[]; step: (i: number) => number }) {
  const every = Math.max(1, Math.ceil(data.length / 6));
  return (
    <g className="fill-ink-3" fontSize="8">
      {data.map((d, i) =>
        i % every === 0 || i === data.length - 1 ? (
          <text key={d.month} x={step(i)} y={H - 4} textAnchor="middle">
            {monthLabel(d.month)}
          </text>
        ) : null,
      )}
    </g>
  );
}

function Readout({ text }: { text: string | null }) {
  return (
    <p className="ui-num h-4 text-caption text-ink-2" aria-live="polite">
      {text ?? ''}
    </p>
  );
}

export function MonthlyVolumeChart({ data, title }: { data: MonthPoint[]; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (data.length === 0) return null;
  const max = Math.max(1, ...data.map((d) => d.count));
  const slot = PLOT_W / data.length;
  const gap = Math.min(2, slot / 3);
  const barW = Math.max(1, slot - gap);
  const step = (i: number) => PAD.left + i * slot + slot / 2;
  const current = hover !== null ? data[hover] : undefined;
  return (
    <figure className="grid min-w-0 gap-1" data-testid="volume-chart">
      <figcaption className="text-label font-semibold text-ink">{title}</figcaption>
      <Readout text={current ? `${monthLabel(current.month)}: ${current.count}` : null} />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title}>
        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={PAD.top + PLOT_H}
          y2={PAD.top + PLOT_H}
          className="stroke-line-strong"
        />
        <text x={PAD.left - 3} y={PAD.top + 6} textAnchor="end" fontSize="8" className="fill-ink-3">
          {max}
        </text>
        {data.map((d, i) => {
          const h = (d.count / max) * PLOT_H;
          const x = PAD.left + i * slot + gap / 2;
          return (
            <g key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <title>{`${monthLabel(d.month)}: ${d.count}`}</title>
              <rect
                x={PAD.left + i * slot}
                y={PAD.top}
                width={slot}
                height={PLOT_H}
                fill="transparent"
              />
              <path
                d={barPath(x, PAD.top + PLOT_H - h, barW, h)}
                className={hover === i ? 'fill-action-text' : 'fill-action'}
              />
            </g>
          );
        })}
        <AxisLabels data={data} step={step} />
      </svg>
    </figure>
  );
}

export function MonthlyRatingChart({ data, title }: { data: MonthPoint[]; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const rated = data.filter((d) => typeof d.avgRating === 'number');
  if (rated.length === 0) return null;
  const slot = PLOT_W / data.length;
  const step = (i: number) => PAD.left + i * slot + slot / 2;
  const yOf = (v: number) => PAD.top + PLOT_H - ((v - 1) / 4) * PLOT_H;
  // Break the line at months without reviews.
  const segments: string[] = [];
  let current = '';
  data.forEach((d, i) => {
    if (typeof d.avgRating !== 'number') {
      if (current) segments.push(current);
      current = '';
      return;
    }
    current += `${current ? 'L' : 'M'}${step(i)},${yOf(d.avgRating)}`;
  });
  if (current) segments.push(current);
  const hovered = hover !== null ? data[hover] : undefined;
  return (
    <figure className="grid min-w-0 gap-1" data-testid="rating-chart">
      <figcaption className="text-label font-semibold text-ink">{title}</figcaption>
      <Readout
        text={
          hovered
            ? `${monthLabel(hovered.month)}: ${
                typeof hovered.avgRating === 'number' ? formatDecimal(hovered.avgRating, 2) : '—'
              }`
            : null
        }
      />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title}>
        {[1, 3, 5].map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={yOf(v)}
              y2={yOf(v)}
              className={v === 1 ? 'stroke-line-strong' : 'stroke-line'}
            />
            <text
              x={PAD.left - 3}
              y={yOf(v) + 3}
              textAnchor="end"
              fontSize="8"
              className="fill-ink-3"
            >
              {v}★
            </text>
          </g>
        ))}
        {hovered ? (
          <line
            x1={step(hover as number)}
            x2={step(hover as number)}
            y1={PAD.top}
            y2={PAD.top + PLOT_H}
            className="stroke-ink-3"
            strokeDasharray="2 2"
          />
        ) : null}
        {segments.map((d) => (
          <path key={d} d={d} fill="none" strokeWidth="2" className="stroke-action-fill" />
        ))}
        {data.map((d, i) =>
          typeof d.avgRating === 'number' ? (
            <circle
              key={d.month}
              cx={step(i)}
              cy={yOf(d.avgRating)}
              r={hover === i ? 4.5 : 3.5}
              strokeWidth="2"
              className="fill-action-fill stroke-surface-solid"
            >
              <title>{`${monthLabel(d.month)}: ${formatDecimal(d.avgRating, 2)}`}</title>
            </circle>
          ) : null,
        )}
        {data.map((d, i) => (
          <rect
            key={`hit-${d.month}`}
            x={PAD.left + i * slot}
            y={PAD.top}
            width={slot}
            height={PLOT_H}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        <AxisLabels data={data} step={step} />
      </svg>
    </figure>
  );
}

/** Table view of the same monthly series (accessibility, exact values). */
export function MonthlyTable({
  data,
  withRating,
  caption,
}: {
  data: MonthPoint[];
  withRating: boolean;
  /** Names the table for screen readers (the title of the chart it repeats). */
  caption: string;
}) {
  if (data.length === 0) return null;
  const columns: DataTableColumn<MonthPoint>[] = [
    { id: 'month', header: t('charts.month'), rowHeader: true, cell: (d) => d.month },
    { id: 'count', header: t('charts.count'), numeric: true, cell: (d) => d.count },
  ];
  if (withRating) {
    columns.push({
      id: 'avgRating',
      header: t('charts.avgRating'),
      numeric: true,
      cell: (d) => (typeof d.avgRating === 'number' ? formatDecimal(d.avgRating, 2) : '—'),
    });
  }
  return (
    <details className="ui-disclosure">
      <summary>{t('charts.showTable')}</summary>
      <DataTable
        caption={caption}
        columns={columns}
        rows={data}
        getRowKey={(d) => d.month}
        maxHeight={240}
      />
    </details>
  );
}

/** Horizontal bars of the star distribution, labelled with counts. */
export function StarDistribution({
  distribution,
  total,
}: {
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  total: number;
}) {
  return (
    <div className="grid gap-2" data-testid="star-distribution">
      {([5, 4, 3, 2, 1] as const).map((star) => {
        const n = distribution[star];
        const pct = total > 0 ? (n / total) * 100 : 0;
        return (
          <Progress
            key={star}
            size="sm"
            tone={star <= 2 ? 'error' : star === 3 ? 'warn' : 'action'}
            label={`${star}★`}
            value={n}
            max={total}
            count={`${n} (${Math.round(pct)}%)`}
          />
        );
      })}
    </div>
  );
}
