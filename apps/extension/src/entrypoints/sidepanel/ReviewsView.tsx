import type { PlaceDetails, ReviewItem } from '@gbp/shared';
import { useMemo, useRef, useState } from 'react';
import { DataForSeoAudit } from '@/components/audits/DataForSeoAudit';
import { LoadAll, useLoaded } from '@/components/browser-data/LoadAll';
import {
  LANGUAGE_RE,
  NumberField,
  SourceToggle,
  TextField,
  coordinateOf,
  targetOf,
  type DataSource,
} from '@/components/audits/shared';
import { Notice } from '@/components/geogrid/common';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import { ReviewsReport } from '@/components/reviews/ReviewsReport';
import { Checkbox, GlassCard } from '@/components/ui';
import { buildReviewsData, businessOf } from '@/lib/report/model';
import { defaultSearchLanguage, t } from '@/lib/i18n';
import {
  DEFAULT_REVIEWS_DEPTH,
  MAX_REVIEWS_DEPTH,
  type AuditParams,
} from '@/lib/messaging/audit-messages';
import type { Snapshot } from '@/lib/messaging/browser-data-messages';
import type { ModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';

export interface ReviewsViewProps {
  tabId: number;
  place: PlaceDetails | null;
  client: ModuleClient;
  vault: VaultStatus | null;
  openOptions: () => void;
  download: (fileName: string, text: string, type?: string) => void;
  /** Called back when the tab reports new reviews; returns an unsubscribe. */
  subscribeLoaded: (tabId: number, onChange: () => void) => () => void;
  onReply: (review: ReviewItem) => void;
  now?: () => number;
  pollMs?: number;
}

const NO_REVIEWS: readonly ReviewItem[] = [];

/**
 * The report of one set of reviews. "Now" is read once per set, not on every render: a
 * new number each time would have the filters and the metrics (up to thousands of
 * reviews) computed again whenever the parent renders.
 */
function DatedReviewsReport({
  reviews,
  now,
  onReply,
}: {
  reviews: readonly ReviewItem[];
  now: () => number;
  onReply: (review: ReviewItem) => void;
}) {
  const clock = useRef(now);
  clock.current = now;
  const at = useMemo(() => clock.current(), [reviews]);
  return <ReviewsReport reviews={reviews} now={at} onReply={onReply} />;
}

/**
 * Review Audit. "Loaded in your browser" shows the reviews the Maps tab
 * loaded: the ones the user scrolled to, or all of them after "Load all".
 * They stay on the device; the user may save a set to the local history and
 * export it (no author names or photos). "DataForSEO" fetches reviews with
 * the user's key instead.
 */
export function ReviewsView({
  tabId,
  place,
  client,
  vault,
  openOptions,
  download,
  subscribeLoaded,
  onReply,
  now = Date.now,
  pollMs,
}: ReviewsViewProps) {
  const [source, setSource] = useState<DataSource>('browser');
  const [depth, setDepth] = useState(DEFAULT_REVIEWS_DEPTH);
  const [language, setLanguage] = useState<string>(defaultSearchLanguage);
  const [viewing, setViewing] = useState<Snapshot | null>(null);
  const [withList, setWithList] = useState(true);
  const {
    status,
    items: loaded,
    refresh,
  } = useLoaded<ReviewItem>(
    tabId,
    'reviews',
    client,
    subscribeLoaded,
    async () => (await client.browserData.reviews(tabId)).reviews,
  );
  const shown = viewing?.reviews ?? loaded;
  // While "Load all" runs only the count is read; the list follows when it stops.
  const count = status?.count ?? loaded.length;

  const location = coordinateOf(place);
  const params = useMemo<AuditParams | null>(() => {
    if (!place || !location || !LANGUAGE_RE.test(language)) return null;
    if (!Number.isInteger(depth) || depth < 10 || depth > MAX_REVIEWS_DEPTH) return null;
    return {
      kind: 'reviews',
      targets: [targetOf(place)],
      locationCoordinate: location,
      languageCode: language.toLowerCase(),
      depth,
    };
  }, [place, location, language, depth]);

  return (
    <section className="grid gap-3" aria-labelledby="reviews-title">
      <h2 id="reviews-title" className="px-1 text-title font-semibold tracking-tight text-ink">
        {t('reviews.title')}
      </h2>
      <SourceToggle value={source} onChange={setSource} />

      {source === 'browser' ? (
        <div className="grid gap-3" data-testid="reviews-browser">
          <Notice>
            <p data-testid="reviews-loaded-count">{t('reviews.loaded', { count })}</p>
            <p className="text-ink-3">{t('reviews.browserOnly')}</p>
          </Notice>
          <LoadAll
            kind="reviews"
            tabId={tabId}
            client={client}
            status={status}
            refresh={refresh}
            download={download}
            viewing={viewing}
            onView={setViewing}
          />
          {shown.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
              {/* A saved set is read by its id; what the tab loaded is handed over as it is now. */}
              <PdfReportButton
                target={() =>
                  viewing
                    ? { ref: { kind: 'snapshot', id: viewing.id }, options: { list: withList } }
                    : {
                        payload: {
                          type: 'reviews',
                          business: place
                            ? businessOf(place)
                            : { name: t('report.unknownBusiness') },
                          data: buildReviewsData(loaded, now()),
                        },
                        options: { list: withList },
                      }
                }
              />
              <Checkbox
                name="pdf-list"
                label={t('report.includeListShort')}
                checked={withList}
                onChange={(e) => setWithList(e.target.checked)}
              />
            </div>
          ) : null}
          {shown.length > 0 ? (
            <DatedReviewsReport reviews={shown} now={now} onReply={onReply} />
          ) : null}
        </div>
      ) : !place ? (
        <Notice>{t('reviews.noPlace')}</Notice>
      ) : (
        <div className="grid gap-3">
          <GlassCard className="grid gap-3">
            <p className="text-label break-words text-ink-2">
              {t('audits.target')}: <span className="font-semibold text-ink">{place.name}</span>
            </p>
            {!location ? <Notice tone="warn">{t('audits.noCoordinates')}</Notice> : null}
            {/* A label may wrap in half a panel: the two controls stay on one line. */}
            <div className="grid grid-cols-2 items-end gap-2">
              <NumberField
                name="depth"
                label={t('reviews.depth', { max: MAX_REVIEWS_DEPTH })}
                value={depth}
                min={10}
                max={MAX_REVIEWS_DEPTH}
                onChange={setDepth}
              />
              <TextField
                name="language"
                label={t('audits.language')}
                value={language}
                maxLength={8}
                onChange={setLanguage}
              />
            </div>
          </GlassCard>
          <DataForSeoAudit
            kind="reviews"
            client={client}
            params={params}
            vault={vault}
            openOptions={openOptions}
            download={download}
            now={now}
            {...(pollMs ? { pollMs } : {})}
          >
            {(job) => (
              <DatedReviewsReport
                reviews={job.tasks[0]?.reviews ?? NO_REVIEWS}
                now={now}
                onReply={onReply}
              />
            )}
          </DataForSeoAudit>
        </div>
      )}
    </section>
  );
}
