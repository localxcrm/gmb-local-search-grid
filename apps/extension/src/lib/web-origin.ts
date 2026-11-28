/**
 * Origin of our website. Set at build time with `WXT_WEB_ORIGIN`. The extension
 * never calls it: it is only listed among the hosts the Website Audit refuses
 * (see website/guard.ts). Safe to use in pages and the service worker.
 */

export const DEFAULT_WEB_ORIGIN = 'http://localhost:4321';

/** `scheme://host[:port]` of an http(s) URL, or null. */
export function normalizeOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export const WEB_ORIGIN: string =
  normalizeOrigin(import.meta.env?.WXT_WEB_ORIGIN) ?? DEFAULT_WEB_ORIGIN;
