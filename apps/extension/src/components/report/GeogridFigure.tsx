import type { CSSProperties } from 'react';
import {
  PIN_COLORS,
  boundsOf,
  changeArrow,
  graticuleStep,
  gridSide,
  pinLabel,
  pinTone,
  type MapPin,
  type PinTone,
} from '@/components/map/map-model';
import { t } from '@/lib/i18n';

/**
 * The grid of a scan as a printed picture: every point is a pin with its
 * rank, drawn in SVG over the base map picture when there is one, or over a
 * plain lat/lng grid.
 *
 * The four rank bands differ by shape and outline as well as by color, so a
 * black-and-white print (or a reader who does not tell the colors apart)
 * still reads them:
 *
 *   1–3    circle with a second ring around it
 *   4–10   circle
 *   11–20  rounded square with a dashed outline
 *   21+    square with a heavy outline (also "not found")
 *   no result: white circle with a dotted outline and "×"
 */

export interface FigurePoint {
  x: number;
  y: number;
}

/** Where everything goes inside a `width × height` picture. */
export interface MapFrame {
  width: number;
  height: number;
  positions: Record<string, FigurePoint>;
  /** The business (center of the grid). */
  marker: FigurePoint | null;
  /** Lat/lng lines of the plain grid (absent over a base map). */
  lines?: { lat: Array<{ value: number; y: number }>; lng: Array<{ value: number; x: number }> };
}

/** A base map picture and where its pins go (see `capture-map.ts`). */
export interface MapSnapshot {
  image: string;
  width: number;
  height: number;
  positions: Record<string, FigurePoint>;
  marker: FigurePoint | null;
  /** Credit of the map data and its provider, printed under the picture. */
  attribution: string;
}

export const FIGURE_WIDTH = 720;

/** Lays the pins out without a base map: equal distances on the ground look equal. */
export function planMapFrame(
  pins: ReadonlyArray<Pick<MapPin, 'key' | 'lat' | 'lng'>>,
  center: { lat: number; lng: number } | null,
  width = FIGURE_WIDTH,
): MapFrame {
  const b = boundsOf(center ? [...pins, center] : pins, 0.12);
  const midLat = (b.minLat + b.maxLat) / 2;
  const kx = Math.max(0.05, Math.cos((midLat * Math.PI) / 180));
  const spanX = (b.maxLng - b.minLng) * kx;
  const spanY = b.maxLat - b.minLat;
  // The whole area always fits: as wide as the picture, and never taller than it is wide.
  const scale = Math.min(width / spanX, width / spanY);
  const height = Math.round(Math.max(width * 0.5, spanY * scale));
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const x = (lng: number) => (lng - b.minLng) * kx * scale + offsetX;
  const y = (lat: number) => (b.maxLat - lat) * scale + offsetY;
  const lngAt = (px: number) => (px - offsetX) / (kx * scale) + b.minLng;
  const latAt = (py: number) => b.maxLat - (py - offsetY) / scale;

  const latStep = graticuleStep(latAt(0) - latAt(height));
  const lngStep = graticuleStep(lngAt(width) - lngAt(0));
  const lat: Array<{ value: number; y: number }> = [];
  for (let v = Math.ceil(latAt(height) / latStep) * latStep; v <= latAt(0); v += latStep) {
    lat.push({ value: v, y: y(v) });
  }
  const lng: Array<{ value: number; x: number }> = [];
  for (let v = Math.ceil(lngAt(0) / lngStep) * lngStep; v <= lngAt(width); v += lngStep) {
    lng.push({ value: v, x: x(v) });
  }

  const positions: Record<string, FigurePoint> = {};
  for (const pin of pins) positions[pin.key] = { x: x(pin.lng), y: y(pin.lat) };
  return {
    width,
    height,
    positions,
    marker: center ? { x: x(center.lng), y: y(center.lat) } : null,
    lines: { lat, lng },
  };
}

const OUTLINE = '#111827';

/** One pin, centered on (0, 0). */
export function PinShape({ tone, r }: { tone: PinTone; r: number }) {
  const fill = PIN_COLORS[tone].fill;
  switch (tone) {
    case 'green':
      return (
        <>
          <circle r={r + 3.5} fill="#ffffff" stroke={OUTLINE} strokeWidth={1.4} />
          <circle r={r} fill={fill} stroke={OUTLINE} strokeWidth={1.4} />
        </>
      );
    case 'yellow':
      return <circle r={r} fill={fill} stroke={OUTLINE} strokeWidth={1.4} />;
    case 'orange':
      return (
        <rect
          x={-r}
          y={-r}
          width={r * 2}
          height={r * 2}
          rx={r * 0.35}
          fill={fill}
          stroke={OUTLINE}
          strokeWidth={1.6}
          strokeDasharray="5 3"
        />
      );
    case 'red':
      return (
        <rect
          x={-r}
          y={-r}
          width={r * 2}
          height={r * 2}
          fill={fill}
          stroke={OUTLINE}
          strokeWidth={3}
        />
      );
    default:
      return (
        <circle
          r={r}
          fill="#ffffff"
          stroke={tone === 'grey' ? '#374151' : '#9ca3af'}
          strokeWidth={1.4}
          strokeDasharray="2 2.5"
        />
      );
  }
}

const pinTextColor = (tone: PinTone) =>
  tone === 'grey' || tone === 'pending' ? '#374151' : PIN_COLORS[tone].text;

/** The pins (and the business marker) of a frame, as one SVG. */
export function PinLayer({
  frame,
  pins,
  depth,
  overlay,
}: {
  frame: Pick<MapFrame, 'width' | 'height' | 'positions' | 'marker' | 'lines'>;
  pins: readonly MapPin[];
  depth: number;
  /** Drawn over a picture: no background, no lat/lng lines. */
  overlay: boolean;
}) {
  // Up to 9×9 the pins keep their fixed sizes; larger grids shrink them to fit between
  // neighbours (about 12 at 21×21), and the number with them.
  const side = gridSide(pins.length);
  const placed = pins.flatMap((p) => (frame.positions[p.key] ? [frame.positions[p.key]!] : []));
  let gap = Infinity;
  if (side > 1 && placed.length > 1) {
    const xs = placed.map((p) => p.x);
    const ys = placed.map((p) => p.y);
    gap =
      Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / (side - 1);
  }
  const r = Math.min(
    pins.length > 49 ? 15 : pins.length > 25 ? 17 : 19,
    Math.max(6, (gap - 9) / 2),
  );
  const font = Math.min(1, r / 15);
  return (
    <svg
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      className={overlay ? 'absolute inset-0 h-full w-full' : 'block w-full'}
      role="img"
      aria-label={t('report.geogrid.mapLabel')}
      data-testid="report-grid"
    >
      {overlay ? null : (
        <>
          <rect x={0.5} y={0.5} width={frame.width - 1} height={frame.height - 1} fill="#ffffff" />
          {frame.lines?.lat.map((l) => (
            <g key={`lat${l.value}`}>
              <line x1={0} x2={frame.width} y1={l.y} y2={l.y} stroke="#9ca3af" strokeWidth={0.6} />
              <text x={4} y={l.y - 4} fontSize={13} fill="#374151">
                {l.value.toFixed(3)}
              </text>
            </g>
          ))}
          {frame.lines?.lng.map((l) => (
            <g key={`lng${l.value}`}>
              <line y1={0} y2={frame.height} x1={l.x} x2={l.x} stroke="#9ca3af" strokeWidth={0.6} />
              <text x={l.x + 4} y={frame.height - 5} fontSize={13} fill="#374151">
                {l.value.toFixed(3)}
              </text>
            </g>
          ))}
        </>
      )}
      {frame.marker ? (
        <circle
          cx={frame.marker.x}
          cy={frame.marker.y}
          r={r + 9}
          fill="none"
          stroke="#1d4ed8"
          strokeWidth={2.5}
          strokeDasharray="6 4"
          data-testid="report-grid-center"
        />
      ) : null}
      {pins.map((pin) => {
        const at = frame.positions[pin.key];
        if (!at) return null;
        const tone = pinTone(pin);
        const label = pinLabel(pin, depth);
        const arrow = changeArrow(pin.change);
        return (
          <g
            key={pin.key}
            transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`}
            data-pin={pin.key}
            data-tone={tone}
          >
            <PinShape tone={tone} r={r} />
            <text
              y={(label.length > 2 ? 4 : 5) * font}
              textAnchor="middle"
              fontSize={(label.length > 2 ? 12 : 15) * font}
              fontWeight={700}
              fill={pinTextColor(tone)}
            >
              {label}
            </text>
            {arrow ? (
              <text
                x={r + 2}
                y={-r + 6}
                fontSize={17}
                fontWeight={700}
                fill={OUTLINE}
                stroke="#ffffff"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {arrow}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

const LEGEND: ReadonlyArray<{
  tone: PinTone;
  label: 'top3' | 'top10' | 'top20' | 'rest' | 'none';
}> = [
  { tone: 'green', label: 'top3' },
  { tone: 'yellow', label: 'top10' },
  { tone: 'orange', label: 'top20' },
  { tone: 'red', label: 'rest' },
  { tone: 'grey', label: 'none' },
];

/** The four bands and "no result", each with the shape it has on the map. */
export function PinLegend({ compare = false }: { compare?: boolean }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" data-testid="report-legend">
      {LEGEND.map(({ tone, label }) => (
        <li key={tone} className="flex items-center gap-1.5">
          <svg viewBox="-13 -13 26 26" width={18} height={18} aria-hidden="true">
            <PinShape tone={tone} r={8} />
          </svg>
          {t(`report.geogrid.legend.${label}`)}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <svg viewBox="-13 -13 26 26" width={18} height={18} aria-hidden="true">
          <circle r={10} fill="none" stroke="#1d4ed8" strokeWidth={2} strokeDasharray="4 3" />
        </svg>
        {t('report.geogrid.legend.business')}
      </li>
      {compare ? <li>{t('report.geogrid.legend.change')}</li> : null}
    </ul>
  );
}

/**
 * The picture of the grid: over the base map when `snapshot` is given (with
 * the provider's credit printed below), otherwise over the plain grid.
 */
export function GeogridFigure({
  pins,
  depth,
  center,
  snapshot,
  compare = false,
}: {
  pins: readonly MapPin[];
  depth: number;
  center: { lat: number; lng: number } | null;
  snapshot?: MapSnapshot | null;
  compare?: boolean;
}) {
  const plain = planMapFrame(pins, center);
  return (
    <figure
      className="ui-report__figure report-section"
      // Sized to share the first page with the header and the metrics, on Letter and on A4.
      style={{ '--report-figure-width': snapshot ? '6.4in' : '5.2in' } as CSSProperties}
      data-testid="report-map"
      data-basemap={snapshot ? 'yes' : 'no'}
    >
      {snapshot ? (
        <>
          <div
            className="ui-report__frame"
            style={{ aspectRatio: `${snapshot.width} / ${snapshot.height}` }}
          >
            <img
              src={snapshot.image}
              alt=""
              className="block h-full w-full"
              data-testid="report-basemap"
            />
            <PinLayer frame={snapshot} pins={pins} depth={depth} overlay />
          </div>
          <p className="ui-report__credit" data-testid="report-attribution">
            {snapshot.attribution}
          </p>
        </>
      ) : (
        <PinLayer frame={plain} pins={pins} depth={depth} overlay={false} />
      )}
      <figcaption>
        <PinLegend compare={compare} />
      </figcaption>
    </figure>
  );
}
