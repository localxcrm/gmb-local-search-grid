import { BUY_ME_A_COFFEE_URL, GITHUB_URL, SUPPORT_EMAIL } from '@/lib/constants';
import { t } from '@/lib/i18n';
import { ideaMailto } from '@/lib/support';

/** The coffee link, drawn as the kit's small primary button (an `<a>`, it opens a page). */
export function CoffeeLink({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  return (
    <a
      href={BUY_ME_A_COFFEE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="ui-btn"
      data-variant="primary"
      data-size={size}
      data-testid="coffee-link"
    >
      {t('support.coffee')}
    </a>
  );
}

/**
 * Side panel footer line: the extension is free, a coffee link, a plain
 * "Suggest an idea" mailto and the source code link. Always visible, whatever tab is open.
 */
export function PanelSupportLinks({
  version,
  email = SUPPORT_EMAIL,
}: {
  version?: string | undefined;
  email?: string;
}) {
  return (
    <section
      aria-label={t('support.title')}
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5"
      data-testid="panel-support"
    >
      <CoffeeLink />
      {email ? (
        <a href={ideaMailto(email, version)} className="ui-link text-label" data-testid="idea-link">
          {t('support.ideaShort')}
        </a>
      ) : null}
      <a
        href={GITHUB_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="ui-link text-label"
        data-testid="github-link"
      >
        {t('support.githubShort')}
      </a>
      <p className="basis-full text-caption text-ink-3">{t('support.free')}</p>
    </section>
  );
}
