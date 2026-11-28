// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_IDLE_SCROLLS,
  OPEN_WAIT_STEP_MS,
  SCROLL_PAUSE_MAX_MS,
  SCROLL_PAUSE_MIN_MS,
  findPostCard,
  findReviewsTab,
  findScrollPane,
  startCollection,
  type CollectDeps,
  type CollectProgress,
} from './collector';

/** happy-dom has no layout: give an element the metrics of a scrollable pane. */
function makeScrollable(el: Element): void {
  (el as HTMLElement).style.overflowY = 'auto';
  Object.defineProperty(el, 'scrollHeight', { value: 2000, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 400, configurable: true });
}

const PROFILE = `
  <div role="main" aria-label="Results for x"><h1>Results</h1>
    <div role="tablist"><button role="tab" aria-label="Decoy tab outside the profile">Decoy</button></div>
  </div>
  <div role="main" aria-label="Padaria Lua">
    <h1>Padaria Lua</h1>
    <div role="tablist">
      <button role="tab" id="t-overview" aria-selected="true" aria-label="Overview of Padaria Lua">Overview</button>
      <button role="tab" id="t-reviews" aria-selected="false" aria-label="Reviews for Padaria Lua">Reviews</button>
      <button role="tab" id="t-about" aria-selected="false" aria-label="About Padaria Lua">About</button>
    </div>
    <div id="pane"><div id="list"></div>
      <button id="card" jsaction="pane.x.local-post">An update</button>
    </div>
  </div>
  <div id="viewer" role="dialog"><div id="viewer-pane"><div><button jsaction="pane.y.localPostExpanded.share"></button>An update</div></div></div>`;

/** A fake page: opening the tab renders the first page, each scroll to the end loads one more. */
function fakePage(opts: {
  total: number;
  pageSize?: number;
  tokens?: boolean;
  failAfter?: number;
}) {
  const pageSize = opts.pageSize ?? 10;
  const state = { loaded: 0, scrolls: 0, clicks: 0, hasMore: undefined as boolean | undefined };
  const load = () => {
    if (opts.failAfter !== undefined && state.loaded >= opts.failAfter) return;
    const next = Math.min(opts.total, state.loaded + pageSize);
    for (let i = state.loaded; i < next; i++) {
      const item = document.createElement('div');
      item.setAttribute('data-review-id', `r${i}`);
      document.getElementById('list')?.append(item);
    }
    state.loaded = next;
    if (opts.tokens) state.hasMore = next < opts.total;
  };
  document.getElementById('t-reviews')?.addEventListener('click', () => {
    state.clicks++;
    document.getElementById('t-reviews')?.setAttribute('aria-selected', 'true');
    load();
  });
  return { state, load };
}

function setup(page: ReturnType<typeof fakePage>, overrides: Partial<CollectDeps> = {}) {
  const reports: CollectProgress[] = [];
  const sleeps: number[] = [];
  const deps: CollectDeps = {
    doc: document,
    win: window,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
    measure: () => ({ loaded: page.state.loaded, hasMore: page.state.hasMore }),
    blocked: () => null,
    report: (p) => reports.push(p),
    scrollToEnd: () => {
      page.state.scrolls++;
      page.load();
    },
    ...overrides,
  };
  return { deps, reports, sleeps };
}

beforeEach(() => {
  document.body.innerHTML = PROFILE;
  makeScrollable(document.getElementById('pane')!);
  makeScrollable(document.getElementById('viewer-pane')!);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('finding what to open and scroll', () => {
  it('finds the Reviews tab of the profile by its label, in English or not', () => {
    expect(findReviewsTab(document)?.id).toBe('t-reviews');
    document.getElementById('t-reviews')?.setAttribute('aria-label', 'Avaliações de Padaria Lua');
    expect(findReviewsTab(document)?.id).toBe('t-reviews');
  });

  it('falls back to the position (second to last) in a language it does not know', () => {
    const labels = ['Přehled', 'Recenze', 'Informace'];
    document.querySelectorAll('[aria-label="Padaria Lua"] [role="tab"]').forEach((tab, i) => {
      tab.setAttribute('aria-label', labels[i] ?? '');
      tab.textContent = labels[i] ?? '';
    });
    expect(findReviewsTab(document)?.id).toBe('t-reviews');
    // Four tabs (e.g. Overview, Menu, Reviews, About): still the second to last.
    const menu = document.createElement('button');
    menu.setAttribute('role', 'tab');
    menu.textContent = 'Nabídka';
    document.getElementById('t-reviews')?.before(menu);
    expect(findReviewsTab(document)?.id).toBe('t-reviews');
  });

  it('finds no Reviews tab on a profile with only two tabs, and never a tab outside the profile', () => {
    document.getElementById('t-reviews')?.remove();
    for (const id of ['t-overview', 't-about']) {
      document.getElementById(id)?.setAttribute('aria-label', 'x');
    }
    expect(findReviewsTab(document)).toBeNull();
  });

  it('finds the first update card and the pane of the viewer (the last card)', () => {
    expect(findPostCard(document)?.id).toBe('card');
    expect(findScrollPane(document, window, 'posts')?.id).toBe('viewer-pane');
    // Reviews: the scrollable ancestor of the rendered reviews.
    expect(findScrollPane(document, window, 'reviews')).toBeNull();
    fakePage({ total: 5 }).load();
    expect(findScrollPane(document, window, 'reviews')?.id).toBe('pane');
  });
});

describe('scroll loop: stop conditions', () => {
  it('complete: the count reached what the profile announces', async () => {
    const page = fakePage({ total: 35 });
    const { deps, reports } = setup(page);
    const done = await startCollection({ kind: 'reviews', limit: 2000, expected: 35 }, deps).done;
    expect(done).toEqual({
      kind: 'reviews',
      status: 'complete',
      reason: 'all_loaded',
      loaded: 35,
      expected: 35,
    });
    expect(page.state.clicks).toBe(1);
    expect(page.state.scrolls).toBe(3); // 10 on open, then 3 scrolls: 20, 30, 35
    // Live progress, then exactly one final state.
    expect(reports.filter((r) => r.status === 'running').map((r) => r.loaded)).toEqual([0, 20, 30]);
    expect(reports.at(-1)).toEqual(done);
    expect(reports.filter((r) => r.status !== 'running')).toHaveLength(1);
  });

  it('complete: the page says there is no next page', async () => {
    const page = fakePage({ total: 25, tokens: true });
    const { deps } = setup(page);
    // The announced total is higher than what exists (e.g. hidden reviews).
    const done = await startCollection({ kind: 'reviews', limit: 2000, expected: 40 }, deps).done;
    expect(done).toMatchObject({ status: 'complete', reason: 'no_more_pages', loaded: 25 });
    expect(page.state.scrolls).toBe(2);
  });

  it('partial: stops at the limit', async () => {
    const page = fakePage({ total: 500 });
    const { deps } = setup(page);
    const done = await startCollection({ kind: 'reviews', limit: 30, expected: 500 }, deps).done;
    expect(done).toMatchObject({ status: 'partial', reason: 'limit', loaded: 30 });
    expect(page.state.scrolls).toBe(2);
  });

  it('partial: three scrolls in a row with nothing new, then it gives up for good', async () => {
    const page = fakePage({ total: 500, failAfter: 20 }); // the page stops answering at 20
    const { deps, sleeps } = setup(page);
    const done = await startCollection({ kind: 'reviews', limit: 2000, expected: 500 }, deps).done;
    expect(done).toMatchObject({ status: 'partial', reason: 'stalled', loaded: 20 });
    // One productive scroll (10 -> 20) and then exactly MAX_IDLE_SCROLLS fruitless ones.
    expect(page.state.scrolls).toBe(1 + MAX_IDLE_SCROLLS);
    const scrollsAtEnd = page.state.scrolls;
    await new Promise((r) => setTimeout(r, 20));
    expect(page.state.scrolls).toBe(scrollsAtEnd);
    expect(sleeps.length).toBeLessThan(10);
  });

  it('a productive scroll resets the idle counter', async () => {
    const page = fakePage({ total: 40 });
    let n = 0;
    const { deps } = setup(page, {
      scrollToEnd: () => {
        page.state.scrolls++;
        // Only every third scroll brings a page (slow network).
        if (++n % 3 === 0) page.load();
      },
    });
    const done = await startCollection({ kind: 'reviews', limit: 2000, expected: 40 }, deps).done;
    expect(done).toMatchObject({ status: 'complete', loaded: 40 });
    expect(page.state.scrolls).toBe(9);
  });

  it('stopped: the user cancels', async () => {
    const page = fakePage({ total: 500 });
    let handle: ReturnType<typeof startCollection> | null = null;
    const { deps } = setup(page, {
      scrollToEnd: () => {
        page.state.scrolls++;
        page.load();
        if (page.state.scrolls === 2) handle?.cancel();
      },
    });
    handle = startCollection({ kind: 'reviews', limit: 2000, expected: 500 }, deps);
    expect(await handle.done).toMatchObject({ status: 'stopped', reason: 'cancelled', loaded: 30 });
    expect(page.state.scrolls).toBe(2);
  });

  it('stopped: cancelled before the pane even opened', async () => {
    const page = fakePage({ total: 500 });
    const { deps } = setup(page);
    const handle = startCollection({ kind: 'reviews', limit: 2000 }, deps);
    handle.cancel();
    expect(await handle.done).toMatchObject({ status: 'stopped', reason: 'cancelled' });
    expect(page.state.scrolls).toBe(0);
  });

  it.each(['navigated', 'disabled'] as const)('stopped: the tab %s', async (reason) => {
    const page = fakePage({ total: 500 });
    const { deps } = setup(page, {
      blocked: () => (page.state.scrolls >= 2 ? reason : null),
    });
    const done = await startCollection({ kind: 'reviews', limit: 2000, expected: 500 }, deps).done;
    expect(done).toMatchObject({ status: 'stopped', reason, loaded: 30 });
    expect(page.state.scrolls).toBe(2);
  });

  it('error: the profile has no reviews tab; nothing is clicked or scrolled', async () => {
    document.querySelector('[aria-label="Padaria Lua"] [role="tablist"]')?.remove();
    const page = fakePage({ total: 10 });
    const { deps, sleeps } = setup(page);
    const done = await startCollection({ kind: 'reviews', limit: 2000 }, deps).done;
    expect(done).toMatchObject({ status: 'error', reason: 'not_found', loaded: 0 });
    expect(page.state.scrolls).toBe(0);
    expect(sleeps).toEqual([]);
  });

  it('error: the tab opens but no pane ever renders; it waits a bounded time and stops', async () => {
    const page = fakePage({ total: 0 });
    const { deps, sleeps } = setup(page);
    const done = await startCollection({ kind: 'reviews', limit: 2000 }, deps).done;
    expect(done).toMatchObject({ status: 'error', reason: 'not_found' });
    expect(page.state.clicks).toBe(1);
    expect(page.state.scrolls).toBe(0);
    expect(sleeps.every((ms) => ms === OPEN_WAIT_STEP_MS)).toBe(true);
    expect(sleeps.length).toBeLessThanOrEqual(12);
  });

  it('already complete: answers at once without clicking or scrolling', async () => {
    const page = fakePage({ total: 10, tokens: true });
    page.load();
    const { deps } = setup(page);
    const done = await startCollection({ kind: 'reviews', limit: 2000 }, deps).done;
    expect(done).toMatchObject({ status: 'complete', reason: 'no_more_pages', loaded: 10 });
    expect(page.state.clicks).toBe(0);
    expect(page.state.scrolls).toBe(0);
  });

  it('does not click a Reviews tab that is already selected', async () => {
    const page = fakePage({ total: 20 });
    page.load();
    document.getElementById('t-reviews')?.setAttribute('aria-selected', 'true');
    const { deps } = setup(page);
    const done = await startCollection({ kind: 'reviews', limit: 2000, expected: 20 }, deps).done;
    expect(done).toMatchObject({ status: 'complete', loaded: 20 });
    expect(page.state.clicks).toBe(0);
  });

  it('a throwing dependency ends in an error state instead of an unhandled rejection', async () => {
    const page = fakePage({ total: 20 });
    const { deps } = setup(page, {
      measure: () => {
        throw new Error('boom');
      },
    });
    expect(await startCollection({ kind: 'reviews', limit: 10 }, deps).done).toMatchObject({
      status: 'error',
      reason: 'failed',
    });
  });
});

describe('scroll loop: updates', () => {
  it('opens the viewer by clicking the first update card and scrolls the viewer pane', async () => {
    const state = { loaded: 3, hasMore: true as boolean | undefined, scrolled: [] as string[] };
    let cardClicks = 0;
    // Real layout: the viewer only exists after the card is clicked.
    const viewerPane = document.getElementById('viewer-pane')!;
    const viewerHtml = viewerPane.innerHTML;
    viewerPane.innerHTML = '';
    document.getElementById('card')?.addEventListener('click', () => {
      cardClicks++;
      viewerPane.innerHTML = viewerHtml;
    });
    const reports: CollectProgress[] = [];
    const done = await startCollection(
      { kind: 'posts', limit: 300 },
      {
        doc: document,
        win: window,
        sleep: async () => undefined,
        random: () => 0,
        measure: () => ({ loaded: state.loaded, hasMore: state.hasMore }),
        blocked: () => null,
        report: (p) => reports.push(p),
        scrollToEnd: (el) => {
          state.scrolled.push(el.id);
          state.loaded += 4;
          state.hasMore = false;
        },
      },
    ).done;
    expect(cardClicks).toBe(1);
    expect(state.scrolled).toEqual(['viewer-pane']);
    expect(done).toEqual({ kind: 'posts', status: 'complete', reason: 'no_more_pages', loaded: 7 });
  });

  const postDeps = (state: {
    loaded: number;
    hasMore: boolean | undefined;
    scrolled: string[];
  }) => ({
    doc: document,
    win: window,
    sleep: async () => undefined,
    random: () => 0,
    measure: () => ({ loaded: state.loaded, hasMore: state.hasMore }),
    blocked: () => null,
    report: () => undefined,
    scrollToEnd: (el: Element) => {
      state.scrolled.push(el.id);
      state.loaded += 4;
      state.hasMore = false;
    },
  });

  it('uses a viewer that is already open: the card is gone and nothing is clicked', async () => {
    const state = { loaded: 10, hasMore: true as boolean | undefined, scrolled: [] as string[] };
    document.getElementById('card')?.remove();
    const done = await startCollection({ kind: 'posts', limit: 300 }, postDeps(state)).done;
    expect(state.scrolled).toEqual(['viewer-pane']);
    expect(done).toMatchObject({ status: 'complete', reason: 'no_more_pages', loaded: 14 });
  });

  it('on another tab of the profile (after loading reviews): selects Overview, then opens the card', async () => {
    const state = { loaded: 10, hasMore: true as boolean | undefined, scrolled: [] as string[] };
    const viewerPane = document.getElementById('viewer-pane')!;
    const viewerHtml = viewerPane.innerHTML;
    viewerPane.innerHTML = '';
    const card = document.getElementById('card')!;
    const holder = card.parentElement!;
    card.remove();
    const overview = document.getElementById('t-overview')!;
    overview.setAttribute('aria-selected', 'false');
    document.getElementById('t-reviews')!.setAttribute('aria-selected', 'true');
    const clicks: string[] = [];
    overview.addEventListener('click', () => {
      clicks.push('overview');
      overview.setAttribute('aria-selected', 'true');
      holder.append(card);
    });
    card.addEventListener('click', () => {
      clicks.push('card');
      viewerPane.innerHTML = viewerHtml;
    });
    const done = await startCollection({ kind: 'posts', limit: 300 }, postDeps(state)).done;
    expect(clicks).toEqual(['overview', 'card']);
    expect(state.scrolled).toEqual(['viewer-pane']);
    expect(done).toMatchObject({ status: 'complete', loaded: 14 });
  });

  it('never clicks the card after a cancel or a navigation during the wait for it', async () => {
    for (const how of ['cancel', 'navigate'] as const) {
      document.body.innerHTML = PROFILE;
      const state = { loaded: 0, hasMore: undefined, scrolled: [] as string[] };
      document.getElementById('viewer')!.remove();
      const card = document.getElementById('card')!;
      const holder = card.parentElement!;
      card.remove();
      const overview = document.getElementById('t-overview')!;
      overview.setAttribute('aria-selected', 'false');
      let cardClicks = 0;
      card.addEventListener('click', () => cardClicks++);
      let navigated = false;
      let sleeps = 0;
      const handle: { current?: ReturnType<typeof startCollection> } = {};
      handle.current = startCollection(
        { kind: 'posts', limit: 300 },
        {
          ...postDeps(state),
          blocked: () => (navigated ? 'navigated' : null),
          sleep: async () => {
            // While waiting for the Overview tab to render: the user cancels or
            // opens another profile, whose own update card then shows up.
            if (++sleeps !== 2) return;
            if (how === 'cancel') handle.current?.cancel();
            else navigated = true;
            holder.append(card);
          },
        },
      );
      expect(await handle.current.done).toMatchObject({
        status: 'stopped',
        reason: how === 'cancel' ? 'cancelled' : 'navigated',
      });
      expect(cardClicks).toBe(0);
      expect(sleeps).toBe(2);
    }
  });

  it('error when the profile shows no update card', async () => {
    document
      .querySelectorAll('[jsaction*="local-post"], [jsaction*="localPostExpanded"]')
      .forEach((el) => el.remove());
    const page = fakePage({ total: 0 });
    const { deps } = setup(page);
    expect(await startCollection({ kind: 'posts', limit: 300 }, deps).done).toMatchObject({
      status: 'error',
      reason: 'not_found',
    });
  });
});

describe('scroll loop: pauses', () => {
  it('pauses a random 700 to 1500 ms between scrolls', async () => {
    for (const [random, expected] of [
      [0, SCROLL_PAUSE_MIN_MS],
      [0.5, 1100],
      [0.999999, SCROLL_PAUSE_MAX_MS - 1],
    ] as const) {
      document.body.innerHTML = PROFILE;
      makeScrollable(document.getElementById('pane')!);
      const page = fakePage({ total: 40 });
      const { deps, sleeps } = setup(page, { random: () => random });
      await startCollection({ kind: 'reviews', limit: 2000, expected: 40 }, deps).done;
      const pauses = sleeps.filter((ms) => ms !== OPEN_WAIT_STEP_MS);
      expect(pauses).toEqual([expected, expected, expected]);
      for (const ms of pauses) {
        expect(ms).toBeGreaterThanOrEqual(700);
        expect(ms).toBeLessThan(1500);
      }
    }
  });

  it('with real timers faked: never scrolls twice within the pause', async () => {
    vi.useFakeTimers();
    const page = fakePage({ total: 500 });
    const { deps } = setup(page, {
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      random: () => 0, // 700 ms, the shortest pause
    });
    const handle = startCollection({ kind: 'reviews', limit: 2000, expected: 500 }, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(page.state.clicks).toBe(1);
    expect(page.state.scrolls).toBe(0); // waiting for the pane to render

    await vi.advanceTimersByTimeAsync(OPEN_WAIT_STEP_MS);
    expect(page.state.scrolls).toBe(1);
    await vi.advanceTimersByTimeAsync(SCROLL_PAUSE_MIN_MS - 1);
    expect(page.state.scrolls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(page.state.scrolls).toBe(2);
    await vi.advanceTimersByTimeAsync(10 * SCROLL_PAUSE_MIN_MS);
    expect(page.state.scrolls).toBe(12);

    // Cancel: at most the scroll already scheduled happens, then silence.
    handle.cancel();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(page.state.scrolls).toBe(12);
    expect(await handle.done).toMatchObject({ status: 'stopped', reason: 'cancelled' });
    expect(vi.getTimerCount()).toBe(0);
  });
});
