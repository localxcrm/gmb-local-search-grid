import type { ReviewItem } from '@gbp/shared';
import { useMemo, useState } from 'react';
import { Stat, dash, numText, pctText } from '@/components/audits/shared';
import {
  MonthlyRatingChart,
  MonthlyTable,
  MonthlyVolumeChart,
  StarDistribution,
} from '@/components/charts/MonthlyCharts';
import {
  Badge,
  Button,
  Field,
  GlassCard,
  Icon,
  Input,
  List,
  ListItem,
  Rating,
  Section,
  StatGrid,
} from '@/components/ui';
import { t, type MessageKey } from '@/lib/i18n';
import {
  PERIODS,
  RATINGS,
  computeReviewMetrics,
  filterReviews,
  isFiltering,
  type ReviewFilter,
} from '@/lib/reviews/metrics';

/** Review Audit report over a list of reviews (loaded in the browser or from DataForSEO). */

export const REVIEWS_SHOWN = 30;

export interface ReviewsReportProps {
  reviews: readonly ReviewItem[];
  now: number;
  /** Starts an AI reply from this review. */
  onReply?: (review: ReviewItem) => void;
}

/** A filter row: its name on the left, the toggles after it. */
const filterRowCls = 'flex flex-wrap items-center gap-1';
/** The group's `aria-label` already says it: the visible copy is for the eye. */
const filterNameCls = 'w-20 shrink-0 text-caption text-ink-2';

/** One-of-many quick filter; clicking the pressed option clears it. */
function Choice<T extends string>({
  name,
  options,
  value,
  onChange,
}: {
  name: 'photos' | 'response' | 'author' | 'text' | 'period';
  options: readonly T[];
  value: T | undefined;
  onChange: (next: T | undefined) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t(`reviews.filter.${name}`)}
      className={filterRowCls}
      data-filter={name}
    >
      <span className={filterNameCls} aria-hidden="true">
        {t(`reviews.filter.${name}`)}
      </span>
      {options.map((option) => (
        <Button
          key={option}
          size="sm"
          data-option={option}
          aria-pressed={value === option}
          onClick={() => onChange(value === option ? undefined : option)}
        >
          {t(`reviews.filter.${name}.${option}` as MessageKey)}
        </Button>
      ))}
    </div>
  );
}

const WITH_WITHOUT = ['with', 'without'] as const;
const AUTHORS = ['guide', 'regular'] as const;

export function ReviewsReport({ reviews, now, onReply }: ReviewsReportProps) {
  const [ratings, setRatings] = useState<number[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [term, setTerm] = useState('');
  const [quick, setQuick] = useState<
    Pick<ReviewFilter, 'photos' | 'response' | 'author' | 'text' | 'period'>
  >({});

  const filter = useMemo<ReviewFilter>(
    () => ({ ratings, from: from || undefined, to: to || undefined, term, ...quick }),
    [ratings, from, to, term, quick],
  );
  const filtered = useMemo(() => filterReviews(reviews, filter, now), [reviews, filter, now]);
  const m = useMemo(() => computeReviewMetrics(filtered, now), [filtered, now]);
  const filtering = isFiltering(filter);
  const ofKnown = (count: number, known: number) =>
    known === 0 ? dash : known === m.count ? count : t('reviews.ofKnown', { count, known });

  const toggleRating = (r: number) =>
    setRatings((list) => (list.includes(r) ? list.filter((x) => x !== r) : [...list, r]));

  return (
    <div className="grid gap-3" data-testid="reviews-report">
      <Section
        title={t('reviews.filters')}
        level={3}
        card
        actions={
          filtering ? (
            <Button
              size="sm"
              variant="ghost"
              iconStart={<Icon name="close" size={14} />}
              onClick={() => {
                setRatings([]);
                setFrom('');
                setTo('');
                setTerm('');
                setQuick({});
              }}
            >
              {t('reviews.clearFilters')}
            </Button>
          ) : undefined
        }
      >
        <div role="group" aria-label={t('reviews.filter.rating')} className={filterRowCls}>
          <span className={filterNameCls} aria-hidden="true">
            {t('reviews.filter.rating')}
          </span>
          {RATINGS.map((r) => (
            <Button
              key={r}
              size="sm"
              aria-pressed={ratings.includes(r)}
              onClick={() => toggleRating(r)}
            >
              {r}★
            </Button>
          ))}
        </div>
        <Choice
          name="period"
          options={PERIODS}
          value={quick.period}
          onChange={(period) => setQuick((q) => ({ ...q, period }))}
        />
        <Choice
          name="photos"
          options={WITH_WITHOUT}
          value={quick.photos}
          onChange={(photos) => setQuick((q) => ({ ...q, photos }))}
        />
        <Choice
          name="response"
          options={WITH_WITHOUT}
          value={quick.response}
          onChange={(response) => setQuick((q) => ({ ...q, response }))}
        />
        <Choice
          name="author"
          options={AUTHORS}
          value={quick.author}
          onChange={(author) => setQuick((q) => ({ ...q, author }))}
        />
        <Choice
          name="text"
          options={WITH_WITHOUT}
          value={quick.text}
          onChange={(text) => setQuick((q) => ({ ...q, text }))}
        />
        {/* Two date fields side by side is what fits a 360 px panel; the term takes a row. */}
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('reviews.from')}>
            <Input size="sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('reviews.to')}>
            <Input size="sm" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label={t('reviews.term')} className="col-span-2">
            <Input
              size="sm"
              name="term"
              value={term}
              maxLength={60}
              onChange={(e) => setTerm(e.target.value)}
            />
          </Field>
        </div>
        {filtering ? (
          <p className="text-caption text-ink-3" data-testid="reviews-filtered">
            {t('reviews.filtered', { shown: filtered.length, total: reviews.length })}
          </p>
        ) : null}
      </Section>

      <StatGrid columns={2}>
        <Stat label={t('reviews.avgRating')} value={numText(m.avgRating, 2)} testId="reviews-avg" />
        <Stat label={t('reviews.count')} value={m.count} />
        <Stat
          label={t('reviews.responseRate')}
          value={pctText(m.responseRate)}
          testId="reviews-answered"
        />
        <Stat
          label={t('reviews.responseTime')}
          value={
            m.avgResponseDays === null
              ? dash
              : t('reviews.days', { days: numText(m.avgResponseDays) })
          }
        />
        <Stat label={t('reviews.velocity3')} value={numText(m.velocity.m3)} />
        <Stat label={t('reviews.velocity6')} value={numText(m.velocity.m6)} />
        <Stat label={t('reviews.velocity12')} value={numText(m.velocity.m12)} />
        <Stat label={t('reviews.last30')} value={m.recent.d30} testId="reviews-last30" />
        <Stat
          label={t('reviews.last6m')}
          value={t('reviews.perMonthShort', { count: m.recent.m6, rate: numText(m.velocity.m6) })}
          testId="reviews-last6m"
        />
        <Stat
          label={t('reviews.last12m')}
          value={t('reviews.perMonthShort', { count: m.recent.m12, rate: numText(m.velocity.m12) })}
          testId="reviews-last12m"
        />
        <Stat
          label={t('reviews.withPhotos')}
          value={ofKnown(m.withPhotos, m.photosKnown)}
          testId="reviews-with-photos"
        />
        <Stat label={t('reviews.withoutText')} value={m.withoutText} testId="reviews-no-text" />
        <Stat
          label={t('reviews.localGuides')}
          value={ofKnown(m.localGuides, m.authorsKnown)}
          testId="reviews-local-guides"
        />
        <Stat
          label={t('reviews.avgAuthorReviews')}
          value={numText(m.avgAuthorReviews)}
          testId="reviews-author-avg"
        />
      </StatGrid>
      <p className="px-1 text-caption text-ink-3">{t('reviews.velocityHelp')}</p>
      {m.approximateDates > 0 ? (
        <p className="px-1 text-caption text-ink-3">
          {t('reviews.approximate', { count: m.approximateDates, dated: m.dated })}
        </p>
      ) : null}

      <Section title={t('reviews.distribution')} level={3} card>
        <StarDistribution distribution={m.distribution} total={m.count} />
      </Section>

      {/* The three of them draw nothing without a dated review, and neither does the card. */}
      {m.monthly.length > 0 ? (
        <GlassCard className="grid gap-3">
          <MonthlyVolumeChart data={m.monthly} title={t('reviews.chartVolume')} />
          <MonthlyRatingChart data={m.monthly} title={t('reviews.chartRating')} />
          <MonthlyTable data={m.monthly} withRating caption={t('reviews.chartVolume')} />
        </GlassCard>
      ) : null}

      {m.topTerms.length > 0 ? (
        <Section title={t('reviews.topTerms')} level={3} card>
          <div className="flex flex-wrap gap-1.5" data-testid="reviews-terms">
            {m.topTerms.map((x) => (
              <Button
                key={x.term}
                size="sm"
                className="rounded-pill"
                onClick={() => setTerm(x.term)}
              >
                {x.term} <span className="ui-num font-normal text-ink-3">{x.count}</span>
              </Button>
            ))}
          </div>
        </Section>
      ) : null}

      <Section title={t('reviews.list')} level={3} card={{ padding: 'none' }}>
        <List data-testid="reviews-list">
          {filtered.slice(0, REVIEWS_SHOWN).map((r) => (
            <ListItem key={r.id}>
              <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <Rating
                  value={r.rating}
                  showValue={false}
                  label={t('reviews.stars', { n: r.rating })}
                />
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="ui-num text-caption text-ink-3">
                    {r.date ? `${r.dateApproximate ? '~' : ''}${r.date.slice(0, 10)}` : dash}
                  </span>
                  {r.ownerResponse ? <Badge tone="ok">{t('reviews.answered')}</Badge> : null}
                  {r.localGuide ? <Badge>{t('reviews.localGuide')}</Badge> : null}
                  {r.photoCount ? (
                    <Badge>{t('reviews.photos', { count: r.photoCount })}</Badge>
                  ) : null}
                </span>
              </span>
              {r.text ? (
                <span className="line-clamp-3 text-label whitespace-pre-line text-ink-2">
                  {r.text}
                </span>
              ) : null}
              {onReply ? (
                <span>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconStart={<Icon name="reply" size={14} />}
                    onClick={() => onReply(r)}
                  >
                    {t('reviews.replyWithAi')}
                  </Button>
                </span>
              ) : null}
            </ListItem>
          ))}
        </List>
        {filtered.length === 0 ? (
          <p className="px-3 py-4 text-center text-label text-ink-3">{t('reviews.listEmpty')}</p>
        ) : null}
      </Section>
      {filtered.length > REVIEWS_SHOWN ? (
        <p className="px-1 text-caption text-ink-3">
          {t('reviews.more', { shown: REVIEWS_SHOWN, total: filtered.length })}
        </p>
      ) : null}
    </div>
  );
}
