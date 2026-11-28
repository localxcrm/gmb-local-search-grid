import type { MessageResponse } from '@gbp/shared';
import {
  AuditError,
  createAuditEngine,
  type AlarmsLike,
  type AuditProvider,
} from '../audits/engine';
import type { AuditStore } from '../audits/db';
import { errorCode } from '../geogrid/errors';
import { AuditRequestSchema, type AuditRequest } from '../messaging/audit-messages';
import { definePageModule } from './modules';

export interface AuditsSetupDeps {
  store: AuditStore;
  /** byok.dataForSeo(): the only way to a DataForSEO client. */
  dataForSeo: () => Promise<AuditProvider>;
  alarms: AlarmsLike;
  now: () => number;
  newId: () => string;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

/** `audits/*` routes. */
export function createAuditsModule(deps: AuditsSetupDeps) {
  const engine = createAuditEngine({
    store: deps.store,
    provider: () => deps.dataForSeo(),
    alarms: deps.alarms,
    now: deps.now,
    newId: deps.newId,
  });

  async function jobOf(id: string) {
    const job = await engine.get(id);
    if (!job) throw new AuditError('not_found');
    return job;
  }

  async function handle(msg: AuditRequest): Promise<MessageResponse<unknown>> {
    try {
      switch (msg.type) {
        case 'audits/estimate':
          return ok(engine.estimate(msg.params));
        case 'audits/start':
          return ok(await engine.start(msg.params, msg.confirmedCost));
        case 'audits/get':
          return ok(await jobOf(msg.jobId));
        case 'audits/list':
          return ok(await engine.list(msg.kind));
        case 'audits/cancel':
          await jobOf(msg.jobId);
          return ok(await engine.cancel(msg.jobId));
        case 'audits/delete':
          await jobOf(msg.jobId);
          await engine.remove(msg.jobId);
          return ok(null);
        case 'audits/export':
          await jobOf(msg.jobId);
          return ok(await engine.exportJob(msg.jobId));
      }
    } catch (err) {
      return { ok: false, error: errorCode(err) };
    }
  }

  const pageModule = definePageModule({ prefix: 'audits/', schema: AuditRequestSchema, handle });
  return { engine, pageModule };
}
