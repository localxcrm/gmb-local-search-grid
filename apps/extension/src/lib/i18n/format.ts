import { getLocale, type Locale } from './locale';

/** Tag handed to `Intl`: Spanish is the neutral Latin American variant (`es-419`). */
const INTL_TAG: Readonly<Record<Locale, string>> = { en: 'en-US', 'pt-BR': 'pt-BR', es: 'es-419' };

export function intlLocale(): string {
  return INTL_TAG[getLocale()];
}

/**
 * Numbers, dates and money in the locale of the UI (see `getLocale`). Formatters
 * are built on each call so a change of language applies at once; they are cheap
 * enough for the lists the extension draws.
 */

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(), options).format(value);
}

/** US dollars (DataForSEO, OpenAI and Anthropic all bill in USD). */
export function formatUsd(value: number, options?: Intl.NumberFormatOptions): string {
  return formatNumber(value, { style: 'currency', currency: 'USD', ...options });
}

export function formatDate(ms: number | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleDateString(intlLocale(), options);
}

export function formatDateTime(ms: number | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleString(intlLocale(), options);
}

export function formatTime(ms: number | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleTimeString(intlLocale(), options);
}

/** "March 2026": long month and year. */
export function formatMonthYear(ms: number | Date): string {
  return formatDate(ms, { year: 'numeric', month: 'long' });
}

/** A number with exactly `digits` decimals ("4.5" in English, "4,5" in Portuguese). */
export function formatDecimal(value: number, digits: number): string {
  return formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Like `formatDecimal`, or undefined when there is no number. */
export function maybeDecimal(value: number | null | undefined, digits: number): string | undefined {
  return value === null || value === undefined ? undefined : formatDecimal(value, digits);
}
