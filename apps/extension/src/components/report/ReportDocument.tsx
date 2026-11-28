import { EXTENSION_NAME } from '@/lib/constants';
import { t } from '@/lib/i18n';
import type { ReportHeader } from '@/lib/report/header';
import { reportTypeLabel, type ReportDoc } from '@/lib/report/model';
import type { MapSnapshot } from './GeogridFigure';
import { GeogridCompareReport, GeogridReport } from './GeogridSections';
import {
  BasicAuditReport,
  BusinessInfoReport,
  LocalScanReport,
  TeleportReport,
  VisibilityReport,
  WebsiteReport,
} from './OtherSections';
import { PostsPrintReport, ReviewsPrintReport } from './ReviewSections';
import { formatDate } from '@/lib/i18n/format';

export const PAPER_SIZES = ['letter', 'a4'] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

/** Letter where it is the standard paper (US, Canada, Mexico and a few more), A4 elsewhere. */
export function defaultPaper(language: string | undefined): PaperSize {
  const region = /[-_]([A-Za-z]{2})\b/.exec(language ?? '')?.[1]?.toUpperCase();
  return region && ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE'].includes(region) ? 'letter' : 'a4';
}

const cssString = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ')}"`;

/**
 * The `@page` rule: paper size, 12 mm margins and, where the browser supports
 * page-margin boxes (Chrome 131+), the page number and a short non-affiliation
 * line at the foot of every page. Older browsers ignore the boxes; the full
 * notice is also printed at the end of the document.
 */
export function pageCss(paper: PaperSize): string {
  const size = paper === 'letter' ? 'letter' : 'A4';
  const foot = 'font: 7.5pt system-ui, sans-serif; color: #374151;';
  return [
    `@page { size: ${size}; margin: 12mm 12mm 15mm;`,
    `  @bottom-left { content: ${cssString(t('report.footShort'))}; ${foot} }`,
    `  @bottom-right { content: ${cssString(`${t('report.page')} `)} counter(page) ${cssString(
      ` ${t('report.pageOf')} `,
    )} counter(pages); ${foot} }`,
    '}',
  ].join('\n');
}

const longDate = (ms: number) => formatDate(ms, { year: 'numeric', month: 'long', day: 'numeric' });

function Body({
  doc,
  snapshot,
  includeList,
}: {
  doc: ReportDoc;
  snapshot: MapSnapshot | null;
  includeList: boolean;
}) {
  switch (doc.kind) {
    case 'basic_audit':
      return <BasicAuditReport place={doc.place} {...(doc.source ? { source: doc.source } : {})} />;
    case 'geogrid':
      return <GeogridReport scan={doc.scan} snapshot={snapshot} />;
    case 'geogrid_compare':
      return <GeogridCompareReport comparison={doc.comparison} snapshot={snapshot} />;
    case 'teleport':
      return <TeleportReport teleport={doc.teleport} />;
    case 'reviews':
      return <ReviewsPrintReport data={doc.data} origin={doc.origin} includeList={includeList} />;
    case 'posts':
      return <PostsPrintReport data={doc.data} origin={doc.origin} />;
    case 'local_scan':
      return (
        <LocalScanReport
          places={doc.places}
          {...(doc.url ? { url: doc.url } : {})}
          target={doc.target}
          unit={doc.unit}
          {...(doc.enrichment ? { enrichment: doc.enrichment } : {})}
        />
      );
    case 'business_info':
      return <BusinessInfoReport job={doc.job} />;
    case 'website':
      return <WebsiteReport audit={doc.audit} />;
    case 'ai_visibility':
      return <VisibilityReport check={doc.check} />;
  }
}

/**
 * One report, laid out for paper: who prepared it (optional), the business,
 * the kind of report and its date; then the report; then the notice that the
 * tool is not affiliated with Google.
 */
export function ReportDocument({
  doc,
  header,
  paper,
  snapshot = null,
  includeList = true,
  now,
}: {
  doc: ReportDoc;
  header: ReportHeader;
  paper: PaperSize;
  /** Base map picture of a Geogrid report, when one could be made. */
  snapshot?: MapSnapshot | null;
  /** Reviews: print the review list too. */
  includeList?: boolean;
  /** When the document was generated. */
  now: number;
}) {
  const author = header.author.trim();
  const contact = header.contact.trim();
  return (
    // Always the light paper it will be printed on, whatever the theme of the page around it.
    <article
      className="ui-report"
      data-theme="light"
      // Not `data-paper`: that one names the size buttons of the toolbar.
      data-sheet={paper}
      data-testid="report-document"
      data-kind={doc.kind}
    >
      <style>{pageCss(paper)}</style>
      <header className="ui-report__header">
        <div>
          {author ? (
            <p className="ui-report__byline" data-testid="report-author">
              {author}
            </p>
          ) : null}
          {contact ? (
            <p className="ui-report__contact" data-testid="report-contact">
              {contact}
            </p>
          ) : null}
          <h1 className="ui-report__title" data-testid="report-business">
            {doc.business.name}
          </h1>
          {doc.business.address ? (
            <p className="ui-report__subtitle" data-testid="report-address">
              {doc.business.address}
            </p>
          ) : null}
        </div>
        <div className="ui-report__meta">
          <p className="ui-report__kind" data-testid="report-type">
            {reportTypeLabel(doc.kind)}
          </p>
          <p data-testid="report-date">{longDate(doc.createdAt)}</p>
        </div>
      </header>

      <Body doc={doc} snapshot={snapshot} includeList={includeList} />

      <footer className="ui-report__footer report-section" data-testid="report-footer">
        <p>
          {author ? `${t('report.preparedBy', { author })} · ` : ''}
          {t('report.generated', { date: longDate(now), name: EXTENSION_NAME })}
        </p>
        <p data-testid="report-non-affiliation">{t('common.nonAffiliation')}</p>
      </footer>
    </article>
  );
}
