import type { PostCta, PostItem } from '@gbp/shared';
import { dayMs, monthlySeries, perMonth, type MonthBucket } from '../reviews/metrics';

/** Post Audit metrics (pure), for posts loaded in the browser or fetched from DataForSEO. */

const DAY_MS = 86_400_000;

export interface PostMetrics {
  count: number;
  dated: number;
  approximateDates: number;
  /** Newest first; posts without a date at the end. */
  timeline: PostItem[];
  monthly: MonthBucket[];
  /** Posts per month over the last 3, 6 and 12 months. */
  perMonth: { m3: number; m6: number; m12: number };
  /** Mean characters of posts with text, null when none has text. */
  avgChars: number | null;
  /** % of posts with a link / with media, null without posts. */
  linkRate: number | null;
  mediaRate: number | null;
  /** CTA type → count, most used first. */
  ctas: Array<{ cta: PostCta; count: number }>;
  /** Whole days since the newest dated post, null without dates. */
  daysSinceLast: number | null;
}

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : null);

function chars(text: string): number {
  return Array.from(text).length;
}

export function computePostMetrics(posts: readonly PostItem[], now: number): PostMetrics {
  const timeline = [...posts].sort((a, b) => {
    if (a.date && b.date) return b.date.localeCompare(a.date);
    if (a.date) return -1;
    if (b.date) return 1;
    return 0;
  });
  const withText = posts.filter((p) => p.text);
  const ctaCounts = new Map<PostCta, number>();
  for (const p of posts)
    if (p.ctaType) ctaCounts.set(p.ctaType, (ctaCounts.get(p.ctaType) ?? 0) + 1);
  const newest = timeline.find((p) => p.date)?.date;
  return {
    count: posts.length,
    dated: posts.filter((p) => p.date).length,
    approximateDates: posts.filter((p) => p.date && p.dateApproximate).length,
    timeline,
    monthly: monthlySeries(posts),
    perMonth: {
      m3: perMonth(posts, now, 3),
      m6: perMonth(posts, now, 6),
      m12: perMonth(posts, now, 12),
    },
    avgChars:
      withText.length > 0
        ? Math.round(withText.reduce((s, p) => s + chars(p.text ?? ''), 0) / withText.length)
        : null,
    linkRate: pct(posts.filter((p) => p.hasLink).length, posts.length),
    mediaRate: pct(posts.filter((p) => p.hasMedia).length, posts.length),
    ctas: [...ctaCounts.entries()]
      .map(([cta, count]) => ({ cta, count }))
      .sort((a, b) => b.count - a.count || a.cta.localeCompare(b.cta)),
    daysSinceLast:
      newest !== undefined ? Math.max(0, Math.floor((now - dayMs(newest)) / DAY_MS)) : null,
  };
}
