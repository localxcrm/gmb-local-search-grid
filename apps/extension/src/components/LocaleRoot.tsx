import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { getLocale } from '@/lib/i18n';
import { watchLocale } from '@/lib/i18n/init';

/**
 * Remounts its children when the "Language" setting changes, so every `t()` of
 * the page is drawn again in the new locale without a reload. Call `initLocale()`
 * before the first render.
 */
export function LocaleRoot({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(getLocale);
  useEffect(() => watchLocale(setLocale), []);
  return <Fragment key={locale}>{children}</Fragment>;
}
