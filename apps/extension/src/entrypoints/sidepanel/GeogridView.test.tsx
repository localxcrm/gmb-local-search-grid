// @vitest-environment happy-dom
import type { PlaceDetails } from '@gbp/shared';
import { estimateGeogridCost } from '@gbp/shared';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScanResults } from '@/components/geogrid/ScanResults';
import { DATAFORSEO_SIGNUP_URL } from '@/lib/constants';
import type { GeogridJob, ScanParams } from '@/lib/messaging/geogrid-messages';
import { createModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { click, mount, settle, submit, typeInto } from '@/test/react';
import { makeScan } from '@/test/scan-fixture';
import {
  GeogridView,
  formToParams,
  initialForm,
  withRadius,
  withSpacing,
  type GeogridPrefsStore,
} from './GeogridView';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const PLACE = {
  name: 'Joe Pizza',
  primaryCategory: 'Pizza restaurant',
  categories: ['Pizza restaurant'],
  cid: '42',
  lat: 40.71,
  lng: -73.99,
} as PlaceDetails;

const vault = (over: Partial<VaultStatus> = {}): VaultStatus => ({
  pinEnabled: false,
  locked: false,
  failedAttempts: 0,
  lockedOutUntil: null,
  configured: [{ provider: 'dataforseo', updatedAt: 1 } as VaultStatus['configured'][number]],
  ...over,
});

function jobFrom(params: ScanParams, over: Partial<GeogridJob> = {}): GeogridJob {
  const n = params.gridSize;
  return {
    id: 'job1',
    createdAt: 1,
    updatedAt: 1,
    status: 'running',
    params,
    estimatedCost: estimateGeogridCost(n, params.mode, params.keywords.length),
    actualCost: 0,
    points: params.keywords.flatMap((_, k) =>
      Array.from({ length: n * n }, (_, i) => ({
        k,
        row: Math.floor(i / n),
        col: i % n,
        lat: 40.7 + Math.floor(i / n) * 0.01,
        lng: -74 + (i % n) * 0.01,
        status: 'pending' as const,
        rank: null,
        top3: [],
        cost: 0,
        attempts: 0,
      })),
    ),
    scanIds: [],
    ...over,
  };
}

function setup(
  opts: {
    allowed?: boolean;
    vault?: VaultStatus | null;
    startError?: string;
    prefs?: GeogridPrefsStore;
    list?: () => Promise<GeogridJob[]>;
  } = {},
) {
  let push: ((job: GeogridJob) => void) | null = null;
  const send = vi.fn(async (m: unknown) => {
    const msg = m as { type: string; params?: ScanParams; confirmedCost?: number; jobId?: string };
    switch (msg.type) {
      case 'geogrid/list':
        return { ok: true, data: opts.list ? await opts.list() : [] };
      case 'geogrid/start':
        if (opts.startError) return { ok: false, error: opts.startError };
        return { ok: true, data: jobFrom(msg.params!) };
      case 'geogrid/cancel':
        return { ok: true, data: jobFrom(PARAMS, { status: 'cancelled' }) };
      default:
        return { ok: false, error: 'invalid_message' };
    }
  });
  const openOptions = vi.fn();
  view = mount(
    <GeogridView
      place={PLACE}
      client={createModuleClient(send)}
      vault={opts.vault === undefined ? vault() : opts.vault}
      defaultKeyword="pizza"
      subscribeJobs={(onJob) => {
        push = onJob;
        return () => {
          push = null;
        };
      }}
      openOptions={openOptions}
      {...(opts.prefs ? { prefs: opts.prefs } : {})}
    />,
  );
  return { send, openOptions, push: (job: GeogridJob) => act(() => push?.(job)) };
}

const field = (name: string) => view!.$(`[name="${name}"]`) as HTMLInputElement;
async function choose(name: string, value: string) {
  const select = view!.$(`select[name="${name}"]`) as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const summary = () => view!.$('[data-testid="coverage-summary"]')?.textContent;

const PARAMS = formToParams(initialForm(PLACE, 'pizza'))!;
const byText = (text: string) =>
  [...view!.container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ??
  null;

describe('GeogridView form', () => {
  it('is prefilled from the tab and the settings, with the defaults of the brief', () => {
    expect(PARAMS).toMatchObject({
      target: { name: 'Joe Pizza', cid: '42', lat: 40.71, lng: -73.99 },
      keywords: ['pizza'],
      gridSize: 5,
      spacing: { value: 0.5, unit: 'mi' },
      zoom: 15,
      mode: 'live',
      languageCode: 'en',
      device: 'desktop',
      depth: 20,
    });
    expect(formToParams({ ...initialForm(PLACE, 'pizza'), lat: 'abc' })).toBeNull();
    expect(formToParams({ ...initialForm(PLACE, ''), keywords: [''] })).toBeNull();
  });

  it('blocks the scan without a DataForSEO key and links to the options', async () => {
    const { openOptions } = setup({ vault: vault({ configured: [] }) });
    await settle();
    expect(view!.container.textContent).toContain('Save your DataForSEO login');
    expect((byText('Run scan') as HTMLButtonElement).disabled).toBe(true);
    await click(byText('Open API key settings'));
    expect(openOptions).toHaveBeenCalled();
    const signup = view!.$<HTMLAnchorElement>('[data-testid="dataforseo-signup"]');
    expect(signup?.getAttribute('href')).toBe(DATAFORSEO_SIGNUP_URL);
    expect(signup?.getAttribute('target')).toBe('_blank');
  });

  it('shows the estimate, asks for confirmation and starts with the confirmed cost', async () => {
    const { send } = setup();
    await settle();
    const live5 = estimateGeogridCost(5, 'live', 1);
    expect(view!.$('[data-testid="estimate"]')?.textContent).toContain('25 DataForSEO requests');

    // Economic mode, 2 keywords → estimate follows.
    await act(async () => {
      (view!.$('input[value="standard"]') as HTMLInputElement).click();
    });
    await click(byText('Add keyword'));
    await typeInto(view!.$('input[name="keyword-1"]'), 'pizza delivery');
    const economic = estimateGeogridCost(5, 'standard', 2);
    expect(economic).toBeLessThan(live5 * 2);
    expect(view!.$('[data-testid="estimate"]')?.textContent).toContain('50 DataForSEO requests');

    await submit(view!.$('form'));
    expect(view!.$('[data-testid="confirm"]')?.textContent).toContain('50 DataForSEO requests');
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'geogrid/start' }));
    await click(byText('Start scan'));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'geogrid/start',
        confirmedCost: economic,
        params: expect.objectContaining({
          mode: 'standard',
          keywords: ['pizza', 'pizza delivery'],
        }),
      }),
    );
    expect(view!.$('[data-testid="geogrid-job"]')).not.toBeNull();
    expect(view!.$('[role="tablist"]')?.textContent).toContain('pizza delivery');
  });

  it('explains a refused start', async () => {
    setup({ startError: 'estimate_changed' });
    await settle();
    await submit(view!.$('form'));
    await click(byText('Start scan'));
    expect(view!.container.textContent).toContain('The price changed');
  });

  it('follows the job over the port: progress, real cost and cancel', async () => {
    const { send, push } = setup();
    await settle();
    await submit(view!.$('form'));
    await click(byText('Start scan'));
    const job = jobFrom(PARAMS);
    job.points = job.points.map((p, i) =>
      i < 10 ? { ...p, status: 'done', rank: i + 1, cost: 0.002 } : p,
    );
    job.actualCost = 0.02;
    push(job);
    await settle();
    expect(view!.$('[data-testid="job-status"]')?.textContent).toContain('10 of 25 points');
    // The label and the amount are separate parts of the cost block.
    const cost = view!.$('[data-testid="job-cost"]')!.textContent!;
    expect(cost).toContain('Real cost (DataForSEO)');
    expect(cost).toContain('US$ 0.0200');
    await click(byText('Cancel scan'));
    expect(send).toHaveBeenCalledWith({ type: 'geogrid/cancel', jobId: 'job1' });
    expect(view!.$('[data-testid="job-status"]')?.textContent).toContain('Cancelled');
  });
});

describe('GeogridView: state that must not be mixed up', () => {
  it('keeps the state the port pushed when the stored list answers late with an older one', async () => {
    let answer: (jobs: GeogridJob[]) => void = () => undefined;
    const { push } = setup({ list: () => new Promise((resolve) => (answer = resolve)) });
    await settle();
    const fresh = jobFrom(PARAMS, { updatedAt: 5 });
    fresh.points = fresh.points.map((p, i) => (i < 10 ? { ...p, status: 'done', rank: 1 } : p));
    push(fresh);
    await settle();
    expect(view!.container.textContent).toContain('10/25');
    // The list was read before those points finished; a job the port never sent is new.
    await act(async () => answer([jobFrom(PARAMS), jobFrom(PARAMS, { id: 'job0' })]));
    await settle();
    expect(view!.container.textContent).toContain('10/25');
    expect(view!.container.textContent).toContain('0/25');
    expect(byText('Open')).not.toBeNull();
  });

  it('keeps each keyword field when one above it is removed', async () => {
    setup();
    await settle();
    await click(byText('Add keyword'));
    await click(byText('Add keyword'));
    await typeInto(field('keyword-1'), 'pasta');
    await typeInto(field('keyword-2'), 'calzone');
    const third = field('keyword-2');
    third.focus();
    const remove = view!.container.querySelectorAll('button[aria-label="Remove keyword"]');
    await act(async () => (remove[1] as HTMLElement).click());
    await settle();
    // The same field, now second: its text and the focus stayed with it.
    expect(field('keyword-1')).toBe(third);
    expect(third.value).toBe('calzone');
    expect(field('keyword-0').value).toBe('pizza');
    expect(view!.$('[name="keyword-2"]')).toBeNull();
  });
});

describe('GeogridView coverage radius', () => {
  it('keeps radius and spacing in step in the form state', () => {
    const base = initialForm(PLACE, 'pizza');
    expect(base).toMatchObject({ radiusValue: '1', spacingValue: '0.5', zoom: '15', gridSize: 5 });
    const ten = withRadius(base, { radiusValue: '10', gridSize: 7 });
    expect(ten).toMatchObject({ radiusValue: '10', spacingValue: '3.3333', zoom: '13' });
    expect(formToParams(ten)).toMatchObject({
      gridSize: 7,
      spacing: { value: 3.3333, unit: 'mi' },
      zoom: 13,
    });
    // Spacing typed in the advanced field: the radius follows.
    expect(withSpacing(ten, '5')).toMatchObject({ radiusValue: '15', zoom: '12' });
    // A zoom the user typed is left alone.
    const manual = withRadius({ ...base, zoom: '17', zoomAuto: false }, { radiusValue: '20' });
    expect(manual).toMatchObject({ spacingValue: '10', zoom: '17' });
    // Half-typed values change nothing else.
    expect(withRadius(base, { radiusValue: '' })).toMatchObject({ spacingValue: '0.5' });
    expect(withSpacing(base, 'abc')).toMatchObject({ radiusValue: '1', spacingValue: 'abc' });
    // The remembered radius of the last scan, when it fits the grid.
    expect(initialForm(PLACE, 'pizza', { radius: 10, unit: 'km' })).toMatchObject({
      radiusValue: '10',
      spacingValue: '5',
      spacingUnit: 'km',
      zoom: '13',
    });
    expect(initialForm(PLACE, 'pizza', { radius: 90, unit: 'mi' })).toMatchObject({
      radiusValue: '1',
      spacingUnit: 'mi',
    });
  });

  it('offers the presets and shows the grid, the spacing, the area and the cost live', async () => {
    setup();
    await settle();
    expect(summary()).toBe('5×5 grid · points every 0.5 mi · covers 2 × 2 mi');
    const presets = [...view!.container.querySelectorAll('[data-radius]')];
    expect(presets.map((b) => b.textContent)).toEqual(['1', '2', '3', '5', '10', '15', '20']);
    expect(view!.$('[data-radius="1"]')?.getAttribute('aria-pressed')).toBe('true');

    await click(view!.$('[data-radius="10"]'));
    expect(view!.$('[data-radius="10"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view!.$('[data-radius="1"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(field('radius').value).toBe('10');
    expect(field('spacing').value).toBe('5');
    expect(field('zoom').value).toBe('12');
    expect(summary()).toBe('5×5 grid · points every 5 mi · covers 20 × 20 mi');
    expect(view!.$('[data-testid="zoom-hint"]')?.textContent).toContain('Zoom 12z');

    await choose('gridSize', '7');
    expect(field('radius').value).toBe('10');
    expect(field('spacing').value).toBe('3.3333');
    expect(field('zoom').value).toBe('13');
    expect(summary()).toBe('7×7 grid · points every 3.33 mi · covers 20 × 20 mi');
    expect(view!.$('[data-testid="estimate"]')?.textContent).toContain('49 DataForSEO requests');

    await choose('spacingUnit', 'km');
    expect(summary()).toBe('7×7 grid · points every 3.33 km · covers 20 × 20 km');
    // 3.33 km is about 2.07 mi.
    expect(field('zoom').value).toBe('13');

    // A free value.
    await typeInto(field('radius'), '2.5');
    expect(summary()).toBe('7×7 grid · points every 0.83 km · covers 5 × 5 km');
    expect(view!.container.querySelector('[data-radius][aria-pressed="true"]')).toBeNull();
  });

  it('keeps the advanced spacing field in step, both ways', async () => {
    setup();
    await settle();
    expect(view!.container.textContent).toContain('Advanced: set spacing between points');
    await typeInto(field('spacing'), '2');
    expect(field('radius').value).toBe('4');
    expect(field('zoom').value).toBe('13');
    expect(summary()).toBe('5×5 grid · points every 2 mi · covers 8 × 8 mi');
    await click(view!.$('[data-radius="3"]'));
    expect(field('spacing').value).toBe('1.5');
    expect(field('zoom').value).toBe('14');
  });

  it('suggests a zoom but keeps the one the user typed', async () => {
    setup();
    await settle();
    await typeInto(field('zoom'), '17');
    await click(view!.$('[data-radius="20"]'));
    expect(field('zoom').value).toBe('17');
    const hint = view!.$('[data-testid="zoom-hint"]')!;
    expect(hint.textContent).toContain('Your zoom is kept. Suggested for this spacing: 11z.');
    await click(byText('Use the suggested zoom'));
    expect(field('zoom').value).toBe('11');
    await click(view!.$('[data-radius="1"]'));
    expect(field('zoom').value).toBe('15');
  });

  it('refuses a radius the grid cannot take and says what it takes', async () => {
    setup();
    await settle();
    await typeInto(field('radius'), '60');
    expect(summary()).toBe('A 5×5 grid takes a radius from 0.1 to 50 mi.');
    await submit(view!.$('form'));
    expect(view!.$('[data-testid="confirm"]')).toBeNull();
    expect(view!.container.textContent).toContain('Some fields are not valid');
    // 3×3 takes up to 25: 20 stays available, the form says so by leaving the preset enabled.
    await choose('gridSize', '3');
    expect((view!.$('[data-radius="20"]') as HTMLButtonElement).disabled).toBe(false);
    await click(view!.$('[data-radius="20"]'));
    expect(summary()).toBe('3×3 grid · points every 20 mi · covers 40 × 40 mi');
    await choose('gridSize', '9');
    expect(summary()).toBe('9×9 grid · points every 5 mi · covers 40 × 40 mi');
  });

  it('starts from the radius of the last scan and remembers the one just used', async () => {
    const save = vi.fn(async () => undefined);
    const { send } = setup({ prefs: { load: async () => ({ radius: 10, unit: 'km' }), save } });
    await settle();
    expect(field('radius').value).toBe('10');
    expect((view!.$('select[name="spacingUnit"]') as HTMLSelectElement).value).toBe('km');
    expect(summary()).toBe('5×5 grid · points every 5 km · covers 20 × 20 km');

    await click(view!.$('[data-radius="15"]'));
    await submit(view!.$('form'));
    expect(save).not.toHaveBeenCalled();
    await click(byText('Start scan'));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'geogrid/start',
        params: expect.objectContaining({ gridSize: 5, spacing: { value: 7.5, unit: 'km' } }),
      }),
    );
    expect(save).toHaveBeenCalledWith({ radius: 15, unit: 'km' });
  });

  it('does not overwrite a radius the user already picked when the saved one arrives late', async () => {
    let resolve: (v: { radius: number; unit: 'mi' | 'km' }) => void = () => undefined;
    setup({
      prefs: {
        load: () => new Promise((r) => (resolve = r)),
        save: async () => undefined,
      },
    });
    await settle();
    await click(view!.$('[data-radius="3"]'));
    await act(async () => resolve({ radius: 20, unit: 'km' }));
    await settle();
    expect(field('radius').value).toBe('3');
    expect((view!.$('select[name="spacingUnit"]') as HTMLSelectElement).value).toBe('mi');
  });
});

describe('ScanResults', () => {
  it('shows the three metrics, the clicked point top 3 and competitors without the profile', async () => {
    const scan = makeScan('s', 1, [1, 2, 4, 12, null, 'failed', 3, 3, null]);
    view = mount(
      <ScanResults
        place={scan.place}
        points={scan.points}
        depth={20}
        estimatedCost={0.018}
        actualCost={0.016}
      />,
    );
    await settle();
    // Done: 1,2,4,12,null,3,3,null → found 6, avg rank (1+2+4+12+3+3)/6 = 4.2,
    // total with 21 for not found: (25+42)/8 = 8.4, top-3: 4/8 = 50%.
    expect(view.$('[data-metric="Avg. rank"]')?.textContent).toBe('4.2');
    expect(view.$('[data-metric="Avg. total rank"]')?.textContent).toBe('8.4');
    expect(view.$('[data-metric="Top-3 share"]')?.textContent).toBe('50%');
    expect(view.container.textContent).toContain('1 points had no result');
    // The cost block: the real cost is the headline, the estimate stays next to it.
    const cost = view.$('.ui-cost')!.textContent!;
    expect(cost).toContain('Estimated cost: US$ 0.0180');
    expect(cost).toContain('Real cost (DataForSEO)');
    expect(cost).toContain('US$ 0.0160');

    const competitors = view.$('[data-testid="competitors"]')!.textContent!;
    expect(competitors).toContain('Rival One');
    expect(competitors).toContain('Rival Two');
    expect(competitors).not.toContain('Joe Pizza');

    await act(async () => {
      view!.$('[data-pin="0:2"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const details = view.$('[data-testid="point-details"]')!.textContent!;
    expect(details).toContain('Rank here: #4');
    expect(details).toContain('Rival One');
    expect(details).toContain('(this business)');
  });
});
