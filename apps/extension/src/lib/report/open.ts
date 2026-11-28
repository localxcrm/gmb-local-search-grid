import type { ModuleClient } from '../messaging/module-client';
import {
  ReportPayloadSchema,
  reportHash,
  type ReportOptions,
  type ReportPayload,
  type ReportRef,
} from '../messaging/report-messages';
import { ModuleError } from '../messaging/module-client';

/**
 * What a "PDF report" button asks for: a stored report (by reference) or a
 * report that only exists in the side panel (its payload, handed to the
 * service worker for ten minutes).
 */
export type ReportTarget =
  | { ref: ReportRef; options?: Partial<ReportOptions> }
  | { payload: ReportPayload; options?: Partial<ReportOptions> };

export type ReportOpener = (target: ReportTarget) => Promise<void>;

/** Path of the report page inside the extension. */
export const REPORT_PAGE = '/report.html';

/**
 * `openHash` opens `report.html#<hash>` in a new tab. A payload is checked
 * here before it leaves the panel (the service worker checks it again, and
 * the report page checks what it gets back).
 */
export function createReportOpener(
  client: Pick<ModuleClient, 'report'>,
  openHash: (hash: string) => void | Promise<void>,
): ReportOpener {
  return async (target) => {
    let ref: ReportRef;
    if ('ref' in target) {
      ref = target.ref;
    } else {
      const payload = ReportPayloadSchema.safeParse(target.payload);
      if (!payload.success) throw new ModuleError('invalid_report');
      ref = { kind: 'temp', key: (await client.report.put(payload.data)).key };
    }
    await openHash(reportHash(ref, target.options));
  };
}
