import { messageResponseSchema, type CollectKind } from '@gbp/shared';
import { z } from 'zod';
import { GeneratedImageSchema, ImageEstimateSchema, type ImageParams } from './ai-image-messages';
import { AiGenerationSchema, AiHistoryExportSchema, type AiGenerateParams } from './ai-messages';
import {
  AuditEstimateSchema,
  AuditExportSchema,
  AuditJobSchema,
  AuditSummarySchema,
  type AuditKind,
  type AuditParams,
} from './audit-messages';
import {
  BrowserDataExportSchema,
  LoadedPostsSchema,
  LoadedReviewsSchema,
  LoadedStatusSchema,
  SnapshotSchema,
  SnapshotSummarySchema,
  type ExportFormat,
} from './browser-data-messages';
import { GeogridEstimateSchema, GeogridJobSchema, type ScanParams } from './geogrid-messages';
import type { HistoryFacets } from './history-messages';
import { ReportEntrySchema, ReportTicketSchema, type ReportPayload } from './report-messages';
import { TeleportStatusSchema } from './teleport-messages';
import {
  VisibilityCheckSchema,
  VisibilityExportSchema,
  type VisibilityParams,
} from './visibility-messages';
import {
  MetaSuggestionSchema,
  WebsiteAuditSchema,
  WebsiteExportSchema,
  type WebsiteProfile,
} from './website-messages';
import { HistoryExportSchema, ScanRecordSchema, type ScanSummary } from '../history/schema';

/**
 * Page side of the geogrid, history and teleport routes. Replies are checked
 * with Zod; a failure envelope becomes a `ModuleError` carrying its code.
 */

export class ModuleError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'ModuleError';
  }
}

export type SendMessage = (message: unknown) => Promise<unknown>;

const Envelope = messageResponseSchema(z.unknown());

async function call<S extends z.ZodType>(
  send: SendMessage,
  message: unknown,
  schema: S,
): Promise<z.infer<S>> {
  const reply = Envelope.safeParse(await send(message));
  if (!reply.success) throw new ModuleError('invalid_reply');
  if (!reply.data.ok) throw new ModuleError(reply.data.error);
  const data = schema.safeParse(reply.data.data);
  if (!data.success) throw new ModuleError('invalid_reply');
  return data.data;
}

const SummariesSchema = z.object({
  scans: z.array(z.custom<ScanSummary>((v) => typeof v === 'object' && v !== null)),
  facets: z.custom<HistoryFacets>((v) => typeof v === 'object' && v !== null),
});

export function createModuleClient(send: SendMessage) {
  return {
    geogrid: {
      estimate: (params: ScanParams) =>
        call(send, { type: 'geogrid/estimate', params }, GeogridEstimateSchema),
      start: (params: ScanParams, confirmedCost: number) =>
        call(send, { type: 'geogrid/start', params, confirmedCost }, GeogridJobSchema),
      cancel: (jobId: string) => call(send, { type: 'geogrid/cancel', jobId }, GeogridJobSchema),
      get: (jobId: string) => call(send, { type: 'geogrid/get', jobId }, GeogridJobSchema),
      list: () => call(send, { type: 'geogrid/list' }, z.array(GeogridJobSchema)),
    },
    history: {
      list: (filter: { placeKey?: string; keywordKey?: string } = {}) =>
        call(send, { type: 'history/list', ...filter }, SummariesSchema),
      get: (id: string) => call(send, { type: 'history/get', id }, ScanRecordSchema),
      delete: (id: string) => call(send, { type: 'history/delete', id }, z.null()),
      export: (ids?: string[]) =>
        call(send, { type: 'history/export', ...(ids ? { ids } : {}) }, HistoryExportSchema),
      import: (text: string) =>
        call(send, { type: 'history/import', text }, z.object({ imported: z.number() })),
    },
    audits: {
      estimate: (params: AuditParams) =>
        call(send, { type: 'audits/estimate', params }, AuditEstimateSchema),
      start: (params: AuditParams, confirmedCost: number) =>
        call(send, { type: 'audits/start', params, confirmedCost }, AuditJobSchema),
      get: (jobId: string) => call(send, { type: 'audits/get', jobId }, AuditJobSchema),
      list: (kind?: AuditKind) =>
        call(send, { type: 'audits/list', ...(kind ? { kind } : {}) }, z.array(AuditSummarySchema)),
      cancel: (jobId: string) => call(send, { type: 'audits/cancel', jobId }, AuditJobSchema),
      delete: (jobId: string) => call(send, { type: 'audits/delete', jobId }, z.null()),
      export: (jobId: string) => call(send, { type: 'audits/export', jobId }, AuditExportSchema),
    },
    /**
     * Reviews and updates read in the tab. They stay on the device; the user
     * may load them all, save a set to the local history and export it.
     */
    browserData: {
      reviews: (tabId: number) =>
        call(send, { type: 'browser-data/reviews', tabId }, LoadedReviewsSchema),
      posts: (tabId: number) =>
        call(send, { type: 'browser-data/posts', tabId }, LoadedPostsSchema),
      status: (tabId: number, kind: CollectKind) =>
        call(send, { type: 'browser-data/status', tabId, kind }, LoadedStatusSchema),
      /** "Load all": only call this from a click of the user. */
      collect: (tabId: number, kind: CollectKind) =>
        call(send, { type: 'browser-data/collect', tabId, kind }, LoadedStatusSchema),
      cancel: (tabId: number, kind: CollectKind) =>
        call(send, { type: 'browser-data/cancel', tabId, kind }, LoadedStatusSchema),
      save: (tabId: number, kind: CollectKind) =>
        call(send, { type: 'browser-data/save', tabId, kind }, SnapshotSummarySchema),
      snapshots: (kind: CollectKind, placeKey?: string) =>
        call(
          send,
          { type: 'browser-data/snapshots', kind, ...(placeKey ? { placeKey } : {}) },
          z.array(SnapshotSummarySchema),
        ),
      snapshot: (id: string) => call(send, { type: 'browser-data/snapshot', id }, SnapshotSchema),
      deleteSnapshot: (id: string) =>
        call(send, { type: 'browser-data/snapshot-delete', id }, z.null()),
      exportTab: (tabId: number, kind: CollectKind, format: ExportFormat) =>
        call(send, { type: 'browser-data/export', kind, format, tabId }, BrowserDataExportSchema),
      exportSnapshot: (snapshotId: string, kind: CollectKind, format: ExportFormat) =>
        call(
          send,
          { type: 'browser-data/export', kind, format, snapshotId },
          BrowserDataExportSchema,
        ),
    },
    ai: {
      generate: (params: AiGenerateParams) =>
        call(send, { type: 'ai/generate', params }, AiGenerationSchema),
      history: () => call(send, { type: 'ai/history-list' }, z.array(AiGenerationSchema)),
      deleteGeneration: (id: string) => call(send, { type: 'ai/history-delete', id }, z.null()),
      clearHistory: () => call(send, { type: 'ai/history-clear' }, z.null()),
      exportHistory: () => call(send, { type: 'ai/history-export' }, AiHistoryExportSchema),
    },
    aiImage: {
      estimate: (params: ImageParams) =>
        call(send, { type: 'ai-image/estimate', params }, ImageEstimateSchema),
      generate: (params: ImageParams, confirmedCost: number | null) =>
        call(send, { type: 'ai-image/generate', params, confirmedCost }, GeneratedImageSchema),
    },
    aiVisibility: {
      run: (params: VisibilityParams) =>
        call(send, { type: 'ai-visibility/run', params }, VisibilityCheckSchema),
      list: () => call(send, { type: 'ai-visibility/list' }, z.array(VisibilityCheckSchema)),
      delete: (id: string) => call(send, { type: 'ai-visibility/delete', id }, z.null()),
      clear: () => call(send, { type: 'ai-visibility/clear' }, z.null()),
      export: () => call(send, { type: 'ai-visibility/export' }, VisibilityExportSchema),
    },
    website: {
      run: (url: string, profile: WebsiteProfile, includeInner = true) =>
        call(send, { type: 'website/run', url, profile, includeInner }, WebsiteAuditSchema),
      list: () => call(send, { type: 'website/list' }, z.array(WebsiteAuditSchema)),
      delete: (id: string) => call(send, { type: 'website/delete', id }, z.null()),
      clear: () => call(send, { type: 'website/clear' }, z.null()),
      export: (id: string) => call(send, { type: 'website/export', id }, WebsiteExportSchema),
      suggestMeta: (id: string) =>
        call(send, { type: 'website/suggest-meta', id }, MetaSuggestionSchema),
    },
    /** Hand-over of a report that only exists in the side panel to the report page. */
    report: {
      put: (payload: ReportPayload) =>
        call(send, { type: 'report/put', payload }, ReportTicketSchema),
      get: (key: string) => call(send, { type: 'report/get', key }, ReportEntrySchema),
    },
    teleport: {
      status: () => call(send, { type: 'teleport/status' }, TeleportStatusSchema),
      start: (req: {
        keyword: string;
        lat: number;
        lng: number;
        zoom: number;
        target: ScanParams['target'];
        tabId: number;
      }) => call(send, { type: 'teleport/start', ...req }, TeleportStatusSchema),
    },
  };
}

export type ModuleClient = ReturnType<typeof createModuleClient>;
