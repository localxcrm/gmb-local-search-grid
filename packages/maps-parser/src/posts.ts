import {
  MAX_POST_TEXT_CHARS,
  PostItemSchema,
  type ParserMap,
  type PostCta,
  type PostItem,
} from '@gbp/shared';
import { parseAnyDate, parseRelativeDate } from './dates.js';
import {
  attrOf,
  cleanText,
  idText,
  isHttpUrl,
  normalizeCta,
  queryAll,
  queryOne,
  textOf,
  type DomItemsRootLike,
  type ItemParseOptions,
} from './items.js';
import { responseRoots } from './batchexecute.js';
import { pathFor, resolveParserMap } from './parser-map.js';
import { getAtPath } from './path.js';

/** Upper bound on update entries read from one response or page. */
export const MAX_POSTS_PER_SOURCE = 200;

/**
 * Parser map keys for updates (posts). `posts.list` and `posts.nextToken` are
 * relative to the response root, the rest to one entry. `posts.time` is an
 * epoch number (unit detected from the magnitude); `posts.relativeDate` is a
 * label, relative ("3 days ago") or formatted ("Nov 6, 2026").
 */
export const POST_KEYS = {
  list: 'posts.list',
  nextToken: 'posts.nextToken',
  id: 'posts.id',
  text: 'posts.text',
  time: 'posts.time',
  relativeDate: 'posts.relativeDate',
  link: 'posts.link',
  media: 'posts.media',
  cta: 'posts.cta',
} as const;

function hasMediaValue(value: unknown): boolean {
  if (isHttpUrl(value)) return true;
  return Array.isArray(value) && value.some((v) => v !== null && v !== undefined && v !== '');
}

function buildPost(fields: {
  id?: string;
  text?: string;
  date?: { date: string; approximate: boolean };
  hasLink: boolean;
  hasMedia: boolean;
  ctaType?: PostCta;
}): PostItem | null {
  // Without text or a date an entry says nothing (and is likely not an update at all).
  if (!fields.text && !fields.date) return null;
  const post: PostItem = {
    dateApproximate: fields.date?.approximate ?? false,
    hasLink: fields.hasLink,
    hasMedia: fields.hasMedia,
    ...(fields.id ? { id: fields.id } : {}),
    ...(fields.date ? { date: fields.date.date } : {}),
    ...(fields.text ? { text: fields.text } : {}),
    ...(fields.ctaType ? { ctaType: fields.ctaType } : {}),
  };
  const parsed = PostItemSchema.safeParse(post);
  return parsed.success ? parsed.data : null;
}

function postKey(p: PostItem): string {
  return p.id ?? `${p.date ?? ''}|${(p.text ?? '').slice(0, 80)}`;
}

/** Drops duplicates (same id, or same date and start of text without ids). */
export function mergePosts(...lists: ReadonlyArray<ReadonlyArray<PostItem | null>>): PostItem[] {
  const seen = new Set<string>();
  const out: PostItem[] = [];
  for (const list of lists) {
    for (const p of list) {
      if (!p) continue;
      const key = postKey(p);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

export interface PostsPage {
  posts: PostItem[];
  /** Like `ReviewsPage.hasMore`: undefined when the body is not an updates response. */
  hasMore?: boolean;
}

/**
 * Updates (posts) of one captured response plus whether another page
 * follows. Entries with neither text nor a date are skipped. Never throws.
 */
export function parsePostsPage(
  root: unknown,
  parserMap?: ParserMap,
  options: ItemParseOptions = {},
): PostsPage {
  try {
    const map = resolveParserMap(parserMap);
    const now = options.now ?? Date.now();
    const listPath = pathFor(map, POST_KEYS.list);
    if (!listPath) return { posts: [] };
    const tokenPath = pathFor(map, POST_KEYS.nextToken);
    const found: Array<PostItem | null> = [];
    let hasMore: boolean | undefined;
    for (const data of responseRoots(root)) {
      const list = getAtPath(data, listPath);
      if (!Array.isArray(list)) continue;
      const before = found.length;
      for (const entry of list.slice(0, MAX_POSTS_PER_SOURCE - before)) {
        if (!Array.isArray(entry)) continue;
        const get = (key: string) => {
          const path = pathFor(map, key);
          return path ? getAtPath(entry, path) : undefined;
        };
        found.push(
          buildPost({
            id: idText(get(POST_KEYS.id)),
            text: cleanText(get(POST_KEYS.text), MAX_POST_TEXT_CHARS),
            date: parseAnyDate(get(POST_KEYS.time), get(POST_KEYS.relativeDate), now),
            hasLink: isHttpUrl(get(POST_KEYS.link)),
            hasMedia: hasMediaValue(get(POST_KEYS.media)),
            ctaType: normalizeCta(get(POST_KEYS.cta)),
          }),
        );
      }
      if (tokenPath && found.slice(before).some((p) => p !== null)) {
        const token = getAtPath(data, tokenPath);
        hasMore = typeof token === 'string' && token.length > 0;
      }
    }
    const posts = mergePosts(found);
    return hasMore === undefined ? { posts } : { posts, hasMore };
  } catch {
    return { posts: [] };
  }
}

/**
 * Updates (posts) from a captured response (parsed JSON or raw text with an
 * optional XSSI prefix or batchexecute envelope). Never throws.
 */
export function parsePosts(
  root: unknown,
  parserMap?: ParserMap,
  options: ItemParseOptions = {},
): PostItem[] {
  return parsePostsPage(root, parserMap, options).posts;
}

/** Selectors of the updates the user has on screen. PROVISIONAL, like every DOM selector here. */
export const DOM_POST_SELECTORS = {
  item: '[data-post-id]',
  text: '[data-expandable-section]',
  link: 'a[href]',
  media: 'img',
  label: 'span',
} as const;

/** Updates currently rendered in the page. Pure function of the given root. Never throws. */
export function parsePostsFromDom(
  root: DomItemsRootLike,
  options: ItemParseOptions = {},
): PostItem[] {
  try {
    const now = options.now ?? Date.now();
    const items = queryAll(root, DOM_POST_SELECTORS.item).slice(0, MAX_POSTS_PER_SOURCE);
    return mergePosts(
      items.map((item) => {
        let date: { date: string; approximate: boolean } | undefined;
        for (const span of queryAll(item, DOM_POST_SELECTORS.label).slice(0, 40)) {
          const rel = parseRelativeDate(textOf(span), now);
          if (rel) {
            date = { date: rel, approximate: true };
            break;
          }
        }
        const links = queryAll(item, DOM_POST_SELECTORS.link).filter((a) =>
          isHttpUrl(attrOf(a, 'href')),
        );
        let ctaType: PostCta | undefined;
        for (const a of links) {
          const cta = normalizeCta(textOf(a) ?? attrOf(a, 'aria-label'));
          if (cta && cta !== 'other') {
            ctaType = cta;
            break;
          }
        }
        return buildPost({
          id: idText(attrOf(item, 'data-post-id')),
          text: cleanText(textOf(queryOne(item, DOM_POST_SELECTORS.text)), MAX_POST_TEXT_CHARS),
          date,
          hasLink: links.length > 0,
          hasMedia: queryAll(item, DOM_POST_SELECTORS.media).length > 0,
          ctaType,
        });
      }),
    );
  } catch {
    return [];
  }
}
