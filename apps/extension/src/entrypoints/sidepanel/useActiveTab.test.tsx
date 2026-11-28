// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, settle } from '@/test/react';

type Updated = (id: number, info: { url?: string; status?: string }) => void;

/** The parts of the browser the hook talks to. */
const fake = vi.hoisted(() => {
  const event = <L,>() => {
    const listeners: L[] = [];
    return {
      listeners,
      addListener: (l: L) => void listeners.push(l),
      removeListener: (l: L) => void listeners.splice(listeners.indexOf(l), 1),
    };
  };
  const state = { active: { id: 7, url: 'https://www.google.com/maps/place/A' } };
  return {
    state,
    query: vi.fn(async () => [state.active]),
    send: vi.fn(async () => undefined),
    onActivated: event<() => void>(),
    onUpdated: event<(id: number, info: { url?: string; status?: string }) => void>(),
    onChanged: event<() => void>(),
  };
});

vi.mock('wxt/browser', () => ({
  browser: {
    tabs: { query: fake.query, onActivated: fake.onActivated, onUpdated: fake.onUpdated },
    runtime: { sendMessage: fake.send },
    storage: { onChanged: fake.onChanged },
  },
}));

const { useActiveTab } = await import('./useActiveTab');

function Probe() {
  const { tabId, url } = useActiveTab();
  return <p data-testid="tab">{`${tabId}|${url}`}</p>;
}

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  fake.query.mockClear();
  fake.state.active = { id: 7, url: 'https://www.google.com/maps/place/A' };
});

const updated: Updated = (id, info) => fake.onUpdated.listeners.forEach((l) => l(id, info));
const shown = () => view!.$('[data-testid=tab]')?.textContent;

describe('useActiveTab', () => {
  it('reads the tab again for its own updates only, and on activation', async () => {
    view = mount(<Probe />);
    await settle();
    expect(shown()).toBe('7|https://www.google.com/maps/place/A');
    expect(fake.query).toHaveBeenCalledTimes(1);

    // Other tabs (of any window) loading or navigating: nothing is asked.
    await act(async () => {
      updated(8, { status: 'complete' });
      updated(9, { url: 'https://example.com/' });
      updated(8, { url: 'https://www.google.com/maps/place/Z' });
    });
    await settle();
    expect(fake.query).toHaveBeenCalledTimes(1);

    // The tab being followed moves on.
    fake.state.active = { id: 7, url: 'https://www.google.com/maps/place/B' };
    await act(async () => updated(7, { url: fake.state.active.url }));
    await settle();
    expect(fake.query).toHaveBeenCalledTimes(2);
    expect(shown()).toBe('7|https://www.google.com/maps/place/B');
    // A change that is neither a new address nor the end of a load is not one.
    await act(async () => updated(7, { status: 'loading' }));
    expect(fake.query).toHaveBeenCalledTimes(2);

    // The user switches tab: followed at once, and its own updates count from then on.
    fake.state.active = { id: 8, url: 'https://www.google.com/maps/place/Z' };
    await act(async () => fake.onActivated.listeners.forEach((l) => l()));
    await settle();
    expect(fake.query).toHaveBeenCalledTimes(3);
    expect(shown()).toBe('8|https://www.google.com/maps/place/Z');
    await act(async () => {
      updated(7, { status: 'complete' });
      updated(8, { status: 'complete' });
    });
    await settle();
    expect(fake.query).toHaveBeenCalledTimes(4);
  });
});
