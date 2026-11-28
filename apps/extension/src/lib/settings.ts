import { z } from 'zod';
import { LANGUAGE_SETTINGS } from './i18n/locale';
import type { StorageAreaLike } from './platform';

/** Key of the settings record in `chrome.storage.sync`. */
export const SETTINGS_KEY = 'settings';
export const SETTINGS_VERSION = 1;
export const MAX_KEYWORD_LENGTH = 100;
/** "Load all" limits: how many reviews / updates one collection may load. */
export const MIN_COLLECT_LIMIT = 10;
export const MAX_COLLECT_REVIEWS_LIMIT = 10_000;
export const MAX_COLLECT_POSTS_LIMIT = 2_000;
export const DEFAULT_COLLECT_REVIEWS_LIMIT = 2_000;
export const DEFAULT_COLLECT_POSTS_LIMIT = 300;

/** What each result of a list gets: every category, the primary alone, or nothing. */
export const LIST_CATEGORIES_MODES = ['all', 'primary', 'off'] as const;
export const ListCategoriesSchema = z.enum(LIST_CATEGORIES_MODES);
export type ListCategoriesMode = z.infer<typeof ListCategoriesSchema>;

/**
 * Background of the Geogrid / Teleport / History maps. `public`: tiles from
 * the map provider of the build (a public, key-less tile service by default),
 * which then sees the region shown and the user's IP address. `none`: a plain
 * grid, no request leaves for any third party.
 */
export const BASE_MAP_MODES = ['public', 'none'] as const;
export const BaseMapSchema = z.enum(BASE_MAP_MODES);
export type BaseMapMode = z.infer<typeof BaseMapSchema>;

/** Language of the UI: `auto` follows the browser (see `lib/i18n/locale.ts`). */
export const LanguageSettingSchema = z.enum(LANGUAGE_SETTINGS);

export const SettingsSchema = z.object({
  version: z.literal(SETTINGS_VERSION),
  /** Global on/off switch. */
  enabled: z.boolean(),
  /** "Only on click": content scripts wait for an explicit user action. */
  clickOnly: z.boolean(),
  /** Default keyword for Geogrid/Teleport (used in later phases). */
  defaultKeyword: z.string().max(MAX_KEYWORD_LENGTH),
  /** Most reviews a "Load all reviews" loads before stopping. */
  collectReviewsLimit: z.number().int().min(MIN_COLLECT_LIMIT).max(MAX_COLLECT_REVIEWS_LIMIT),
  /** Most updates a "Load all posts" loads before stopping. */
  collectPostsLimit: z.number().int().min(MIN_COLLECT_LIMIT).max(MAX_COLLECT_POSTS_LIMIT),
  /** Categories (and shortcuts) on each result of a list. */
  listCategories: ListCategoriesSchema,
  /** Base map of the grid maps. */
  baseMap: BaseMapSchema,
  /** Language of every surface (side panel, options, report, blocks on Google pages). */
  language: LanguageSettingSchema,
});
export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsPatch = Partial<Omit<Settings, 'version'>>;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  version: SETTINGS_VERSION,
  enabled: true,
  clickOnly: false,
  defaultKeyword: '',
  collectReviewsLimit: DEFAULT_COLLECT_REVIEWS_LIMIT,
  collectPostsLimit: DEFAULT_COLLECT_POSTS_LIMIT,
  listCategories: 'all',
  baseMap: 'public',
  language: 'auto',
});

/** A limit within bounds (rounded and clamped), or undefined when it is not a number. */
function normalizeLimit(value: unknown, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(MIN_COLLECT_LIMIT, Math.round(value)));
}

function normalizeKeyword(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_KEYWORD_LENGTH);
}

/**
 * Turns whatever is stored (nothing, an older/unversioned record, a record from
 * a newer build, or garbage) into valid current settings. Each known field is
 * kept when it is valid on its own; everything else falls back to its default.
 * Never throws.
 */
export function migrateSettings(raw: unknown): Settings {
  const current = SettingsSchema.safeParse(raw);
  if (current.success) return current.data;
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  const record = raw as Record<string, unknown>;
  if (typeof record.enabled === 'boolean') out.enabled = record.enabled;
  if (typeof record.clickOnly === 'boolean') out.clickOnly = record.clickOnly;
  const keyword = normalizeKeyword(record.defaultKeyword);
  if (keyword !== undefined) out.defaultKeyword = keyword;
  out.collectReviewsLimit =
    normalizeLimit(record.collectReviewsLimit, MAX_COLLECT_REVIEWS_LIMIT) ??
    out.collectReviewsLimit;
  out.collectPostsLimit =
    normalizeLimit(record.collectPostsLimit, MAX_COLLECT_POSTS_LIMIT) ?? out.collectPostsLimit;
  const listCategories = ListCategoriesSchema.safeParse(record.listCategories);
  if (listCategories.success) out.listCategories = listCategories.data;
  const baseMap = BaseMapSchema.safeParse(record.baseMap);
  if (baseMap.success) out.baseMap = baseMap.data;
  const language = LanguageSettingSchema.safeParse(record.language);
  if (language.success) out.language = language.data;
  return out;
}

/** Reads settings, migrating in memory. Never throws; storage errors give defaults. */
export async function loadSettings(area: StorageAreaLike): Promise<Settings> {
  try {
    const items = await area.get(SETTINGS_KEY);
    return migrateSettings(items[SETTINGS_KEY]);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Applies a validated patch and persists the full record at the current version. */
export async function saveSettings(area: StorageAreaLike, patch: SettingsPatch): Promise<Settings> {
  const current = await loadSettings(area);
  const next = migrateSettings({
    ...current,
    ...patch,
    defaultKeyword: normalizeKeyword(patch.defaultKeyword) ?? current.defaultKeyword,
    collectReviewsLimit:
      normalizeLimit(patch.collectReviewsLimit, MAX_COLLECT_REVIEWS_LIMIT) ??
      current.collectReviewsLimit,
    collectPostsLimit:
      normalizeLimit(patch.collectPostsLimit, MAX_COLLECT_POSTS_LIMIT) ?? current.collectPostsLimit,
    version: SETTINGS_VERSION,
  });
  await area.set({ [SETTINGS_KEY]: next });
  return next;
}
