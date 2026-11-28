import { MonthlyRatingChart, MonthlyVolumeChart } from '@/components/charts/MonthlyCharts';
import { formatUsd } from '@/lib/history/metrics';
import { t } from '@/lib/i18n';
import {
  REPORT_POSTS_MAX,
  REPORT_REVIEWS_MAX,
  type PostMetricsSummary,
  type PostsReportData,
  type ReviewsReportData,
} from '@/lib/messaging/report-messages';
import type { ReportOrigin } from '@/lib/report/model';
import { DataTable, Note, Section, StatGrid, dash } from './blocks';
import { formatDate, formatDecimal, formatNumber } from '@/lib/i18n/format';

const pct = (v: number | null) => (v === null ? dash : `${formatNumber(v)}%`);
const num = (v: number | null, digits = 1) => (v === null ? dash : formatDecimal(v, digits));
const day = (date: string | undefined, approximate: boolean) =>
  date ? `${approximate ? '~' : ''}${date.slice(0, 10)}` : dash;
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

/** Where the data came from, and what it cost when it was fetched with the user's key. */
export function OriginNote({ origin, kind }: { origin: ReportOrigin; kind: 'reviews' | 'posts' }) {
  const noun = t(`loadAll.noun.${kind}`);
  return (
    <Note testId="report-origin">
      {origin.source === 'browser'
        ? t('report.origin.browser', { noun })
        : origin.source === 'saved'
          ? t('report.origin.saved', {
              noun,
              date: formatDate(origin.savedAt),
            })
          : t('report.origin.dataforseo', {
              noun,
              estimated: formatUsd(origin.estimatedCost),
              actual: formatUsd(origin.actualCost),
            })}
    </Note>
  );
}

/** Star distribution as bars drawn in SVG (kept by a print without background graphics). */
function StarBars({
  distribution,
  total,
}: {
  distribution: ReviewsReportData['metrics']['distribution'];
  total: number;
}) {
  const W = 300;
  return (
    <table className="report-table" data-testid="report-stars">
      <tbody>
        {([5, 4, 3, 2, 1] as const).map((star) => {
          const n = distribution[star];
          const share = total > 0 ? n / total : 0;
          return (
            <tr key={star} data-star={star}>
              <th scope="row" className="w-12 whitespace-nowrap">
                {star} ★
              </th>
              <td className="w-[55%]">
                <svg viewBox={`0 0 ${W} 12`} className="block h-3 w-full" aria-hidden="true">
                  <rect x={0.5} y={0.5} width={W - 1} height={11} fill="none" stroke="#6b7280" />
                  <rect x={0} y={0} width={W * share} height={12} fill="#374151" />
                </svg>
              </td>
              <td className="whitespace-nowrap text-right">
                {n} ({Math.round(share * 100)}%)
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MonthlyRows({
  data,
  withRating,
}: {
  data: ReviewsReportData['metrics']['monthly'];
  withRating: boolean;
}) {
  if (data.length === 0) return null;
  return (
    <DataTable
      testId="report-monthly"
      head={[t('charts.month'), t('charts.count'), ...(withRating ? [t('charts.avgRating')] : [])]}
    >
      {data.map((d) => (
        <tr key={d.month}>
          <td>{d.month}</td>
          <td>{d.count}</td>
          {withRating ? (
            <td>{typeof d.avgRating === 'number' ? formatDecimal(d.avgRating, 2) : dash}</td>
          ) : null}
        </tr>
      ))}
    </DataTable>
  );
}

/**
 * Review Audit as printed: the metrics over every review, the monthly charts
 * of the tab, the star distribution, the most frequent terms and, unless
 * `includeList` is off, the most recent reviews: text, rating, date and the
 * owner's answer. Never an author name or photo: the data has none.
 */
export function ReviewsPrintReport({
  data,
  origin,
  includeList,
}: {
  data: ReviewsReportData;
  origin: ReportOrigin;
  includeList: boolean;
}) {
  const m = data.metrics;
  const ofKnown = (count: number, known: number) =>
    known === 0 ? dash : known === m.count ? count : t('reviews.ofKnown', { count, known });
  const cut = data.total > data.reviews.length;
  return (
    <>
      <Section testId="report-review-metrics">
        <StatGrid
          columns={4}
          stats={[
            { id: 'avg', label: t('reviews.avgRating'), value: num(m.avgRating, 2) },
            { id: 'count', label: t('reviews.count'), value: m.count },
            { id: 'answered', label: t('reviews.responseRate'), value: pct(m.responseRate) },
            {
              id: 'responseTime',
              label: t('reviews.responseTime'),
              value:
                m.avgResponseDays === null
                  ? dash
                  : t('reviews.days', { days: num(m.avgResponseDays) }),
            },
            { id: 'last30', label: t('reviews.last30'), value: m.recent.d30 },
            {
              id: 'last6m',
              label: t('reviews.last6m'),
              value: t('reviews.perMonthShort', { count: m.recent.m6, rate: num(m.velocity.m6) }),
            },
            {
              id: 'last12m',
              label: t('reviews.last12m'),
              value: t('reviews.perMonthShort', {
                count: m.recent.m12,
                rate: num(m.velocity.m12),
              }),
            },
            { id: 'velocity3', label: t('reviews.velocity3'), value: num(m.velocity.m3) },
            {
              id: 'photos',
              label: t('reviews.withPhotos'),
              value: ofKnown(m.withPhotos, m.photosKnown),
            },
            { id: 'noText', label: t('reviews.withoutText'), value: m.withoutText },
            {
              id: 'guides',
              label: t('reviews.localGuides'),
              value: ofKnown(m.localGuides, m.authorsKnown),
            },
            {
              id: 'authorAvg',
              label: t('reviews.avgAuthorReviews'),
              value: num(m.avgAuthorReviews),
            },
          ]}
        />
        <p className="ui-report__small">{t('reviews.velocityHelp')}</p>
        {m.approximateDates > 0 ? (
          <p className="ui-report__small">
            {t('reviews.approximate', { count: m.approximateDates, dated: m.dated })}
          </p>
        ) : null}
        <OriginNote origin={origin} kind="reviews" />
      </Section>

      <Section title={t('report.reviews.stars')}>
        <StarBars distribution={m.distribution} total={m.count} />
      </Section>

      {m.monthly.length > 0 ? (
        <Section title={t('report.reviews.monthly')} testId="report-review-charts">
          <div className="grid grid-cols-2 gap-4">
            <MonthlyVolumeChart data={m.monthly} title={t('reviews.chartVolume')} />
            <MonthlyRatingChart data={m.monthly} title={t('reviews.chartRating')} />
          </div>
        </Section>
      ) : null}
      {m.monthly.length > 0 ? (
        <Section title={t('report.reviews.monthlyTable')} flow>
          <MonthlyRows data={m.monthly} withRating />
        </Section>
      ) : null}

      {m.topTerms.length > 0 ? (
        <Section title={t('report.reviews.terms')} testId="report-terms">
          <p className="leading-relaxed">
            {m.topTerms.map((x, i) => (
              <span key={x.term}>
                {i > 0 ? ' · ' : ''}
                <span className="font-medium">{x.term}</span> ({x.count})
              </span>
            ))}
          </p>
          <p className="ui-report__small">{t('report.reviews.termsHelp')}</p>
        </Section>
      ) : null}

      {includeList ? (
        <Section title={t('report.reviews.list')} testId="report-review-list" flow>
          {cut ? (
            <Note testId="report-review-cut">
              {t('report.reviews.cut', { shown: data.reviews.length, total: data.total })}
            </Note>
          ) : null}
          <p className="ui-report__small">{t('report.reviews.listHelp')}</p>
          <ol>
            {data.reviews.map((r) => (
              <li key={r.id} className="ui-report__entry" data-review>
                <p className="flex flex-wrap gap-x-3 font-medium">
                  <span aria-label={t('reviews.stars', { n: r.rating })}>
                    {stars(r.rating)} {r.rating}/5
                  </span>
                  <span>{day(r.date, r.dateApproximate)}</span>
                  {r.photoCount ? (
                    <span>{t('reviews.photos', { count: r.photoCount })}</span>
                  ) : null}
                  <span>
                    {r.ownerResponse ? t('reviews.answered') : t('report.reviews.unanswered')}
                  </span>
                </p>
                {r.text ? (
                  <p className="whitespace-pre-line">{r.text}</p>
                ) : (
                  <p className="ui-report__missing">{t('report.reviews.noText')}</p>
                )}
                {r.ownerResponse ? (
                  <p className="ui-report__note whitespace-pre-line">
                    <span className="font-medium">
                      {t('report.reviews.ownerAnswer')}
                      {r.ownerResponse.date
                        ? ` (${day(r.ownerResponse.date, r.ownerResponse.dateApproximate)})`
                        : ''}
                      :
                    </span>{' '}
                    {r.ownerResponse.text ?? dash}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </Section>
      ) : (
        <Note testId="report-review-list-off">
          {t('report.reviews.listOff', { max: REPORT_REVIEWS_MAX })}
        </Note>
      )}
    </>
  );
}

function PostsComparisonTable({
  rows,
}: {
  rows: ReadonlyArray<{ name: string; isTarget: boolean; metrics: PostMetricsSummary | null }>;
}) {
  return (
    <DataTable
      testId="report-posts-comparison"
      head={[
        t('posts.business'),
        t('posts.count'),
        t('posts.perMonth3'),
        t('posts.daysSinceLast'),
        t('posts.avgChars'),
        t('posts.linkRate'),
        t('posts.mediaRate'),
      ]}
    >
      {rows.map((r, i) => (
        <tr key={`${r.name}-${i}`} className={r.isTarget ? 'font-semibold' : ''}>
          <td>
            {r.isTarget ? '★ ' : ''}
            {r.name}
          </td>
          {r.metrics ? (
            <>
              <td>{r.metrics.count}</td>
              <td>{num(r.metrics.perMonth.m3)}</td>
              <td>{r.metrics.daysSinceLast ?? dash}</td>
              <td>{num(r.metrics.avgChars, 0)}</td>
              <td>{pct(r.metrics.linkRate)}</td>
              <td>{pct(r.metrics.mediaRate)}</td>
            </>
          ) : (
            <td colSpan={6}>{t('posts.noResult')}</td>
          )}
        </tr>
      ))}
    </DataTable>
  );
}

/** Post Audit as printed: metrics, buttons used, the monthly chart and the most recent updates. */
export function PostsPrintReport({
  data,
  origin,
}: {
  data: PostsReportData;
  origin: ReportOrigin;
}) {
  const m = data.metrics;
  const cut = data.total > data.posts.length;
  return (
    <>
      <Section testId="report-post-metrics">
        <StatGrid
          columns={3}
          stats={[
            { id: 'count', label: t('posts.count'), value: m.count },
            {
              id: 'days',
              label: t('posts.daysSinceLast'),
              value: m.daysSinceLast === null ? dash : m.daysSinceLast,
            },
            { id: 'perMonth', label: t('posts.perMonth3'), value: num(m.perMonth.m3) },
            { id: 'chars', label: t('posts.avgChars'), value: num(m.avgChars, 0) },
            { id: 'link', label: t('posts.linkRate'), value: pct(m.linkRate) },
            { id: 'media', label: t('posts.mediaRate'), value: pct(m.mediaRate) },
          ]}
        />
        {m.approximateDates > 0 ? (
          <p className="ui-report__small">
            {t('reviews.approximate', { count: m.approximateDates, dated: m.dated })}
          </p>
        ) : null}
        {m.ctas.length > 0 ? (
          <p data-testid="report-post-ctas">
            <span className="font-semibold">{t('posts.ctas')}: </span>
            {m.ctas.map((c) => `${t(`posts.cta.${c.cta}`)} (${c.count})`).join(', ')}
          </p>
        ) : null}
        <OriginNote origin={origin} kind="posts" />
      </Section>

      {data.comparison ? (
        <Section title={t('report.posts.comparison')}>
          <PostsComparisonTable rows={data.comparison} />
        </Section>
      ) : null}

      {m.monthly.length > 0 ? (
        <Section title={t('posts.chartVolume')} testId="report-post-chart">
          <div className="grid grid-cols-2 gap-4">
            <MonthlyVolumeChart data={m.monthly} title={t('posts.chartVolume')} />
            <div>
              <MonthlyRows data={m.monthly.slice(-12)} withRating={false} />
            </div>
          </div>
        </Section>
      ) : null}

      <Section title={t('posts.timeline')} testId="report-post-list" flow>
        {cut ? (
          <Note testId="report-post-cut">
            {t('report.posts.cut', {
              shown: data.posts.length,
              total: data.total,
              max: REPORT_POSTS_MAX,
            })}
          </Note>
        ) : null}
        {data.posts.length === 0 ? (
          <p>{t('report.posts.none')}</p>
        ) : (
          <ol>
            {data.posts.map((p, i) => (
              <li key={p.id ?? `${p.date ?? ''}-${i}`} className="ui-report__entry" data-post>
                <p className="flex flex-wrap gap-x-3 font-medium">
                  <span>{day(p.date, p.dateApproximate)}</span>
                  {p.hasLink ? <span>{t('posts.link')}</span> : null}
                  {p.hasMedia ? <span>{t('posts.media')}</span> : null}
                  {p.ctaType ? <span>{t(`posts.cta.${p.ctaType}`)}</span> : null}
                </p>
                {p.text ? (
                  <p className="whitespace-pre-line">{p.text}</p>
                ) : (
                  <p className="ui-report__missing">{t('report.posts.noText')}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
}
