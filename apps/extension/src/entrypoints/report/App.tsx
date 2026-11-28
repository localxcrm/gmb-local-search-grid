import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { MapSnapshot } from '@/components/report/GeogridFigure';
import { reportErrorText } from '@/components/report/PdfReportButton';
import {
  PAPER_SIZES,
  ReportDocument,
  defaultPaper,
  type PaperSize,
} from '@/components/report/ReportDocument';
import { Button, Checkbox, GlassCard, Icon, Notice, Spinner } from '@/components/ui';
import { t } from '@/lib/i18n';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import { REPORT_REVIEWS_MAX, parseReportHash } from '@/lib/messaging/report-messages';
import { EMPTY_REPORT_HEADER, type ReportHeader } from '@/lib/report/header';
import { documentTitle, loadReportDoc, type ReportDoc } from '@/lib/report/model';
import type { BaseMapMode } from '@/lib/settings';

export interface MapPoint {
  key: string;
  lat: number;
  lng: number;
}

export interface ReportAppProps {
  /** `location.hash` of the page: what to print. */
  hash: string;
  client: ModuleClient;
  loadHeader: () => Promise<ReportHeader>;
  /** The "Base map" setting. */
  loadBaseMap: () => Promise<BaseMapMode>;
  /**
   * Renders the base map picture of a grid; resolves to null when it could
   * not be made in time. Null when the browser cannot draw maps at all.
   */
  captureMap:
    | ((
        points: readonly MapPoint[],
        center: { lat: number; lng: number },
      ) => Promise<MapSnapshot | null>)
    | null;
  /** `window.print()`. */
  print: () => void;
  close: () => void;
  now?: () => number;
  /** `navigator.language`, for the default paper size. */
  language?: string;
  /** Pause between the last render and the print dialog. */
  printDelayMs?: number;
}

type Phase =
  | { name: 'loading' }
  | { name: 'error'; message: string }
  | { name: 'ready'; doc: ReportDoc; header: ReportHeader };

type MapState =
  { status: 'off' | 'loading' | 'failed' } | { status: 'ready'; snapshot: MapSnapshot };

/** The points and the center of the grid a document shows, if it shows one. */
export function gridOf(doc: ReportDoc): {
  points: MapPoint[];
  center: { lat: number; lng: number };
} | null {
  const scan =
    doc.kind === 'geogrid'
      ? doc.scan
      : doc.kind === 'geogrid_compare'
        ? doc.comparison.after
        : null;
  if (!scan) return null;
  return {
    points: scan.points.map((p) => ({ key: `${p.row}:${p.col}`, lat: p.lat, lng: p.lng })),
    center: { lat: scan.place.lat, lng: scan.place.lng },
  };
}

/**
 * The report page: reads what the hash points at, lays it out for paper and
 * opens the print dialog once everything is in place (for a grid, once its
 * base map picture is ready or was given up on). The glass bar at the top is
 * for the screen only; the sheet under it is the paper, always light.
 */
export function ReportApp({
  hash,
  client,
  loadHeader,
  loadBaseMap,
  captureMap,
  print,
  close,
  now = Date.now,
  language,
  printDelayMs = 300,
}: ReportAppProps) {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });
  const [map, setMap] = useState<MapState>({ status: 'off' });
  const [paper, setPaper] = useState<PaperSize>(() => defaultPaper(language));
  const [includeList, setIncludeList] = useState(() => parseReportHash(hash)?.options.list ?? true);
  const [printed, setPrinted] = useState(false);
  const autoPrinted = useRef(false);
  const generatedAt = useRef(now());

  useEffect(() => {
    let stale = false;
    const wanted = parseReportHash(hash);
    if (!wanted) {
      setPhase({ name: 'error', message: reportErrorText(new ModuleError('invalid_link')) });
      return;
    }
    void (async () => {
      try {
        const [doc, header, baseMap] = await Promise.all([
          loadReportDoc(wanted.ref, client, generatedAt.current),
          loadHeader().catch(() => ({ ...EMPTY_REPORT_HEADER })),
          loadBaseMap().catch(() => 'none' as const),
        ]);
        if (stale) return;
        const grid = gridOf(doc);
        if (grid && captureMap && baseMap !== 'none') {
          setMap({ status: 'loading' });
          captureMap(grid.points, grid.center).then(
            (snapshot) => {
              if (!stale) setMap(snapshot ? { status: 'ready', snapshot } : { status: 'failed' });
            },
            () => {
              if (!stale) setMap({ status: 'failed' });
            },
          );
        }
        setPhase({ name: 'ready', doc, header });
      } catch (err) {
        if (!stale) setPhase({ name: 'error', message: reportErrorText(err) });
      }
    })();
    return () => {
      stale = true;
    };
  }, [hash, client, loadHeader, loadBaseMap, captureMap]);

  const doc = phase.name === 'ready' ? phase.doc : null;
  const title = doc ? documentTitle(doc) : null;
  useEffect(() => {
    // Chrome proposes the document title as the name of the PDF file.
    if (title) document.title = title;
  }, [title]);

  // The print dialog opens by itself, once, when nothing is still loading.
  const settled = phase.name === 'ready' && map.status !== 'loading';
  useEffect(() => {
    if (!settled || autoPrinted.current) return;
    const timer = setTimeout(() => {
      autoPrinted.current = true;
      setPrinted(true);
      print();
    }, printDelayMs);
    return () => clearTimeout(timer);
  }, [settled, print, printDelayMs]);

  const reviewCount = doc?.kind === 'reviews' ? doc.data.reviews.length : 0;

  return (
    <main
      className="ui-page"
      data-density="comfortable"
      // The bar is as wide as the sheet under it.
      style={{ '--page-width': paper === 'letter' ? '8.5in' : '210mm' } as CSSProperties}
      data-testid="report-page"
      data-state={phase.name === 'ready' ? (settled ? 'ready' : 'waiting') : phase.name}
      data-map={map.status}
      data-printed={printed ? 'yes' : 'no'}
    >
      <div className="screen-only ui-page__bar ui-glass items-start" data-testid="report-toolbar">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button
              variant="primary"
              iconStart={<Icon name="printer" />}
              disabled={phase.name !== 'ready'}
              onClick={() => {
                setPrinted(true);
                print();
              }}
            >
              {t('report.print')}
            </Button>
            <span className="flex items-center gap-1.5" role="group" aria-label={t('report.paper')}>
              <span className="text-label text-ink-2" aria-hidden="true">
                {t('report.paper')}
              </span>
              {PAPER_SIZES.map((size) => (
                <Button
                  key={size}
                  size="sm"
                  data-paper={size}
                  aria-pressed={paper === size}
                  onClick={() => setPaper(size)}
                >
                  {t(`report.paper.${size}`)}
                </Button>
              ))}
            </span>
            {doc?.kind === 'reviews' && reviewCount > 0 ? (
              <Checkbox
                name="include-list"
                checked={includeList}
                onChange={(e) => setIncludeList(e.target.checked)}
                label={t('report.includeList', { count: reviewCount, max: REPORT_REVIEWS_MAX })}
              />
            ) : null}
          </div>
          <p className="text-label text-ink-2" data-testid="report-hint">
            {t('report.hint')}
          </p>
          {map.status !== 'off' ? (
            <p className="text-label text-ink-2" data-testid="report-map-status" aria-live="polite">
              {t(`report.map.${map.status}`)}
            </p>
          ) : null}
        </div>
        <Button
          variant="ghost"
          tone="neutral"
          className="flex-none"
          iconStart={<Icon name="close" />}
          onClick={close}
        >
          {t('report.close')}
        </Button>
      </div>

      {phase.name === 'loading' ? (
        <GlassCard className="mx-auto mt-6 flex w-[min(100%-48px,28rem)] items-center gap-3">
          <Spinner size="lg" />
          <p data-testid="report-loading">{t('report.loading')}</p>
        </GlassCard>
      ) : phase.name === 'error' ? (
        <div className="mx-auto mt-6 w-[min(100%-48px,32rem)]">
          <Notice tone="error" data-testid="report-error">
            {phase.message}
          </Notice>
        </div>
      ) : (
        <ReportDocument
          doc={phase.doc}
          header={phase.header}
          paper={paper}
          snapshot={map.status === 'ready' ? map.snapshot : null}
          includeList={includeList}
          now={generatedAt.current}
        />
      )}
    </main>
  );
}
