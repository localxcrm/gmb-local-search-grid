// @vitest-environment happy-dom
import type { BackgroundToContentMessage, PlaceDetails, ReviewItem } from '@gbp/shared';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAuditStore } from '@/lib/audits/db';
import type { AuditProvider } from '@/lib/audits/engine';
import { createAuditsModule } from '@/lib/background/audits-setup';
import { createBrowserDataModule } from '@/lib/background/browser-data-setup';
import { createPageModules } from '@/lib/background/modules';
import { DATAFORSEO_SIGNUP_URL } from '@/lib/constants';
import { createModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { createStorageArea } from '@/test/chrome-mock';
import { click, mount, settle, typeInto } from '@/test/react';
import { PostsView, parseCompetitors } from './PostsView';
import { ReviewsView } from './ReviewsView';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const NOW = Date.UTC(2026, 10, 18, 12);
const PLACE_URL = 'https://www.google.com/maps/place/Padaria+Lua/@-23.56,-46.65,17z';
const PLACE = {
  name: 'Padaria Lua',
  primaryCategory: 'Bakery',
  categories: ['Bakery'],
  cid: '42',
  lat: -23.56,
  lng: -46.65,
} as PlaceDetails;
const VAULT: VaultStatus = {
  pinEnabled: false,
  locked: false,
  failedAttempts: 0,
  lockedOutUntil: null,
  configured: [{ provider: 'dataforseo' }] as VaultStatus['configured'],
};

const browserReview = (id: string, rating: number, text: string, date: string): ReviewItem => ({
  id,
  rating,
  text,
  date,
  dateApproximate: false,
});

function fakeProvider() {
  const provider: AuditProvider = {
    businessTaskPost: vi.fn(
      async (...[, tasks]: Parameters<AuditProvider['businessTaskPost']>) => ({
        cost: 0,
        tasks: tasks.map((task, i) => ({
          id: `task-${i}`,
          statusCode: 20100,
          tag: task.tag,
          created: true,
        })),
      }),
    ),
    businessTaskGet: vi.fn(async (...[endpoint]: Parameters<AuditProvider['businessTaskGet']>) => ({
      ready: true as const,
      cost: endpoint === 'reviews' ? 0.0075 : 0.003,
      result:
        endpoint === 'reviews'
          ? {
              title: 'Padaria Lua',
              items: [
                {
                  review_id: 'dfs-review-1',
                  rating: { value: 5 },
                  timestamp: '2026-10-01 10:00:00 +00:00',
                  review_text: 'Pão quentinho',
                  profile_name: 'Reviewer From DataForSEO',
                },
              ],
            }
          : {
              items: [
                { post_text: 'Promo de pão', timestamp: '2026-11-01 10:00:00 +00:00', links: [] },
              ],
            },
    })),
  };
  return provider;
}

async function setup(opts: { vault?: VaultStatus | null } = {}) {
  const provider = fakeProvider();
  const audits = createAuditsModule({
    store: createMemoryAuditStore(),
    dataForSeo: async () => provider,
    alarms: { create: () => undefined, clear: () => undefined },
    now: () => NOW,
    newId: () => 'job1',
  });
  const session = createStorageArea();
  const toTab: BackgroundToContentMessage[] = [];
  const browserData = createBrowserDataModule({
    session,
    now: () => NOW,
    newId: () => 'set1',
    sendToTab: async (_tabId, message) => {
      toTab.push(message);
    },
    tab: async () => ({ place: { ...PLACE, reviewCount: 881 }, active: true, url: PLACE_URL }),
  });
  /** Like the real binding: the status record of the tab changed in storage.session. */
  const subscribeLoaded = (tabId: number, onChange: () => void) => {
    const listener = (changes: Record<string, unknown>) => {
      if (`loaded:${tabId}` in changes) onChange();
    };
    session.listeners.push(listener);
    return () => {
      session.listeners.splice(session.listeners.indexOf(listener), 1);
    };
  };
  await browserData.onReviewsLoaded(7, PLACE_URL, [
    browserReview('browser-1', 5, 'Pão fresco e café ótimo', '2026-11-01'),
    browserReview('browser-2', 2, 'Atendimento lento', '2026-09-10'),
  ]);
  await browserData.onPostsLoaded(7, PLACE_URL, [
    {
      date: '2026-11-10',
      dateApproximate: false,
      text: 'Novidade',
      hasLink: true,
      hasMedia: false,
    },
  ]);
  const route = createPageModules([audits.pageModule, browserData.pageModule]);
  const client = createModuleClient(async (m) => route(m));
  const download = vi.fn();
  const onReply = vi.fn();
  return {
    audits,
    provider,
    client,
    download,
    onReply,
    vault: opts.vault ?? VAULT,
    browserData,
    toTab,
    subscribeLoaded,
    route,
  };
}

const buttonByText = (text: string) =>
  [...(view?.container.querySelectorAll('button') ?? [])].find((b) => b.textContent === text) ??
  null;

/** The "Loaded in your browser" / "DataForSEO" choice: native radios. */
const sourceRadio = (source: 'browser' | 'dataforseo') =>
  view?.container.querySelector<HTMLInputElement>(`input[type=radio][value=${source}]`) ?? null;

const text = (selector: string) => view?.$(selector)?.textContent ?? '';

async function waitFor(check: () => boolean) {
  for (let i = 0; i < 50 && !check(); i++) {
    await act(async () => new Promise((r) => setTimeout(r, 10)));
  }
  expect(check()).toBe(true);
}

describe('ReviewsView', () => {
  it('shows the reviews loaded in the browser', async () => {
    const s = await setup();
    view = mount(
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={() => () => undefined}
        onReply={s.onReply}
        now={() => NOW}
      />,
    );
    await settle();
    expect(view.$('[data-testid=reviews-loaded-count]')?.textContent).toBe(
      '2 reviews loaded — scroll the reviews panel yourself to load more.',
    );
    expect(view.$('[data-testid=reviews-avg]')?.textContent).toContain('3.50');
    expect(view.$('[data-testid=reviews-answered]')?.textContent).toContain('0%');
    expect(view.$('[data-testid=volume-chart]')).not.toBeNull();
    expect(view.$('[data-testid=rating-chart]')).not.toBeNull();
    // Read in the browser: the user may save and export it, and is told what an export holds.
    expect(view.$('[data-testid=load-all-export-csv]')).not.toBeNull();
    expect(view.$('[data-testid=load-all-export-json]')).not.toBeNull();
    expect(view.container.textContent).toContain(
      'Saved sets and exports stay on this device and never include author names or photos.',
    );

    // Rating filter.
    await click(buttonByText('2★'));
    expect(view.$('[data-testid=reviews-filtered]')?.textContent).toBe(
      '1 of 2 reviews match the filters.',
    );
    await click(buttonByText('Reply with AI'));
    expect(s.onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 'browser-2', rating: 2 }));
  });

  it('"Load all reviews": starts on the click, shows live progress, Cancel and a clear final state', async () => {
    const s = await setup();
    view = mount(
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={s.subscribeLoaded}
        onReply={s.onReply}
        now={() => NOW}
      />,
    );
    await settle();
    const start = () => view?.$<HTMLButtonElement>('[data-testid=load-all-start]') ?? null;
    expect(start()?.textContent).toBe('Load all reviews (881 expected)');
    expect(view.container.textContent).toContain('until all are loaded or 2000 is reached');
    // Nothing is asked of the tab until the user clicks.
    expect(s.toTab).toEqual([]);
    expect(view.$('[data-testid=load-all-state]')).toBeNull();

    await click(start());
    expect(s.toTab).toEqual([
      { type: 'collect/start', kind: 'reviews', limit: 2000, expected: 881 },
    ]);
    expect(view.$('[data-testid=load-all-state]')?.getAttribute('data-status')).toBe('running');
    expect(start()?.disabled).toBe(true);

    // The tab reports as it scrolls; reviews arrive in batches.
    const progress = (
      status: 'running' | 'complete' | 'stopped',
      loaded: number,
      reason?: string,
    ) =>
      act(async () => {
        await s.browserData.onCollectProgress(7, {
          type: 'collect/progress',
          url: PLACE_URL,
          kind: 'reviews',
          status,
          loaded,
          expected: 881,
          ...(reason ? { reason: reason as 'cancelled' } : {}),
        });
      });
    await act(async () => {
      await s.browserData.onReviewsLoaded(
        7,
        PLACE_URL,
        Array.from({ length: 318 }, (_, i) =>
          browserReview(`more-${i}`, 4, `Texto ${i}`, '2026-08-01'),
        ),
      );
    });
    await progress('running', 320);
    // What the tab reports is read once the burst of changes has paused.
    await waitFor(() => text('[data-testid=load-all-progress]') === '320 of 881');
    expect(view.$('[data-testid=reviews-loaded-count]')?.textContent).toContain(
      '320 reviews loaded',
    );
    // The kit's progress bar: a `progressbar` role instead of a native `<progress>`.
    expect(
      view.$('[data-testid=load-all-state] [role=progressbar]')?.getAttribute('aria-valuenow'),
    ).toBe('320');
    // Saving and exporting wait for the load to stop.
    expect(view.$<HTMLButtonElement>('[data-testid=load-all-save]')?.disabled).toBe(true);

    await click(view.$('[data-testid=load-all-cancel]'));
    expect(s.toTab.at(-1)).toEqual({ type: 'collect/cancel', kind: 'reviews' });
    await progress('stopped', 320, 'cancelled');
    await waitFor(() => text('[data-testid=reviews-avg]').includes('4.00'));
    expect(view.$('[data-testid=load-all-state]')?.getAttribute('data-status')).toBe('stopped');
    expect(view.$('[data-testid=load-all-final]')?.textContent).toBe(
      'Stopped: 320 of 881 — you cancelled',
    );
    expect(view.$('[data-testid=load-all-cancel]')).toBeNull();
    // The list is read once the load stops.
    expect(view.$('[data-testid=reviews-avg]')?.textContent).toContain('4.00');

    // A second click continues; this time it completes.
    await click(start());
    expect(s.toTab.at(-1)).toMatchObject({ type: 'collect/start', kind: 'reviews' });
    await progress('complete', 881, 'all_loaded');
    await waitFor(() => text('[data-testid=load-all-final]').startsWith('Complete'));
    expect(view.$('[data-testid=load-all-final]')?.textContent).toBe(
      'Complete: 881 of 881 — everything the profile announces was loaded',
    );
  });

  it('saves the loaded set to the local history, shows it again, and exports CSV / JSON without author identity', async () => {
    const s = await setup();
    await s.browserData.onReviewsLoaded(7, PLACE_URL, [
      {
        ...browserReview('browser-3', 4, 'Pão de queijo ótimo', '2026-10-05'),
        localGuide: true,
        authorReviewCount: 12,
        // What a compromised page could try to smuggle in; the schema strips unknown keys upstream.
      },
    ]);
    view = mount(
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={s.subscribeLoaded}
        onReply={s.onReply}
        now={() => NOW}
      />,
    );
    await settle();
    await click(view.$('[data-testid=load-all-export-csv]'));
    const [csvName, csvText, csvType] = s.download.mock.calls.at(-1) as [string, string, string];
    expect(csvName).toMatch(/^reviews-padaria-lua-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csvType).toBe('text/csv;charset=utf-8');
    expect(csvText).toContain(
      'id,rating,date,date_approximate,text,has_text,photo_count,local_guide',
    );
    expect(csvText).toContain('browser-3,4,2026-10-05,false,Pão de queijo ótimo,true,,true,12,,');
    expect(csvText).not.toMatch(/author_name|photo_url|contrib/);

    await click(view.$('[data-testid=load-all-export-json]'));
    const [jsonName, jsonText, jsonType] = s.download.mock.calls.at(-1) as [string, string, string];
    expect(jsonName).toMatch(/\.json$/);
    expect(jsonType).toBe('application/json');
    const file = JSON.parse(jsonText) as { source: string; count: number; reviews: ReviewItem[] };
    expect(file).toMatchObject({ source: 'browser', kind: 'reviews', count: 3 });
    expect(Object.keys(file.reviews[2] ?? {}).sort()).toEqual(
      ['authorReviewCount', 'date', 'dateApproximate', 'id', 'localGuide', 'rating', 'text'].sort(),
    );

    await click(view.$('[data-testid=load-all-save]'));
    const rows = () => view?.container.querySelectorAll('[data-testid=load-all-saved] tbody tr');
    expect(rows()).toHaveLength(1);
    expect(rows()?.[0]?.textContent).toContain('2026-11-18');
    expect(rows()?.[0]?.textContent).toContain('3 / 881');
    expect(rows()?.[0]?.textContent).toContain('3.67');

    // The tab moves on; the saved set is still there to look at and export.
    await act(async () => {
      await s.browserData.onTabRemoved(7);
    });
    await waitFor(() => text('[data-testid=reviews-loaded-count]').includes('0 reviews loaded'));
    await click(buttonByText('View'));
    expect(view.$('[data-testid=load-all-viewing]')?.textContent).toContain(
      'Showing the set saved on 2026-11-18 (3).',
    );
    expect(view.$('[data-testid=reviews-avg]')?.textContent).toContain('3.67');
    await click(buttonByText('CSV'));
    expect((s.download.mock.calls.at(-1) as string[])[1]).toContain('browser-3,4,2026-10-05');
    await click(buttonByText('Back to this tab'));
    expect(view.$('[data-testid=load-all-viewing]')).toBeNull();
    expect(view.$('[data-testid=reviews-report]')).toBeNull();
    await click(buttonByText('Delete'));
    expect(view.$('[data-testid=load-all-saved]')).toBeNull();
  });

  it('shows nothing of the previous tab while another one is mid "Load all"', async () => {
    const s = await setup();
    await s.browserData.onReviewsLoaded(8, PLACE_URL, [
      browserReview('other-1', 1, 'Outro perfil', '2026-10-02'),
    ]);
    await s.client.browserData.collect(8, 'reviews');
    const render = (tabId: number) => (
      <ReviewsView
        tabId={tabId}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={s.subscribeLoaded}
        onReply={s.onReply}
        now={() => NOW}
      />
    );
    view = mount(render(7));
    await settle();
    expect(text('[data-testid=reviews-list]')).toContain('Atendimento lento');

    // Without a remount: the hook itself must drop what belongs to tab 7.
    view.rerender(render(8));
    expect(view.$('[data-testid=reviews-report]')).toBeNull();
    await settle();
    expect(view.$('[data-testid=load-all-state]')?.getAttribute('data-status')).toBe('running');
    expect(text('[data-testid=reviews-loaded-count]')).toContain('1 reviews loaded');
    expect(view.$('[data-testid=reviews-report]')).toBeNull();
    expect(view.container.textContent).not.toContain('Atendimento lento');
  });

  it('reads the loaded list once per burst of changes, and not at all when the count did not change', async () => {
    const s = await setup();
    const status = vi.spyOn(s.client.browserData, 'status');
    const reviews = vi.spyOn(s.client.browserData, 'reviews');
    let changed: () => void = () => undefined;
    const now = vi.fn(() => NOW);
    const render = () => (
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={(_tabId, onChange) => {
          changed = onChange;
          return () => undefined;
        }}
        onReply={s.onReply}
        now={now}
      />
    );
    view = mount(render());
    await settle();
    expect(status).toHaveBeenCalledTimes(1);
    expect(reviews).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 5; i++) changed();
    await waitFor(() => status.mock.calls.length === 2);
    await settle();
    expect(status).toHaveBeenCalledTimes(2);
    expect(reviews).toHaveBeenCalledTimes(1);

    // One more review in the tab: the list is read again.
    await s.browserData.onReviewsLoaded(7, PLACE_URL, [
      browserReview('browser-9', 5, 'Voltarei', '2026-11-05'),
    ]);
    changed();
    await waitFor(() => reviews.mock.calls.length === 2);
    await settle();
    expect(text('[data-testid=reviews-loaded-count]')).toContain('3 reviews loaded');

    // "Now" is read once per set of reviews, not on every render of the panel.
    const reads = now.mock.calls.length;
    for (let i = 0; i < 3; i++) view.rerender(render());
    await click(buttonByText('2★'));
    expect(now).toHaveBeenCalledTimes(reads);
  });

  it('filters by a top term', async () => {
    const s = await setup();
    view = mount(
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={() => () => undefined}
        onReply={s.onReply}
        now={() => NOW}
      />,
    );
    await settle();
    const term = view.$('[data-testid=reviews-terms] button');
    expect(term).not.toBeNull();
    await click(term);
    expect(view.$('[data-testid=reviews-filtered]')?.textContent).toMatch(/of 2 reviews/);
    await typeInto(view.$<HTMLInputElement>('input[name=term]'), 'lento');
    expect(view.$('[data-testid=reviews-filtered]')?.textContent).toBe(
      '1 of 2 reviews match the filters.',
    );
  });

  it('runs a DataForSEO audit: cost before, confirmation, polling, real cost, export', async () => {
    const s = await setup();
    view = mount(
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={() => () => undefined}
        onReply={s.onReply}
        now={() => NOW}
        pollMs={10}
      />,
    );
    await settle();
    await click(sourceRadio('dataforseo'));
    expect(view.$('[data-testid=audit-estimate]')?.textContent).toBe(
      '1 task(s) · estimated cost US$ 0.0075',
    );
    await click(buttonByText('Fetch from DataForSEO'));
    expect(s.provider.businessTaskPost).not.toHaveBeenCalled();
    expect(view.$('[data-testid=audit-confirm]')?.textContent).toContain('US$ 0.0075');
    await click(buttonByText('Confirm and start'));
    expect(s.provider.businessTaskPost).toHaveBeenCalledWith('reviews', [
      expect.objectContaining({ keyword: 'cid:42', depth: 100, languageCode: 'en' }),
    ]);
    expect(view.$('[data-testid=audit-job]')?.textContent).toContain('Waiting');

    // The alarm tick collects the result; the panel picks it up on its next poll.
    await s.audits.engine.poll();
    await waitFor(() => Boolean(view?.$('[data-testid=reviews-report]')));
    expect(view.$('[data-testid=audit-costs]')?.textContent).toBe(
      'Estimated US$ 0.0075 · real US$ 0.0075',
    );
    expect(view.$('[data-testid=reviews-list]')?.textContent).toContain('Pão quentinho');

    await click(buttonByText('Export JSON'));
    expect(s.download).toHaveBeenCalledTimes(1);
    const [name, text] = s.download.mock.calls[0] as [string, string];
    expect(name).toMatch(/^dataforseo-reviews-2026-11-18-job1\.json$/);
    const data = JSON.parse(text);
    expect(data.source).toBe('dataforseo');
    expect(text).toContain('dfs-review-1');
    for (const leaked of [
      'browser-1',
      'browser-2',
      'Atendimento lento',
      'Reviewer From DataForSEO',
    ]) {
      expect(text).not.toContain(leaked);
    }
    expect(view.$('[data-testid=audit-saved]')?.textContent).toContain('Saved results (1)');
  });

  it('polls a waiting audit one request at a time and stops once it is done', async () => {
    const s = await setup();
    // The answers to audits/get wait here, like a service worker that is slow to reply.
    const held: Array<() => void> = [];
    let asked = 0;
    const client = createModuleClient(async (m) => {
      const answer = await s.route(m);
      if ((m as { type: string }).type === 'audits/get') {
        asked += 1;
        await new Promise<void>((release) => held.push(release));
      }
      return answer;
    });
    view = mount(
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={() => () => undefined}
        onReply={s.onReply}
        now={() => NOW}
        pollMs={10}
      />,
    );
    await settle();
    await click(sourceRadio('dataforseo'));
    await click(buttonByText('Fetch from DataForSEO'));
    await click(buttonByText('Confirm and start'));
    const pause = () => act(async () => new Promise((r) => setTimeout(r, 50)));
    await waitFor(() => asked === 1);
    // Five intervals go by with the first answer still out: nothing else is asked.
    await pause();
    expect(asked).toBe(1);

    await s.audits.engine.poll();
    await act(async () => held.shift()!());
    await waitFor(() => {
      held.shift()?.();
      return Boolean(view?.$('[data-testid=reviews-report]'));
    });
    const total = asked;
    await pause();
    expect(asked).toBe(total);
  });

  it('asks for a DataForSEO key and links to the DataForSEO sign-up', async () => {
    const s = await setup({ vault: { ...VAULT, configured: [] } });
    view = mount(
      <ReviewsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={() => () => undefined}
        onReply={s.onReply}
        now={() => NOW}
      />,
    );
    await settle();
    await click(sourceRadio('dataforseo'));
    expect(view.container.textContent).toContain('Save a DataForSEO key');
    expect(buttonByText('Fetch from DataForSEO')?.hasAttribute('disabled')).toBe(true);
    // The way to get a key: the DataForSEO sign-up link, in a new tab.
    const signup = view.$<HTMLAnchorElement>('[data-testid="dataforseo-signup"]');
    expect(signup?.getAttribute('href')).toBe(DATAFORSEO_SIGNUP_URL);
    expect(signup?.getAttribute('target')).toBe('_blank');
    expect(signup?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(signup?.textContent).toContain('Get your DataForSEO API key');
  });
});

describe('PostsView', () => {
  it('parses up to 3 competitors as CIDs or names', () => {
    expect(parseCompetitors('123\ncid:456\n Padaria Sol \n\nExtra\nMore')).toEqual([
      { name: 'CID 123', cid: '123' },
      { name: 'CID 456', cid: '456' },
      { name: 'Padaria Sol' },
    ]);
  });

  it('shows loaded updates, then compares competitors with the summed cost', async () => {
    const s = await setup();
    view = mount(
      <PostsView
        tabId={7}
        place={PLACE}
        client={s.client}
        vault={s.vault}
        openOptions={() => undefined}
        download={s.download}
        subscribeLoaded={() => () => undefined}
        now={() => NOW}
        pollMs={10}
      />,
    );
    await settle();
    expect(view.$('[data-testid=posts-loaded-count]')?.textContent).toContain('1 updates loaded');
    expect(view.$('[data-testid=posts-days]')?.textContent).toContain('8');
    expect(view.$('[data-testid=posts-link]')?.textContent).toContain('100%');
    // Updates read in the browser can be loaded in full, saved and exported too.
    expect(view.$('[data-testid=load-all-posts] [data-testid=load-all-start]')?.textContent).toBe(
      'Load all posts',
    );
    await click(view.$('[data-testid=load-all-export-csv]'));
    expect(s.download).toHaveBeenCalledWith(
      expect.stringMatching(/^posts-padaria-lua-.*\.csv$/),
      expect.stringContaining('Novidade'),
      'text/csv;charset=utf-8',
    );

    await click(sourceRadio('dataforseo'));
    const area = view.$<HTMLTextAreaElement>('textarea[name=competitors]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(area, '777\nPadaria Sol');
      area?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // 3 businesses × (0.0015 + 2 × 0.00075) for 20 updates.
    expect(view.$('[data-testid=audit-estimate]')?.textContent).toBe(
      '3 task(s) · estimated cost US$ 0.0090',
    );
    await click(buttonByText('Fetch from DataForSEO'));
    await click(buttonByText('Confirm and start'));
    expect(s.provider.businessTaskPost).toHaveBeenCalledWith('updates', [
      expect.objectContaining({ keyword: 'cid:42', depth: 20 }),
      expect.objectContaining({ keyword: 'cid:777' }),
      expect.objectContaining({ keyword: 'Padaria Sol' }),
    ]);
    await s.audits.engine.poll();
    await waitFor(() => Boolean(view?.$('[data-testid=posts-comparison]')));
    expect(view.$('[data-testid=posts-comparison]')?.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(view.$('[data-testid=audit-costs]')?.textContent).toBe(
      'Estimated US$ 0.0090 · real US$ 0.0090',
    );
  });
});
