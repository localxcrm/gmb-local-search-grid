import { describe, expect, it, vi } from 'vitest';
import { PING_REPLY, createContentMessenger, type RuntimeLike } from './messenger';

type Listener = Parameters<RuntimeLike['onMessage']['addListener']>[0];

function fakeRuntime() {
  const listeners = new Set<Listener>();
  const runtime: RuntimeLike = {
    id: 'our-extension',
    sendMessage: vi.fn(async () => ({ ok: true, data: null })),
    onMessage: {
      addListener: (cb) => listeners.add(cb),
      removeListener: (cb) => listeners.delete(cb),
    },
  };
  /** Delivers a message like `tabs.sendMessage` would; returns what was answered. */
  const deliver = (message: unknown, senderId = 'our-extension') => {
    const replies: unknown[] = [];
    for (const l of listeners) l(message, { id: senderId }, (r) => replies.push(r));
    return replies;
  };
  return { runtime, deliver, listeners };
}

describe('content messenger', () => {
  it('answers the service worker ping by itself while it is listening', () => {
    const { runtime, deliver, listeners } = fakeRuntime();
    const handler = vi.fn();
    // Not listening yet: nobody answers (the service worker reads that as "no content script").
    expect(deliver({ type: 'tab/ping' })).toEqual([]);
    const stop = createContentMessenger(runtime).listen(handler);
    expect(deliver({ type: 'tab/ping' })).toEqual([PING_REPLY]);
    expect(PING_REPLY).toEqual({ ok: true, data: { alive: true } });
    expect(handler).not.toHaveBeenCalled();
    stop();
    expect(listeners.size).toBe(0);
    expect(deliver({ type: 'tab/ping' })).toEqual([]);
  });

  it('hands other valid messages to the handler without answering, and ignores strangers', () => {
    const { runtime, deliver } = fakeRuntime();
    const handler = vi.fn();
    createContentMessenger(runtime).listen(handler);
    expect(deliver({ type: 'place/request' })).toEqual([]);
    expect(deliver({ type: 'list/open', name: 'Cafe', featureId: '0x1:0x2' })).toEqual([]);
    expect(handler.mock.calls.map((c) => c[0])).toEqual([
      { type: 'place/request' },
      { type: 'list/open', name: 'Cafe', featureId: '0x1:0x2' },
    ]);
    // Another extension, or garbage: no answer, no handler call.
    expect(deliver({ type: 'tab/ping' }, 'other-extension')).toEqual([]);
    expect(deliver({ type: 'list/open' })).toEqual([]);
    expect(deliver('ping')).toEqual([]);
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
