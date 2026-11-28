import type { ReactNode } from 'react';
import { Notice as KitNotice, type NoticeProps } from '@/components/ui';
import { hasMessage, t } from '@/lib/i18n';

/** Message for an error code of a module route, falling back to the provider/vault messages. */
export function moduleErrorText(
  prefix: 'geogrid' | 'history' | 'teleport' | 'audits' | 'ai' | 'website',
  code: string,
  params?: Record<string, string | number>,
): string {
  const own = `${prefix}.error.${code}`;
  if (hasMessage(own)) return t(own, params);
  const byok = `byok.error.${code}`;
  if (hasMessage(byok)) return t(byok, params);
  return t('geogrid.error.internal_error');
}

/**
 * A message of a module view. `info` (the default) is a plain hint, drawn as the kit's
 * neutral notice and not announced; `error` is an alert; `warn` and `ok` are polite
 * status messages.
 */
export function Notice({
  tone = 'info',
  children,
  ...rest
}: Omit<NoticeProps, 'tone'> & {
  tone?: 'info' | 'warn' | 'error' | 'ok';
  children?: ReactNode;
}) {
  return (
    <KitNotice tone={tone === 'info' ? 'neutral' : tone} {...rest}>
      {children}
    </KitNotice>
  );
}

const focusCls =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

/**
 * Class strings from before the UI kit, now drawn with the design tokens so they follow
 * the theme. Only code outside the side panel still uses them: prefer `Input`, and
 * `Button` from `@/components/ui`.
 */
export const inputCls =
  'w-full rounded-control border border-field-border bg-field px-2.5 py-1 text-label text-ink focus:border-focus focus:outline-none';
export const buttonCls = `inline-flex h-[34px] items-center justify-center rounded-control bg-action-fill px-3.5 text-body font-semibold text-on-action disabled:cursor-not-allowed disabled:opacity-50 ${focusCls}`;
export const secondaryCls = `inline-flex h-7 items-center justify-center rounded-control border border-line-strong bg-control px-2.5 text-label font-semibold text-ink hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 ${focusCls}`;
