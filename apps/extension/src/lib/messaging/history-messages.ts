import { z } from 'zod';

/** History routes between our extension pages and the service worker. */

const id = z.string().min(1).max(64);

export const HistoryListRequestSchema = z.object({
  type: z.literal('history/list'),
  placeKey: z.string().max(400).optional(),
  keywordKey: z.string().max(200).optional(),
});
export const HistoryGetRequestSchema = z.object({ type: z.literal('history/get'), id });
export const HistoryDeleteRequestSchema = z.object({ type: z.literal('history/delete'), id });
export const HistoryExportRequestSchema = z.object({
  type: z.literal('history/export'),
  /** Omitted: every scan. */
  ids: z.array(id).max(2000).optional(),
});
export const HistoryImportRequestSchema = z.object({
  type: z.literal('history/import'),
  /** Raw file text; parsed and validated in the service worker. */
  text: z.string(),
});

export const HistoryRequestSchema = z.discriminatedUnion('type', [
  HistoryListRequestSchema,
  HistoryGetRequestSchema,
  HistoryDeleteRequestSchema,
  HistoryExportRequestSchema,
  HistoryImportRequestSchema,
]);
export type HistoryRequest = z.infer<typeof HistoryRequestSchema>;

/** Filter options of the History tab. */
export interface HistoryFacets {
  places: Array<{ key: string; name: string }>;
  keywords: Array<{ key: string; keyword: string }>;
}
