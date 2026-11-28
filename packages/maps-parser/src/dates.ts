/**
 * Date helpers for reviews and updates. Payloads carry epoch numbers (seconds,
 * milliseconds or microseconds) and pages show relative labels such as
 * "3 weeks ago", "há 2 meses" or "hace un año". Relative labels are turned
 * into an approximate calendar date and flagged as approximate.
 */

export interface ParsedDate {
  /** `YYYY-MM-DD` (UTC). */
  date: string;
  /** True when derived from a relative label (precision of the label's unit). */
  approximate: boolean;
}

const MIN_YEAR = 2000;
const DAY_MS = 86_400_000;

type Unit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

/** Unit words in English, Portuguese and Spanish (singular and plural, accents optional). */
const UNIT_WORDS: ReadonlyArray<[RegExp, Unit]> = [
  [/^(minutes?|mins?|minutos?)$/, 'minute'],
  [/^(hours?|hrs?|horas?)$/, 'hour'],
  [/^(days?|dias?|d[ií]as?)$/, 'day'],
  [/^(weeks?|semanas?)$/, 'week'],
  [/^(months?|m[eê]s|meses)$/, 'month'],
  [/^(years?|anos?|a[nñ]os?)$/, 'year'],
];

const ONE_WORDS = new Set(['a', 'an', 'one', 'um', 'uma', 'un', 'una', 'uno']);

function unitOf(word: string): Unit | undefined {
  for (const [re, unit] of UNIT_WORDS) if (re.test(word)) return unit;
  return undefined;
}

export function formatIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function subtract(now: number, amount: number, unit: Unit): number {
  const d = new Date(now);
  switch (unit) {
    case 'minute':
      return now - amount * 60_000;
    case 'hour':
      return now - amount * 3_600_000;
    case 'day':
      return now - amount * DAY_MS;
    case 'week':
      return now - amount * 7 * DAY_MS;
    case 'month':
      d.setUTCMonth(d.getUTCMonth() - amount);
      return d.getTime();
    case 'year':
      d.setUTCFullYear(d.getUTCFullYear() - amount);
      return d.getTime();
  }
}

/**
 * Parses a relative label ("2 weeks ago", "a month ago", "há 3 dias",
 * "hace un año", "yesterday", "ontem", "ayer", "Edited 5 days ago") into an
 * approximate `YYYY-MM-DD`. Returns undefined when the label is not relative.
 */
export function parseRelativeDate(label: unknown, now: number): string | undefined {
  if (typeof label !== 'string' || label.length > 80) return undefined;
  const text = label
    .normalize('NFC')
    .toLowerCase()
    .replace(/[·•,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // "Edited", "Editado", "Editada" prefixes.
    .replace(/^edit(ed|ad[oa])\s+/, '');
  if (/^(just now|agora( mesmo)?|ahora( mismo)?|today|hoje|hoy)$/.test(text)) {
    return formatIsoDate(now);
  }
  if (/^(yesterday|ontem|ayer)$/.test(text)) return formatIsoDate(now - DAY_MS);

  const m =
    /^(?:(\S+) (\S+) ago)$/.exec(text) ??
    /^(?:(\S+) (\S+) atr[aá]s)$/.exec(text) ??
    /^(?:h[aá] (\S+) (\S+))$/.exec(text) ??
    /^(?:hace (\S+) (\S+))$/.exec(text);
  if (!m?.[1] || !m[2]) return undefined;
  const amount = ONE_WORDS.has(m[1]) ? 1 : /^\d{1,3}$/.test(m[1]) ? Number(m[1]) : NaN;
  const unit = unitOf(m[2]);
  if (!Number.isFinite(amount) || amount < 1 || !unit) return undefined;
  return formatIsoDate(subtract(now, amount, unit));
}

/** Epoch number (s, ms or µs, also as a digit string) to milliseconds, or undefined. */
export function epochToMs(value: unknown): number | undefined {
  let n: number;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^\d{9,17}$/.test(value.trim())) n = Number(value.trim());
  else return undefined;
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n > 1e14) return Math.floor(n / 1000); // microseconds
  if (n > 1e11) return n; // milliseconds
  return n * 1000; // seconds
}

/** First three letters of month names in English, Portuguese and Spanish. */
const MONTHS: Readonly<Record<string, number>> = {
  jan: 1,
  ene: 1,
  feb: 2,
  fev: 2,
  mar: 3,
  apr: 4,
  abr: 4,
  may: 5,
  mai: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  ago: 8,
  sep: 9,
  set: 9,
  oct: 10,
  out: 10,
  nov: 11,
  dec: 12,
  dez: 12,
  dic: 12,
};

/**
 * Parses a formatted calendar date as shown by Maps: "Nov 6, 2026",
 * "November 6, 2026", "6 Nov 2026", "6 de nov. de 2026". Returns epoch
 * milliseconds (UTC midnight) or undefined.
 */
export function parseFormattedDate(label: unknown): number | undefined {
  if (typeof label !== 'string' || label.length > 40) return undefined;
  const text = label
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\bde\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const m =
    /^(?<mon>\p{L}{3,12}) (?<day>\d{1,2}) (?<year>\d{4})$/u.exec(text) ??
    /^(?<day>\d{1,2}) (?<mon>\p{L}{3,12}) (?<year>\d{4})$/u.exec(text);
  const g = m?.groups;
  if (!g?.mon || !g.day || !g.year) return undefined;
  const month = MONTHS[g.mon.slice(0, 3)];
  if (!month) return undefined;
  const day = Number(g.day);
  const year = Number(g.year);
  const t = Date.UTC(year, month - 1, day);
  const d = new Date(t);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
    ? t
    : undefined;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]+(?:Z| ?[+-]\d{2}:?\d{2})?)?$/;

/**
 * Exact date from an epoch number, an ISO-like string or a formatted calendar
 * date ("Nov 6, 2026"), else an approximate one from a relative label. Dates before 2000 or more than a day in the
 * future are refused.
 */
export function parseAnyDate(
  exact: unknown,
  relative: unknown,
  now: number,
): ParsedDate | undefined {
  const inRange = (ms: number) =>
    Number.isFinite(ms) && new Date(ms).getUTCFullYear() >= MIN_YEAR && ms <= now + DAY_MS;

  const ms = epochToMs(exact);
  if (ms !== undefined && inRange(ms)) return { date: formatIsoDate(ms), approximate: false };

  if (typeof exact === 'string') {
    const m = ISO_DATE.exec(exact.trim());
    if (m) {
      const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const valid = formatIsoDate(t) === `${m[1]}-${m[2]}-${m[3]}`;
      if (valid && inRange(t)) return { date: formatIsoDate(t), approximate: false };
    }
  }

  for (const label of [relative, exact]) {
    const t = parseFormattedDate(label);
    if (t !== undefined && inRange(t)) return { date: formatIsoDate(t), approximate: false };
  }

  for (const label of [relative, exact]) {
    const rel = parseRelativeDate(label, now);
    if (rel && inRange(Date.parse(rel))) return { date: rel, approximate: true };
  }
  return undefined;
}
