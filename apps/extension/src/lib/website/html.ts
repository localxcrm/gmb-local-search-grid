/**
 * Small HTML reader for the Website Audit (pure, runs in the service worker
 * where there is no DOMParser). It never builds a DOM and never runs
 * anything from the page: it only pulls specific tags out of the text with
 * linear scans. Enough for titles, meta tags, headings, links, images,
 * JSON-LD blocks and the visible text; it is not a general HTML parser.
 */

export interface PageHeading {
  level: 1 | 2 | 3;
  text: string;
}

export interface PageLink {
  href: string;
  text: string;
}

export interface PageFacts {
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  /** `content` of the robots / googlebot meta tags, lower-cased and joined. */
  robots: string | null;
  viewport: string | null;
  lang: string | null;
  /** og:site_name, when present. */
  siteName: string | null;
  headings: PageHeading[];
  /** Anchors plus iframe sources (map embeds), in document order. */
  links: PageLink[];
  images: { total: number; missingAlt: number };
  /** Parsed JSON-LD nodes, `@graph` flattened. */
  jsonLd: Array<Record<string, unknown>>;
  /** JSON-LD blocks that were not valid JSON. */
  jsonLdErrors: number;
  /** Visible text, whitespace collapsed. */
  text: string;
}

export const MAX_TEXT_CHARS = 200_000;
export const MAX_LINKS = 1_500;
export const MAX_HEADINGS = 150;
export const MAX_JSON_LD_NODES = 60;
const MAX_FIELD = 1_000;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  bull: '•',
  deg: '°',
  ordm: 'º',
  ordf: 'ª',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  iacute: 'í',
  icirc: 'î',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  uacute: 'ú',
  uuml: 'ü',
  ccedil: 'ç',
  ntilde: 'ñ',
  szlig: 'ß',
};

/** Decodes numeric and the common named character references. */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,10});/gi,
    (whole, body: string) => {
      if (body[0] === '#') {
        const code =
          body[1] === 'x' || body[1] === 'X'
            ? parseInt(body.slice(2), 16)
            : parseInt(body.slice(1), 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
        try {
          return String.fromCodePoint(code);
        } catch {
          return whole;
        }
      }
      const lower = body.toLowerCase();
      const named = NAMED_ENTITIES[lower];
      if (named === undefined) return whole;
      // "&Eacute;" -> "É": the table holds lower-case letters only.
      return body[0] !== lower[0] && named.length === 1 ? named.toUpperCase() : named;
    },
  );
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Text of an HTML fragment: tags removed, entities decoded, whitespace collapsed. */
export function textOf(fragment: string): string {
  return collapse(decodeEntities(fragment.replace(/<[^>]*>/g, ' ')));
}

const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** Attributes of one tag (`name` lower-cased, values decoded). */
export function parseAttributes(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  ATTR.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR.exec(source)) !== null) {
    const name = (m[1] ?? '').toLowerCase();
    if (name && !(name in out)) out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

/** Start tags named `tag`, with their attribute text. */
function startTags(html: string, tag: string): string[] {
  const re = new RegExp(`<${tag}\\b((?:[^>"']|"[^"]*"|'[^']*')*)>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push(m[1] ?? '');
  return out;
}

/** `<tag ...>inner</tag>` pairs (non-nested), as attribute text and inner HTML. */
function elements(
  html: string,
  tag: string,
  limit: number,
): Array<{ attrs: string; inner: string }> {
  const open = new RegExp(`<${tag}\\b((?:[^>"']|"[^"]*"|'[^']*')*)>`, 'gi');
  const close = `</${tag}`;
  const lower = html.toLowerCase();
  const out: Array<{ attrs: string; inner: string }> = [];
  let m: RegExpExecArray | null;
  while (out.length < limit && (m = open.exec(html)) !== null) {
    const start = open.lastIndex;
    const end = lower.indexOf(close, start);
    if (end === -1) break;
    out.push({ attrs: m[1] ?? '', inner: html.slice(start, end) });
    open.lastIndex = end;
  }
  return out;
}

/** Removes `<tag>...</tag>` blocks whose content is not page text. */
function dropBlocks(html: string, tags: readonly string[]): string {
  let out = html;
  for (const tag of tags) {
    const lower = out.toLowerCase();
    let result = '';
    let from = 0;
    for (;;) {
      const start = lower.indexOf(`<${tag}`, from);
      if (start === -1) break;
      const next = lower.charAt(start + tag.length + 1);
      if (next && !/[\s>/]/.test(next)) {
        result += out.slice(from, start + 1);
        from = start + 1;
        continue;
      }
      const end = lower.indexOf(`</${tag}`, start);
      result += `${out.slice(from, start)} `;
      if (end === -1) {
        from = out.length;
        break;
      }
      const close = lower.indexOf('>', end);
      from = close === -1 ? out.length : close + 1;
    }
    out = result + out.slice(from);
  }
  return out;
}

function flattenJsonLd(value: unknown, out: Array<Record<string, unknown>>, depth = 0): void {
  if (out.length >= MAX_JSON_LD_NODES || depth > 6) return;
  if (Array.isArray(value)) {
    for (const item of value) flattenJsonLd(item, out, depth + 1);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  const node = value as Record<string, unknown>;
  out.push(node);
  if ('@graph' in node) flattenJsonLd(node['@graph'], out, depth + 1);
}

const cap = (text: string | undefined | null, max = MAX_FIELD): string | null => {
  if (text === undefined || text === null) return null;
  const clean = collapse(text);
  return clean ? clean.slice(0, max) : null;
};

/** Everything the audit needs from one HTML document. */
export function extractPage(source: string): PageFacts {
  const html = source.replace(/<!--[\s\S]*?-->/g, ' ');

  const jsonLd: Array<Record<string, unknown>> = [];
  let jsonLdErrors = 0;
  for (const script of elements(html, 'script', 200)) {
    const type = parseAttributes(script.attrs).type?.toLowerCase().trim();
    if (type !== 'application/ld+json') continue;
    try {
      flattenJsonLd(JSON.parse(script.inner.trim()), jsonLd);
    } catch {
      jsonLdErrors += 1;
    }
  }

  const visible = dropBlocks(html, ['script', 'style', 'noscript', 'template', 'svg', 'head']);

  let metaDescription: string | null = null;
  let viewport: string | null = null;
  let siteName: string | null = null;
  const robots: string[] = [];
  for (const attrs of startTags(html, 'meta')) {
    const meta = parseAttributes(attrs);
    const name = (meta.name ?? meta.property ?? '').toLowerCase();
    const content = meta.content ?? '';
    if (name === 'description' && metaDescription === null) metaDescription = cap(content);
    else if (name === 'viewport' && viewport === null) viewport = cap(content, 300);
    else if (name === 'robots' || name === 'googlebot') robots.push(content.toLowerCase());
    else if (name === 'og:site_name' && siteName === null) siteName = cap(content, 300);
  }

  let canonical: string | null = null;
  for (const attrs of startTags(html, 'link')) {
    const link = parseAttributes(attrs);
    if ((link.rel ?? '').toLowerCase().split(/\s+/).includes('canonical') && link.href) {
      canonical = cap(link.href, 2000);
      break;
    }
  }

  const headings: PageHeading[] = [];
  for (const level of [1, 2, 3] as const) {
    for (const h of elements(visible, `h${level}`, MAX_HEADINGS)) {
      const text = textOf(h.inner).slice(0, 300);
      if (text && headings.length < MAX_HEADINGS) headings.push({ level, text });
    }
  }

  const links: PageLink[] = [];
  for (const a of elements(visible, 'a', MAX_LINKS)) {
    const href = parseAttributes(a.attrs).href?.trim();
    if (href) links.push({ href: href.slice(0, 2000), text: textOf(a.inner).slice(0, 200) });
  }
  for (const attrs of startTags(visible, 'iframe')) {
    const src = parseAttributes(attrs).src?.trim();
    if (src && links.length < MAX_LINKS + 50) links.push({ href: src.slice(0, 2000), text: '' });
  }

  let total = 0;
  let missingAlt = 0;
  for (const attrs of startTags(visible, 'img')) {
    const img = parseAttributes(attrs);
    // 1x1 images are tracking pixels, not content.
    if (img.width === '1' && img.height === '1') continue;
    total += 1;
    if (!('alt' in img)) missingAlt += 1;
  }

  const htmlTag = startTags(html, 'html')[0];
  const title = elements(html, 'title', 1)[0];

  return {
    title: title ? cap(decodeEntities(title.inner)) : null,
    metaDescription,
    canonical,
    robots: robots.length > 0 ? robots.join(', ').slice(0, 300) : null,
    viewport,
    lang: htmlTag !== undefined ? cap(parseAttributes(htmlTag).lang, 35) : null,
    siteName,
    headings,
    links,
    images: { total, missingAlt },
    jsonLd,
    jsonLdErrors,
    text: textOf(visible).slice(0, MAX_TEXT_CHARS),
  };
}
