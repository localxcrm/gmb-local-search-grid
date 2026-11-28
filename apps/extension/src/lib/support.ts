import { EXTENSION_NAME } from './constants';
import { t } from './i18n';

/** `GMB Local Search Grid 1.2.3`, or the bare name when the version is unknown. */
function productLabel(version?: string): string {
  return `${EXTENSION_NAME}${version ? ` ${version}` : ''}`;
}

/** mailto: link for a support question; the subject names the extension and its version. */
export function supportMailto(email: string, version?: string): string {
  const subject = `${productLabel(version)} – ${t('support.subject')}`;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}`;
}

/** mailto: link for an idea or an update request, with a short template to fill in. */
export function ideaMailto(email: string, version?: string): string {
  const subject = `${productLabel(version)} – ${t('support.ideaSubject')}`;
  const body = t('support.ideaBody', { product: productLabel(version) });
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
