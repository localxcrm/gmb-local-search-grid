import { z } from 'zod';
import type { ProviderErrorCode } from '../messaging/vault-messages';
import type { DataForSeoSecret } from '../byok/provider-meta';
import { ProviderError, httpErrorCode, redact } from './errors';
import type { FetchProvider } from './fetch-provider';

/**
 * DataForSEO v3 client (service worker only). Basic auth with the user's API
 * login and password. Every response carries a `status_code` in its JSON
 * (20000 = OK) besides the HTTP status, and a `cost` in USD that we return.
 */

export const DATAFORSEO_BASE = 'https://api.dataforseo.com/v3';
export const DFS_OK = 20000;
export const DFS_TASK_CREATED = 20100;
/** Account has an IP whitelist and this IP is not on it. */
export const DFS_IP_NOT_WHITELISTED = 40207;
/** Task not finished yet ("Task Handed" / "Task in Queue"). */
const DFS_TASK_PENDING = new Set([40601, 40602]);

const LIVE_TIMEOUT_MS = 120_000;
export const MAX_TASKS_PER_POST = 100;
export const MAX_MAPS_DEPTH = 700;

const TaskSchema = z.looseObject({
  id: z.string().nullish(),
  status_code: z.number(),
  status_message: z.string().nullish(),
  cost: z.number().nullish(),
  result: z.array(z.unknown()).nullish(),
  data: z.looseObject({ tag: z.string().nullish() }).nullish(),
});
type DfsTask = z.infer<typeof TaskSchema>;

const EnvelopeSchema = z.looseObject({
  status_code: z.number(),
  status_message: z.string().nullish(),
  cost: z.number().nullish(),
  tasks: z.array(TaskSchema).nullish(),
});
type DfsEnvelope = z.infer<typeof EnvelopeSchema>;

const UserDataSchema = z.looseObject({
  money: z.looseObject({ balance: z.number() }),
});

/** "lat,lng" or "lat,lng,zoomz" (zoom 3–21), the format DataForSEO Maps expects. */
export const LOCATION_COORDINATE_RE = /^-?\d{1,2}(\.\d+)?,-?\d{1,3}(\.\d+)?(,\d{1,2}(\.\d+)?z)?$/;

export function formatLocationCoordinate(lat: number, lng: number, zoom?: number): string {
  const base = `${lat.toFixed(7)},${lng.toFixed(7)}`;
  return zoom === undefined ? base : `${base},${Math.round(zoom)}z`;
}

export const MapsTaskParamsSchema = z.object({
  keyword: z.string().trim().min(1).max(700),
  locationCoordinate: z.string().regex(LOCATION_COORDINATE_RE),
  languageCode: z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,4})?$/i),
  depth: z.number().int().min(1).max(MAX_MAPS_DEPTH),
  device: z.enum(['desktop', 'mobile']),
});
export type MapsTaskParams = z.input<typeof MapsTaskParamsSchema>;

export const MapsTaskPostParamsSchema = MapsTaskParamsSchema.extend({
  /** 1 = normal (standard price), 2 = high priority. */
  priority: z.union([z.literal(1), z.literal(2)]).optional(),
  /** Echoed back by tasks_ready/task_get, e.g. the grid point id. */
  tag: z.string().max(255).optional(),
});
export type MapsTaskPostParams = z.input<typeof MapsTaskPostParamsSchema>;

/** One Maps SERP item, loosely typed: the geogrid (phase 5) picks what it needs. */
export const MapsItemSchema = z.looseObject({
  type: z.string().nullish(),
  rank_group: z.number().nullish(),
  rank_absolute: z.number().nullish(),
  title: z.string().nullish(),
  place_id: z.string().nullish(),
  cid: z.string().nullish(),
  feature_id: z.string().nullish(),
  category: z.string().nullish(),
  rating: z
    .looseObject({ value: z.number().nullish(), votes_count: z.number().nullish() })
    .nullish(),
  latitude: z.number().nullish(),
  longitude: z.number().nullish(),
});
export const MapsResultSchema = z.looseObject({
  keyword: z.string().nullish(),
  check_url: z.string().nullish(),
  items_count: z.number().nullish(),
  items: z.array(MapsItemSchema).nullish(),
});
export type MapsResult = z.infer<typeof MapsResultSchema>;

export interface MapsLiveResult {
  taskId: string | null;
  cost: number;
  result: MapsResult | null;
}

export interface PostedTask {
  id: string | null;
  statusCode: number;
  statusMessage: string;
  tag?: string;
  created: boolean;
}

export type TaskGetResult =
  | { ready: true; cost: number; result: MapsResult | null; tag?: string }
  | { ready: false; cost: number; statusCode: number };

/** Business Data endpoints used by the audits (Standard queue only). */
export const BUSINESS_ENDPOINTS = Object.freeze({
  reviews: '/business_data/google/reviews',
  updates: '/business_data/google/my_business_updates',
  business_info: '/business_data/google/my_business_info',
});
export type BusinessEndpoint = keyof typeof BUSINESS_ENDPOINTS;

export const BusinessTaskParamsSchema = z.object({
  /** Business name, or `cid:<digits>`. */
  keyword: z.string().trim().min(1).max(700),
  locationCoordinate: z.string().regex(LOCATION_COORDINATE_RE),
  languageCode: z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,4})?$/i),
  /** Reviews or updates to return (not sent for business_info). */
  depth: z.number().int().min(1).max(4490).optional(),
  tag: z.string().max(255).optional(),
});
export type BusinessTaskParams = z.input<typeof BusinessTaskParamsSchema>;

export type BusinessTaskGetResult =
  | { ready: true; cost: number; result: unknown; tag?: string }
  | { ready: false; cost: number; statusCode: number };

function toBusinessTask(p: z.output<typeof BusinessTaskParamsSchema>) {
  return {
    keyword: p.keyword,
    location_coordinate: p.locationCoordinate,
    language_code: p.languageCode,
    priority: 1,
    ...(p.depth !== undefined ? { depth: p.depth } : {}),
    ...(p.tag !== undefined ? { tag: p.tag } : {}),
  };
}

function toApiTask(p: z.output<typeof MapsTaskPostParamsSchema>) {
  return {
    keyword: p.keyword,
    location_coordinate: p.locationCoordinate,
    language_code: p.languageCode,
    depth: p.depth,
    device: p.device,
    ...(p.priority !== undefined ? { priority: p.priority } : {}),
    ...(p.tag !== undefined ? { tag: p.tag } : {}),
  };
}

function basicAuth({ login, password }: DataForSeoSecret): string {
  const bytes = new TextEncoder().encode(`${login}:${password}`);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `Basic ${btoa(bin)}`;
}

/** Task answered, but the search engine had nothing for this query/point. */
const DFS_NO_RESULTS = 40102;
/** Task finished with partial results (still usable, not charged for the missing part). */
const DFS_PARTIAL_RESULTS = 40106;

/**
 * DataForSEO status codes (https://docs.dataforseo.com/v3/appendix/errors/,
 * checked 2026-11-18). Only 40100 means the login was rejected: the rest of
 * the 401xx range are task outcomes (search engine error, no results, failed
 * task, unverified account...).
 */
const DFS_CODES: Readonly<Record<number, ProviderErrorCode>> = {
  40100: 'unauthorized',
  40101: 'provider_unavailable',
  40103: 'provider_unavailable',
  40107: 'provider_unavailable',
  40104: 'forbidden',
  40200: 'payment_required',
  40201: 'forbidden',
  40202: 'rate_limited',
  40203: 'insufficient_quota',
  40204: 'forbidden',
  40208: 'forbidden',
  40209: 'rate_limited',
  40210: 'insufficient_quota',
};

/** Maps a DataForSEO status code (envelope or task) to our error codes. */
export function dataForSeoError(
  statusCode: number,
  message: string | null | undefined,
  secrets: readonly string[],
  httpStatus?: number,
): ProviderError {
  const detail = redact(`${statusCode}${message ? `: ${message}` : ''}`, secrets);
  if (statusCode === DFS_IP_NOT_WHITELISTED)
    return new ProviderError('ip_not_whitelisted', detail, httpStatus);
  const known = DFS_CODES[statusCode];
  if (known) return new ProviderError(known, detail, httpStatus);
  if (statusCode >= 50000) return new ProviderError('provider_unavailable', detail, httpStatus);
  return new ProviderError('api_error', detail, httpStatus);
}

export function createDataForSeoClient(fetchProvider: FetchProvider, secret: DataForSeoSecret) {
  const secrets = [secret.login, secret.password];
  const authorization = basicAuth(secret);

  async function call(
    method: 'GET' | 'POST',
    path: string,
    payload?: unknown,
    timeoutMs?: number,
  ): Promise<DfsEnvelope> {
    const { status, body } = await fetchProvider(`${DATAFORSEO_BASE}${path}`, {
      method,
      headers: {
        Authorization: authorization,
        ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    });
    const parsed = EnvelopeSchema.safeParse(body);
    if (parsed.success && parsed.data.status_code !== DFS_OK) {
      throw dataForSeoError(parsed.data.status_code, parsed.data.status_message, secrets, status);
    }
    if (status < 200 || status >= 300) {
      throw new ProviderError(httpErrorCode(status), `HTTP ${status}`, status);
    }
    if (!parsed.success) throw new ProviderError('bad_response', undefined, status);
    return parsed.data;
  }

  function firstTask(envelope: DfsEnvelope): DfsTask {
    const task = envelope.tasks?.[0];
    if (!task) throw new ProviderError('bad_response', 'no task in response');
    return task;
  }

  function okTask(envelope: DfsEnvelope): DfsTask {
    const task = firstTask(envelope);
    if (task.status_code !== DFS_OK) {
      throw dataForSeoError(task.status_code, task.status_message, secrets);
    }
    return task;
  }

  function parseMapsResult(task: DfsTask): MapsResult | null {
    const first = task.result?.[0];
    if (first === undefined || first === null) return null;
    const parsed = MapsResultSchema.safeParse(first);
    if (!parsed.success) throw new ProviderError('bad_response', 'unexpected maps result');
    return parsed.data;
  }

  return {
    /** Connection test: account balance in USD (GET /v3/appendix/user_data). */
    async userData(): Promise<{ balanceUsd: number; cost: number }> {
      const envelope = await call('GET', '/appendix/user_data');
      const task = okTask(envelope);
      const parsed = UserDataSchema.safeParse(task.result?.[0]);
      if (!parsed.success) throw new ProviderError('bad_response', 'no balance in response');
      return { balanceUsd: parsed.data.money.balance, cost: envelope.cost ?? 0 };
    },

    /** One synchronous Maps SERP (live mode). */
    async mapsLiveAdvanced(params: MapsTaskParams): Promise<MapsLiveResult> {
      const p = MapsTaskParamsSchema.parse(params);
      const envelope = await call(
        'POST',
        '/serp/google/maps/live/advanced',
        [toApiTask(p)],
        LIVE_TIMEOUT_MS,
      );
      const task = firstTask(envelope);
      const cost = envelope.cost ?? 0;
      // "No Search Results" is an answer: nobody ranks at this point.
      if (task.status_code === DFS_NO_RESULTS)
        return { taskId: task.id ?? null, cost, result: null };
      if (task.status_code !== DFS_OK && task.status_code !== DFS_PARTIAL_RESULTS) {
        throw dataForSeoError(task.status_code, task.status_message, secrets);
      }
      return { taskId: task.id ?? null, cost, result: parseMapsResult(task) };
    },

    /** Queues up to 100 Maps SERPs (economic mode). Per-task status is returned, not thrown. */
    async mapsTaskPost(
      tasks: MapsTaskPostParams[],
    ): Promise<{ cost: number; tasks: PostedTask[] }> {
      if (tasks.length === 0 || tasks.length > MAX_TASKS_PER_POST) {
        throw new RangeError(`between 1 and ${MAX_TASKS_PER_POST} tasks per request`);
      }
      const payload = tasks.map((t) => toApiTask(MapsTaskPostParamsSchema.parse(t)));
      const envelope = await call('POST', '/serp/google/maps/task_post', payload);
      return {
        cost: envelope.cost ?? 0,
        tasks: (envelope.tasks ?? []).map((t) => ({
          id: t.id ?? null,
          statusCode: t.status_code,
          statusMessage: redact(t.status_message ?? '', secrets),
          ...(t.data?.tag ? { tag: t.data.tag } : {}),
          created: t.status_code === DFS_TASK_CREATED,
        })),
      };
    },

    /** Ids of finished Maps tasks not collected yet. */
    async tasksReady(): Promise<{ cost: number; tasks: Array<{ id: string; tag?: string }> }> {
      const envelope = await call('GET', '/serp/google/maps/tasks_ready');
      const ready: Array<{ id: string; tag?: string }> = [];
      for (const task of envelope.tasks ?? []) {
        if (task.status_code !== DFS_OK) continue;
        for (const item of task.result ?? []) {
          const parsed = z
            .looseObject({ id: z.string(), tag: z.string().nullish() })
            .safeParse(item);
          if (parsed.success) {
            ready.push({
              id: parsed.data.id,
              ...(parsed.data.tag ? { tag: parsed.data.tag } : {}),
            });
          }
        }
      }
      return { cost: envelope.cost ?? 0, tasks: ready };
    },

    /** Queues Business Data tasks (reviews, updates, business info) in the Standard queue. */
    async businessTaskPost(
      endpoint: BusinessEndpoint,
      tasks: BusinessTaskParams[],
    ): Promise<{ cost: number; tasks: PostedTask[] }> {
      if (tasks.length === 0 || tasks.length > MAX_TASKS_PER_POST) {
        throw new RangeError(`between 1 and ${MAX_TASKS_PER_POST} tasks per request`);
      }
      const payload = tasks.map((t) => toBusinessTask(BusinessTaskParamsSchema.parse(t)));
      const envelope = await call('POST', `${BUSINESS_ENDPOINTS[endpoint]}/task_post`, payload);
      return {
        cost: envelope.cost ?? 0,
        tasks: (envelope.tasks ?? []).map((t) => ({
          id: t.id ?? null,
          statusCode: t.status_code,
          statusMessage: redact(t.status_message ?? '', secrets),
          ...(t.data?.tag ? { tag: t.data.tag } : {}),
          created: t.status_code === DFS_TASK_CREATED,
        })),
      };
    },

    /** First result of one Business Data task (loosely typed), or `ready: false` while queued. */
    async businessTaskGet(endpoint: BusinessEndpoint, id: string): Promise<BusinessTaskGetResult> {
      if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new RangeError('invalid task id');
      const envelope = await call(
        'GET',
        `${BUSINESS_ENDPOINTS[endpoint]}/task_get/${encodeURIComponent(id)}`,
      );
      const task = firstTask(envelope);
      const cost = envelope.cost ?? 0;
      if (DFS_TASK_PENDING.has(task.status_code)) {
        return { ready: false, cost, statusCode: task.status_code };
      }
      if (task.status_code !== DFS_OK) {
        throw dataForSeoError(task.status_code, task.status_message, secrets);
      }
      return {
        ready: true,
        cost,
        result: task.result?.[0] ?? null,
        ...(task.data?.tag ? { tag: task.data.tag } : {}),
      };
    },

    /** Result of one queued task, or `ready: false` while it is still queued. */
    async taskGet(id: string): Promise<TaskGetResult> {
      if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new RangeError('invalid task id');
      const envelope = await call(
        'GET',
        `/serp/google/maps/task_get/advanced/${encodeURIComponent(id)}`,
      );
      const task = firstTask(envelope);
      const cost = envelope.cost ?? 0;
      if (DFS_TASK_PENDING.has(task.status_code)) {
        return { ready: false, cost, statusCode: task.status_code };
      }
      if (task.status_code === DFS_NO_RESULTS) {
        return {
          ready: true,
          cost,
          result: null,
          ...(task.data?.tag ? { tag: task.data.tag } : {}),
        };
      }
      if (task.status_code !== DFS_OK && task.status_code !== DFS_PARTIAL_RESULTS) {
        throw dataForSeoError(task.status_code, task.status_message, secrets);
      }
      return {
        ready: true,
        cost,
        result: parseMapsResult(task),
        ...(task.data?.tag ? { tag: task.data.tag } : {}),
      };
    },
  };
}

export type DataForSeoClient = ReturnType<typeof createDataForSeoClient>;
