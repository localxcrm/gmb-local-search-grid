import type { PostItem } from '@gbp/shared';
import { useMemo, type ReactNode } from 'react';
import { Stat, dash, numText, pctText } from '@/components/audits/shared';
import { MonthlyTable, MonthlyVolumeChart } from '@/components/charts/MonthlyCharts';
import {
  Badge,
  DataTable,
  GlassCard,
  ListItem,
  Section,
  StatGrid,
  type DataTableColumn,
} from '@/components/ui';
import { t } from '@/lib/i18n';
import { computePostMetrics, type PostMetrics } from '@/lib/posts/metrics';

/** Post Audit report over a list of updates (loaded in the browser or from DataForSEO). */

export const POSTS_SHOWN = 20;

export function PostsReport({ posts, now }: { posts: readonly PostItem[]; now: number }) {
  const m = useMemo(() => computePostMetrics(posts, now), [posts, now]);
  return (
    <div className="grid gap-3" data-testid="posts-report">
      <StatGrid columns={2}>
        <Stat label={t('posts.count')} value={m.count} />
        <Stat
          label={t('posts.daysSinceLast')}
          value={m.daysSinceLast === null ? dash : m.daysSinceLast}
          testId="posts-days"
        />
        <Stat label={t('posts.avgChars')} value={numText(m.avgChars, 0)} />
        <Stat label={t('posts.linkRate')} value={pctText(m.linkRate)} testId="posts-link" />
        <Stat label={t('posts.mediaRate')} value={pctText(m.mediaRate)} />
        <Stat label={t('posts.perMonth3')} value={numText(m.perMonth.m3)} />
      </StatGrid>
      {m.approximateDates > 0 ? (
        <p className="px-1 text-caption text-ink-3">
          {t('reviews.approximate', { count: m.approximateDates, dated: m.dated })}
        </p>
      ) : null}
      {m.ctas.length > 0 ? (
        <p className="px-1 text-label text-ink-2" data-testid="posts-ctas">
          <span className="font-semibold text-ink">{t('posts.ctas')}: </span>
          {m.ctas.map((c) => `${t(`posts.cta.${c.cta}`)} (${c.count})`).join(', ')}
        </p>
      ) : null}
      {/* Both draw nothing without a dated update, and neither does the card. */}
      {m.monthly.length > 0 ? (
        <GlassCard className="grid gap-3">
          <MonthlyVolumeChart data={m.monthly} title={t('posts.chartVolume')} />
          <MonthlyTable data={m.monthly} withRating={false} caption={t('posts.chartVolume')} />
        </GlassCard>
      ) : null}
      <Section title={t('posts.timeline')} level={3} card={{ padding: 'none' }}>
        {/* The kit's list on an `ol`: a timeline is an ordered list. */}
        <ol className="ui-list" data-testid="posts-timeline">
          {m.timeline.slice(0, POSTS_SHOWN).map((p, i) => (
            <ListItem key={p.id ?? `${p.date ?? ''}-${i}`}>
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="ui-num text-caption text-ink-3">
                  {p.date ? `${p.dateApproximate ? '~' : ''}${p.date.slice(0, 10)}` : dash}
                </span>
                {p.hasLink ? <Badge>{t('posts.link')}</Badge> : null}
                {p.hasMedia ? <Badge>{t('posts.media')}</Badge> : null}
                {p.ctaType ? <Badge tone="brand">{t(`posts.cta.${p.ctaType}`)}</Badge> : null}
              </span>
              {p.text ? (
                <span className="line-clamp-3 text-label whitespace-pre-line text-ink-2">
                  {p.text}
                </span>
              ) : null}
            </ListItem>
          ))}
        </ol>
        {m.timeline.length === 0 ? (
          <p className="px-3 py-4 text-center text-label text-ink-3">{t('posts.timelineEmpty')}</p>
        ) : null}
      </Section>
    </div>
  );
}

interface ComparisonRow {
  name: string;
  metrics: PostMetrics | null;
  isTarget: boolean;
}

/** A metric cell: a dash for a business without a result. */
const metric = (pick: (m: PostMetrics) => ReactNode) => (row: ComparisonRow) =>
  row.metrics ? pick(row.metrics) : dash;

/** Side-by-side comparison of the business and its competitors. */
export function PostsComparison({ rows }: { rows: ComparisonRow[] }) {
  const caption = t('posts.comparison');
  const columns: DataTableColumn<ComparisonRow>[] = [
    {
      id: 'business',
      header: t('posts.business'),
      rowHeader: true,
      cell: (r) => (
        <span className="grid gap-0.5">
          <span className="block max-w-28 truncate" title={r.name}>
            {r.name}
          </span>
          {r.metrics ? null : (
            <span className="text-caption font-normal text-ink-3">{t('posts.noResult')}</span>
          )}
        </span>
      ),
    },
    { id: 'count', header: t('posts.count'), numeric: true, cell: metric((x) => x.count) },
    {
      id: 'perMonth3',
      header: t('posts.perMonth3'),
      numeric: true,
      cell: metric((x) => numText(x.perMonth.m3)),
    },
    {
      id: 'daysSinceLast',
      header: t('posts.daysSinceLast'),
      numeric: true,
      cell: metric((x) => x.daysSinceLast ?? dash),
    },
    {
      id: 'avgChars',
      header: t('posts.avgChars'),
      numeric: true,
      cell: metric((x) => numText(x.avgChars, 0)),
    },
    {
      id: 'linkRate',
      header: t('posts.linkRate'),
      numeric: true,
      cell: metric((x) => pctText(x.linkRate)),
    },
    {
      id: 'mediaRate',
      header: t('posts.mediaRate'),
      numeric: true,
      cell: metric((x) => pctText(x.mediaRate)),
    },
  ];
  return (
    // Seven columns scroll sideways inside the table: the keyboard can reach and scroll it.
    <DataTable
      data-testid="posts-comparison"
      tabIndex={0}
      role="region"
      aria-label={caption}
      caption={caption}
      columns={columns}
      rows={rows}
      getRowKey={(r, i) => `${r.name}-${i}`}
      isHighlighted={(r) => r.isTarget}
    />
  );
}
