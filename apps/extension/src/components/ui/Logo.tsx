import { useId, type SVGProps } from 'react';

export interface LogoProps extends Omit<SVGProps<SVGSVGElement>, 'title'> {
  /** Side in px. Under 28 px the small cut of the mark is drawn. */
  size?: number;
  /** Accessible name. Without it the mark is decorative (the product name sits next to it). */
  title?: string;
}

/**
 * The extension mark: a rank grid on dark glass, the tracked position ringed at the
 * centre. Same drawing as src/assets/brand/icon.svg (and icon-small.svg under 28 px).
 */
export function Logo({ size = 24, title, ...rest }: LogoProps) {
  const id = useId().replace(/:/g, '');
  const a11y = title
    ? ({ role: 'img', 'aria-label': title } as const)
    : ({ 'aria-hidden': true } as const);

  if (size < 28) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 32 32"
        width={size}
        height={size}
        data-logo="small"
        focusable="false"
        {...a11y}
        {...rest}
      >
        <defs>
          <linearGradient id={`${id}-tile`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a3531" />
            <stop offset="1" stopColor="#0a0e0d" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="7" fill={`url(#${id}-tile)`} />
        <g fill="#16a34a">
          <rect x="4" y="4" width="6" height="6" rx="3" />
          <rect x="22" y="4" width="6" height="6" rx="3" />
          <rect x="4" y="22" width="6" height="6" rx="3" />
          <rect x="22" y="22" width="6" height="6" rx="3" />
        </g>
        <g fill="#22c55e">
          <rect x="13" y="4" width="6" height="6" rx="3" />
          <rect x="4" y="13" width="6" height="6" rx="3" />
          <rect x="22" y="13" width="6" height="6" rx="3" />
          <rect x="13" y="22" width="6" height="6" rx="3" />
        </g>
        <rect x="12" y="12" width="8" height="8" rx="4" fill="#bbf7d0" />
      </svg>
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      data-logo="full"
      focusable="false"
      {...a11y}
      {...rest}
    >
      <defs>
        <linearGradient id={`${id}-tile`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a3531" />
          <stop offset="1" stopColor="#0a0e0d" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="32" cy="32" r="27" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22c55e" stopOpacity="0.5" />
          <stop offset="1" stopColor="#22c55e" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.26" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-core`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#dcfce7" />
          <stop offset="1" stopColor="#4ade80" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${id}-tile)`} />
      <rect width="64" height="64" rx="15" fill={`url(#${id}-glow)`} />
      <path
        d="M15 0h34a15 15 0 0 1 15 15v7C46 16 18 16 0 22v-7A15 15 0 0 1 15 0z"
        fill={`url(#${id}-sheen)`}
      />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="14.25"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.16"
        strokeWidth="1.5"
      />
      <g fill="#16a34a" fillOpacity="0.7">
        <circle cx="15.5" cy="15.5" r="4.4" />
        <circle cx="48.5" cy="15.5" r="4.4" />
        <circle cx="15.5" cy="48.5" r="4.4" />
        <circle cx="48.5" cy="48.5" r="4.4" />
      </g>
      <g fill="#22c55e">
        <circle cx="32" cy="14.5" r="5" />
        <circle cx="14.5" cy="32" r="5" />
        <circle cx="49.5" cy="32" r="5" />
        <circle cx="32" cy="49.5" r="5" />
      </g>
      <circle cx="32" cy="32" r="10" fill="none" stroke="#4ade80" strokeWidth="3" />
      <circle cx="32" cy="32" r="4.6" fill={`url(#${id}-core)`} />
    </svg>
  );
}
