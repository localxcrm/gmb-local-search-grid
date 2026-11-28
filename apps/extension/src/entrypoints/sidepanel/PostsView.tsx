import type { PlaceDetails, PostItem } from '@gbp/shared';
import { useMemo, useState } from 'react';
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
import { PostsComparison, PostsReport } from '@/components/posts/PostsReport';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import { Field, GlassCard, Textarea } from '@/components/ui';
import { buildPostsData, businessOf } from '@/lib/report/model';
import { defaultSearchLanguage, t } from '@/lib/i18n';
import {
  DEFAULT_UPDATES_DEPTH,
  MAX_UPDATE_TARGETS,
  MAX_UPDATES_DEPTH,
  type AuditParams,
  type AuditTarget,
} from '@/lib/messaging/audit-messages';
import type { Snapshot } from '@/lib/messaging/browser-data-messages';
import type { ModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { computePostMetrics } from '@/lib/posts/metrics';

export const MAX_COMPETITORS = MAX_UPDATE_TARGETS - 1;

/** One competitor per line: a CID (digits only) or a business name. */
export function parseCompetitors(text: string): AuditTarget[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_COMPETITORS)
    .map((line) => {
      const cid = /^(?:cid:)?(\d{1,30})$/i.exec(line)?.[1];
      return cid ? { name: `CID ${cid}`, cid } : { name: line.slice(0, 300) };
    });
}

export interface PostsViewProps {
  tabId: number;
  place: PlaceDetails | null;
  client: ModuleClient;
  vault: VaultStatus | null;
  openOptions: () => void;
  download: (fileName: string, text: string, type?: string) => void;
  subscribeLoaded: (tabId: number, onChange: () => void) => () => void;
  now?: () => number;
  pollMs?: number;
}

/**
 * Post Audit. Updates the Maps tab loaded (the first ones, or all after
 * "Load all"; they stay on the device and may be saved and exported), or
 * fetched from DataForSEO for the business and up to 3 competitors.
 */
export function PostsView({
  tabId,
  place,
  client,
  vault,
  openOptions,
  download,
  subscribeLoaded,
  now = Date.now,
  pollMs,
}: PostsViewProps) {
  const [source, setSource] = useState<DataSource>('browser');
  const [depth, setDepth] = useState(DEFAULT_UPDATES_DEPTH);
  const [language, setLanguage] = useState<string>(defaultSearchLanguage);
  const [competitors, setCompetitors] = useState('');

  const [viewing, setViewing] = useState<Snapshot | null>(null);
  const {
    status,
    items: loaded,
    refresh,
  } = useLoaded<PostItem>(
    tabId,
    'posts',
    client,
    subscribeLoaded,
    async () => (await client.browserData.posts(tabId)).posts,
  );
  const shown = viewing?.posts ?? loaded;
  const count = status?.count ?? loaded.length;

  const location = coordinateOf(place);
  const rivals = useMemo(() => parseCompetitors(competitors), [competitors]);
  const params = useMemo<AuditParams | null>(() => {
    if (!place || !location || !LANGUAGE_RE.test(language)) return null;
    if (!Number.isInteger(depth) || depth < 10 || depth > MAX_UPDATES_DEPTH) return null;
    return {
      kind: 'updates',
      targets: [targetOf(place), ...rivals],
      locationCoordinate: location,
      languageCode: language.toLowerCase(),
      depth,
    };
  }, [place, location, language, depth, rivals]);

  return (
    <section className="grid gap-3" aria-labelledby="posts-title">
      <h2 id="posts-title" className="px-1 text-title font-semibold tracking-tight text-ink">
        {t('posts.title')}
      </h2>
      <SourceToggle value={source} onChange={setSource} />

      {source === 'browser' ? (
        <div className="grid gap-3" data-testid="posts-browser">
          <Notice>
            <p data-testid="posts-loaded-count">{t('posts.loaded', { count })}</p>
            <p className="text-ink-3">{t('reviews.browserOnly')}</p>
          </Notice>
          <LoadAll
            kind="posts"
            tabId={tabId}
            client={client}
            status={status}
            refresh={refresh}
            download={download}
            viewing={viewing}
            onView={setViewing}
          />
          {shown.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 px-1">
              {/* A saved set is read by its id; what the tab loaded is handed over as it is now. */}
              <PdfReportButton
                target={() =>
                  viewing
                    ? { ref: { kind: 'snapshot', id: viewing.id } }
                    : {
                        payload: {
                          type: 'posts',
                          business: place
                            ? businessOf(place)
                            : { name: t('report.unknownBusiness') },
                          data: buildPostsData(loaded, now()),
                        },
                      }
                }
              />
            </div>
          ) : null}
          {shown.length > 0 ? <PostsReport posts={shown} now={now()} /> : null}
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
            <Field label={t('posts.competitors', { max: MAX_COMPETITORS })}>
              <Textarea
                name="competitors"
                rows={3}
                value={competitors}
                maxLength={1000}
                onChange={(e) => setCompetitors(e.target.value)}
              />
            </Field>
            {/* A label may wrap in half a panel: the two controls stay on one line. */}
            <div className="grid grid-cols-2 items-end gap-2">
              <NumberField
                name="depth"
                label={t('posts.depth', { max: MAX_UPDATES_DEPTH })}
                value={depth}
                min={10}
                max={MAX_UPDATES_DEPTH}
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
            kind="updates"
            client={client}
            params={params}
            vault={vault}
            openOptions={openOptions}
            download={download}
            now={now}
            {...(pollMs ? { pollMs } : {})}
          >
            {(job) => {
              const at = now();
              const rows = job.params.targets.map((target, i) => {
                const task = job.tasks.find((x) => x.index === i);
                return {
                  name: task?.profile?.title ?? target.name,
                  metrics:
                    task?.status === 'done' ? computePostMetrics(task.posts ?? [], at) : null,
                  isTarget: i === 0,
                };
              });
              const own = job.tasks.find((x) => x.index === 0);
              return (
                <div className="grid gap-3">
                  {rows.length > 1 ? <PostsComparison rows={rows} /> : null}
                  {own?.status === 'done' ? <PostsReport posts={own.posts ?? []} now={at} /> : null}
                </div>
              );
            }}
          </DataForSeoAudit>
        </div>
      )}
    </section>
  );
}
