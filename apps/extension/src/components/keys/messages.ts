import { PROVIDER_HOSTS, type ProviderId } from '@/lib/byok/provider-meta';
import { hasMessage, t } from '@/lib/i18n';
import { formatDateTime, formatUsd as formatMoney } from '@/lib/i18n/format';

/** User-facing text for a vault or provider error code (provider details are pre-redacted). */
export function errorText(code: string, provider?: ProviderId, detail?: string): string {
  const specific = provider ? `byok.error.${code}.${provider}` : '';
  const key = specific && hasMessage(specific) ? specific : `byok.error.${code}`;
  const host = provider ? PROVIDER_HOSTS[provider] : '';
  const text = t(hasMessage(key) ? key : 'byok.error.internal_error', { host });
  return detail ? `${text} ${t('byok.errorDetail', { detail })}` : text;
}

export function errorCodeOf(err: unknown): string {
  return err instanceof Error && /^[a-z_]+$/.test(err.message) ? err.message : 'internal_error';
}

export function formatUsd(amount: number): string {
  return formatMoney(amount);
}

export function formatTime(epochMs: number): string {
  return formatDateTime(epochMs);
}
