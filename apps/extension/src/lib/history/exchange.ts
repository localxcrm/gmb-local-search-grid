import {
  HISTORY_FORMAT,
  HISTORY_VERSION,
  HistoryExportSchema,
  type HistoryExport,
  type ScanRecord,
} from './schema';

/**
 * JSON export and import of the local history. The file holds scans exactly
 * as stored (user input and DataForSEO answers), so importing it back
 * reopens every scan identically. Import is validated by the versioned
 * schema; anything else is refused as a whole.
 */

/**
 * A point takes about 300 bytes, so a 9×9 scan is about 25 KB and a 21×21 one about 135 KB.
 * 100 MB holds the 2000 scans of an import even when many of them are 21×21.
 */
export const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

export function buildExport(scans: readonly ScanRecord[], now: number): HistoryExport {
  return {
    format: HISTORY_FORMAT,
    version: HISTORY_VERSION,
    exportedAt: now,
    scans: [...scans].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
  };
}

export type ImportResult =
  | { ok: true; data: HistoryExport }
  | { ok: false; error: 'invalid_json' | 'too_large' | 'unsupported_version' | 'invalid_file' };

export function parseImport(raw: unknown): ImportResult {
  let value = raw;
  if (typeof raw === 'string') {
    if (raw.length > MAX_IMPORT_BYTES) return { ok: false, error: 'too_large' };
    try {
      value = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'invalid_json' };
    }
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    (value as { format?: unknown }).format === HISTORY_FORMAT &&
    (value as { version?: unknown }).version !== HISTORY_VERSION
  ) {
    return { ok: false, error: 'unsupported_version' };
  }
  const parsed = HistoryExportSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: 'invalid_file' };
  const ids = new Set(parsed.data.scans.map((s) => s.id));
  if (ids.size !== parsed.data.scans.length) return { ok: false, error: 'invalid_file' };
  return { ok: true, data: parsed.data };
}

/** File name like `gbp-history-2026-11-18.json`. */
export function exportFileName(now: number, single?: ScanRecord): string {
  const day = new Date(now).toISOString().slice(0, 10);
  if (!single) return `gbp-history-${day}.json`;
  const slug = single.keyword
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `gbp-scan-${slug || 'scan'}-${day}.json`;
}
