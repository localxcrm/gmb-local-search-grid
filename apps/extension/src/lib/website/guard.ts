import { PROVIDER_HOSTS } from '../byok/provider-meta';

/**
 * Which URLs the Website Audit may fetch (pure, shared by the side panel and
 * the service worker). Only public http(s) sites on their default port:
 * never localhost, never a private or literal IP address, never an internal
 * name, never a URL with credentials, never another scheme (`file:`,
 * `chrome-extension:`, `data:`...). This keeps the audit from being pointed
 * at something on the user's own machine or network.
 */

export type SiteUrlProblem = 'invalid_url' | 'blocked_host';

export class SiteUrlError extends Error {
  constructor(readonly code: SiteUrlProblem) {
    super(code);
    this.name = 'SiteUrlError';
  }
}

/** Name endings that never point at a public website. */
const INTERNAL_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.intranet',
  '.lan',
  '.home',
  '.corp',
  '.private',
  '.test',
  '.invalid',
  '.onion',
  '.arpa',
];

/** Dotted IPv4, as the URL parser prints it (it also canonicalizes `127.1`, `0x7f.1`, `2130706433`). */
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** True for any literal IP address: the audit only follows names. */
export function isIpLiteral(hostname: string): boolean {
  return IPV4.test(hostname) || hostname.startsWith('[') || hostname.includes(':');
}

/** Loopback, private, link-local, carrier-grade NAT, multicast and reserved IPv4 ranges. */
export function isPrivateIpv4(hostname: string): boolean {
  if (!IPV4.test(hostname)) return false;
  const [a = 0, b = 0] = hostname.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Lowercase, without the one trailing dot of a fully qualified name. */
function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, '');
}

/**
 * True when the host is one of `hosts` or a subdomain of one: `maps.google.com`
 * and `google.com.` for `google.com`, but not `notgoogle.com`.
 */
export function isHostIn(hostname: string, hosts: readonly string[]): boolean {
  const host = normalizeHost(hostname);
  return hosts.some((entry) => {
    const blocked = normalizeHost(entry);
    return blocked !== '' && (host === blocked || host.endsWith(`.${blocked}`));
  });
}

/**
 * Hosts the audit never reads, subdomains included: the BYOK providers,
 * Google, and our own API and panel (`ownUrls`, e.g. API_BASE and WEB_ORIGIN).
 * The side panel and the service worker build the same list from here.
 */
export function auditBlockedHosts(ownUrls: readonly string[] = []): string[] {
  const own = ownUrls.map((value) => {
    try {
      return new URL(value).hostname;
    } catch {
      return '';
    }
  });
  return [...Object.values(PROVIDER_HOSTS), ...own, 'google.com'].filter(Boolean);
}

/** True when the host can only be something local or internal. */
export function isBlockedHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (!host || host === 'localhost') return true;
  // Every literal address is refused, public ones included: a business site has a name.
  if (isIpLiteral(host) || isPrivateIpv4(host)) return true;
  if (!host.includes('.')) return true;
  return INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/**
 * Parses and checks a site URL. A bare domain (`example.com`) gets `https://`.
 * Throws `SiteUrlError` for anything the audit must not fetch.
 */
export function parseSiteUrl(raw: string, extraBlockedHosts: readonly string[] = []): URL {
  const text = raw.trim();
  if (!text || text.length > 2000) throw new SiteUrlError('invalid_url');
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new SiteUrlError('invalid_url');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new SiteUrlError('invalid_url');
  if (url.username || url.password) throw new SiteUrlError('invalid_url');
  if (url.port !== '') throw new SiteUrlError('blocked_host');
  const host = url.hostname.toLowerCase();
  if (isBlockedHost(host)) throw new SiteUrlError('blocked_host');
  if (isHostIn(host, extraBlockedHosts)) throw new SiteUrlError('blocked_host');
  url.hash = '';
  return url;
}

/** `example.com` for `www.example.com` and the other way round. */
export function siblingHost(hostname: string): string {
  return hostname.startsWith('www.') ? hostname.slice(4) : `www.${hostname}`;
}

/** Hosts a redirect of this site may end on: itself and its www / non-www twin. */
export function siteHosts(url: URL): string[] {
  const host = url.hostname.toLowerCase();
  return [host, siblingHost(host)];
}

/**
 * Origin patterns asked from Chrome for one site: the site itself and its
 * www / non-www twin, over https and http, so the usual redirects between
 * them can be read. Nothing wider is ever requested. A twin that is one of
 * `blockedHosts` is left out, so it is neither asked for nor given back.
 */
export function sitePermissionOrigins(url: URL, blockedHosts: readonly string[] = []): string[] {
  return siteHosts(url)
    .filter((host) => !isHostIn(host, blockedHosts))
    .flatMap((host) => [`https://${host}/*`, `http://${host}/*`]);
}
