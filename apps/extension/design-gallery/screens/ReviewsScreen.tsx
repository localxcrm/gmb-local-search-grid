import {
  Badge,
  Button,
  GlassCard,
  Icon,
  List,
  ListItem,
  Notice,
  Progress,
  Rating,
  Section,
  Stat,
  StatGrid,
} from '@/components/ui';
import { business, ratingBreakdown, reviews } from '../data';

export function ReviewsToolbar() {
  return (
    <>
      <Button size="sm" variant="ghost" iconStart={<Icon name="printer" size={14} />}>
        Report (PDF)
      </Button>
      <Button size="sm" iconStart={<Icon name="download" size={14} />}>
        Export JSON
      </Button>
    </>
  );
}

/** The Reviews tab while "Load all" is running. */
export function ReviewsScreen() {
  const total = ratingBreakdown.reduce((sum, row) => sum + row.count, 0);
  return (
    <>
      <GlassCard className="grid gap-3" aria-busy="true">
        <Progress
          label="Loading reviews from the page"
          value={320}
          max={business.reviewCount}
          count
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-caption text-ink-3">Nothing leaves this device.</p>
          <Button size="sm" iconStart={<Icon name="stop" size={14} />}>
            Stop
          </Button>
        </div>
      </GlassCard>

      <StatGrid columns={2}>
        <Stat label="Avg. rating" value={business.rating.toFixed(1)} tone="ok" />
        <Stat label="Reviews" value={business.reviewCount} hint="320 loaded" />
        <Stat label="Reply rate" value="72" unit="%" />
        <Stat
          label="Last 30 days"
          value="14"
          delta={{ value: '3', trend: 'down', label: 'Down by' }}
          hint="vs. previous"
        />
      </StatGrid>

      <Section title="Rating breakdown" card>
        <div className="grid gap-2">
          {ratingBreakdown.map((row) => (
            <Progress
              key={row.stars}
              size="sm"
              tone={row.stars <= 2 ? 'error' : row.stars === 3 ? 'warn' : 'action'}
              label={`${row.stars} ${row.stars === 1 ? 'star' : 'stars'}`}
              value={row.count}
              max={total}
              count={String(row.count)}
            />
          ))}
        </div>
      </Section>

      <Notice
        tone="warn"
        title="2 recent reviews have no reply"
        actions={
          <Button size="sm" iconStart={<Icon name="ai" size={14} />}>
            Draft replies
          </Button>
        }
      >
        Replies to low ratings in the first week are the ones people read.
      </Notice>

      <Section
        title="Latest reviews"
        description="Author names are never stored."
        card={{ padding: 'none' }}
      >
        <List>
          {reviews.map((review) => (
            <ListItem key={review.id}>
              <span className="flex flex-wrap items-center justify-between gap-2">
                <Rating value={review.rating} showValue={false} />
                <span className="flex items-center gap-2">
                  <span className="text-caption text-ink-3">{review.when}</span>
                  <Badge tone={review.replied ? 'ok' : 'warn'}>
                    {review.replied ? 'Replied' : 'No reply'}
                  </Badge>
                </span>
              </span>
              <span className="text-label text-ink-2">{review.text}</span>
              {review.replied ? null : (
                <span>
                  <Button size="sm" variant="ghost" iconStart={<Icon name="reply" size={14} />}>
                    Reply with AI
                  </Button>
                </span>
              )}
            </ListItem>
          ))}
        </List>
      </Section>
    </>
  );
}
