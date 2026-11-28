// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routeKey } from '../urls';
import { createRouteWatcher } from './route-watcher';

const BASE =
  'https://www.google.com/maps/place/Alpha+Bakery/@-23.5,-46.6,15z/data=!3m1!4b1!4m6!3m5!1s0xabc:0x123';

describe('routeKey', () => {
  it('ignores map panning and zoom', () => {
    expect(routeKey(BASE)).toBe(routeKey(BASE.replace('@-23.5,-46.6,15z', '@-23.6,-46.7,17z')));
  });

  it('changes when another place, search or query is opened', () => {
    const other = BASE.replace('Alpha+Bakery', 'Beta+Cafe').replace('0x123', '0x456');
    expect(routeKey(other)).not.toBe(routeKey(BASE));
    expect(routeKey(BASE.replace('0x123', '0x999'))).not.toBe(routeKey(BASE));
    expect(routeKey('https://www.google.com/maps/search/pizza/@1,2,3z')).toBe(
      routeKey('https://www.google.com/maps/search/pizza/@5,6,7z'),
    );
    expect(routeKey('https://www.google.com/search?q=a&tbm=lcl')).not.toBe(
      routeKey('https://www.google.com/search?q=b&tbm=lcl'),
    );
    expect(routeKey('https://www.google.com/maps/@1,2,3z')).toBe(
      routeKey('https://www.google.com/maps/@4,5,6z'),
    );
  });
});

describe('createRouteWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', BASE);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const flushObservers = () => Promise.resolve();

  it('reports SPA navigation detected through DOM mutations, once per change', async () => {
    const onRouteChange = vi.fn();
    const watcher = createRouteWatcher({ win: window, onRouteChange, delayMs: 200 });

    // Map panning: URL changes but the route does not.
    window.history.pushState(null, '', BASE.replace('15z', '16z'));
    document.body.append(document.createElement('div'));
    await flushObservers();
    vi.advanceTimersByTime(250);
    expect(onRouteChange).not.toHaveBeenCalled();

    const next = 'https://www.google.com/maps/place/Beta+Cafe/@1,2,15z';
    window.history.pushState(null, '', next);
    for (let i = 0; i < 20; i++) document.body.append(document.createElement('span'));
    await flushObservers();
    vi.advanceTimersByTime(250);
    expect(onRouteChange).toHaveBeenCalledExactlyOnceWith(next, BASE.replace('15z', '16z'));
    watcher.stop();
  });

  it('coalesces constant mutations instead of starving the check', async () => {
    const onRouteChange = vi.fn();
    const watcher = createRouteWatcher({ win: window, onRouteChange, delayMs: 200 });
    window.history.pushState(null, '', 'https://www.google.com/maps/search/pizza/');
    for (let t = 0; t < 10; t++) {
      document.body.append(document.createElement('i'));
      await flushObservers();
      vi.advanceTimersByTime(50);
    }
    expect(onRouteChange).toHaveBeenCalledOnce();
    watcher.stop();
  });

  it('reacts to popstate and stops cleanly', () => {
    const onRouteChange = vi.fn();
    const watcher = createRouteWatcher({ win: window, onRouteChange, delayMs: 100 });
    window.history.pushState(null, '', 'https://www.google.com/search?q=x&tbm=lcl');
    window.dispatchEvent(new PopStateEvent('popstate'));
    vi.advanceTimersByTime(150);
    expect(onRouteChange).toHaveBeenCalledOnce();

    watcher.stop();
    window.history.pushState(null, '', 'https://www.google.com/search?q=y&tbm=lcl');
    window.dispatchEvent(new PopStateEvent('popstate'));
    vi.advanceTimersByTime(150);
    expect(onRouteChange).toHaveBeenCalledOnce();
  });

  it('without its own observer, checks when the caller says the page changed', async () => {
    const onRouteChange = vi.fn();
    const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
    const watcher = createRouteWatcher({
      win: window,
      onRouteChange,
      delayMs: 200,
      observeDom: false,
    });
    expect(observe).not.toHaveBeenCalled();
    observe.mockRestore();
    const next = 'https://www.google.com/maps/place/Beta+Cafe/@1,2,15z';
    window.history.pushState(null, '', next);
    document.body.append(document.createElement('div'));
    await flushObservers();
    vi.advanceTimersByTime(250);
    expect(onRouteChange).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) watcher.notify();
    vi.advanceTimersByTime(250);
    expect(onRouteChange).toHaveBeenCalledExactlyOnceWith(next, BASE);
    watcher.stop();
    window.history.pushState(null, '', BASE);
    watcher.notify();
    vi.advanceTimersByTime(250);
    expect(onRouteChange).toHaveBeenCalledOnce();
  });

  it('checkNow reports immediately', () => {
    const onRouteChange = vi.fn();
    const watcher = createRouteWatcher({ win: window, onRouteChange });
    window.history.pushState(null, '', 'https://www.google.com/maps/place/Gamma/');
    watcher.checkNow();
    expect(onRouteChange).toHaveBeenCalledOnce();
    watcher.stop();
  });
});
