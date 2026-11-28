import { DATAFORSEO_SIGNUP_URL } from '@/lib/constants';
import { t } from '@/lib/i18n';

/** "Get your DataForSEO API key" link, shown wherever a missing DataForSEO key blocks a tool. */
export function DataForSeoSignupLink() {
  return (
    <a
      href={DATAFORSEO_SIGNUP_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="ui-link"
      data-testid="dataforseo-signup"
    >
      {t('byok.getKey.dataforseo')}
    </a>
  );
}
