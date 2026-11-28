import type { ReactNode, SVGProps } from 'react';

/**
 * The icon set of the extension: original drawings on a 20 x 20 grid, 1.6 px round
 * strokes, `currentColor`. Only what the tabs and the actions need.
 */

const dot = (cx: number, cy: number, r = 1.1) => (
  <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
);

const PATHS = {
  // Modules (tabs).
  audit: (
    <>
      <path d="M7 4.5H6a2 2 0 0 0-2 2V15a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V6.5a2 2 0 0 0-2-2h-1" />
      <path d="M8 3h4a1 1 0 0 1 1 1v1.5H7V4a1 1 0 0 1 1-1z" />
      <path d="m7.4 11.2 1.9 1.9 3.3-3.8" />
    </>
  ),
  geogrid: (
    <>
      {[5, 15].flatMap((x) => [5, 15].map((y) => <g key={`${x}-${y}`}>{dot(x, y, 1.2)}</g>))}
      {dot(10, 5, 1.4)}
      {dot(5, 10, 1.4)}
      {dot(15, 10, 1.4)}
      {dot(10, 15, 1.4)}
      <circle cx="10" cy="10" r="2.6" />
    </>
  ),
  teleport: (
    <>
      <circle cx="10" cy="10" r="5.2" />
      <path d="M10 2.2v2.6M10 15.2v2.6M2.2 10h2.6M15.2 10h2.6" />
      {dot(10, 10, 1.3)}
    </>
  ),
  ai: (
    <>
      <path d="M8.5 4c.6 3.7 2 5.1 5.7 5.7-3.7.6-5.1 2-5.7 5.7-.6-3.7-2-5.1-5.7-5.7C6.5 9.1 7.9 7.7 8.5 4z" />
      <path d="M15.5 2.8v3.4M13.8 4.5h3.4M15.8 14.2v2.6M14.5 15.5h2.6" />
    </>
  ),
  reviews: (
    <>
      <path d="M5.5 4h9A1.5 1.5 0 0 1 16 5.5V11a1.5 1.5 0 0 1-1.5 1.5H9.7L6.3 15.6V12.5H5.5A1.5 1.5 0 0 1 4 11V5.5A1.5 1.5 0 0 1 5.5 4z" />
      <path d="M7.3 7.2h5.4M7.3 9.6h3.2" />
    </>
  ),
  posts: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="2" />
      <rect x="5.7" y="6.7" width="4.3" height="4.3" rx="0.8" />
      <path d="M12.3 7.5h2M12.3 10.2h2M5.7 13.3h8.6" />
    </>
  ),
  localScan: (
    <>
      <circle cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="3.3" />
      <path d="M10 10 14.9 5.1" />
      {dot(13.6, 12.4, 1.2)}
    </>
  ),
  website: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M3 10h14M10 3c2.1 2 3.1 4.3 3.1 7s-1 5-3.1 7c-2.1-2-3.1-4.3-3.1-7S7.9 5 10 3z" />
    </>
  ),
  history: (
    <>
      <path d="M3.6 4.3v3.5h3.5" />
      <path d="M3.9 7.8a6.5 6.5 0 1 1-.4 3.6" />
      <path d="M10 6.6V10l2.4 1.5" />
    </>
  ),

  // Actions.
  settings: (
    <>
      <path d="M3.5 6h6.3M14.7 6h1.8M3.5 14h1.8M10.2 14h6.3" />
      <circle cx="12.2" cy="6" r="2.3" />
      <circle cx="7.8" cy="14" r="2.3" />
    </>
  ),
  copy: (
    <>
      <rect x="7" y="7" width="9.5" height="10" rx="1.8" />
      <path d="M13 7V4.8A1.8 1.8 0 0 0 11.2 3h-6A1.8 1.8 0 0 0 3.4 4.8v6.4A1.8 1.8 0 0 0 5.2 13H7" />
    </>
  ),
  check: <path d="m4.5 10.6 3.5 3.5 7.5-8.3" />,
  close: <path d="M5 5l10 10M15 5 5 15" />,
  chevronDown: <path d="m5 7.5 5 5 5-5" />,
  chevronRight: <path d="m7.5 5 5 5-5 5" />,
  chevronLeft: <path d="m12.5 5-5 5 5 5" />,
  external: (
    <>
      <path d="M11.5 4h4.5v4.5M16 4l-6.5 6.5" />
      <path d="M14 11.5v3A1.5 1.5 0 0 1 12.5 16h-7A1.5 1.5 0 0 1 4 14.5v-7A1.5 1.5 0 0 1 5.5 6h3" />
    </>
  ),
  refresh: (
    <>
      <path d="M16 10a6 6 0 0 1-10.5 4M4 10a6 6 0 0 1 10.5-4" />
      <path d="M14.8 2.8V6h-3.2M5.2 17.2V14h3.2" />
    </>
  ),
  download: <path d="M10 3.5v9M6.4 9.1l3.6 3.5 3.6-3.5M4 16h12" />,
  upload: <path d="M10 12.6v-9M6.4 7.1 10 3.6l3.6 3.5M4 16h12" />,
  play: <path d="M7 5v10l8.5-5z" fill="currentColor" />,
  stop: <rect x="5.5" y="5.5" width="9" height="9" rx="1.8" fill="currentColor" />,
  trash: (
    <>
      <path d="M4 6h12M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6" />
      <path d="m5.6 6 .7 9.1a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4l.7-9.1M8.5 9v4.5M11.5 9v4.5" />
    </>
  ),
  search: (
    <>
      <circle cx="9" cy="9" r="5" />
      <path d="m12.7 12.7 3.8 3.8" />
    </>
  ),
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  minus: <path d="M4.5 10h11" />,
  reply: <path d="M8 5 3.5 9.5 8 14M3.5 9.5H12a4.5 4.5 0 0 1 4.5 4.5v1" />,
  printer: (
    <>
      <path d="M6 7V3.5h8V7" />
      <path d="M6 13.5H4.5A1.5 1.5 0 0 1 3 12V8.5A1.5 1.5 0 0 1 4.5 7h11A1.5 1.5 0 0 1 17 8.5V12a1.5 1.5 0 0 1-1.5 1.5H14" />
      <rect x="6" y="11" width="8" height="5.5" rx="0.8" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 10S5.2 4.8 10 4.8 17.5 10 17.5 10 14.8 15.2 10 15.2 2.5 10 2.5 10z" />
      <circle cx="10" cy="10" r="2.3" />
    </>
  ),
  arrowUp: <path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9" />,
  arrowDown: <path d="M10 4.5v11M5.5 11l4.5 4.5 4.5-4.5" />,
  more: (
    <>
      {dot(5, 10, 1.4)}
      {dot(10, 10, 1.4)}
      {dot(15, 10, 1.4)}
    </>
  ),

  // States and objects.
  info: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 9.3v4.2" />
      {dot(10, 6.6)}
    </>
  ),
  ok: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="m6.8 10.3 2.2 2.2 4.2-4.7" />
    </>
  ),
  warn: (
    <>
      <path d="M10 3.5 17 15.8H3z" />
      <path d="M10 8.3v3.4" />
      {dot(10, 13.7)}
    </>
  ),
  error: (
    <>
      <path d="M7.1 3h5.8L17 7.1v5.8L12.9 17H7.1L3 12.9V7.1z" />
      <path d="m7.7 7.7 4.6 4.6M12.3 7.7l-4.6 4.6" />
    </>
  ),
  help: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M8 8.2a2 2 0 1 1 3.1 1.7c-.7.5-1.1.900-1.1 1.7" />
      {dot(10, 13.9)}
    </>
  ),
  lock: (
    <>
      <path d="M6.5 9V7a3.5 3.5 0 0 1 7 0v2" />
      <rect x="4.5" y="9" width="11" height="8" rx="1.8" />
    </>
  ),
  key: (
    <>
      <circle cx="7" cy="13" r="3.2" />
      <path d="M9.3 10.7 16 4M13.3 6.7l2 2M11.3 8.7l1.5 1.5" />
    </>
  ),
  shield: (
    <>
      <path d="M10 3l6 2.2v4.6c0 3.5-2.4 6-6 7.2-3.6-1.2-6-3.7-6-7.2V5.2z" />
      <path d="m7.4 10 1.9 1.9 3.3-3.7" />
    </>
  ),
  star: (
    <path
      d="M10 3 11.82 7.49 16.66 7.84 12.95 10.96 14.11 15.66 10 13.1 5.89 15.66 7.05 10.96 3.34 7.84 8.18 7.49z"
      fill="currentColor"
    />
  ),
  pin: (
    <>
      <circle cx="10" cy="8" r="4.7" />
      <path d="M10 12.7V17.5" />
      {dot(10, 8, 1.5)}
    </>
  ),
  cost: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 5.8v8.4M12.2 7.9H9.3a1.3 1.3 0 0 0 0 2.6h1.4a1.3 1.3 0 0 1 0 2.6H7.8" />
    </>
  ),
  sun: (
    <>
      <circle cx="10" cy="10" r="3.2" />
      <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
    </>
  ),
  moon: <path d="M16 11.6A6.5 6.5 0 0 1 8.4 4a6.5 6.5 0 1 0 7.6 7.6z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  /** Side in px. 16 by default; 14 inside small controls, 20 for empty states. */
  size?: number;
  /** Accessible name. Without it the icon is decorative and hidden from screen readers. */
  title?: string;
}

export function Icon({ name, size = 16, title, ...rest }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-icon={name}
      {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
      focusable="false"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
