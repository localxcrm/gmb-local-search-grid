import type { PlaceDetails, PlaceSource, PostItem, ReviewItem } from '@gbp/shared';
import { compareScans, type ScanComparison } from '../history/compare';
import type { ScanRecord } from '../history/schema';
import { t } from '../i18n';
import type { AuditJob } from '../messaging/audit-messages';
import type { GeogridJob } from '../messaging/geogrid-messages';
import { ModuleError, type ModuleClient } from '../messaging/module-client';
import {
  REPORT_POSTS_MAX,
  REPORT_REVIEWS_MAX,
  type PostMetricsSummary,
  type PostsReportData,
  type ReportBusiness,
  type ReportEntry,
  type ReportRef,
  type ReportScan,
  type ReportTeleport,
  type ReviewsReportData,
} from '../messaging/report-messages';
import type { TeleportStatus } from '../messaging/teleport-messages';
import type { VisibilityCheck } from '../messaging/visibility-messages';
import type { WebsiteAudit } from '../messaging/website-messages';
import { computePostMetrics } from '../posts/metrics';
import { computeReviewMetrics } from '../reviews/metrics';

/**
 * What the report page prints: one document per report, built either from a
 * payload handed over by the side panel or from a stored record read by id.
 * Pure, apart from `loadReportDoc`, which only talks to the module client.
 */

export const REPORT_KINDS = [
  'basic_audit',
  'geogrid',
  'geogrid_compare',
  'teleport',
  'reviews',
  'posts',
  'local_scan',
  'business_info',
  'website',
  'ai_visibility',
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** Where the reviews or updates of a report came from. */
export type ReportOrigin =
  | { source: 'browser' }
  | { source: 'saved'; savedAt: number }
  | { source: 'dataforseo'; estimatedCost: number; actualCost: number };

interface DocBase {
  business: ReportBusiness;
  /** When the data of the report is from (scan date, audit date, or now for a live tab). */
  createdAt: number;
}

export type ReportDoc =
  | (DocBase & { kind: 'basic_audit'; place: PlaceDetails; source?: PlaceSource })
  | (DocBase & { kind: 'geogrid'; scan: ReportScan })
  | (DocBase & { kind: 'geogrid_compare'; comparison: ScanComparison })
  | (DocBase & { kind: 'teleport'; teleport: ReportTeleport })
  | (DocBase & { kind: 'reviews'; data: ReviewsReportData; origin: ReportOrigin })
  | (DocBase & { kind: 'posts'; data: PostsReportData; origin: ReportOrigin })
  | (DocBase & {
      kind: 'local_scan';
      places: PlaceDetails[];
      url?: string;
      target: PlaceDetails | null;
      unit: 'km' | 'mi';
      /** DataForSEO enrichment of the same results, when one was shown. */
      enrichment?: AuditJob;
    })
  | (DocBase & { kind: 'business_info'; job: AuditJob })
  | (DocBase & { kind: 'website'; audit: WebsiteAudit })
  | (DocBase & { kind: 'ai_visibility'; check: VisibilityCheck });

// ---------- builders used on both sides ----------

/** Newest first; items without a date at the end, in their original order. */
function newestFirst<T extends { date?: string }>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      if (a.item.date && b.item.date)
        return b.item.date.localeCompare(a.item.date) || a.index - b.index;
      if (a.item.date) return -1;
      if (b.item.date) return 1;
      return a.index - b.index;
    })
    .map((x) => x.item);
}

/**
 * One review as it goes into a report: only the fields of the minimized
 * review (never an author name, photo or profile link, whatever the object
 * handed in carries).
 */
function printableReview(r: ReviewItem): ReviewItem {
  return {
    id: r.id,
    rating: r.rating,
    dateApproximate: r.dateApproximate,
    ...(r.date ? { date: r.date } : {}),
    ...(r.text ? { text: r.text } : {}),
    ...(r.ownerResponse
      ? {
          ownerResponse: {
            dateApproximate: r.ownerResponse.dateApproximate,
            ...(r.ownerResponse.text ? { text: r.ownerResponse.text } : {}),
            ...(r.ownerResponse.date ? { date: r.ownerResponse.date } : {}),
          },
        }
      : {}),
    ...(r.localGuide !== undefined ? { localGuide: r.localGuide } : {}),
    ...(r.photoCount !== undefined ? { photoCount: r.photoCount } : {}),
    ...(r.hasText !== undefined ? { hasText: r.hasText } : {}),
  };
}

/** Metrics over every review, and the most recent `REPORT_REVIEWS_MAX` in full. */
export function buildReviewsData(reviews: readonly ReviewItem[], now: number): ReviewsReportData {
  return {
    total: reviews.length,
    at: Math.round(now),
    metrics: computeReviewMetrics(reviews, now),
    reviews: newestFirst(reviews).slice(0, REPORT_REVIEWS_MAX).map(printableReview),
  };
}

function postSummary(posts: readonly PostItem[], now: number): PostMetricsSummary {
  const { timeline: _timeline, ...metrics } = computePostMetrics(posts, now);
  return metrics;
}

/** Metrics over every update, and the most recent `REPORT_POSTS_MAX` in full. */
export function buildPostsData(posts: readonly PostItem[], now: number): PostsReportData {
  return {
    total: posts.length,
    at: Math.round(now),
    metrics: postSummary(posts, now),
    posts: newestFirst(posts).slice(0, REPORT_POSTS_MAX),
  };
}

export function scanFromRecord(scan: ScanRecord): ReportScan {
  return {
    place: scan.place,
    keyword: scan.keyword,
    createdAt: scan.createdAt,
    gridSize: scan.gridSize,
    spacing: scan.spacing,
    zoom: scan.zoom,
    mode: scan.mode,
    languageCode: scan.languageCode,
    device: scan.device,
    depth: scan.depth,
    estimatedCost: scan.estimatedCost,
    actualCost: scan.actualCost,
    complete: true,
    points: scan.points.map((p) => ({
      row: p.row,
      col: p.col,
      lat: p.lat,
      lng: p.lng,
      status: p.status,
      rank: p.rank,
      top3: p.top3,
    })),
  };
}

/**
 * The current state of a job for its keyword number `k`. The costs are those
 * of the whole job (every keyword), which is what the tab shows.
 */
export function scanFromJob(job: GeogridJob, k: number): ReportScan | null {
  const keyword = job.params.keywords[k];
  const points = job.points.filter((p) => p.k === k);
  if (!keyword || points.length === 0) return null;
  return {
    place: job.params.target,
    keyword,
    createdAt: Math.round(job.createdAt),
    gridSize: job.params.gridSize,
    spacing: job.params.spacing,
    zoom: job.params.zoom,
    mode: job.params.mode,
    languageCode: job.params.languageCode,
    device: job.params.device,
    depth: job.params.depth,
    estimatedCost: job.estimatedCost,
    actualCost: job.actualCost,
    complete: job.status === 'done',
    points: points.map((p) => ({
      row: p.row,
      col: p.col,
      lat: p.lat,
      lng: p.lng,
      status: p.status,
      rank: p.rank,
      top3: p.top3,
    })),
  };
}

/** What the Teleport tab shows, without tab ids or URLs. Null when there is no result yet. */
export function teleportFromStatus(
  target: ReportTeleport['target'],
  status: Pick<TeleportStatus, 'session'> | null,
): ReportTeleport | null {
  const session = status?.session ?? null;
  if (!session?.result) return null;
  return {
    target,
    single: {
      keyword: session.keyword,
      lat: session.lat,
      lng: session.lng,
      startedAt: session.startedAt,
      result: session.result,
    },
  };
}

/** Name and address of a profile for the header of a report. */
export function businessOf(place: Pick<PlaceDetails, 'name' | 'address'>): ReportBusiness {
  const address = place.address?.trim();
  return { name: place.name.trim().slice(0, 300) || '—', ...(address ? { address } : {}) };
}

// ---------- title ----------

export function reportTypeLabel(kind: ReportKind): string {
  return t(`report.type.${kind}`);
}

/** `YYYY-MM-DD` in the local time zone (the date the user saw on screen). */
export function localIsoDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Title of the document, which Chrome proposes as the PDF file name:
 * `<business> – <report type> – <YYYY-MM-DD>`.
 */
export function documentTitle(doc: Pick<ReportDoc, 'business' | 'kind' | 'createdAt'>): string {
  const name = doc.business.name.replace(/\s+/g, ' ').trim() || '—';
  return `${name} – ${reportTypeLabel(doc.kind)} – ${localIsoDate(doc.createdAt)}`;
}

// ---------- loading ----------

/** Document of a report handed over by the side panel. */
export function docFromEntry(entry: ReportEntry): ReportDoc {
  const { payload, createdAt } = entry;
  switch (payload.type) {
    case 'basic_audit':
      return {
        kind: 'basic_audit',
        business: businessOf(payload.place),
        createdAt,
        place: payload.place,
        ...(payload.source ? { source: payload.source } : {}),
      };
    case 'geogrid':
      return {
        kind: 'geogrid',
        business: { name: payload.scan.place.name },
        createdAt: payload.scan.createdAt,
        scan: payload.scan,
      };
    case 'teleport':
      return {
        kind: 'teleport',
        business: { name: payload.teleport.target.name },
        createdAt: payload.teleport.single?.startedAt ?? createdAt,
        teleport: payload.teleport,
      };
    case 'reviews':
      return {
        kind: 'reviews',
        business: payload.business,
        createdAt,
        data: payload.data,
        origin: { source: 'browser' },
      };
    case 'posts':
      return {
        kind: 'posts',
        business: payload.business,
        createdAt,
        data: payload.data,
        origin: { source: 'browser' },
      };
    case 'local_scan':
      return {
        kind: 'local_scan',
        business: payload.target
          ? businessOf(payload.target)
          : { name: t('report.localScanNoTarget') },
        createdAt,
        places: payload.places,
        ...(payload.url ? { url: payload.url } : {}),
        target: payload.target,
        unit: payload.unit,
      };
  }
}

/** Document of a finished DataForSEO audit, by what it fetched. */
export function docFromAudit(job: AuditJob, now: number): ReportDoc {
  if (job.status !== 'done') throw new ModuleError('not_finished');
  const origin: ReportOrigin = {
    source: 'dataforseo',
    estimatedCost: job.estimatedCost,
    actualCost: job.actualCost,
  };
  const own = job.tasks.find((task) => task.index === 0);
  const name = own?.profile?.title ?? job.params.targets[0]?.name ?? '—';
  const base = { business: { name }, createdAt: Math.round(job.createdAt) };
  switch (job.params.kind) {
    case 'reviews':
      return { ...base, kind: 'reviews', data: buildReviewsData(own?.reviews ?? [], now), origin };
    case 'updates': {
      const data = buildPostsData(own?.status === 'done' ? (own.posts ?? []) : [], now);
      const rows = job.params.targets.map((target, i) => {
        const task = job.tasks.find((x) => x.index === i);
        return {
          name: task?.profile?.title ?? target.name,
          isTarget: i === 0,
          metrics: task?.status === 'done' ? postSummary(task.posts ?? [], now) : null,
        };
      });
      return {
        ...base,
        kind: 'posts',
        data: rows.length > 1 ? { ...data, comparison: rows } : data,
        origin,
      };
    }
    case 'business_info':
      return {
        kind: 'business_info',
        business: { name: t('report.localScanNoTarget') },
        createdAt: base.createdAt,
        job,
      };
  }
}

/**
 * Reads what `ref` points at through the module client: the same routes the
 * side panel uses, so a refused or deleted record fails here with
 * the route's own error code (`too_large`, `not_found`).
 */
export async function loadReportDoc(
  ref: ReportRef,
  client: ModuleClient,
  now: number,
): Promise<ReportDoc> {
  switch (ref.kind) {
    case 'temp': {
      const entry = await client.report.get(ref.key);
      const doc = docFromEntry(entry);
      const jobId = entry.payload.type === 'local_scan' ? entry.payload.enrichJobId : undefined;
      if (doc.kind !== 'local_scan' || !jobId) return doc;
      // The enrichment is stored: read it by id (and leave it out if it is gone).
      const job = await client.audits.get(jobId).catch(() => null);
      return job?.status === 'done' && job.params.kind === 'business_info'
        ? { ...doc, enrichment: job }
        : doc;
    }
    case 'scan': {
      const scan = scanFromRecord(await client.history.get(ref.id));
      return {
        kind: 'geogrid',
        business: { name: scan.place.name },
        createdAt: scan.createdAt,
        scan,
      };
    }
    case 'compare': {
      const [x, y] = await Promise.all([client.history.get(ref.a), client.history.get(ref.b)]);
      const comparison = compareScans(x, y);
      return {
        kind: 'geogrid_compare',
        business: { name: comparison.after.place.name },
        createdAt: comparison.after.createdAt,
        comparison,
      };
    }
    case 'audit':
      return docFromAudit(await client.audits.get(ref.id), now);
    case 'snapshot': {
      const snapshot = await client.browserData.snapshot(ref.id);
      const base = {
        business: { name: snapshot.place.name.trim() || '—' },
        createdAt: Math.round(snapshot.savedAt),
        origin: { source: 'saved' as const, savedAt: snapshot.savedAt },
      };
      return snapshot.kind === 'reviews'
        ? { ...base, kind: 'reviews', data: buildReviewsData(snapshot.reviews ?? [], now) }
        : { ...base, kind: 'posts', data: buildPostsData(snapshot.posts ?? [], now) };
    }
    case 'website': {
      const audit = (await client.website.list()).find((a) => a.id === ref.id);
      if (!audit) throw new ModuleError('not_found');
      return {
        kind: 'website',
        business: {
          name: audit.profile.name,
          ...(audit.profile.address ? { address: audit.profile.address } : {}),
        },
        createdAt: audit.createdAt,
        audit,
      };
    }
    case 'visibility': {
      const check = (await client.aiVisibility.list()).find((c) => c.id === ref.id);
      if (!check) throw new ModuleError('not_found');
      return {
        kind: 'ai_visibility',
        business: { name: check.profileName.trim() || '—' },
        createdAt: check.createdAt,
        check,
      };
    }
  }
}
