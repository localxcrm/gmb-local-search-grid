import type { KeyboardEvent, MouseEvent } from 'react';
import { RankPinShape, rankPinLabel } from '@/components/ui';
import { t } from '@/lib/i18n';
import {
  PIN_LABEL_MIN_SIZE,
  boundsOf,
  changeArrow,
  graticuleStep,
  gridSide,
  pinSizeFor,
  pinStatus,
  pinTone,
  type MapPin,
} from './map-model';

/**
 * Map without tiles: neutral background, lat/lng grid lines and the pins.
 * Used when WebGL is missing or the base map cannot be loaded. Pure SVG, no
 * network. Every colour is a design token, so it follows the theme.
 */

export interface MapViewProps {
  pins: readonly MapPin[];
  depth: number;
  /** Extra point shown as a ring (the business, a teleport target...). */
  marker?: { lat: number; lng: number } | null;
  selectedKey?: string | null;
  /** Points that set the visible area (default: the pins and the marker). */
  area?: ReadonlyArray<{ lat: number; lng: number }>;
  onPinClick?: (key: string) => void;
  onMapClick?: (lat: number, lng: number) => void;
}

const W = 320;

export function FallbackMap({
  pins,
  depth,
  marker,
  selectedKey,
  area,
  onPinClick,
  onMapClick,
  note,
}: MapViewProps & { note?: string }) {
  const b = boundsOf(area ?? (marker ? [...pins, marker] : pins));
  const midLat = (b.minLat + b.maxLat) / 2;
  const kx = Math.cos((midLat * Math.PI) / 180);
  const spanX = (b.maxLng - b.minLng) * kx;
  const spanY = b.maxLat - b.minLat;
  const scale = W / Math.max(spanX, spanY * 0.6);
  const H = Math.round(Math.min(W * 1.2, Math.max(W * 0.6, spanY * scale)));
  const x = (lng: number) => (lng - b.minLng) * kx * scale + (W - spanX * scale) / 2;
  const y = (lat: number) => (b.maxLat - lat) * scale + (H - spanY * scale) / 2;
  const lngAt = (px: number) => (px - (W - spanX * scale) / 2) / (kx * scale) + b.minLng;
  const latAt = (py: number) => b.maxLat - (py - (H - spanY * scale) / 2) / scale;

  const latStep = graticuleStep(spanY);
  const lngStep = graticuleStep(b.maxLng - b.minLng);
  const latLines: number[] = [];
  for (let v = Math.ceil(latAt(H) / latStep) * latStep; v <= latAt(0); v += latStep)
    latLines.push(v);
  const lngLines: number[] = [];
  for (let v = Math.ceil(lngAt(0) / lngStep) * lngStep; v <= lngAt(W); v += lngStep)
    lngLines.push(v);

  function handleClick(e: MouseEvent<SVGSVGElement>) {
    if (!onMapClick) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const py = ((e.clientY - rect.top) / rect.height) * H;
    onMapClick(latAt(py), lngAt(px));
  }

  // Pins shrink with the gap between points (a 21×21 grid has them about 12 apart here);
  // too small for a readable number, they keep their band shape and colour only.
  const side = gridSide(pins.length);
  let spacing = Infinity;
  if (side > 1) {
    const pb = boundsOf(pins, 0);
    spacing = Math.max(x(pb.maxLng) - x(pb.minLng), y(pb.minLat) - y(pb.maxLat)) / (side - 1);
  }
  const size = pinSizeFor(spacing, pins.length > 49 ? 22 : 26, 8);
  const showText = size >= PIN_LABEL_MIN_SIZE;
  const r = size / 2;

  return (
    <figure className="m-0 grid gap-1.5" data-testid="fallback-map">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={`block w-full rounded-control border border-line ${onMapClick ? 'cursor-crosshair' : ''}`}
        // With pins to press it is a group of buttons; otherwise one picture.
        role={onPinClick ? 'group' : 'img'}
        aria-label={t('map.gridLabel')}
        onClick={handleClick}
      >
        <rect width={W} height={H} fill="var(--color-map-land)" />
        {latLines.map((v) => (
          <g key={`lat${v}`}>
            <line
              x1={0}
              x2={W}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--color-map-label)"
              strokeOpacity={0.35}
              strokeWidth={0.5}
            />
            <text x={2} y={y(v) - 2} fontSize={7} fill="var(--color-map-label)">
              {v.toFixed(3)}
            </text>
          </g>
        ))}
        {lngLines.map((v) => (
          <g key={`lng${v}`}>
            <line
              y1={0}
              y2={H}
              x1={x(v)}
              x2={x(v)}
              stroke="var(--color-map-label)"
              strokeOpacity={0.35}
              strokeWidth={0.5}
            />
            <text x={x(v) + 2} y={H - 2} fontSize={7} fill="var(--color-map-label)">
              {v.toFixed(3)}
            </text>
          </g>
        ))}
        {marker ? (
          <circle
            cx={x(marker.lng)}
            cy={y(marker.lat)}
            r={r + 5}
            fill="none"
            stroke="var(--color-info)"
            strokeWidth={2}
            strokeDasharray="3 2"
            data-testid="map-marker"
          />
        ) : null}
        {pins.map((pin) => {
          const tone = pinTone(pin);
          const status = pinStatus(pin);
          const selected = pin.key === selectedKey;
          const arrow = changeArrow(pin.change);
          const px = x(pin.lng);
          const py = y(pin.lat);
          return (
            <g
              key={pin.key}
              data-pin={pin.key}
              data-tone={tone}
              className={
                onPinClick
                  ? 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'
                  : undefined
              }
              {...(onPinClick
                ? {
                    role: 'button',
                    tabIndex: 0,
                    'aria-pressed': selected,
                    'aria-label': `${rankPinLabel(pin.rank, status, depth)}${arrow ? ` ${arrow}` : ''}`,
                    onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      onPinClick(pin.key);
                    },
                  }
                : {})}
              onClick={(e) => {
                if (!onPinClick) return;
                e.stopPropagation();
                onPinClick(pin.key);
              }}
            >
              {selected ? (
                <circle
                  cx={px}
                  cy={py}
                  r={r + 3}
                  fill="none"
                  stroke="var(--color-ink)"
                  strokeWidth={2}
                />
              ) : null}
              <RankPinShape
                rank={pin.rank}
                status={status}
                depth={depth}
                x={px}
                y={py}
                size={size}
                showText={showText}
              />
              {arrow ? (
                <text
                  x={px + r}
                  y={py - r + 4}
                  fontSize={11}
                  fontWeight={700}
                  fill={pin.change === 'up' ? 'var(--color-ok)' : 'var(--color-error)'}
                  // A halo in the map's colour keeps the arrow readable over a neighbour pin.
                  stroke="var(--color-map-land)"
                  strokeWidth={2.5}
                  paintOrder="stroke"
                >
                  {arrow}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {note ? <figcaption className="text-caption text-ink-3">{note}</figcaption> : null}
    </figure>
  );
}
