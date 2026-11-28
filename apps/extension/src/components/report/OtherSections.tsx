import type { PlaceDetails, PlaceSource } from '@gbp/shared';
import { buildAuditFields, buildAuditLinks, buildChecklist, type CheckStatus } from '@/lib/audit';
import { formatUsd } from '@/lib/history/metrics';
import { hasMessage, t } from '@/lib/i18n';
import { buildLocalScan, formatDistance } from '@/lib/local-scan/scan';
import type { AuditJob } from '@/lib/messaging/audit-messages';
import type { ReportTeleport } from '@/lib/messaging/report-messages';
import type { VisibilityCheck, VisibilityStats } from '@/lib/messaging/visibility-messages';
import {
  CHECK_GROUPS,
  type WebsiteAudit,
  type WebsiteCheck,
  type WebsiteCheckStatus,
} from '@/lib/messaging/website-messages';
import { DataTable, KeyValues, Note, PrintLink, Section, StatGrid, dash } from './blocks';
import { formatDateTime, maybeDecimal } from '@/lib/i18n/format';

const yesNo = (v: boolean | undefined) =>
  v === undefined ? dash : v ? t('common.yes') : t('common.no');

// ---------- Basic Audit ----------

const CHECK_ICON: Record<CheckStatus, string> = { pass: '✓', fail: '✗', unknown: '?' };

/** Every field of the profile, its links and the completeness checklist. */
export function BasicAuditReport({ place, source }: { place: PlaceDetails; source?: PlaceSource }) {
  const fields = buildAuditFields(place);
  const links = buildAuditLinks(place);
  const checklist = buildChecklist(place);
  const passed = checklist.filter((c) => c.status === 'pass').length;
  return (
    <>
      <Section title={t('report.audit.fields')} testId="report-audit-fields">
        <table className="report-table">
          <tbody>
            {fields.map((f) => (
              <tr key={f.id} data-field={f.id}>
                <th scope="row" className="w-[32%]">
                  {f.label}
                </th>
                <td className="break-words">
                  {f.value === undefined ? (
                    <span className="ui-report__missing">
                      {f.missingLabel ?? t('common.notFound')}
                    </span>
                  ) : f.href ? (
                    <a href={f.href}>{f.value}</a>
                  ) : (
                    f.value
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {source ? <p className="ui-report__small">{t('audit.source', { source })}</p> : null}
      </Section>

      <Section title={t('audit.links')} testId="report-audit-links">
        <table className="report-table">
          <tbody>
            {links.map((l) => (
              <tr key={l.id} data-link={l.id}>
                <th scope="row" className="w-[32%]">
                  {l.label}
                </th>
                <td>
                  {l.href ? (
                    <PrintLink href={l.href}>{t('report.audit.open')}</PrintLink>
                  ) : (
                    <span className="ui-report__missing">{l.missing}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title={t('audit.checklist')} testId="report-audit-checklist">
        <p className="font-semibold" data-testid="report-audit-score">
          {t('audit.score', { done: passed, total: checklist.length })}
        </p>
        <ul>
          {checklist.map((c) => (
            <li key={c.id} className="flex gap-2" data-check={c.id} data-status={c.status}>
              <span className="w-5 font-bold" aria-hidden="true">
                {CHECK_ICON[c.status]}
              </span>
              <span>
                {c.label} — {t(`report.audit.status.${c.status}`)}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

// ---------- Rank check (Teleport) ----------

function positionText(result: { rank: number | null; loaded: number }): string {
  return result.rank !== null
    ? t('teleport.result', { rank: result.rank, loaded: result.loaded })
    : t('teleport.absent', { loaded: result.loaded });
}

/** The position read at the point of a rank check. */
export function TeleportReport({ teleport }: { teleport: ReportTeleport }) {
  const { single } = teleport;
  return (
    <>
      <Note>{t('report.teleport.help')}</Note>
      {single ? (
        <Section title={t('report.teleport.single')} testId="report-teleport-single">
          <KeyValues
            rows={[
              { id: 'keyword', label: t('teleport.keyword'), value: single.keyword },
              {
                id: 'point',
                label: t('report.teleport.point'),
                value: `${single.lat.toFixed(5)}, ${single.lng.toFixed(5)}`,
              },
              {
                id: 'time',
                label: t('report.geogrid.date'),
                value: formatDateTime(single.startedAt),
              },
              {
                id: 'result',
                label: t('report.teleport.position'),
                value: (
                  <span className="font-semibold">
                    {single.result ? positionText(single.result) : t('teleport.waiting')}
                  </span>
                ),
              },
            ]}
          />
        </Section>
      ) : null}
    </>
  );
}

// ---------- Local Scan ----------

function EnrichedTable({ job }: { job: AuditJob }) {
  return (
    <>
      <DataTable
        testId="report-enriched"
        head={[
          '#',
          t('localScan.name'),
          t('localScan.categories'),
          t('localScan.rating'),
          t('localScan.reviews'),
          t('localScan.website'),
          t('localScan.claimed'),
        ]}
      >
        {job.params.targets.map((target, i) => {
          const info = job.tasks.find((x) => x.index === i)?.info ?? null;
          return (
            <tr key={`${target.name}-${i}`}>
              <td>{i + 1}</td>
              <td>{info?.title ?? target.name}</td>
              <td>
                {info
                  ? [info.category, ...info.additionalCategories].filter(Boolean).join(', ') || dash
                  : dash}
              </td>
              <td>{maybeDecimal(info?.rating, 1) ?? dash}</td>
              <td>{info?.reviewsCount ?? dash}</td>
              <td>{info ? yesNo(Boolean(info.website)) : dash}</td>
              <td>{yesNo(info?.isClaimed)}</td>
            </tr>
          );
        })}
      </DataTable>
      <p className="ui-report__small">
        {t('report.origin.dataforseoShort', {
          estimated: formatUsd(job.estimatedCost),
          actual: formatUsd(job.actualCost),
        })}
      </p>
    </>
  );
}

/** The DataForSEO business details of a list of results (Local Scan enrichment). */
export function BusinessInfoReport({ job }: { job: AuditJob }) {
  return (
    <Section title={t('report.localScan.enriched')} flow>
      <EnrichedTable job={job} />
    </Section>
  );
}

/** The competitors of the loaded search: the table of the tab, the category gaps, the enrichment. */
export function LocalScanReport({
  places,
  url,
  target,
  unit,
  enrichment,
}: {
  places: readonly PlaceDetails[];
  url?: string;
  target: PlaceDetails | null;
  unit: 'km' | 'mi';
  enrichment?: AuditJob;
}) {
  const scan = buildLocalScan({ places, ...(url ? { url } : {}), ...(target ? { target } : {}) });
  return (
    <>
      <Section testId="report-local-summary">
        <p>
          {t('report.localScan.count', { count: places.length })}
          {target
            ? ` · ${
                scan.targetPosition !== null
                  ? t('localScan.targetAt', { name: target.name, position: scan.targetPosition })
                  : t('localScan.targetAbsent', { name: target.name })
              }`
            : ''}
        </p>
        <p className="ui-report__small">
          {scan.centerSource === 'url'
            ? t('localScan.centerUrl')
            : scan.centerSource === 'results'
              ? t('localScan.centerMean')
              : t('localScan.noCenter')}
        </p>
        <Note>{t('report.localScan.help')}</Note>
      </Section>

      <Section title={t('report.localScan.results')} testId="report-local-table" flow>
        <DataTable
          head={[
            '#',
            t('localScan.name'),
            t('localScan.primary'),
            t('localScan.secondary'),
            t('localScan.rating'),
            t('localScan.reviews'),
            t('localScan.distance'),
            t('localScan.website'),
          ]}
        >
          {scan.rows.map((r) => (
            <tr
              key={`${r.key}-${r.position}`}
              className={r.isTarget ? 'font-semibold' : ''}
              data-target={r.isTarget ? 'true' : undefined}
            >
              <td>{r.position}</td>
              <td>
                {r.isTarget ? '★ ' : ''}
                {r.place.name}
              </td>
              <td>{r.place.primaryCategory}</td>
              <td>{r.secondary.join(', ') || dash}</td>
              <td>{maybeDecimal(r.place.rating, 1) ?? dash}</td>
              <td>{r.place.reviewCount ?? dash}</td>
              <td className="whitespace-nowrap">{formatDistance(r.distanceMeters, unit)}</td>
              <td>{yesNo(r.hasWebsite)}</td>
            </tr>
          ))}
        </DataTable>
        {target ? <p className="ui-report__small">{t('report.localScan.targetMark')}</p> : null}
      </Section>

      <Section title={t('localScan.gaps')} testId="report-local-gaps">
        {scan.gaps.length === 0 ? (
          <p>{target ? t('localScan.noGaps') : t('localScan.gapsNeedTarget')}</p>
        ) : (
          <ul className="list-disc pl-5">
            {scan.gaps.map((g) => (
              <li key={g.category}>
                <span className="font-medium">{g.category}</span>:{' '}
                {t('localScan.gapShare', {
                  count: g.count,
                  total: scan.competitors,
                  pct: Math.round(g.share * 100),
                })}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {enrichment ? <BusinessInfoReport job={enrichment} /> : null}
    </>
  );
}

// ---------- Website Audit ----------

const SITE_ICON: Record<WebsiteCheckStatus, string> = { pass: '✓', warn: '!', fail: '✗', na: '–' };

function checkStatusText(check: WebsiteCheck): string {
  return t(`website.status.${check.group === 'nap' ? 'nap.' : ''}${check.status}`);
}

/** Score, "Fix first" and every check by group, with what the site and the profile say. */
export function WebsiteReport({ audit }: { audit: WebsiteAudit }) {
  const skipped = audit.pages.filter((p) => p.status === 'skipped');
  return (
    <>
      <Section testId="report-website-score">
        <StatGrid
          columns={3}
          stats={[
            {
              id: 'score',
              label: t('report.website.score'),
              value: (
                <span data-testid="report-score">
                  {audit.score}
                  <span className="text-[10pt] font-normal"> / 100</span>
                </span>
              ),
            },
            {
              id: 'pages',
              label: t('report.website.pages'),
              value: audit.pages.length - skipped.length,
            },
            {
              id: 'fixes',
              label: t('report.website.toFix'),
              value: audit.fixes.length,
            },
          ]}
        />
        <p className="break-all">{audit.finalUrl}</p>
        <ul className="ui-report__small">
          {audit.pages.map((p) => (
            <li key={p.url} className="break-all">
              {p.status === 'ok' ? '✓' : '–'} {p.url}
              {p.status === 'skipped' ? ` (${t('report.website.skipped')})` : ''}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('website.fixFirst')} testId="report-website-fixes">
        {audit.fixes.length === 0 ? (
          <p>{t('website.nothingToFix')}</p>
        ) : (
          <ol className="list-decimal space-y-0.5 pl-5">
            {audit.fixes.map((id) => (
              <li key={id} data-fix={id}>
                {t(`website.fix.${id}`)}
              </li>
            ))}
          </ol>
        )}
      </Section>

      {CHECK_GROUPS.map((group) => {
        const checks = audit.checks.filter((c) => c.group === group);
        if (checks.length === 0) return null;
        return (
          <Section key={group} title={t(`website.group.${group}`)} flow>
            <table className="report-table" data-group={group}>
              <thead>
                <tr>
                  <th scope="col" className="w-6" />
                  <th scope="col">{t('report.website.check')}</th>
                  <th scope="col">{t('report.website.result')}</th>
                  <th scope="col">{t('report.website.details')}</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((c) => {
                  const note = c.note ? `website.note.${c.note}` : '';
                  return (
                    <tr key={c.id} data-check={c.id} data-status={c.status}>
                      <td className="font-bold" aria-hidden="true">
                        {SITE_ICON[c.status]}
                      </td>
                      <td>{t(`website.check.${c.id}`)}</td>
                      <td className="whitespace-nowrap font-medium">{checkStatusText(c)}</td>
                      <td className="break-words">
                        {c.expected ? (
                          <span className="block">
                            {t('website.expected', { value: c.expected })}
                          </span>
                        ) : null}
                        {c.found ? (
                          <span className="block">{t('website.found', { value: c.found })}</span>
                        ) : null}
                        {note && hasMessage(note) ? <span className="block">{t(note)}</span> : null}
                        {!c.expected && !c.found && !(note && hasMessage(note)) ? dash : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Section>
        );
      })}

      <Section title={t('report.website.site')} testId="report-website-site">
        <KeyValues
          rows={[
            {
              id: 'title',
              label: t('website.currentTitle'),
              value: audit.site.title ?? t('website.none'),
            },
            {
              id: 'description',
              label: t('website.currentDescription'),
              value: audit.site.metaDescription ?? t('website.none'),
            },
            { id: 'h1', label: 'H1', value: audit.site.h1.join(' · ') || t('website.none') },
            {
              id: 'phones',
              label: t('report.website.phones'),
              value: audit.site.phones.join(', ') || t('website.none'),
            },
            {
              id: 'schema',
              label: t('report.website.schema'),
              value: audit.site.schemaTypes.join(', ') || t('website.none'),
            },
            {
              id: 'hours',
              label: t('website.group.hours'),
              value: audit.site.hours.join(', ') || t('website.none'),
            },
            {
              id: 'social',
              label: t('report.website.social'),
              value: audit.site.social.join(', ') || t('website.none'),
            },
          ]}
        />
      </Section>

      <Section title={t('website.profile')} testId="report-website-profile">
        <KeyValues
          rows={[
            { id: 'name', label: t('ai.name'), value: audit.profile.name },
            {
              id: 'address',
              label: t('audit.field.address'),
              value: audit.profile.address ?? dash,
            },
            { id: 'phone', label: t('audit.field.phone'), value: audit.profile.phone ?? dash },
            {
              id: 'category',
              label: t('audit.field.primaryCategory'),
              value: audit.profile.primaryCategory ?? dash,
            },
            { id: 'city', label: t('ai.city'), value: audit.profile.city ?? dash },
            {
              id: 'neighborhood',
              label: t('report.website.neighborhood'),
              value: audit.profile.neighborhood ?? dash,
            },
          ]}
        />
      </Section>
    </>
  );
}

// ---------- AI visibility ----------

function statsText(stats: VisibilityStats): string {
  if (stats.completed === 0) return t('aiVisibility.noAnswers');
  const base = t('aiVisibility.mentions', { mentions: stats.mentions, total: stats.completed });
  return stats.avgPosition === null
    ? base
    : `${base} · ${t('aiVisibility.avgPosition', { position: stats.avgPosition })}`;
}

/** How often each model named the business, the answers one by one and who else was named. */
export function VisibilityReport({ check }: { check: VisibilityCheck }) {
  return (
    <>
      <Note testId="report-visibility-disclaimer">{t('aiVisibility.disclaimer')}</Note>
      <Section testId="report-visibility-summary">
        <KeyValues
          rows={[
            { id: 'keyword', label: t('aiVisibility.keyword'), value: check.keyword },
            { id: 'city', label: t('ai.city'), value: check.city },
            {
              id: 'runs',
              label: t('report.visibility.runs'),
              value: check.runsPerProvider,
            },
            {
              id: 'overall',
              label: t('report.visibility.overall'),
              value: <span className="font-semibold">{statsText(check.overall)}</span>,
            },
          ]}
        />
      </Section>

      <Section title={t('report.visibility.providers')} testId="report-visibility-providers">
        <DataTable
          head={[
            t('report.visibility.provider'),
            t('report.visibility.model'),
            t('report.visibility.result'),
            t('report.visibility.positions'),
          ]}
        >
          {check.providers.map((p) => (
            <tr key={p.provider} data-provider={p.provider}>
              <td>{t(`ai.provider.${p.provider}`)}</td>
              <td>{p.model || dash}</td>
              <td>
                {statsText(p.stats)}
                {p.stats.completed < p.stats.runs
                  ? ` · ${t('aiVisibility.failed', { count: p.stats.runs - p.stats.completed })}`
                  : ''}
              </td>
              <td>
                {p.runs
                  .map((run) =>
                    run.error ? '×' : run.position === null ? '–' : `#${run.position}`,
                  )
                  .join('  ') || dash}
              </td>
            </tr>
          ))}
        </DataTable>
        <p className="ui-report__small">{t('report.visibility.positionsHelp')}</p>
      </Section>

      <Section title={t('aiVisibility.competitors')} testId="report-visibility-competitors" flow>
        {check.competitors.length === 0 ? (
          <p>{t('report.visibility.noCompetitors')}</p>
        ) : (
          <DataTable
            head={[
              '#',
              t('report.geogrid.business'),
              t('report.visibility.answers'),
              t('report.geogrid.avgPosition'),
            ]}
          >
            {check.competitors.map((c, i) => (
              <tr key={c.name}>
                <td>{i + 1}</td>
                <td>{c.name}</td>
                <td>
                  {c.count}/{check.overall.completed}
                </td>
                <td>{c.avgPosition}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Section>

      <Section title={t('report.visibility.answersTitle')} flow>
        <DataTable
          head={[
            t('report.visibility.provider'),
            t('report.visibility.answer'),
            t('report.visibility.named'),
          ]}
        >
          {check.providers.flatMap((p) =>
            p.runs.map((run, i) => (
              <tr key={`${p.provider}-${i}`}>
                <td className="whitespace-nowrap">{t(`ai.provider.${p.provider}`)}</td>
                <td>{i + 1}</td>
                <td>
                  {run.error
                    ? t('report.visibility.runFailed')
                    : run.names.map((name, j) => `${j + 1}. ${name}`).join(' · ') || dash}
                </td>
              </tr>
            )),
          )}
        </DataTable>
      </Section>
    </>
  );
}
