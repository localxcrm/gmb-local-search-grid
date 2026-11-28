// @vitest-environment happy-dom
import type { PlaceDetails, ReviewItem } from '@gbp/shared';
import { estimateGeogridCost } from '@gbp/shared';
import { act, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VisibilityTool } from '@/components/ai/VisibilityTool';
import { AuditView } from '@/entrypoints/sidepanel/AuditView';
import { GeogridView } from '@/entrypoints/sidepanel/GeogridView';
import { HistoryView } from '@/entrypoints/sidepanel/HistoryView';
import { LocalScanView } from '@/entrypoints/sidepanel/LocalScanView';
import { ReviewsView } from '@/entrypoints/sidepanel/ReviewsView';
import { createHistoryModule } from '@/lib/background/history-setup';
import { createPageModules } from '@/lib/background/modules';
import { createReportModule } from '@/lib/background/report-setup';
import type { GeogridJob } from '@/lib/messaging/geogrid-messages';
import { ModuleError, createModuleClient } from '@/lib/messaging/module-client';
import { ReportPayloadSchema, parseReportHash } from '@/lib/messaging/report-messages';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { loadReportDoc } from '@/lib/report/model';
import { createReportOpener, type ReportTarget } from '@/lib/report/open';
import { createStorageArea } from '@/test/chrome-mock';
import { createMemoryHistoryStore } from '@/test/history-store-memory';
import { click, mount, settle } from '@/test/react';
import {
  REPORT_NOW,
  REPORT_PLACE,
  REPORT_VISIBILITY,
  makeReviews,
  reportPayloads,
} from '@/test/report-fixtures';
import { makeScan } from '@/test/scan-fixture';
import { PdfReportButton, ReportOpenerContext } from './PdfReportButton';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

/** Mounts `node` with an opener that records what each "PDF report" click asked for. */
function mountWithOpener(node: ReactNode, opener?: (target: ReportTarget) => Promise<void>) {
  const opened: ReportTarget[] = [];
  const open =
    opener ??
    (async (target: ReportTarget) => {
      opened.push(target);
    });
  view = mount(<ReportOpenerContext.Provider value={open}>{node}</ReportOpenerContext.Provider>);
  return opened;
}

const pdfButton = (root: ParentNode = view!.container) =>
  root.querySelector<HTMLButtonElement>('[data-testid="pdf-report"]');
const VAULT: VaultStatus = {
  pinEnabled: false,
  locked: false,
  failedAttempts: 0,
  lockedOutUntil: null,
  configured: [{ provider: 'dataforseo' }, { provider: 'openai' }] as VaultStatus['configured'],
};

describe('PdfReportButton', () => {
  it('asks for what is on screen when clicked, not before', async () => {
    const target = vi.fn(() => ({ ref: { kind: 'scan' as const, id: 's1' } }));
    const opened = mountWithOpener(<PdfReportButton target={target} />);
    expect(pdfButton()?.textContent).toBe('PDF report');
    expect(target).not.toHaveBeenCalled();
    await click(pdfButton());
    expect(opened).toEqual([{ ref: { kind: 'scan', id: 's1' } }]);
  });

  it('does nothing when there is nothing to print yet', async () => {
    const opened = mountWithOpener(<PdfReportButton target={() => null} />);
    await click(pdfButton());
    expect(opened).toEqual([]);
    expect(view!.$('[role="alert"]')).toBeNull();
  });

  it('explains a refused report next to the button', async () => {
    mountWithOpener(<PdfReportButton target={() => ({ ref: { kind: 'scan', id: 's1' } })} />, () =>
      Promise.reject(new ModuleError('too_large')),
    );
    await click(pdfButton());
    expect(view!.$('[data-testid="pdf-report-error"]')?.textContent).toBe(
      'There is too much data for one report. Save the set first, then print it from the saved list.',
    );
    expect(pdfButton()?.disabled).toBe(false);
  });

  it('falls back to a plain message for an unknown failure', async () => {
    mountWithOpener(<PdfReportButton target={() => ({ ref: { kind: 'scan', id: 's1' } })} />, () =>
      Promise.reject(new Error('tabs.create failed')),
    );
    await click(pdfButton());
    expect(view!.$('[role="alert"]')?.textContent).toBe(
      'The report could not be opened. Try again.',
    );
  });
});

describe('"PDF report" in each tab', () => {
  it('Basic Audit: hands over the profile on screen', async () => {
    const opened = mountWithOpener(<AuditView place={REPORT_PLACE} source="network" />);
    await click(pdfButton());
    expect(opened).toEqual([
      { payload: { type: 'basic_audit', place: REPORT_PLACE, source: 'network' } },
    ]);
    expect(ReportPayloadSchema.safeParse((opened[0] as { payload: unknown }).payload).success).toBe(
      true,
    );
  });

  it('History: a scan by its id, from the list and when open; a comparison by both ids', async () => {
    const store = createMemoryHistoryStore();
    await store.putScans([
      makeScan('a', 86_400_000, [5, 5, 5, 5, 5, 5, 5, 5, 5]),
      makeScan('b', 2 * 86_400_000, [2, 5, 9, 5, null, 5, 5, 5, 'failed']),
    ]);
    const route = createPageModules([createHistoryModule({ store, now: () => 1 })]);
    const opened = mountWithOpener(
      <HistoryView client={createModuleClient(async (m) => route(m))} download={() => undefined} />,
    );
    await settle();
    const row = (id: string) => view!.$(`[data-scan="${id}"]`)!;
    const byText = (text: string, root: ParentNode = view!.container) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

    await click(row('a').querySelector('[data-testid="pdf-report-row"]'));
    expect(opened.at(-1)).toEqual({ ref: { kind: 'scan', id: 'a' } });

    await click(byText('Open', row('b')));
    expect(view!.$('[data-testid="history-scan"]')?.textContent).toContain('Radius 0.5 mi');
    await click(pdfButton());
    expect(opened.at(-1)).toEqual({ ref: { kind: 'scan', id: 'b' } });

    await click(byText('Back to the list'));
    await click(row('a').querySelector('input[type="checkbox"]'));
    await click(row('b').querySelector('input[type="checkbox"]'));
    await click(byText('Compare the two selected'));
    await click(pdfButton());
    // Older scan first, whatever the order they were ticked in.
    expect(opened.at(-1)).toEqual({ ref: { kind: 'compare', a: 'a', b: 'b' } });
  });

  it('Geogrid: hands over the keyword on screen of the current job', async () => {
    const params = {
      target: { name: 'Joe Pizza', cid: '42', lat: 40.71, lng: -73.99 },
      keywords: ['pizza', 'pizza delivery'],
      gridSize: 3 as const,
      spacing: { value: 0.5, unit: 'mi' as const },
      zoom: 15,
      mode: 'live' as const,
      languageCode: 'en',
      device: 'desktop' as const,
      depth: 20,
    };
    const job: GeogridJob = {
      id: 'job1',
      createdAt: REPORT_NOW,
      updatedAt: REPORT_NOW,
      status: 'running',
      params,
      estimatedCost: estimateGeogridCost(3, 'live', 2),
      actualCost: 0.004,
      scanIds: [],
      points: [0, 1].flatMap((k) =>
        Array.from({ length: 9 }, (_, i) => ({
          k,
          row: Math.floor(i / 3),
          col: i % 3,
          lat: 40.7 + Math.floor(i / 3) * 0.01,
          lng: -74 + (i % 3) * 0.01,
          status: k === 1 && i < 3 ? ('done' as const) : ('pending' as const),
          rank: k === 1 && i < 3 ? i + 1 : null,
          top3: [],
          cost: 0,
          attempts: 0,
        })),
      ),
    };
    const opened = mountWithOpener(
      <GeogridView
        place={null}
        client={createModuleClient(async (m) =>
          (m as { type: string }).type === 'geogrid/list'
            ? { ok: true, data: [job] }
            : { ok: false, error: 'invalid_message' },
        )}
        vault={VAULT}
        defaultKeyword="pizza"
        subscribeJobs={() => () => undefined}
        openOptions={() => undefined}
        prefs={{ load: async () => null, save: async () => undefined }}
      />,
    );
    await settle();
    await click(
      [...view!.container.querySelectorAll('button')].find((b) => b.textContent === 'Open')!,
    );
    // First keyword: nothing answered yet, nothing to print.
    expect(pdfButton()?.disabled).toBe(true);
    await click(
      [...view!.container.querySelectorAll('[role="tab"]')].find(
        (b) => b.textContent === 'pizza delivery',
      )!,
    );
    expect(pdfButton()?.disabled).toBe(false);
    await click(pdfButton());
    const target = opened.at(-1) as { payload: { type: string; scan: Record<string, unknown> } };
    expect(target.payload.type).toBe('geogrid');
    expect(target.payload.scan).toMatchObject({ keyword: 'pizza delivery', complete: false });
    expect(ReportPayloadSchema.safeParse(target.payload).success).toBe(true);
  });

  it('Review Audit: hands over metrics and reviews without any author data, with the list option', async () => {
    const reviews = makeReviews(8).map((r) => ({
      ...r,
      // Not part of a review: must not travel even if an object carried it.
      authorName: 'Maria Real Person',
    })) as ReviewItem[];
    const client = createModuleClient(async (m) => {
      const msg = m as { type: string };
      switch (msg.type) {
        case 'browser-data/status':
          return {
            ok: true,
            data: {
              url: null,
              count: 8,
              collect: null,
              limit: 2000,
              expected: null,
              placeKey: null,
            },
          };
        case 'browser-data/reviews':
          return { ok: true, data: { url: null, reviews } };
        default:
          return { ok: false, error: 'invalid_message' };
      }
    });
    const opened = mountWithOpener(
      <ReviewsView
        tabId={7}
        place={REPORT_PLACE}
        client={client}
        vault={VAULT}
        openOptions={() => undefined}
        download={() => undefined}
        subscribeLoaded={() => () => undefined}
        onReply={() => undefined}
        now={() => REPORT_NOW}
      />,
    );
    await settle();
    await click(pdfButton());
    const first = opened.at(-1) as { payload: Record<string, unknown>; options: unknown };
    expect(first.options).toEqual({ list: true });
    expect(first.payload).toMatchObject({
      type: 'reviews',
      business: { name: 'Padaria Lua', address: REPORT_PLACE.address },
      data: { total: 8 },
    });
    expect(JSON.stringify(first.payload)).not.toContain('Maria Real Person');
    expect(ReportPayloadSchema.safeParse(first.payload).success).toBe(true);

    await click(view!.$('input[name="pdf-list"]'));
    await click(pdfButton());
    expect((opened.at(-1) as { options: unknown }).options).toEqual({ list: false });
  });

  it('Local Scan: hands over the loaded results, the business and the unit on screen', async () => {
    const payload = reportPayloads().local_scan;
    if (payload.type !== 'local_scan') throw new Error('fixture');
    const opened = mountWithOpener(
      <LocalScanView
        places={payload.places as PlaceDetails[]}
        url={payload.url}
        target={REPORT_PLACE}
        client={createModuleClient(async () => ({ ok: true, data: [] }))}
        vault={VAULT}
        openOptions={() => undefined}
        download={() => undefined}
      />,
    );
    await settle();
    await click(
      [...view!.container.querySelectorAll('button')].find((b) => b.textContent === 'mi')!,
    );
    await click(pdfButton());
    expect(opened.at(-1)).toEqual({ payload: { ...payload, unit: 'mi' } });
  });

  it('AI visibility: a check by its id, from the result and from the history', async () => {
    const opened = mountWithOpener(
      <VisibilityTool
        client={createModuleClient(async (m) =>
          (m as { type: string }).type === 'ai-visibility/list'
            ? { ok: true, data: [REPORT_VISIBILITY] }
            : { ok: false, error: 'invalid_message' },
        )}
        profileName="Padaria Lua"
        city="São Paulo"
        configured={['openai']}
        locked={false}
        download={() => undefined}
      />,
    );
    await settle();
    const history = view!.$('[data-testid="ai-visibility-history"]')!;
    await click(history.querySelector('[data-testid="pdf-report-row"]'));
    expect(opened.at(-1)).toEqual({ ref: { kind: 'visibility', id: 'v1' } });
    // Opening the check shows the same button next to its result.
    await click(history.querySelector('button'));
    await click(pdfButton(view!.$('[data-testid="ai-visibility-result"]')!));
    expect(opened).toHaveLength(2);
    expect(opened.at(-1)).toEqual({ ref: { kind: 'visibility', id: 'v1' } });
  });
});

describe('from the click to the report page', () => {
  it('goes through the service worker: the tab opened only carries a key, the page reads the report with it', async () => {
    const session = createStorageArea();
    const route = createPageModules([
      createReportModule({ session, now: () => REPORT_NOW }).pageModule,
    ]);
    const client = createModuleClient(async (m) => route(m));
    const hashes: string[] = [];
    const opener = createReportOpener(client, (hash) => {
      hashes.push(hash);
    });
    mountWithOpener(<AuditView place={REPORT_PLACE} />, opener);
    await act(async () => pdfButton()?.click());
    await settle();

    expect(hashes).toHaveLength(1);
    expect(hashes[0]).toMatch(/^kind=temp&key=[a-f0-9]{32}$/);
    expect(hashes[0]).not.toContain('Padaria');
    const parsed = parseReportHash(`#${hashes[0]}`)!;
    await expect(loadReportDoc(parsed.ref, client, REPORT_NOW)).resolves.toMatchObject({
      kind: 'basic_audit',
      business: { name: 'Padaria Lua', address: REPORT_PLACE.address },
      place: { placeId: REPORT_PLACE.placeId },
    });
  });
});
