import { rankColorBucket } from '@gbp/geo';
import type { HTMLAttributes, SVGProps } from 'react';
import { cx } from './cx';
import { t } from '@/lib/i18n';

/** The four heat bands of a rank, plus `none` for a point with no result yet. */
export type RankBand = 'top3' | 'top10' | 'top20' | 'out' | 'none';

export type RankPinStatus = 'done' | 'failed' | 'pending';

/** Band of a point. Uses the same thresholds as the metrics (`@gbp/geo`). */
export function rankBand(rank: number | null, status: RankPinStatus = 'done'): RankBand {
  if (status !== 'done') return 'none';
  return rankColorBucket(rank);
}

/** Text inside the pin: the rank, "20+" when not found, "×" failed, "…" pending. */
export function rankPinText(rank: number | null, status: RankPinStatus, depth: number): string {
  if (status === 'failed') return '×';
  if (status === 'pending') return '…';
  return rank === null ? `${depth}+` : String(rank);
}

const BAND_NAME = {
  top3: 'ui.rank.top3',
  top10: 'ui.rank.top10',
  top20: 'ui.rank.top20',
  out: 'ui.rank.out',
  none: 'ui.rank.none',
} as const satisfies Record<RankBand, string>;

/** "Rank 4, top 10", "Not in the top 20", "Failed", "Pending". */
export function rankPinLabel(rank: number | null, status: RankPinStatus, depth: number): string {
  if (status === 'failed') return t('ui.rank.failed');
  if (status === 'pending') return t('ui.rank.pending');
  if (rank === null) return t('ui.rank.notInTop', { depth });
  return t('ui.rank.label', { rank, band: t(BAND_NAME[rankBand(rank)]) });
}

/**
 * Each band has its own outline, so the bands can be told apart without colour:
 * circle (top 3), rounded square (4-10), hexagon (11-20), diamond (21+ or not found),
 * dashed circle (no result). Drawn in a 24 x 24 box.
 */
function BandShape({ band }: { band: RankBand }) {
  switch (band) {
    case 'top3':
      return <circle className="ui-pin__shape" cx="12" cy="12" r="10.5" />;
    case 'top10':
      return <rect className="ui-pin__shape" x="2" y="2" width="20" height="20" rx="5.5" />;
    case 'top20':
      return (
        <path className="ui-pin__shape" strokeLinejoin="round" d="M7 2.2h10l6 9.8-6 9.8H7L1 12z" />
      );
    case 'out':
      return (
        <path
          className="ui-pin__shape"
          strokeLinejoin="round"
          d="M12 0.5 23.5 12 12 23.5 0.5 12z"
        />
      );
    default:
      return <circle className="ui-pin__shape" cx="12" cy="12" r="10" />;
  }
}

export interface RankPinShapeProps extends Omit<SVGProps<SVGGElement>, 'rank'> {
  rank: number | null;
  status?: RankPinStatus;
  /** How deep the scan looked; "20+" is shown when the business is not found. */
  depth?: number;
  /** Centre of the pin in the parent SVG's units. */
  x?: number;
  y?: number;
  /** Side in the parent SVG's units. */
  size?: number;
  /** False draws the band shape alone, for pins too small to hold a readable number. */
  showText?: boolean;
}

/**
 * The pin as an SVG group, to place inside a map drawn in SVG. It is not named for
 * screen readers here: name the map, or list the points in a table next to it.
 */
export function RankPinShape({
  rank,
  status = 'done',
  depth = 20,
  x = 12,
  y = 12,
  size = 24,
  showText = true,
  ...rest
}: RankPinShapeProps) {
  const band = rankBand(rank, status);
  const text = rankPinText(rank, status, depth);
  const scale = size / 24;
  return (
    <g
      data-band={band}
      transform={`translate(${x - size / 2} ${y - size / 2}) scale(${scale})`}
      {...rest}
    >
      <BandShape band={band} />
      {showText ? (
        <text
          className="ui-pin__text"
          x="12"
          y="12"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={text.length > 2 ? 8.5 : text.length > 1 ? 10.5 : 12}
        >
          {text}
        </text>
      ) : null}
    </g>
  );
}

export interface RankPinProps extends Omit<SVGProps<SVGSVGElement>, 'rank'> {
  rank: number | null;
  status?: RankPinStatus;
  depth?: number;
  /** Side in px: 20 in tables, 24 by default, 28 on a map. */
  size?: number;
  /** Replaces the generated name ("Rank 4, top 10"). */
  label?: string;
  /** False draws the band shape alone (see `RankPinShape`). */
  showText?: boolean;
}

/** A rank as a pin: number, band colour and band shape. */
export function RankPin({
  rank,
  status = 'done',
  depth = 20,
  size = 24,
  label,
  showText = true,
  className,
  ...rest
}: RankPinProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cx('ui-pin', className)}
      role="img"
      aria-label={label ?? rankPinLabel(rank, status, depth)}
      focusable="false"
      {...rest}
    >
      <RankPinShape rank={rank} status={status} depth={depth} showText={showText} />
    </svg>
  );
}

export interface RankLegendProps extends HTMLAttributes<HTMLUListElement> {
  depth?: number;
  /** Texts of the four bands, best first. */
  labels?: readonly [string, string, string, string];
}

/** The key of the heat map: the four bands with their shape, colour and range. */
export function RankLegend({
  depth = 20,
  labels = ['1–3', '4–10', '11–20', `${depth}+`],
  className,
  ...rest
}: RankLegendProps) {
  const samples: ReadonlyArray<number | null> = [1, 4, 11, null];
  return (
    <ul className={cx('ui-legend', className)} {...rest}>
      {samples.map((rank, index) => (
        <li key={index} className="ui-legend__item">
          <svg viewBox="0 0 24 24" width={14} height={14} className="ui-pin" aria-hidden="true">
            <g data-band={rankBand(rank)}>
              <BandShape band={rankBand(rank)} />
            </g>
          </svg>
          {labels[index]}
        </li>
      ))}
    </ul>
  );
}
