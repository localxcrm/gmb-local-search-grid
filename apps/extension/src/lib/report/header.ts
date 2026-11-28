import { z } from 'zod';
import type { StorageAreaLike } from '../platform';

/**
 * "Report header" of the options page: who prepared the report (an agency or
 * a person) and one line of contact details. Both optional, plain text, kept
 * in `chrome.storage.local` (this device only) and printed at the top of
 * every PDF report. No logo for now.
 */

export const REPORT_HEADER_KEY = 'report:header';
export const MAX_REPORT_AUTHOR = 120;
export const MAX_REPORT_CONTACT = 200;

export const ReportHeaderSchema = z.strictObject({
  author: z.string().max(MAX_REPORT_AUTHOR),
  contact: z.string().max(MAX_REPORT_CONTACT),
});
export type ReportHeader = z.infer<typeof ReportHeaderSchema>;

export const EMPTY_REPORT_HEADER: Readonly<ReportHeader> = Object.freeze({
  author: '',
  contact: '',
});

/** One line of plain text: control characters and line breaks become spaces. */
function oneLine(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function normalizeReportHeader(raw: unknown): ReportHeader {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    author: oneLine(record.author, MAX_REPORT_AUTHOR),
    contact: oneLine(record.contact, MAX_REPORT_CONTACT),
  };
}

/** The saved header, empty when nothing (valid) is stored. Never throws. */
export async function loadReportHeader(area: StorageAreaLike): Promise<ReportHeader> {
  try {
    return normalizeReportHeader((await area.get(REPORT_HEADER_KEY))[REPORT_HEADER_KEY]);
  } catch {
    return { ...EMPTY_REPORT_HEADER };
  }
}

export async function saveReportHeader(
  area: StorageAreaLike,
  header: Partial<ReportHeader>,
): Promise<ReportHeader> {
  const next = normalizeReportHeader({ ...(await loadReportHeader(area)), ...header });
  await area.set({ [REPORT_HEADER_KEY]: next });
  return next;
}
