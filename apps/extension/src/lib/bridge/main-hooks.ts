import {
  BRIDGE_NONCE_PATTERN,
  BRIDGE_READY_EVENT,
  BRIDGE_SOURCE,
  MAX_BRIDGE_BODY_CHARS,
  captureKind,
} from './constants';

/**
 * MAIN-world side of the bridge. Wraps `fetch` and `XMLHttpRequest` to READ
 * (never alter) the bodies of whitelisted same-origin responses the page
 * already requested, and forwards them to the isolated content script over a
 * private `MessagePort`. Bodies never go through `window.postMessage`. It
 * never issues a request of its own. No dependencies besides `./constants`.
 */

export interface CapturedResponse {
  url: string;
  body: string;
}

interface HookWindow {
  fetch: typeof fetch;
  XMLHttpRequest: typeof XMLHttpRequest;
  location: { href: string };
}

function requestUrl(input: unknown): string | null {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (typeof input === 'object' && input !== null && 'url' in input) {
    const url = (input as { url: unknown }).url;
    return typeof url === 'string' ? url : null;
  }
  return null;
}

function absolute(url: string, base: string): string | null {
  try {
    return new URL(url, base).href;
  } catch {
    return null;
  }
}

function tooLarge(contentLength: string | null): boolean {
  if (!contentLength) return false;
  const n = Number(contentLength);
  return Number.isFinite(n) && n > MAX_BRIDGE_BODY_CHARS;
}

/**
 * Reads a response body as text, giving up once it is past `max` characters:
 * the stream is cancelled instead of buffering the rest (a chunked body has
 * no `content-length` to refuse it by). Returns null for a body over the limit.
 */
async function readTextCapped(response: Response, max: number): Promise<string | null> {
  const stream = response.body;
  if (!stream || typeof stream.getReader !== 'function') {
    const whole = await response.text();
    return whole.length <= max ? whole : null;
  }
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > max) {
      void reader.cancel().catch(() => undefined);
      return null;
    }
  }
  text += decoder.decode();
  return text.length <= max ? text : null;
}

/**
 * Installs the hooks on `win` and calls `emit` for each captured body.
 * While `isActive` returns false (bridge retired, or capture switched off by
 * the isolated script) the hooks only pass calls through, reading nothing (a
 * retired bridge cannot unhook itself safely: something else may have wrapped
 * the functions after it). Returns a function restoring the
 * original implementations (for tests).
 */
export function installNetworkHooks(
  win: HookWindow,
  emit: (captured: CapturedResponse) => void,
  isActive: () => boolean = () => true,
): () => void {
  const originalFetch = win.fetch;
  const proto = win.XMLHttpRequest.prototype;
  const originalOpen = proto.open;
  const originalSend = proto.send;
  const xhrUrls = new WeakMap<XMLHttpRequest, string>();

  const safeEmit = (captured: CapturedResponse) => {
    try {
      if (captured.body.length > 0 && captured.body.length <= MAX_BRIDGE_BODY_CHARS) emit(captured);
    } catch {
      // Never let our code break the page.
    }
  };

  win.fetch = function patchedFetch(this: unknown, ...args: Parameters<typeof fetch>) {
    const result = originalFetch.apply(this, args);
    if (!isActive()) return result;
    try {
      const raw = requestUrl(args[0]);
      const url = raw === null ? null : absolute(raw, win.location.href);
      if (url && captureKind(url) !== null) {
        result.then(
          (response) => {
            try {
              // Switched off while the request was in flight: do not read it.
              if (!isActive()) return;
              if (!response.ok || tooLarge(response.headers.get('content-length'))) return;
              readTextCapped(response.clone(), MAX_BRIDGE_BODY_CHARS)
                .then((body) => {
                  if (body !== null && isActive()) safeEmit({ url, body });
                })
                .catch(() => undefined);
            } catch {
              // Body already used or not clonable: skip.
            }
          },
          () => undefined,
        );
      }
    } catch {
      // Ignore: the page's request proceeds untouched.
    }
    return result;
  } as typeof fetch;

  proto.open = function patchedOpen(this: XMLHttpRequest, ...args: unknown[]) {
    try {
      const raw = isActive() ? requestUrl(args[1]) : null;
      const url = raw === null ? null : absolute(raw, win.location.href);
      if (url && captureKind(url) !== null) xhrUrls.set(this, url);
      else xhrUrls.delete(this);
    } catch {
      // Ignore.
    }
    return (originalOpen as (...a: unknown[]) => void).apply(this, args);
  } as typeof proto.open;

  proto.send = function patchedSend(this: XMLHttpRequest, ...args: unknown[]) {
    const url = xhrUrls.get(this);
    if (url) {
      this.addEventListener(
        'loadend',
        () => {
          try {
            if (!isActive()) return;
            if (this.status < 200 || this.status >= 300) return;
            if (this.responseType !== '' && this.responseType !== 'text') return;
            safeEmit({ url, body: this.responseText });
          } catch {
            // Ignore.
          }
        },
        { once: true },
      );
    }
    return (originalSend as (...a: unknown[]) => void).apply(this, args);
  } as typeof proto.send;

  return () => {
    win.fetch = originalFetch;
    proto.open = originalOpen;
    proto.send = originalSend;
  };
}

/** Buffered responses kept until the port arrives: at most this many, and this many characters. */
const MAX_PENDING = 16;
const MAX_PENDING_CHARS = 2 * MAX_BRIDGE_BODY_CHARS;

/**
 * Public retire function of bridges shipped before the port hand-over. Only
 * read here, once, to switch such a bridge off when this one is injected into
 * a tab that still runs it; this bridge exposes nothing on `window`.
 */
const LEGACY_RETIRE_PROP = '__gmeBridgeRetire';

function retireLegacyBridge(win: Window): void {
  try {
    const slots = win as unknown as Record<string, unknown>;
    const retire = slots[LEGACY_RETIRE_PROP];
    if (typeof retire !== 'function') return;
    (retire as () => void)();
    delete slots[LEGACY_RETIRE_PROP];
  } catch {
    // The older bridge stays; it only posts with a nonce nobody accepts.
  }
}

/**
 * Wires the hooks to the isolated content script.
 *
 * Handshake: the isolated script posts one `offer` on `window` carrying a
 * fresh nonce and one end of a `MessageChannel`. This bridge takes the first
 * valid offer, stops the event there, answers `hello` with the nonce over the
 * port and stops listening. From then on everything travels over the port
 * only: captured bodies one way, `enabled` / `retire` the other. Responses
 * captured before the offer are buffered (bounded) and flushed on connect.
 * Either script may start first: this one announces itself with
 * `BRIDGE_READY_EVENT`, and the isolated script then offers again.
 *
 * What this guarantees, and what it does not. The offer is the only thing a
 * page script can see, and only if it is already listening when the offer is
 * posted. Loaded from the manifest both scripts run at `document_start`,
 * before any page script, so the handshake is over before one exists; and a
 * script that starts listening later learns nothing, because the port is never
 * exposed again and nothing else is posted on `window`. It is first-valid-wins,
 * not authentication: a script already running in the page when the bridge is
 * injected late (extension installed or updated over an open tab) can see the
 * offer, take the port and speak for the page, or post an offer of its own.
 * The listener is registered in the capture phase so it runs before the
 * page's ordinary listeners, which narrows that case without closing it.
 *
 * One bridge reads per page. When the extension is installed over an open
 * tab, updated or re-enabled, the service worker injects a new isolated
 * script and a new bridge. The new isolated script stops the receiver it
 * replaces, which sends `retire` over the old port: the old bridge then only
 * passes calls through. Retiring needs the port, so page scripts cannot do it.
 * A bridge started this late has not seen the responses of the page already
 * on screen.
 */
export function startMainWorldBridge(win: Window & typeof globalThis): void {
  let port: MessagePort | null = null;
  let active = true;
  let enabled = true;
  const pending: CapturedResponse[] = [];
  let pendingChars = 0;
  const origin = win.location.origin;

  retireLegacyBridge(win);

  const send = (captured: CapturedResponse) => {
    try {
      port?.postMessage({ type: 'response', url: captured.url, body: captured.body });
    } catch {
      // Port gone: nothing to deliver to.
    }
  };

  const retire = () => {
    active = false;
    pending.length = 0;
    pendingChars = 0;
    win.removeEventListener('message', onOffer, true);
    try {
      port?.close();
    } catch {
      // Already closed.
    }
  };

  const onControl = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; value?: unknown } | null;
    if (typeof data !== 'object' || data === null) return;
    if (data.type === 'retire') retire();
    else if (data.type === 'enabled' && typeof data.value === 'boolean') enabled = data.value;
  };

  function onOffer(event: MessageEvent): void {
    if (port !== null || !active) return;
    if (event.source !== win || event.origin !== origin) return;
    const data = event.data as { source?: unknown; kind?: unknown; nonce?: unknown } | null;
    if (typeof data !== 'object' || data === null) return;
    if (data.source !== BRIDGE_SOURCE || data.kind !== 'offer') return;
    if (typeof data.nonce !== 'string' || !BRIDGE_NONCE_PATTERN.test(data.nonce)) return;
    const ports = event.ports;
    const offered = ports?.[0];
    if (!offered || ports.length !== 1) return;
    // First valid offer wins; later listeners never see the port.
    event.stopImmediatePropagation();
    win.removeEventListener('message', onOffer, true);
    port = offered;
    offered.onmessage = onControl;
    try {
      offered.postMessage({ type: 'hello', nonce: data.nonce });
    } catch {
      return;
    }
    for (const captured of pending.splice(0)) send(captured);
    pendingChars = 0;
  }

  installNetworkHooks(
    win,
    (captured) => {
      if (port !== null) send(captured);
      else if (
        pending.length < MAX_PENDING &&
        pendingChars + captured.body.length <= MAX_PENDING_CHARS
      ) {
        pending.push(captured);
        pendingChars += captured.body.length;
      }
    },
    () => active && enabled,
  );

  win.addEventListener('message', onOffer, true);
  win.document.dispatchEvent(new Event(BRIDGE_READY_EVENT));
}
