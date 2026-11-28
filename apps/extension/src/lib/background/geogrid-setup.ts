import type { MessageResponse } from '@gbp/shared';
import { GeogridError, createGeogridEngine, type AlarmsLike } from '../geogrid/engine';
import type { HistoryStore } from '../history/db';
import {
  GEOGRID_PORT,
  GeogridRequestSchema,
  type GeogridJob,
  type GeogridRequest,
} from '../messaging/geogrid-messages';
import { isTrustedExtensionPage, type TrustContext } from '../messaging/sender';
import type { MessageSenderLike } from '../platform';
import type { DataForSeoClient } from '../providers/dataforseo';
import { definePageModule } from './modules';

/** Minimal `chrome.runtime.Port`. */
export interface PortLike {
  name: string;
  sender?: MessageSenderLike;
  postMessage(message: unknown): void;
  onDisconnect: { addListener(cb: () => void): void };
}

export interface GeogridSetupDeps extends TrustContext {
  store: HistoryStore;
  /** byok.dataForSeo(): the only way to a DataForSEO client. */
  dataForSeo: () => Promise<DataForSeoClient>;
  alarms: AlarmsLike;
  now: () => number;
  newId: () => string;
  keepAlive?: () => unknown;
  /** Progress pushes per job are spaced at least this much (the last one always goes out). */
  throttleMs?: number;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

/**
 * Sends job snapshots to every connected side panel, at most one per job
 * every `throttleMs`; a finished job is sent at once.
 */
export function createJobBroadcaster(throttleMs: number, now: () => number) {
  const ports = new Set<PortLike>();
  const last = new Map<string, number>();
  const pending = new Map<string, { job: GeogridJob; timer: ReturnType<typeof setTimeout> }>();

  function send(job: GeogridJob) {
    last.set(job.id, now());
    for (const port of ports) {
      try {
        port.postMessage({ type: 'geogrid/job', job });
      } catch {
        ports.delete(port);
      }
    }
  }

  return {
    ports,
    push(job: GeogridJob) {
      const queued = pending.get(job.id);
      const finished = job.status !== 'running' && job.status !== 'waiting';
      const wait = throttleMs - (now() - (last.get(job.id) ?? -Infinity));
      if (finished || wait <= 0) {
        if (queued) clearTimeout(queued.timer);
        pending.delete(job.id);
        send(job);
        return;
      }
      if (queued) {
        queued.job = job;
        return;
      }
      const entry = {
        job,
        timer: setTimeout(() => {
          pending.delete(job.id);
          send(entry.job);
        }, wait),
      };
      pending.set(job.id, entry);
    },
  };
}

/** Geogrid engine, its `geogrid/*` routes and the progress port. */
export function createGeogridModule(deps: GeogridSetupDeps) {
  const broadcaster = createJobBroadcaster(deps.throttleMs ?? 250, deps.now);
  const engine = createGeogridEngine({
    store: deps.store,
    provider: () => deps.dataForSeo(),
    alarms: deps.alarms,
    now: deps.now,
    newId: deps.newId,
    onJob: (job) => broadcaster.push(job),
    ...(deps.keepAlive ? { keepAlive: deps.keepAlive } : {}),
  });

  async function handle(msg: GeogridRequest): Promise<MessageResponse<unknown>> {
    try {
      switch (msg.type) {
        case 'geogrid/estimate':
          return ok(engine.estimate(msg.params));
        case 'geogrid/start':
          return ok(await engine.start(msg.params, msg.confirmedCost));
        case 'geogrid/cancel':
          return ok(await engine.cancel(msg.jobId));
        case 'geogrid/get': {
          const job = await engine.get(msg.jobId);
          return job ? ok(job) : { ok: false, error: 'not_found' };
        }
        case 'geogrid/list':
          return ok(await engine.list());
      }
    } catch (err) {
      if (err instanceof GeogridError) return { ok: false, error: err.code };
      return { ok: false, error: 'internal_error' };
    }
  }

  const pageModule = definePageModule({
    prefix: 'geogrid/',
    schema: GeogridRequestSchema,
    handle,
  });

  /** `runtime.onConnect`: only our own extension pages may listen to progress. */
  function onConnect(port: PortLike): void {
    if (port.name !== GEOGRID_PORT) return;
    if (!isTrustedExtensionPage(port.sender, deps)) return;
    broadcaster.ports.add(port);
    port.onDisconnect.addListener(() => broadcaster.ports.delete(port));
  }

  return { engine, pageModule, onConnect };
}
