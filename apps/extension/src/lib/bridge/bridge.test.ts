// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectPageKind } from '../urls';
import { BRIDGE_READY_EVENT, BRIDGE_SOURCE, MAX_BRIDGE_BODY_CHARS, captureKind } from './constants';
import {
  acceptBridgeMessage,
  acceptPortMessage,
  createNonce,
  setBridgeCaptureEnabled,
  startBridgeReceiver,
  type BridgePayload,
} from './isolated';
import { installNetworkHooks, startMainWorldBridge } from './main-hooks';

const NONCE = 'a'.repeat(32);
const WIN = { tag: 'this-window' };
const PLACE_URL = 'https://www.google.com/maps/preview/place?authuser=0&pb=x';

function event(data: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  return {
    source: WIN,
    origin: 'https://www.google.com',
    data: {
      source: BRIDGE_SOURCE,
      nonce: NONCE,
      kind: 'response',
      url: PLACE_URL,
      body: '[1]',
      ...data,
    },
    ...overrides,
  };
}

describe('captureKind', () => {
  it('matches only whitelisted same-origin Google endpoints', () => {
    expect(captureKind(PLACE_URL)).toBe('place');
    expect(captureKind('/maps/preview/place?pb=1')).toBe('place');
    expect(captureKind('https://www.google.com/search?tbm=map&q=x')).toBe('search');
    expect(captureKind('https://www.google.com/search?tbm=lcl&q=x')).toBe('search');
    expect(captureKind('https://www.google.com/maps/rpc/listugcposts?pb=1')).toBe('any');
    expect(captureKind('https://www.google.com/search?q=x')).toBeNull();
    expect(captureKind('https://www.google.com/gen_204?x')).toBeNull();
    expect(captureKind('https://evil.example/maps/preview/place')).toBeNull();
    expect(captureKind('https://maps.googleapis.com/maps/preview/place')).toBeNull();
    expect(captureKind(`${PLACE_URL}${'x'.repeat(5000)}`)).toBeNull();
  });

  it('ends a prefix at a segment boundary', () => {
    expect(captureKind('/maps/preview/place')).toBe('place');
    expect(captureKind('/maps/preview/place/x?pb=1')).toBe('place');
    expect(captureKind('/maps/preview/entity?pb=1')).toBe('place');
    expect(captureKind('/maps/preview/review/listentitiesreviews?pb=1')).toBe('any');
    for (const path of [
      '/maps/preview/placeXyz?pb=1',
      '/maps/preview/places',
      '/maps/preview/entitylist/get?pb=1',
      '/maps/preview/localpostsfoo',
      '/maps/preview/searchbox',
      '/maps/preview/reviews',
      '/maps/preview/place%2Fx',
    ]) {
      expect(captureKind(path), path).toBeNull();
    }
  });

  it('reads no legacy RPC besides the reviews list', () => {
    for (const path of [
      '/maps/rpc/foo',
      '/maps/rpc/',
      '/maps/rpc/vp?pb=1',
      '/maps/rpc/listugcposts/extra',
      '/maps/rpc/listugcpostsx',
    ]) {
      expect(captureKind(path), path).toBeNull();
    }
  });

  it('agrees with detectPageKind on what the Local Finder is', () => {
    const base = 'https://www.google.com/search?q=bakery';
    for (const query of ['&tbm=lcl', '&udm=1']) {
      expect(detectPageKind(`${base}${query}`), query).toBe('local_finder');
      expect(captureKind(`${base}${query}`), query).toBe('search');
    }
    // Other result types (udm=2 is image search) are neither.
    for (const query of ['', '&udm=2', '&udm=14', '&udm=', '&udm=11', '&tbm=isch']) {
      expect(detectPageKind(`${base}${query}`), query).toBe('serp_pack');
      expect(captureKind(`${base}${query}`), query).toBeNull();
    }
  });

  it('observes the updates endpoint', () => {
    expect(captureKind('/maps/preview/localposts?authuser=0&hl=en&pb=!1m2')).toBe('any');
  });

  it('observes batchexecute only when every rpc id is the reviews one', () => {
    const be = 'https://www.google.com/maps/_/MapsWizUi/data/batchexecute';
    expect(captureKind(`${be}?rpcids=qv9Egd&source-path=%2Fmaps%2Fplace%2FX&hl=en`)).toBe('any');
    expect(captureKind(`${be}?rpcids=qv9Egd,qv9Egd`)).toBe('any');
    expect(captureKind(`${be}?rpcids=qv9Egd%2Cqv9Egd`)).toBe('any');
    for (const query of [
      '',
      '?hl=en',
      '?rpcids=',
      '?rpcids=OtherRpc',
      '?rpcids=qv9Egd,OtherRpc',
      '?rpcids=OtherRpc%2Cqv9Egd',
      '?rpcids=qv9Egd&rpcids=OtherRpc',
      '?rpcids=qv9Egd,',
      '?rpcids=QV9EGD',
      '?RPCIDS=qv9Egd',
    ]) {
      expect(captureKind(`${be}${query}`), query).toBeNull();
    }
    // Same path under another app or with a suffix is not the Maps endpoint.
    expect(captureKind(`${be}/extra?rpcids=qv9Egd`)).toBeNull();
    expect(captureKind('/_/OtherUi/data/batchexecute?rpcids=qv9Egd')).toBeNull();
  });
});

describe('acceptBridgeMessage', () => {
  const expected = { window: WIN, nonce: NONCE };

  it('accepts a well-formed message', () => {
    expect(acceptBridgeMessage(event({}), expected)).toEqual({
      url: PLACE_URL,
      body: '[1]',
      kind: 'place',
    });
  });

  it('drops a wrong or missing nonce', () => {
    expect(acceptBridgeMessage(event({ nonce: 'b'.repeat(32) }), expected)).toBeNull();
    expect(acceptBridgeMessage(event({ nonce: undefined }), expected)).toBeNull();
  });

  it('drops other origins and other windows', () => {
    expect(acceptBridgeMessage(event({}, { origin: 'https://evil.example' }), expected)).toBeNull();
    expect(acceptBridgeMessage(event({}, { origin: 'null' }), expected)).toBeNull();
    expect(acceptBridgeMessage(event({}, { source: {} }), expected)).toBeNull();
  });

  it('drops oversized payloads and non-whitelisted URLs', () => {
    const big = 'x'.repeat(MAX_BRIDGE_BODY_CHARS + 1);
    expect(acceptBridgeMessage(event({ body: big }), expected)).toBeNull();
    expect(acceptBridgeMessage(event({ url: 'https://www.google.com/log' }), expected)).toBeNull();
  });

  it('drops malformed data', () => {
    for (const data of [null, 'string', { source: 'other' }, { source: BRIDGE_SOURCE, body: 1 }]) {
      expect(
        acceptBridgeMessage({ source: WIN, origin: 'https://www.google.com', data }, expected),
      ).toBeNull();
    }
    expect(acceptBridgeMessage(event({ kind: 'request' }), expected)).toBeNull();
  });

  it('accepts port messages on the capture list only', () => {
    expect(acceptPortMessage({ type: 'response', url: PLACE_URL, body: '[1]' })).toEqual({
      url: PLACE_URL,
      body: '[1]',
      kind: 'place',
    });
    const big = 'x'.repeat(MAX_BRIDGE_BODY_CHARS + 1);
    for (const data of [
      null,
      'string',
      { type: 'hello', nonce: NONCE },
      { type: 'response', url: PLACE_URL },
      { type: 'response', url: PLACE_URL, body: '' },
      { type: 'response', url: PLACE_URL, body: big },
      { type: 'response', url: 'https://www.google.com/log', body: '[1]' },
      { type: 'response', url: 'https://evil.example/maps/preview/place', body: '[1]' },
    ]) {
      expect(acceptPortMessage(data)).toBeNull();
    }
  });

  it('creates 128-bit hex nonces', () => {
    const a = createNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(createNonce()).not.toBe(a);
  });
});

class FakeXhr {
  status = 0;
  responseType = '';
  responseText = '';
  private listeners: Array<() => void> = [];
  open(_method: string, _url: string) {}
  send() {}
  addEventListener(_type: string, cb: () => void) {
    this.listeners.push(cb);
  }
  finish(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    for (const cb of this.listeners) cb();
  }
}

function hookWindow(responses: Record<string, Response>) {
  const calls: string[] = [];
  const args: unknown[][] = [];
  const win = {
    location: { href: 'https://www.google.com/maps/place/x' },
    fetch: (async (...fetchArgs: [RequestInfo | URL, RequestInit?]) => {
      args.push(fetchArgs);
      const input = fetchArgs[0];
      const url = input instanceof Request ? input.url : String(input);
      calls.push(url);
      return responses[url]?.clone() ?? new Response('', { status: 404 });
    }) as typeof fetch,
    XMLHttpRequest: FakeXhr as unknown as typeof XMLHttpRequest,
  };
  return { win, calls, args };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('installNetworkHooks', () => {
  it('forwards whitelisted fetch bodies without altering the response', async () => {
    const { win, calls } = hookWindow({
      [PLACE_URL]: new Response(")]}'\n[1]", { status: 200 }),
      'https://www.google.com/log': new Response('nope', { status: 200 }),
    });
    const emit = vi.fn();
    const restore = installNetworkHooks(win, emit);
    const res = await win.fetch(PLACE_URL);
    expect(await res.text()).toBe(")]}'\n[1]");
    await win.fetch('https://www.google.com/log');
    await flush();
    expect(emit).toHaveBeenCalledExactlyOnceWith({ url: PLACE_URL, body: ")]}'\n[1]" });
    expect(calls).toEqual([PLACE_URL, 'https://www.google.com/log']);
    restore();
  });

  it('observes a POST (batchexecute reviews) without touching the request', async () => {
    const url =
      'https://www.google.com/maps/_/MapsWizUi/data/batchexecute?rpcids=qv9Egd&source-path=%2Fmaps%2Fplace%2Fx';
    const other = 'https://www.google.com/maps/_/MapsWizUi/data/batchexecute?rpcids=OtherRpc';
    const body = ')]}\'\n\n25\n[["wrb.fr","qv9Egd","[1]"]]\n';
    const { win, args } = hookWindow({
      [url]: new Response(body, { status: 200 }),
      [other]: new Response('secret other rpc', { status: 200 }),
    });
    const original = win.fetch;
    const emit = vi.fn();
    const restore = installNetworkHooks(win, emit);

    const init: RequestInit = {
      method: 'POST',
      body: 'f.req=%5B%5D&at=token',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      credentials: 'include',
    };
    const frozen = JSON.stringify(init);
    const res = await win.fetch(url, init);
    // The page still reads its own response; ours came from a clone.
    expect(res.bodyUsed).toBe(false);
    expect(await res.text()).toBe(body);
    // Relative URL and a Request object are matched the same way.
    const request = new Request(url, { method: 'POST', body: 'f.req=x' });
    await win.fetch(request);
    await win.fetch(other, init);
    await flush();

    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenNthCalledWith(1, { url, body });
    expect(JSON.stringify(emit.mock.calls)).not.toContain('secret other rpc');
    // Arguments reach the real fetch untouched: same objects, same content, same count.
    expect(args).toHaveLength(3);
    expect(args[0]?.[0]).toBe(url);
    expect(args[0]?.[1]).toBe(init);
    expect(JSON.stringify(init)).toBe(frozen);
    expect(args[1]).toEqual([request]);
    expect(request.bodyUsed).toBe(false);
    restore();
    expect(win.fetch).toBe(original);
  });

  it('skips failed and oversized fetch responses', async () => {
    const failed = 'https://www.google.com/maps/preview/localposts?pb=1';
    const huge = 'https://www.google.com/maps/preview/localposts?pb=2';
    const { win } = hookWindow({
      [failed]: new Response('error page', { status: 500 }),
      [huge]: new Response('x', {
        status: 200,
        headers: { 'content-length': String(MAX_BRIDGE_BODY_CHARS + 1) },
      }),
    });
    const emit = vi.fn();
    installNetworkHooks(win, emit);
    await win.fetch(failed);
    await win.fetch(huge);
    await flush();
    expect(emit).not.toHaveBeenCalled();
  });

  it('stops reading a chunked body once it is past the limit', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(1024 * 1024));
    let pulls = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        // Endless body with no content-length.
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const page = { ok: true, headers: new Headers(), clone: () => ({ body: stream }) };
    const win = {
      location: { href: 'https://www.google.com/maps/place/x' },
      fetch: (async () => page) as unknown as typeof fetch,
      XMLHttpRequest: FakeXhr as unknown as typeof XMLHttpRequest,
    };
    const emit = vi.fn();
    installNetworkHooks(win, emit);
    expect(await win.fetch(PLACE_URL)).toBe(page);
    await vi.waitFor(() => expect(cancelled).toBe(true));
    expect(emit).not.toHaveBeenCalled();
    expect(pulls).toBeLessThanOrEqual(8);
  });

  it('reads a chunked body under the limit, multi-byte characters included', async () => {
    const bytes = new TextEncoder().encode('["São João ☕"]');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Split inside a multi-byte character.
        controller.enqueue(bytes.slice(0, 5));
        controller.enqueue(bytes.slice(5));
        controller.close();
      },
    });
    const page = { ok: true, headers: new Headers(), clone: () => ({ body: stream }) };
    const win = {
      location: { href: 'https://www.google.com/maps/place/x' },
      fetch: (async () => page) as unknown as typeof fetch,
      XMLHttpRequest: FakeXhr as unknown as typeof XMLHttpRequest,
    };
    const emit = vi.fn();
    installNetworkHooks(win, emit);
    await win.fetch(PLACE_URL);
    await vi.waitFor(() => expect(emit).toHaveBeenCalled());
    expect(emit).toHaveBeenCalledExactlyOnceWith({ url: PLACE_URL, body: '["São João ☕"]' });
  });

  it('reads nothing while inactive, even for a request already in flight', async () => {
    const clone = vi.fn(() => new Response('[1]'));
    const page = { ok: true, headers: new Headers(), clone };
    let release: (value: unknown) => void = () => undefined;
    const held = new Promise((resolve) => (release = resolve));
    const win = {
      location: { href: 'https://www.google.com/maps/place/x' },
      fetch: (async () => {
        await held;
        return page;
      }) as unknown as typeof fetch,
      XMLHttpRequest: FakeXhr as unknown as typeof XMLHttpRequest,
    };
    const emit = vi.fn();
    let active = true;
    installNetworkHooks(win, emit, () => active);
    const inFlight = win.fetch(PLACE_URL);
    active = false;
    release(undefined);
    await inFlight;
    await win.fetch(PLACE_URL);
    await flush();
    expect(clone).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('forwards whitelisted XHR text bodies only on success', () => {
    const { win } = hookWindow({});
    const emit = vi.fn();
    installNetworkHooks(win, emit);
    const ok = new win.XMLHttpRequest() as unknown as FakeXhr;
    ok.open('GET', '/search?tbm=map&q=x');
    ok.send();
    ok.finish(200, '[2]');
    const failed = new win.XMLHttpRequest() as unknown as FakeXhr;
    failed.open('GET', '/search?tbm=map&q=x');
    failed.send();
    failed.finish(500, 'err');
    const other = new win.XMLHttpRequest() as unknown as FakeXhr;
    other.open('GET', '/gen_204');
    other.send();
    other.finish(200, 'x');
    expect(emit).toHaveBeenCalledExactlyOnceWith({
      url: 'https://www.google.com/search?tbm=map&q=x',
      body: '[2]',
    });
  });
});

/**
 * happy-dom drops the transfer list of `window.postMessage`: deliver the
 * event with its ports, as a browser does. Returns everything posted.
 */
function wirePostMessage(win: Window): unknown[] {
  const posted: unknown[] = [];
  vi.spyOn(win, 'postMessage').mockImplementation(((
    data: unknown,
    _origin?: unknown,
    transfer?: Transferable[],
  ) => {
    posted.push(data);
    const event = new MessageEvent('message', { data, origin: win.location.origin, source: win });
    Object.defineProperty(event, 'ports', { value: transfer ?? [] });
    setTimeout(() => win.dispatchEvent(event), 0);
  }) as typeof win.postMessage);
  return posted;
}

/** Lets window messages and port messages (several hops) be delivered. */
const settle = async () => {
  for (let i = 0; i < 6; i++) await flush();
};

describe('bridge over a MessagePort', () => {
  const win = window as unknown as Window & typeof globalThis;
  const originalFetch = win.fetch;
  const stops: Array<() => void> = [];
  const receive = (onPayload: (payload: BridgePayload) => void) => {
    const stop = startBridgeReceiver(win, onPayload);
    stops.push(stop);
    return stop;
  };
  const useFetch = (body = '[3]') => {
    const clone = vi.fn(() => new Response(body, { status: 200 }));
    win.fetch = (async () => ({
      ok: true,
      headers: new Headers(),
      clone,
    })) as unknown as typeof fetch;
    return clone;
  };

  afterEach(async () => {
    // Stopping a receiver retires its bridge, so none is left listening.
    for (const stop of stops.splice(0)) stop();
    setBridgeCaptureEnabled(true);
    await settle();
    win.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('buffers until the port arrives, then delivers bodies over it only', async () => {
    const posted = wirePostMessage(win);
    useFetch();
    startMainWorldBridge(win);
    // A page script that starts listening after the bridge never sees the offer.
    const pageSaw = vi.fn();
    win.addEventListener('message', pageSaw);
    try {
      await win.fetch('https://www.google.com/maps/preview/place?x=1');
      await settle();
      expect(posted).toHaveLength(0);

      const onPayload = vi.fn();
      receive(onPayload);
      await settle();
      expect(onPayload).toHaveBeenCalledExactlyOnceWith({
        url: 'https://www.google.com/maps/preview/place?x=1',
        body: '[3]',
        kind: 'place',
      });

      await win.fetch('https://www.google.com/maps/preview/place?x=2');
      await settle();
      expect(onPayload).toHaveBeenCalledTimes(2);

      // The only thing ever posted on window is the offer: no URL, no body.
      expect(posted).toEqual([
        { source: BRIDGE_SOURCE, kind: 'offer', nonce: expect.stringMatching(/^[0-9a-f]{32}$/) },
      ]);
      expect(pageSaw).not.toHaveBeenCalled();
    } finally {
      win.removeEventListener('message', pageSaw);
    }
  });

  it('connects when the isolated script starts first', async () => {
    const posted = wirePostMessage(win);
    useFetch();
    const onPayload = vi.fn();
    receive(onPayload);
    await settle(); // the first offer finds nobody listening
    startMainWorldBridge(win); // announces itself: the receiver offers again
    await settle();
    await win.fetch('https://www.google.com/maps/preview/place?x=1');
    await settle();
    expect(onPayload).toHaveBeenCalledTimes(1);
    expect(posted).toHaveLength(2);
    expect((posted[0] as { nonce: string }).nonce).not.toBe((posted[1] as { nonce: string }).nonce);
  });

  it('cannot be fed by a script that read the nonce from the offer', async () => {
    const posted = wirePostMessage(win);
    useFetch();
    startMainWorldBridge(win);
    const onPayload = vi.fn();
    receive(onPayload);
    await settle();
    const nonce = (posted[0] as { nonce: string }).nonce;

    // The message that passed every check before bodies moved to the port.
    win.postMessage(
      { source: BRIDGE_SOURCE, nonce, kind: 'response', url: PLACE_URL, body: '["forged"]' },
      win.location.origin,
    );
    // A forged offer after the handshake, and a forged wake-up asking for a new port.
    const forged = new MessageChannel();
    const stolen = vi.fn();
    forged.port1.onmessage = stolen;
    win.postMessage({ source: BRIDGE_SOURCE, kind: 'offer', nonce }, win.location.origin, [
      forged.port2,
    ]);
    win.document.dispatchEvent(new Event(BRIDGE_READY_EVENT));
    await settle();
    await win.fetch('https://www.google.com/maps/preview/place?x=1');
    await settle();
    forged.port1.close();

    expect(onPayload).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: '[3]' }));
    expect(stolen).not.toHaveBeenCalled();
    // Nothing but the three messages above was posted: the receiver made no
    // second offer, so its port is not exposed again.
    expect(posted).toHaveLength(3);
  });

  it('ignores malformed offers and takes the first valid one', async () => {
    wirePostMessage(win);
    useFetch();
    startMainWorldBridge(win);
    const channels = [0, 1, 2, 3, 4].map(() => new MessageChannel());
    const got = channels.map(() => [] as unknown[]);
    channels.forEach((c, i) => (c.port1.onmessage = (e) => got[i]?.push(e.data)));
    const port = (i: number) => (channels[i] as MessageChannel).port2;
    const origin = win.location.origin;
    try {
      win.postMessage({ source: 'other', kind: 'offer', nonce: NONCE }, origin, [port(0)]);
      win.postMessage({ source: BRIDGE_SOURCE, kind: 'offer', nonce: 'short' }, origin, [port(1)]);
      win.postMessage({ source: BRIDGE_SOURCE, kind: 'offer', nonce: NONCE }, origin);
      win.postMessage({ source: BRIDGE_SOURCE, kind: 'response', nonce: NONCE }, origin, [port(2)]);
      win.postMessage({ source: BRIDGE_SOURCE, kind: 'offer', nonce: NONCE }, origin, [port(3)]);
      win.postMessage({ source: BRIDGE_SOURCE, kind: 'offer', nonce: 'b'.repeat(32) }, origin, [
        port(4),
      ]);
      await settle();
      await win.fetch('https://www.google.com/maps/preview/place?x=1');
      await settle();
      expect(got[3]).toEqual([
        { type: 'hello', nonce: NONCE },
        { type: 'response', url: 'https://www.google.com/maps/preview/place?x=1', body: '[3]' },
      ]);
      for (const i of [0, 1, 2, 4]) expect(got[i], String(i)).toEqual([]);
    } finally {
      // Retire the bridge over its port, as the isolated script does.
      (channels[3] as MessageChannel).port1.postMessage({ type: 'retire' });
      await settle();
      for (const c of channels) c.port1.close();
    }
  });

  it('retires the bridge of a replaced content script, with no global to call', async () => {
    wirePostMessage(win);
    const clone = useFetch();
    // A bridge from before the port hand-over is still switched off once.
    const legacy = vi.fn();
    (win as unknown as Record<string, unknown>).__gmeBridgeRetire = legacy;
    startMainWorldBridge(win);
    expect(legacy).toHaveBeenCalledTimes(1);
    expect('__gmeBridgeRetire' in win).toBe(false);

    const first = vi.fn();
    receive(first);
    await settle();
    await win.fetch('https://www.google.com/maps/preview/place?x=1');
    await settle();
    expect(first).toHaveBeenCalledTimes(1);
    expect(clone).toHaveBeenCalledTimes(1);

    // Extension updated with the tab open: a new isolated script, then a new bridge.
    const second = vi.fn();
    receive(second);
    startMainWorldBridge(win);
    await settle();
    expect('__gmeBridgeRetire' in win).toBe(false);
    await win.fetch('https://www.google.com/maps/preview/place?x=2');
    await settle();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ url: 'https://www.google.com/maps/preview/place?x=2' }),
    );
    // Only the new bridge read the response: the old one passes calls through.
    expect(clone).toHaveBeenCalledTimes(2);
  });

  it('stops reading while capture is switched off', async () => {
    wirePostMessage(win);
    const clone = useFetch();
    startMainWorldBridge(win);
    const onPayload = vi.fn();
    receive(onPayload);
    await settle();

    setBridgeCaptureEnabled(false);
    await settle();
    await win.fetch('https://www.google.com/maps/preview/place?x=1');
    await settle();
    expect(clone).not.toHaveBeenCalled();
    expect(onPayload).not.toHaveBeenCalled();

    setBridgeCaptureEnabled(true);
    await settle();
    await win.fetch('https://www.google.com/maps/preview/place?x=2');
    await settle();
    expect(clone).toHaveBeenCalledTimes(1);
    expect(onPayload).toHaveBeenCalledTimes(1);
  });

  it('applies a switch-off made before the bridge connected', async () => {
    wirePostMessage(win);
    const clone = useFetch();
    setBridgeCaptureEnabled(false);
    const onPayload = vi.fn();
    receive(onPayload);
    startMainWorldBridge(win);
    await settle();
    await win.fetch('https://www.google.com/maps/preview/place?x=1');
    await settle();
    expect(clone).not.toHaveBeenCalled();
    expect(onPayload).not.toHaveBeenCalled();
  });

  it('bounds the buffer kept before the port arrives', async () => {
    wirePostMessage(win);
    useFetch('[4]');
    startMainWorldBridge(win);
    for (let i = 0; i < 40; i++)
      await win.fetch(`https://www.google.com/maps/preview/place?x=${i}`);
    await settle();
    const onPayload = vi.fn();
    receive(onPayload);
    await settle();
    expect(onPayload).toHaveBeenCalledTimes(16);
  });
});
