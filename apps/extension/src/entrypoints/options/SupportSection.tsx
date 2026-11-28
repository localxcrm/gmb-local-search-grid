import { CoffeeLink } from '@/components/support/SupportLinks';
import { Section } from '@/components/ui';
import { GITHUB_URL, SUPPORT_EMAIL } from '@/lib/constants';
import { t } from '@/lib/i18n';
import { ideaMailto, supportMailto } from '@/lib/support';

/**
 * "Support": a mailto link for help, a second one for ideas and update requests
 * (its own subject and a short template), and the coffee link. Both subjects name
 * the extension and its version. The mail links are left out while no address is
 * configured; the GitHub and coffee links always show.
 */
export function SupportSection({
  email = SUPPORT_EMAIL,
  version,
}: {
  email?: string;
  version?: string | undefined;
}) {
  return (
    <Section
      size="lg"
      title={t('support.title')}
      titleId="support-title"
      description={email ? t('support.help') : undefined}
      card
      data-testid="support"
    >
      <div className="grid gap-4">
        {email ? (
          <div className="grid gap-2">
            <p className="text-label">
              <a
                href={supportMailto(email, version)}
                className="ui-link"
                data-testid="support-email"
              >
                {t('support.write', { email })}
              </a>
            </p>
            <p className="grid gap-0.5 text-label">
              <a href={ideaMailto(email, version)} className="ui-link" data-testid="support-idea">
                {t('support.idea')}
              </a>
              <span className="text-caption text-ink-3">{t('support.ideaHelp')}</span>
            </p>
          </div>
        ) : null}
        <p className="text-label">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="ui-link"
            data-testid="support-github"
          >
            {t('support.github')}
          </a>
        </p>
        <div className="grid justify-items-start gap-1.5" data-testid="support-coffee">
          <CoffeeLink />
          <p className="text-caption text-ink-3">{t('support.coffeeHelp')}</p>
        </div>
      </div>
    </Section>
  );
}
