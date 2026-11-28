// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapSnapshot } from '@/components/report/GeogridFigure';
import { createPageModules } from '@/lib/background/modules';
import { createReportModule } from '@/lib/background/report-setup';
import { createModuleClient, type ModuleClient } from '@/lib/messaging/module-client';
import { REPORT_TTL_MS, reportHash } from '@/lib/messaging/report-messages';
import { createStorageArea } from '@/test/chrome-mock';
import { click, mount, settle } from '@/test/react';
import {
  REPORT_NOW,
  REPORT_SCAN,
  REPORT_SCAN_LATER,
  makeReviews,
  reportPayloads,
} from '@/test/report-fixtures';
import { buildReviewsData } from '@/lib/report/model';
import { ReportApp, gridOf, type ReportAppProps } from './App';

let view: ReturnType<typeof mount> | null = null;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  document.title = 'GMB Local Search Grid · Report';
});
afterEach(() => {
  view?.unmount();
  view = null;
  vi.useRealTimers();
});

const SNAPSHOT: MapSnapshot = {
  image: 'data:image/png;base64,AAAA',
  width: 720,
  height: 560,
  positions: {},
  marker: null,
  attribution: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
};

/** The real `report/*` module behind a client, plus canned replies for stored reports. */
function setup(opts: { stored?: Record<string, unknown> } = {}) {
  let now = REPORT_NOW;
  const report = createReportModule({
    session: createStorageArea(),
    now: () => now,
  });
  const route = createPageModules([report.pageModule]);
  const stored: Record<string, unknown> = {
    'history/get:scan-1': REPORT_SCAN,
    'history/get:scan-2': REPORT_SCAN_LATER,
    ...opts.stored,
  };
  const client: ModuleClient = createModuleClient(async (m) => {
    const reply = route(m);
    if (reply) return reply;
    const msg = m as { type: string; id?: string };
    const key = [msg.type, msg.id].filter(Boolean).join(':');
    if (!(key in stored)) return { ok: false, error: 'not_found' };
    const data = stored[key];
    return typeof data === 'string' ? { ok: false, error: data } : { ok: true, data };
  });
  return { client, tick: (ms: number) => (now += ms), now: () => now };
}

function open(hash: string, client: ModuleClient, over: Partial<ReportAppProps> = {}) {
  const print = vi.fn();
  const close = vi.fn();
  view = mount(
    <ReportApp
      hash={hash}
      client={client}
      loadHeader={async () => ({ author: 'Lua Local SEO', contact: 'hello@lualocal.example' })}
      loadBaseMap={async () => 'public'}
      captureMap={null}
      print={print}
      close={close}
      now={() => REPORT_NOW}
      language="en-US"
      {...over}
    />,
  );
  return { print, close };
}

const page = () => view!.$('[data-testid="report-page"]')!;
const test = (id: string) => view!.$(`[data-testid="${id}"]`);
const advance = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await settle();
};

describe('report page', () => {
  it('prints a report handed over by the side panel: reads it by its key, titles the document, opens the print dialog once', async () => {
    const t = setup();
    const { key } = await t.client.report.put(reportPayloads().basic_audit);
    const { print } = open(`#${reportHash({ kind: 'temp', key })}`, t.client);
    expect(test('report-loading')?.textContent).toBe('Preparing the report…');
    expect(print).not.toHaveBeenCalled();
    await settle();

    expect(page().getAttribute('data-state')).toBe('ready');
    expect(test('report-business')?.textContent).toBe('Padaria Lua');
    expect(view!.$('[data-field="placeId"]')?.textContent).toContain('ChIJSyntheticPadariaLua0001');
    expect(test('report-author')?.textContent).toBe('Lua Local SEO');
    // Chrome proposes the title as the name of the PDF file.
    expect(document.title).toBe('Padaria Lua – Basic Audit – 2026-11-18');

    // The dialog opens by itself, after the layout settled, and only once.
    expect(print).not.toHaveBeenCalled();
    await advance(300);
    expect(print).toHaveBeenCalledTimes(1);
    expect(page().getAttribute('data-printed')).toBe('yes');
    await advance(5000);
    expect(print).toHaveBeenCalledTimes(1);

    // "Print / Save as PDF" opens it again on demand.
    const button = [...view!.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Print / Save as PDF',
    )!;
    await click(button);
    expect(print).toHaveBeenCalledTimes(2);
  });

  it('has a screen-only bar with Print, Close, the paper size and the "Save as PDF" hint', async () => {
    const t = setup();
    const { key } = await t.client.report.put(reportPayloads().basic_audit);
    const { close } = open(reportHash({ kind: 'temp', key }), t.client);
    await settle();
    const bar = test('report-toolbar')!;
    // Hidden on paper by the `screen-only` class (see src/styles/print.css).
    expect(bar.className).toContain('screen-only');
    expect(bar.contains(test('report-document'))).toBe(false);
    expect(test('report-hint')?.textContent).toBe('Choose "Save as PDF" as the destination.');
    const buttons = [...bar.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(['Print / Save as PDF', 'Letter', 'A4', 'Close']);

    // en-US starts on Letter; A4 is one click away.
    expect(view!.$('[data-paper="letter"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view!.$('style')?.textContent).toContain('size: letter');
    await click(view!.$('[data-paper="a4"]'));
    expect(view!.$('style')?.textContent).toContain('size: A4');

    await click([...bar.querySelectorAll('button')].find((b) => b.textContent === 'Close')!);
    expect(close).toHaveBeenCalledOnce();
  });

  it('starts on A4 outside the Letter countries', async () => {
    const t = setup();
    const { key } = await t.client.report.put(reportPayloads().basic_audit);
    open(reportHash({ kind: 'temp', key }), t.client, { language: 'pt-BR' });
    await settle();
    expect(view!.$('[data-paper="a4"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view!.$('style')?.textContent).toContain('size: A4');
  });

  it('prints a stored report by its id, through the same routes as the side panel', async () => {
    const t = setup();
    const { print } = open('#kind=scan&id=scan-1', t.client);
    await settle();
    expect(test('report-type')?.textContent).toBe('Geogrid scan');
    expect(test('report-business')?.textContent).toBe('Joe Pizza');
    expect(test('report-params')?.textContent).toContain('pizza');
    expect(document.title).toMatch(/^Joe Pizza – Geogrid scan – 2026-11-1\d$/);
    await advance(300);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('prints the comparison of two scans', async () => {
    const t = setup();
    open('#kind=compare&a=scan-2&b=scan-1', t.client);
    await settle();
    expect(test('report-type')?.textContent).toBe('Geogrid comparison');
    expect(test('report-compare-metrics')).not.toBeNull();
    expect(document.title).toBe('Joe Pizza – Geogrid comparison – 2026-11-18');
  });
});

describe('report page: what cannot be printed', () => {
  it('says so, and never opens the print dialog', async () => {
    const t = setup({ stored: { 'history/get:scan-1': 'too_large' } });
    const cases: Array<[string, string]> = [
      ['', 'This link does not point to a report'],
      ['#kind=scan', 'This link does not point to a report'],
      ['#kind=temp&key=' + 'b'.repeat(32), 'This report is no longer available'],
      ['#kind=scan&id=gone', 'This report is no longer available'],
      ['#kind=scan&id=scan-1', 'There is too much data for one report'],
    ];
    for (const [hash, message] of cases) {
      const { print } = open(hash, t.client);
      await settle();
      expect(page().getAttribute('data-state'), hash).toBe('error');
      expect(test('report-error')?.textContent, hash).toContain(message);
      expect(test('report-document')).toBeNull();
      await advance(10_000);
      expect(print).not.toHaveBeenCalled();
      // The file name Chrome would propose is not changed either.
      expect(document.title).toBe('GMB Local Search Grid · Report');
      view!.unmount();
      view = null;
    }
  });

  it('stops serving a handed-over report after ten minutes', async () => {
    const t = setup();
    const { key } = await t.client.report.put(reportPayloads().posts);
    t.tick(REPORT_TTL_MS);
    const { print } = open(reportHash({ kind: 'temp', key }), t.client);
    await settle();
    expect(test('report-error')?.textContent).toContain('kept for 10 minutes');
    await advance(1000);
    expect(print).not.toHaveBeenCalled();
  });
});

describe('report page: review list option', () => {
  const reviewsPayload = (count: number) => ({
    type: 'reviews' as const,
    business: { name: 'Padaria Lua' },
    data: buildReviewsData(makeReviews(count), REPORT_NOW),
  });

  it('includes the list by default and lets it be left out', async () => {
    const t = setup();
    const { key } = await t.client.report.put(reviewsPayload(12));
    open(reportHash({ kind: 'temp', key }), t.client);
    await settle();
    const box = view!.$('input[name="include-list"]') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.closest('label')?.textContent).toBe(
      'Include the full review list (12; at most the 200 most recent)',
    );
    expect(view!.container.querySelectorAll('[data-review]')).toHaveLength(12);
    await click(box);
    expect(view!.container.querySelectorAll('[data-review]')).toHaveLength(0);
    expect(test('report-review-list-off')).not.toBeNull();
    // Metrics stay.
    expect(view!.$('[data-stat="count"]')?.textContent).toContain('12');
  });

  it('starts without the list when the side panel asked for metrics only', async () => {
    const t = setup();
    const { key } = await t.client.report.put(reviewsPayload(12));
    open(reportHash({ kind: 'temp', key }, { list: false }), t.client);
    await settle();
    expect((view!.$('input[name="include-list"]') as HTMLInputElement).checked).toBe(false);
    expect(view!.container.querySelectorAll('[data-review]')).toHaveLength(0);
  });

  it('offers the option on review reports only', async () => {
    const t = setup();
    const { key } = await t.client.report.put(reportPayloads().posts);
    open(reportHash({ kind: 'temp', key }), t.client);
    await settle();
    expect(view!.$('input[name="include-list"]')).toBeNull();
  });
});

describe('report page: base map of a grid', () => {
  it('waits for the map picture, then prints with it and its credit', async () => {
    const t = setup();
    let resolve: (s: MapSnapshot | null) => void = () => undefined;
    const captureMap = vi.fn(
      () => new Promise<MapSnapshot | null>((r) => (resolve = r)),
    ) as unknown as NonNullable<ReportAppProps['captureMap']>;
    const { print } = open('#kind=scan&id=scan-1', t.client, { captureMap });
    await settle();
    expect(page().getAttribute('data-state')).toBe('waiting');
    expect(page().getAttribute('data-map')).toBe('loading');
    expect(test('report-map-status')?.textContent).toContain('Loading the base map');
    // The whole grid and the business are what the picture is framed on.
    const [points, center] = vi.mocked(captureMap).mock.calls[0]!;
    expect(points).toHaveLength(9);
    expect(points[0]).toEqual({ key: '0:0', lat: 40.7, lng: -74 });
    expect(center).toEqual({ lat: 40.71, lng: -73.99 });
    // The grid is already on screen, on its plain background.
    expect(test('report-map')?.getAttribute('data-basemap')).toBe('no');
    await advance(5000);
    expect(print).not.toHaveBeenCalled();

    await act(async () => resolve(SNAPSHOT));
    await settle();
    expect(page().getAttribute('data-state')).toBe('ready');
    expect(test('report-map')?.getAttribute('data-basemap')).toBe('yes');
    expect(test('report-attribution')?.textContent).toContain('OpenStreetMap');
    expect(test('report-map-status')?.textContent).toBe('Base map included.');
    await advance(300);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('prints the plain grid when the map could not be made in time', async () => {
    const t = setup();
    const captureMap = vi.fn(async () => null) as unknown as NonNullable<
      ReportAppProps['captureMap']
    >;
    const { print } = open('#kind=compare&a=scan-1&b=scan-2', t.client, { captureMap });
    await settle();
    expect(page().getAttribute('data-map')).toBe('failed');
    expect(test('report-map-status')?.textContent).toContain('plain background');
    expect(test('report-map')?.getAttribute('data-basemap')).toBe('no');
    expect(test('report-grid')?.querySelectorAll('[data-pin]')).toHaveLength(9);
    await advance(300);
    expect(print).toHaveBeenCalledTimes(1);

    // A capture that throws is the same as one that gave up.
    view!.unmount();
    const failing = vi.fn(async () => {
      throw new Error('webgl lost');
    }) as unknown as NonNullable<ReportAppProps['captureMap']>;
    const second = open('#kind=scan&id=scan-1', t.client, { captureMap: failing });
    await settle();
    expect(page().getAttribute('data-map')).toBe('failed');
    await advance(300);
    expect(second.print).toHaveBeenCalledTimes(1);
  });

  it('requests no map at all when the base map is turned off, or for reports without a grid', async () => {
    const t = setup();
    const captureMap = vi.fn(async () => SNAPSHOT) as unknown as NonNullable<
      ReportAppProps['captureMap']
    >;
    open('#kind=scan&id=scan-1', t.client, { captureMap, loadBaseMap: async () => 'none' });
    await settle();
    expect(captureMap).not.toHaveBeenCalled();
    expect(page().getAttribute('data-map')).toBe('off');
    expect(test('report-map-status')).toBeNull();
    expect(test('report-basemap')).toBeNull();
    view!.unmount();

    const { key } = await t.client.report.put(reportPayloads().basic_audit);
    open(reportHash({ kind: 'temp', key }), t.client, { captureMap });
    await settle();
    expect(captureMap).not.toHaveBeenCalled();
    expect(gridOf({ kind: 'basic_audit' } as never)).toBeNull();
  });
});
