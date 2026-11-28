import {
  DESCRIPTION_RANGE,
  TITLE_RANGE,
  type CheckGroup,
  type WebsiteCheck,
  type WebsiteCheckId,
  type WebsiteCheckStatus,
  type WebsiteProfile,
  type WebsiteSite,
} from '../messaging/website-messages';
import type { PageFacts } from './html';
import {
  addressCoverage,
  containsSequence,
  nameTokens,
  phoneDigits,
  phonesInText,
  phonesMatch,
  plain,
  tokens,
  wordCoverage,
} from './normalize';

/**
 * The checks of the Website Audit (pure): the profile on one side, what the
 * site's pages say on the other. The home page answers the page-level checks
 * (title, description, H1, viewport, canonical, noindex); every page read
 * counts for NAP, content, structured data and links.
 */

export interface AuditedPage {
  url: string;
  facts: PageFacts;
  /** `X-Robots-Tag` response header, when the server sent one. */
  xRobotsTag?: string | null;
}

export interface AuditResult {
  score: number;
  checks: WebsiteCheck[];
  fixes: WebsiteCheckId[];
  site: WebsiteSite;
}

const WEIGHTS: Readonly<Record<WebsiteCheckId, number>> = {
  'nap.name': 10,
  'nap.address': 10,
  'nap.phone': 10,
  'title.category': 6,
  'title.city': 6,
  'description.category': 3,
  'description.city': 3,
  'headings.place': 4,
  'content.city': 4,
  'content.neighborhood': 2,
  hours: 3,
  https: 8,
  viewport: 6,
  'h1.single': 4,
  'title.length': 3,
  'description.length': 3,
  canonical: 2,
  'schema.localbusiness': 6,
  'schema.name': 2,
  'schema.phone': 2,
  'schema.address': 2,
  'social.links': 2,
  'map.link': 3,
  'images.alt': 2,
  noindex: 10,
};

const GROUPS: Readonly<Record<WebsiteCheckId, CheckGroup>> = {
  'nap.name': 'nap',
  'nap.address': 'nap',
  'nap.phone': 'nap',
  'title.category': 'relevance',
  'title.city': 'relevance',
  'description.category': 'relevance',
  'description.city': 'relevance',
  'headings.place': 'relevance',
  'content.city': 'relevance',
  'content.neighborhood': 'relevance',
  hours: 'hours',
  https: 'quality',
  viewport: 'quality',
  'h1.single': 'quality',
  'title.length': 'quality',
  'description.length': 'quality',
  canonical: 'quality',
  'schema.localbusiness': 'quality',
  'schema.name': 'quality',
  'schema.phone': 'quality',
  'schema.address': 'quality',
  'social.links': 'quality',
  'map.link': 'quality',
  'images.alt': 'quality',
  noindex: 'quality',
};

const clip = (text: string, max = 400) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function check(
  id: WebsiteCheckId,
  status: WebsiteCheckStatus,
  extra: { found?: string; expected?: string; note?: string } = {},
): WebsiteCheck {
  return {
    id,
    group: GROUPS[id],
    status,
    weight: WEIGHTS[id],
    ...(extra.found ? { found: clip(extra.found) } : {}),
    ...(extra.expected ? { expected: clip(extra.expected, 500) } : {}),
    ...(extra.note ? { note: extra.note } : {}),
  };
}

// ---------- structured data ----------

type Node = Record<string, unknown>;

const NOT_A_BUSINESS = new Set([
  'website',
  'webpage',
  'breadcrumblist',
  'listitem',
  'person',
  'article',
  'blogposting',
  'newsarticle',
  'imageobject',
  'videoobject',
  'searchaction',
  'faqpage',
  'question',
  'answer',
  'product',
  'offer',
  'review',
  'aggregaterating',
  'postaladdress',
  'geocoordinates',
  'openinghoursspecification',
  'sitenavigationelement',
  'collectionpage',
  'itemlist',
]);
const ORGANIZATION = new Set(['organization', 'corporation', 'ngo', 'educationalorganization']);

function typesOf(node: Node): string[] {
  const raw = node['@type'];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.replace(/^https?:\/\/schema\.org\//i, '').trim())
    .filter(Boolean);
}

/**
 * LocalBusiness or one of its many subtypes (Restaurant, Dentist, Plumber...).
 * The subtype list is long and changes, so anything that is not a known
 * non-business type and carries an address, a phone or opening hours counts.
 */
function isLocalBusiness(node: Node): boolean {
  const types = typesOf(node).map((t) => t.toLowerCase());
  if (types.length === 0) return false;
  if (types.includes('localbusiness')) return true;
  if (types.some((t) => NOT_A_BUSINESS.has(t) || ORGANIZATION.has(t))) return false;
  return 'address' in node || 'telephone' in node || 'openingHoursSpecification' in node;
}

const isOrganization = (node: Node) => typesOf(node).some((t) => ORGANIZATION.has(t.toLowerCase()));

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(' ');
  return '';
}

function schemaAddress(node: Node): string {
  const address = node.address;
  if (typeof address === 'string') return address;
  const list = Array.isArray(address) ? address : [address];
  return list
    .filter((a): a is Node => typeof a === 'object' && a !== null)
    .map((a) =>
      [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode].map(text).join(' '),
    )
    .join(' ')
    .trim();
}

const DAY_CODES: Readonly<Record<string, string>> = {
  monday: 'Mo',
  tuesday: 'Tu',
  wednesday: 'We',
  thursday: 'Th',
  friday: 'Fr',
  saturday: 'Sa',
  sunday: 'Su',
  mo: 'Mo',
  tu: 'Tu',
  we: 'We',
  th: 'Th',
  fr: 'Fr',
  sa: 'Sa',
  su: 'Su',
};
const DAY_ORDER = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function dayCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value
    .replace(/^https?:\/\/schema\.org\//i, '')
    .trim()
    .toLowerCase();
  return DAY_CODES[key] ?? null;
}

function clock(value: unknown): string | null {
  const m = typeof value === 'string' ? /^(\d{1,2}):(\d{2})/.exec(value.trim()) : null;
  return m ? `${(m[1] as string).padStart(2, '0')}:${m[2]}` : null;
}

/** Opening hours of a schema.org node as sorted `Mo 09:00-17:00` lines. */
export function schemaHours(node: Node): string[] {
  const out = new Set<string>();
  const specs = node.openingHoursSpecification;
  for (const spec of Array.isArray(specs) ? specs : [specs]) {
    if (typeof spec !== 'object' || spec === null) continue;
    const s = spec as Node;
    const opens = clock(s.opens);
    const closes = clock(s.closes);
    if (!opens || !closes) continue;
    const days = Array.isArray(s.dayOfWeek) ? s.dayOfWeek : [s.dayOfWeek];
    for (const d of days) {
      const code = dayCode(d);
      if (code) out.add(`${code} ${opens}-${closes}`);
    }
  }
  // Text form: "Mo-Fr 09:00-17:00", "Sa,Su 10:00-14:00".
  const lines = node.openingHours;
  for (const line of Array.isArray(lines) ? lines : [lines]) {
    if (typeof line !== 'string') continue;
    const m = /^([A-Za-z,\s-]+?)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(line.trim());
    if (!m) continue;
    const opens = clock(m[2]);
    const closes = clock(m[3]);
    if (!opens || !closes) continue;
    for (const part of (m[1] as string).split(',')) {
      const [from, to] = part.split('-').map((d) => dayCode(d.trim()));
      if (!from) continue;
      const start = DAY_ORDER.indexOf(from);
      const end = to ? DAY_ORDER.indexOf(to) : start;
      for (let i = start; i <= (end >= start ? end : start); i++) {
        out.add(`${DAY_ORDER[i]} ${opens}-${closes}`);
      }
    }
  }
  return [...out].sort(
    (a, b) =>
      DAY_ORDER.indexOf(a.slice(0, 2)) - DAY_ORDER.indexOf(b.slice(0, 2)) || a.localeCompare(b),
  );
}

// ---------- links ----------

const SOCIAL_HOSTS: ReadonlyArray<readonly [string, RegExp]> = [
  ['Facebook', /(^|\.)(facebook|fb)\.com$/],
  ['Instagram', /(^|\.)instagram\.com$/],
  ['LinkedIn', /(^|\.)linkedin\.com$/],
  ['X', /(^|\.)(x|twitter)\.com$/],
  ['YouTube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['TikTok', /(^|\.)tiktok\.com$/],
  ['Pinterest', /(^|\.)pinterest\.[a-z.]+$/],
  ['WhatsApp', /(^|\.)(wa\.me|whatsapp\.com)$/],
];

function linkUrl(href: string, base: string): URL | null {
  try {
    const url = new URL(href, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

function isMapLink(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl' || host === 'g.page' || host.startsWith('maps.google.'))
    return true;
  if (host === 'goo.gl' && url.pathname.startsWith('/maps')) return true;
  if (host === 'g.co' && url.pathname.startsWith('/kgs')) return true;
  return /(^|\.)google\.[a-z.]+$/.test(host) && url.pathname.startsWith('/maps');
}

// ---------- the audit ----------

function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function hasPlace(words: readonly string[], haystack: string): boolean {
  return words.length > 0 && containsSequence(tokens(haystack), words);
}

function coverageStatus(coverage: number): WebsiteCheckStatus {
  return coverage >= 0.999 ? 'pass' : coverage >= 0.5 ? 'warn' : 'fail';
}

function lengthStatus(
  value: string | null,
  range: { min: number; max: number },
): WebsiteCheckStatus {
  if (!value) return 'fail';
  const length = Array.from(value).length;
  return length >= range.min && length <= range.max ? 'pass' : 'warn';
}

export function runWebsiteChecks(
  profile: WebsiteProfile,
  pages: readonly AuditedPage[],
): AuditResult {
  const home = pages[0];
  if (!home) throw new Error('no page to audit');
  const facts = home.facts;
  const allText = pages.map((p) => p.facts.text).join(' \n ');
  const allNodes = pages.flatMap((p) => p.facts.jsonLd);
  const business = allNodes.filter(isLocalBusiness);
  const organizations = allNodes.filter(isOrganization);
  const schemaNodes = business.length > 0 ? business : organizations;
  const allLinks = pages.flatMap((p) =>
    p.facts.links.flatMap((l) => {
      const url = linkUrl(l.href, p.url);
      return url ? [url] : [];
    }),
  );
  const telLinks = pages.flatMap((p) =>
    p.facts.links.filter((l) => /^tel:/i.test(l.href)).map((l) => l.href.replace(/^tel:/i, '')),
  );
  const schemaPhones = schemaNodes.map((n) => text(n.telephone)).filter(Boolean);
  const schemaText = schemaNodes
    .map((n) => `${text(n.name)} ${schemaAddress(n)} ${text(n.telephone)}`)
    .join(' ');
  const checks: WebsiteCheck[] = [];

  // --- NAP ---
  const nameWords = nameTokens(profile.name);
  const nameSources = `${facts.title ?? ''} ${facts.siteName ?? ''} ${allText} ${schemaText}`;
  const nameExact = containsSequence(tokens(nameSources), nameWords);
  const nameCoverage = wordCoverage(nameWords, nameSources);
  checks.push(
    check('nap.name', nameExact ? 'pass' : nameCoverage >= 0.5 ? 'warn' : 'fail', {
      expected: profile.name,
      found: facts.siteName ?? facts.title ?? undefined,
    }),
  );

  if (profile.address) {
    const coverage = addressCoverage(profile.address, `${allText} ${schemaText}`);
    checks.push(
      check('nap.address', coverage >= 0.8 ? 'pass' : coverage >= 0.4 ? 'warn' : 'fail', {
        expected: profile.address,
        found: `${Math.round(coverage * 100)}%`,
      }),
    );
  } else {
    checks.push(check('nap.address', 'na'));
  }

  const shownPhones = [...new Set([...telLinks, ...schemaPhones].map((p) => p.trim()))].filter(
    (p) => phoneDigits(p).length >= 7,
  );
  if (profile.phone) {
    const phone = profile.phone;
    const candidates = [...shownPhones, ...phonesInText(allText)];
    const matched = candidates.some((c) => phonesMatch(c, phone));
    checks.push(
      check('nap.phone', matched ? 'pass' : shownPhones.length > 0 ? 'warn' : 'fail', {
        expected: phone,
        found: shownPhones.slice(0, 4).join(', ') || undefined,
        // A different number on the site is often a call-tracking number.
        ...(!matched && shownPhones.length > 0 ? { note: 'call_tracking' } : {}),
      }),
    );
  } else {
    checks.push(check('nap.phone', 'na'));
  }

  // --- category and place in the title, the description, the headings and the content ---
  const categoryWords = profile.primaryCategory ? tokens(profile.primaryCategory) : [];
  const cityWords = profile.city ? tokens(profile.city) : [];
  const hoodWords = profile.neighborhood ? tokens(profile.neighborhood) : [];
  const title = facts.title ?? '';
  const description = facts.metaDescription ?? '';
  const headingText = pages.flatMap((p) => p.facts.headings.map((h) => h.text)).join(' | ');

  for (const [id, source] of [
    ['title.category', title],
    ['description.category', description],
  ] as const) {
    checks.push(
      categoryWords.length === 0
        ? check(id, 'na')
        : check(id, source ? coverageStatus(wordCoverage(categoryWords, source)) : 'fail', {
            expected: profile.primaryCategory,
            found: source || undefined,
          }),
    );
  }
  for (const [id, source] of [
    ['title.city', title],
    ['description.city', description],
  ] as const) {
    checks.push(
      cityWords.length === 0
        ? check(id, 'na')
        : check(id, hasPlace(cityWords, source) ? 'pass' : 'fail', {
            expected: profile.city,
            found: source || undefined,
          }),
    );
  }
  checks.push(
    cityWords.length === 0 && hoodWords.length === 0
      ? check('headings.place', 'na')
      : check(
          'headings.place',
          hasPlace(cityWords, headingText) || hasPlace(hoodWords, headingText) ? 'pass' : 'fail',
          {
            expected: [profile.city, profile.neighborhood].filter(Boolean).join(' / '),
            found: pages[0]?.facts.headings
              .slice(0, 4)
              .map((h) => h.text)
              .join(' | '),
          },
        ),
  );
  checks.push(
    cityWords.length === 0
      ? check('content.city', 'na')
      : check('content.city', hasPlace(cityWords, allText) ? 'pass' : 'fail', {
          expected: profile.city,
        }),
  );
  checks.push(
    hoodWords.length === 0
      ? check('content.neighborhood', 'na')
      : check('content.neighborhood', hasPlace(hoodWords, allText) ? 'pass' : 'warn', {
          expected: profile.neighborhood,
        }),
  );

  // --- opening hours ---
  const siteHours = [...new Set(schemaNodes.flatMap(schemaHours))];
  if (!profile.hours || profile.hours.length === 0) {
    checks.push(
      check('hours', 'na', {
        note: 'profile_hours_unavailable',
        found: siteHours.join(', ') || undefined,
      }),
    );
  } else {
    const wanted = new Set(profile.hours);
    const same = siteHours.filter((h) => wanted.has(h)).length;
    const status: WebsiteCheckStatus =
      siteHours.length === 0
        ? 'fail'
        : same === wanted.size && siteHours.length === wanted.size
          ? 'pass'
          : same > 0
            ? 'warn'
            : 'fail';
    checks.push(
      check('hours', status, {
        expected: profile.hours.join(', '),
        found: siteHours.join(', ') || undefined,
      }),
    );
  }

  // --- basic quality ---
  const https = isHttps(home.url);
  checks.push(check('https', https ? 'pass' : 'fail', { found: home.url }));
  checks.push(
    check('viewport', /width\s*=\s*device-width/i.test(facts.viewport ?? '') ? 'pass' : 'fail', {
      found: facts.viewport ?? undefined,
    }),
  );
  const h1 = facts.headings.filter((h) => h.level === 1).map((h) => h.text);
  checks.push(
    check('h1.single', h1.length === 1 ? 'pass' : h1.length === 0 ? 'fail' : 'warn', {
      found: `${h1.length}${h1.length > 0 ? `: ${h1.slice(0, 3).join(' | ')}` : ''}`,
    }),
  );
  checks.push(
    check('title.length', lengthStatus(facts.title, TITLE_RANGE), {
      found: facts.title ? `${Array.from(facts.title).length}` : undefined,
    }),
  );
  checks.push(
    check('description.length', lengthStatus(facts.metaDescription, DESCRIPTION_RANGE), {
      found: facts.metaDescription ? `${Array.from(facts.metaDescription).length}` : undefined,
    }),
  );
  checks.push(
    check('canonical', facts.canonical ? 'pass' : 'warn', { found: facts.canonical ?? undefined }),
  );

  const schemaTypes = [...new Set(schemaNodes.flatMap(typesOf))];
  checks.push(
    check(
      'schema.localbusiness',
      business.length > 0 ? 'pass' : organizations.length > 0 ? 'warn' : 'fail',
      { found: schemaTypes.join(', ') || undefined },
    ),
  );
  if (schemaNodes.length === 0) {
    checks.push(
      check('schema.name', 'na'),
      check('schema.phone', 'na'),
      check('schema.address', 'na'),
    );
  } else {
    const names = schemaNodes.map((n) => text(n.name)).filter(Boolean);
    checks.push(
      check(
        'schema.name',
        names.length === 0
          ? 'fail'
          : names.some(
                (n) =>
                  containsSequence(tokens(n), nameWords) ||
                  containsSequence(nameWords, nameTokens(n)),
              )
            ? 'pass'
            : 'warn',
        { expected: profile.name, found: names.slice(0, 2).join(' | ') || undefined },
      ),
    );
    checks.push(
      !profile.phone
        ? check('schema.phone', 'na')
        : check(
            'schema.phone',
            schemaPhones.length === 0
              ? 'fail'
              : schemaPhones.some((p) => phonesMatch(p, profile.phone as string))
                ? 'pass'
                : 'warn',
            { expected: profile.phone, found: schemaPhones.slice(0, 2).join(', ') || undefined },
          ),
    );
    const addresses = schemaNodes.map(schemaAddress).filter(Boolean);
    const coverage = profile.address
      ? Math.max(0, ...addresses.map((a) => addressCoverage(profile.address as string, a)))
      : 0;
    checks.push(
      !profile.address
        ? check('schema.address', 'na')
        : check(
            'schema.address',
            addresses.length === 0 ? 'fail' : coverage >= 0.8 ? 'pass' : 'warn',
            { expected: profile.address, found: addresses[0] },
          ),
    );
  }

  const social = [
    ...new Set(
      allLinks.flatMap((url) => {
        const host = url.hostname.toLowerCase();
        const hit = SOCIAL_HOSTS.find(([, re]) => re.test(host));
        return hit ? [hit[0]] : [];
      }),
    ),
  ];
  checks.push(
    check('social.links', social.length > 0 ? 'pass' : 'warn', { found: social.join(', ') }),
  );
  checks.push(check('map.link', allLinks.some(isMapLink) ? 'pass' : 'warn'));
  const images = pages.reduce(
    (sum, p) => ({
      total: sum.total + p.facts.images.total,
      missingAlt: sum.missingAlt + p.facts.images.missingAlt,
    }),
    { total: 0, missingAlt: 0 },
  );
  checks.push(
    check('images.alt', images.missingAlt === 0 ? 'pass' : 'warn', {
      found: `${images.missingAlt}/${images.total}`,
    }),
  );
  const robots = `${facts.robots ?? ''} ${home.xRobotsTag ?? ''}`.toLowerCase();
  checks.push(
    check('noindex', /\bnoindex\b|\bnone\b/.test(robots) ? 'fail' : 'pass', {
      found: plain(robots) ? robots.trim() : undefined,
    }),
  );

  // --- score and what to fix first ---
  const scored = checks.filter((c) => c.status !== 'na' && c.weight > 0);
  const total = scored.reduce((sum, c) => sum + c.weight, 0);
  const earned = scored.reduce(
    (sum, c) => sum + (c.status === 'pass' ? c.weight : c.status === 'warn' ? c.weight / 2 : 0),
    0,
  );
  const fixes = scored
    .filter((c) => c.status !== 'pass')
    .sort(
      (a, b) =>
        (b.status === 'fail' ? b.weight : b.weight / 2) -
        (a.status === 'fail' ? a.weight : a.weight / 2),
    )
    .map((c) => c.id);

  return {
    score: total === 0 ? 0 : Math.round((earned / total) * 100),
    checks,
    fixes,
    site: {
      title: facts.title,
      metaDescription: facts.metaDescription,
      h1: h1.slice(0, 10),
      phones: shownPhones.slice(0, 10).map((p) => p.slice(0, 40)),
      schemaTypes: schemaTypes.slice(0, 20).map((t) => t.slice(0, 80)),
      hours: siteHours.slice(0, 28),
      social: social.slice(0, 12),
    },
  };
}
