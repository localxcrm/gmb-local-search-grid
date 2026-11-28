import type { MessageResponse } from '@gbp/shared';
import { facetsOf, type HistoryStore } from '../history/db';
import { buildExport, parseImport } from '../history/exchange';
import { summarize, type ScanRecord } from '../history/schema';
import {
  HistoryRequestSchema,
  type HistoryFacets,
  type HistoryRequest,
} from '../messaging/history-messages';
import { definePageModule } from './modules';

export interface HistorySetupDeps {
  store: HistoryStore;
  now: () => number;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

/** `history/*` routes: list, open, delete, export and import saved scans. */
export function createHistoryModule(deps: HistorySetupDeps) {
  async function handle(msg: HistoryRequest): Promise<MessageResponse<unknown>> {
    switch (msg.type) {
      case 'history/list': {
        // The store filters by index; the facets cover every scan, filtered or not.
        const filter = {
          ...(msg.placeKey ? { placeKey: msg.placeKey } : {}),
          ...(msg.keywordKey ? { keywordKey: msg.keywordKey } : {}),
        };
        const filtered = Boolean(msg.placeKey || msg.keywordKey);
        const found = await deps.store.listScans(filter);
        let facets: HistoryFacets;
        if (deps.store.listFacets) facets = await deps.store.listFacets();
        else facets = facetsOf(filtered ? await deps.store.listScans() : found);
        return ok({ scans: found.map(summarize), facets });
      }
      case 'history/get': {
        const scan = await deps.store.getScan(msg.id);
        return scan ? ok(scan) : { ok: false, error: 'not_found' };
      }
      case 'history/delete':
        await deps.store.deleteScan(msg.id);
        return ok(null);
      case 'history/export': {
        let scans: ScanRecord[];
        if (!msg.ids) {
          scans = await deps.store.listScans();
        } else if (deps.store.getScans) {
          // Only the scans asked for are read.
          scans = await deps.store.getScans([...new Set(msg.ids)]);
        } else {
          const wanted = new Set(msg.ids);
          scans = (await deps.store.listScans()).filter((s) => wanted.has(s.id));
        }
        return ok(buildExport(scans, deps.now()));
      }
      case 'history/import': {
        const parsed = parseImport(msg.text);
        if (!parsed.ok) return { ok: false, error: parsed.error };
        await deps.store.putScans(parsed.data.scans);
        return ok({ imported: parsed.data.scans.length });
      }
    }
  }

  return definePageModule({ prefix: 'history/', schema: HistoryRequestSchema, handle });
}
