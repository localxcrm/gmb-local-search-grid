import { RankPinShape } from '@/components/ui';

const SIZE = 328;
const PAD = 26;

/**
 * A drawn map for the gallery (no tiles): blocks, a park, a river and the scan
 * points on top. Colours come from the `--color-map-*` tokens, the pins from the kit.
 */
export function GridMapMock({
  ranks,
  label,
}: {
  ranks: ReadonlyArray<ReadonlyArray<number | null>>;
  label: string;
}) {
  const rows = ranks.length;
  const step = (SIZE - PAD * 2) / (rows - 1);
  const roads = [0.18, 0.39, 0.61, 0.82].map((t) => Math.round(t * SIZE));

  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="g-map" role="img" aria-label={label}>
      <rect className="g-map__block" x="0" y="0" width={SIZE} height={SIZE} />
      <path
        className="g-map__water"
        d={`M0 250 C70 230 120 290 190 276 S290 300 ${SIZE} 262 V${SIZE} H0z`}
      />
      <rect className="g-map__park" x="196" y="34" width="92" height="74" rx="10" />
      <rect className="g-map__park" x="30" y="150" width="56" height="52" rx="8" />
      {roads.map((position) => (
        <g key={position}>
          <path className="g-map__road" strokeWidth="5" d={`M${position} 0V${SIZE}`} />
          <path className="g-map__road" strokeWidth="5" d={`M0 ${position}H${SIZE}`} />
        </g>
      ))}
      <path className="g-map__road" strokeWidth="8" d={`M0 ${SIZE - 60}L${SIZE} 40`} />
      <text className="g-map__label" x="233" y="52" textAnchor="middle">
        Mill Park
      </text>
      <text className="g-map__label" x="187" y={SIZE - 4} textAnchor="middle">
        Harbor
      </text>
      {ranks.flatMap((row, r) =>
        row.map((rank, c) => (
          <RankPinShape
            key={`${r}-${c}`}
            rank={rank}
            x={PAD + c * step}
            y={PAD + r * step}
            size={26}
          />
        )),
      )}
    </svg>
  );
}
