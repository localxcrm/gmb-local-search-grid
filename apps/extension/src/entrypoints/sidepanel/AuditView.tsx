import type { PlaceDetails, PlaceSource } from '@gbp/shared';
import { CopyButton } from '@/components/CopyButton';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import {
  Badge,
  Button,
  CategoryPills,
  CheckItem,
  CheckList,
  CopyField,
  CopyFieldList,
  GlassCard,
  Icon,
  List,
  ListItem,
  Rating,
  Section,
  Stat,
  StatGrid,
} from '@/components/ui';
import { buildAuditFields, buildAuditLinks, buildChecklist, type AuditField } from '@/lib/audit';
import { t } from '@/lib/i18n';
import { secondaryCategories } from '@/lib/ui/badges';
import { maybeDecimal } from '@/lib/i18n/format';

/** Identifiers and coordinates read better in the code font; the rest is prose. */
const CODE_FIELDS: ReadonlySet<AuditField['id']> = new Set([
  'placeId',
  'cid',
  'kgId',
  'featureId',
  'coordinates',
]);

export function AuditView({
  place,
  source,
  onFindCategories,
}: {
  place: PlaceDetails;
  source?: PlaceSource;
  /** Opens the Category Finder (AI tab) for this profile. */
  onFindCategories?: () => void;
}) {
  const fields = buildAuditFields(place);
  const links = buildAuditLinks(place);
  const checklist = buildChecklist(place);
  const passed = checklist.filter((c) => c.status === 'pass').length;
  const rating = maybeDecimal(place.rating, 1);

  return (
    <section aria-labelledby="audit-title" className="grid gap-3">
      <GlassCard className="grid gap-3">
        <div className="grid gap-1">
          <p className="ui-eyebrow">{t('audit.title')}</p>
          <h2 id="audit-title" className="text-title font-semibold tracking-tight break-words">
            {place.name}
          </h2>
          {place.rating !== undefined || place.claimed !== undefined ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {place.rating !== undefined ? (
                <Rating
                  value={place.rating}
                  count={place.reviewCount}
                  label={
                    place.reviewCount === undefined
                      ? t('audit.ratingLabel', { rating: rating ?? '' })
                      : t('audit.ratingLabelCount', {
                          rating: rating ?? '',
                          count: place.reviewCount,
                        })
                  }
                />
              ) : null}
              {place.claimed === undefined ? null : (
                <Badge tone={place.claimed ? 'ok' : 'warn'} icon={<Icon name="shield" size={12} />}>
                  {t(place.claimed ? 'audit.claimed.yes' : 'audit.claimed.no')}
                </Badge>
              )}
            </div>
          ) : null}
        </div>
        <CategoryPills
          label={t('audit.categories')}
          primary={place.primaryCategory}
          secondary={secondaryCategories(place)}
          primaryLabel={t('audit.field.primaryCategory')}
          emptyLabel={t('audit.noSecondary')}
        />
        {source ? <p className="text-caption text-ink-3">{t('audit.source', { source })}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <PdfReportButton
            target={() => ({
              payload: { type: 'basic_audit', place, ...(source ? { source } : {}) },
            })}
          />
          {onFindCategories ? (
            <Button
              size="sm"
              variant="ghost"
              iconStart={<Icon name="ai" size={14} />}
              title={t('ai.findCategoriesHelp')}
              data-testid="find-categories"
              onClick={onFindCategories}
            >
              {t('ai.findCategories')}
            </Button>
          ) : null}
        </div>
      </GlassCard>

      <StatGrid>
        <Stat label={t('audit.stat.checklist')} value={passed} unit={`/ ${checklist.length}`} />
        {place.reviewCount === undefined ? null : (
          <Stat label={t('audit.field.reviewCount')} value={place.reviewCount} />
        )}
        {rating === undefined ? null : <Stat label={t('audit.field.rating')} value={rating} />}
      </StatGrid>

      <Section title={t('audit.identifiers')} level={3} card={{ padding: 'none' }}>
        <CopyFieldList>
          {fields.map((f) => (
            <CopyField
              key={f.id}
              data-field={f.id}
              label={f.label}
              value={f.value}
              href={f.href}
              missing={f.missingLabel ?? t('common.notFound')}
              plain={!CODE_FIELDS.has(f.id)}
              copyLabel={t('common.copy')}
              copiedLabel={t('common.copied')}
            />
          ))}
        </CopyFieldList>
      </Section>

      <Section title={t('audit.links')} level={3} card={{ padding: 'none' }}>
        <List density="compact">
          {links.map((l) => (
            <ListItem
              key={l.id}
              data-link={l.id}
              lead={<Icon name="external" size={14} className="text-ink-3" />}
              trail={
                l.href ? <CopyButton value={l.href} label={l.label} /> : <Badge>{l.missing}</Badge>
              }
            >
              {l.href ? (
                <a className="ui-link" href={l.href} target="_blank" rel="noopener noreferrer">
                  {l.label}
                </a>
              ) : (
                <span className="text-ink-3">{l.label}</span>
              )}
            </ListItem>
          ))}
        </List>
      </Section>

      <Section
        title={t('audit.checklist')}
        description={
          <span data-testid="audit-score">
            {t('audit.score', { done: passed, total: checklist.length })}
          </span>
        }
        level={3}
        card
      >
        <CheckList>
          {checklist.map((c) => (
            <CheckItem
              key={c.id}
              data-check={c.id}
              status={c.status}
              statusText={t(`audit.status.${c.status}`)}
              note={c.status === 'unknown' ? t('audit.check.unknown') : undefined}
            >
              {c.label}
            </CheckItem>
          ))}
        </CheckList>
      </Section>
    </section>
  );
}
