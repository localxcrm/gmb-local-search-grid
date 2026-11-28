import type { CollectKind, PostItem, ReviewItem } from '@gbp/shared';
import {
  BROWSER_EXPORT_FORMAT,
  BrowserDataExportFileSchema,
  type BrowserDataExport,
  type ExportFormat,
  type SnapshotPlace,
} from '../messaging/browser-data-messages';

/**
 * CSV and JSON files of reviews / updates read in the browser. The columns
 * are an explicit allowlist: there is no author name, photo or profile link
 * (the parser never reads them, and nothing here could add them back).
 */

export const REVIEW_COLUMNS = [
  'id',
  'rating',
  'date',
  'date_approximate',
  'text',
  'has_text',
  'photo_count',
  'local_guide',
  'author_review_count',
  'owner_response_text',
  'owner_response_date',
] as const;

export const POST_COLUMNS = [
  'id',
  'date',
  'date_approximate',
  'text',
  'has_link',
  'has_media',
  'cta_type',
] as const;

/** Byte order mark, so spreadsheets read the file as UTF-8. */
export const BOM = String.fromCharCode(0xfeff);

type Cell = string | number | boolean | undefined;

/**
 * One CSV cell (RFC 4180). Text starting with a formula character is
 * prefixed with an apostrophe so a spreadsheet never evaluates review text.
 */
export function csvCell(value: Cell): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function toCsv(columns: readonly string[], rows: readonly Cell[][]): string {
  const lines = [columns.join(','), ...rows.map((row) => row.map(csvCell).join(','))];
  // BOM so spreadsheets read UTF-8; CRLF per RFC 4180.
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

export function reviewsToCsv(reviews: readonly ReviewItem[]): string {
  return toCsv(
    REVIEW_COLUMNS,
    reviews.map((r) => [
      r.id,
      r.rating,
      r.date?.slice(0, 10),
      r.date ? r.dateApproximate : undefined,
      r.text,
      r.hasText ?? Boolean(r.text),
      r.photoCount,
      r.localGuide,
      r.authorReviewCount,
      r.ownerResponse?.text,
      r.ownerResponse?.date?.slice(0, 10),
    ]),
  );
}

export function postsToCsv(posts: readonly PostItem[]): string {
  return toCsv(
    POST_COLUMNS,
    posts.map((p) => [
      p.id,
      p.date?.slice(0, 10),
      p.date ? p.dateApproximate : undefined,
      p.text,
      p.hasLink,
      p.hasMedia,
      p.ctaType,
    ]),
  );
}

function slug(text: string): string {
  const s = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return s || 'profile';
}

export interface ExportInput {
  kind: CollectKind;
  format: ExportFormat;
  place: SnapshotPlace | null;
  url: string | null;
  reviews?: readonly ReviewItem[];
  posts?: readonly PostItem[];
  /** When the set was saved (exports of saved sets). */
  savedAt?: number;
  now: number;
}

/** Builds the file the user saves. */
export function buildExport(input: ExportInput): BrowserDataExport {
  const { kind, format, place, url, now } = input;
  const reviews = kind === 'reviews' ? [...(input.reviews ?? [])] : undefined;
  const posts = kind === 'posts' ? [...(input.posts ?? [])] : undefined;
  const day = new Date(input.savedAt ?? now).toISOString().slice(0, 10);
  const fileName = `${kind}-${slug(place?.name ?? '')}-${day}.${format}`;
  if (format === 'csv') {
    return {
      fileName,
      mime: 'text/csv;charset=utf-8',
      text: reviews ? reviewsToCsv(reviews) : postsToCsv(posts ?? []),
    };
  }
  // Parsed through the strict schema: an unexpected field fails instead of being written.
  const file = BrowserDataExportFileSchema.parse({
    format: BROWSER_EXPORT_FORMAT,
    version: 1,
    exportedAt: now,
    source: 'browser',
    kind,
    place,
    url,
    ...(input.savedAt !== undefined ? { savedAt: input.savedAt } : {}),
    count: (reviews ?? posts ?? []).length,
    ...(reviews ? { reviews } : {}),
    ...(posts ? { posts } : {}),
  });
  return { fileName, mime: 'application/json', text: JSON.stringify(file, null, 2) };
}
