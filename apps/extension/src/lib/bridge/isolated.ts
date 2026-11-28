import { z } from 'zod';
import {
  BRIDGE_READY_EVENT,
  BRIDGE_SOURCE,
  CAPTURE_ORIGIN,
  MAX_BRIDGE_BODY_CHARS,
  MAX_BRIDGE_URL_CHARS,
  captureKind,
  type CaptureKind,
} from './constants';

/** One captured response, as the MAIN world sends it over the port. */
const PortResponseSchema = z.object({
  type: z.literal('response'),
  url: z.string().max(MAX_BRIDGE_URL_CHARS),
  body: z.string().min(1).max(MAX_BRIDGE_BODY_CHARS),
});

const BridgeMessageSchema = z.object({
  source: z.literal(BRIDGE_SOURCE),
  nonce: z.string().length(32),
  kind: z.literal('response'),
  url: z.string().max(MAX_BRIDGE_URL_CHARS),
  body: z.string().min(1).max(MAX_BRIDGE_BODY_CHARS),
});

export interface BridgePayload {
  url: string;
  body: string;
  kind: CaptureKind;
}

export interface BridgeEventLike {
  source: unknown;
  origin: string;
  data: unknown;
}

/** 128-bit random nonce as lowercase hex. */
export function createNonce(cryptoImpl: Pick<Crypto, 'getRandomValues'> = crypto): string {
  const bytes = cryptoImpl.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Validates one message received over the bridge port: a response within the
 * size limit whose URL is on the capture list. Returns the payload or null.
 */
export function acceptPortMessage(data: unknown): BridgePayload | null {
  const raw = data as { type?: unknown; body?: unknown } | null;
  // Cheap checks first, before Zod walks a large body.
  if (typeof raw !== 'object' || raw === null || raw.type !== 'response') return null;
  if (typeof raw.body !== 'string' || raw.body.length > MAX_BRIDGE_BODY_CHARS) return null;
  const parsed = PortResponseSchema.safeParse(raw);
  if (!parsed.success) return null;
  const kind = captureKind(parsed.data.url);
  if (kind === null) return null;
  return { url: parsed.data.url, body: parsed.data.body, kind };
}

/**
 * Validates a `window` message in the shape the bridge used before bodies
 * moved to a MessagePort (same window, https://www.google.com, our nonce, size
 * limit, URL on the capture list). Kept for existing callers only: the
 * receiver below never listens for `window` messages.
 */
export function acceptBridgeMessage(
  event: BridgeEventLike,
  expected: { window: unknown; nonce: string },
): BridgePayload | null {
  if (event.source !== expected.window || event.origin !== CAPTURE_ORIGIN) return null;
  const data = event.data as { source?: unknown; body?: unknown } | null;
  // Cheap checks first, before Zod walks a large body.
  if (typeof data !== 'object' || data === null || data.source !== BRIDGE_SOURCE) return null;
  if (typeof data.body !== 'string' || data.body.length > MAX_BRIDGE_BODY_CHARS) return null;
  const parsed = BridgeMessageSchema.safeParse(data);
  if (!parsed.success || parsed.data.nonce !== expected.nonce) return null;
  const kind = captureKind(parsed.data.url);
  if (kind === null) return null;
  return { url: parsed.data.url, body: parsed.data.body, kind };
}

/** Offers one receiver makes at most (each `ready` event may ask for one more). */
const MAX_OFFERS = 4;

/**
 * Slot on the isolated world's own `window` object holding the stop function
 * of the receiver in this page. Page scripts live in another world and cannot
 * see it. A content script injected again into the same page (extension
 * installed over an open tab, updated or re-enabled) shares this world with
 * the one it replaces and uses the slot to stop it.
 */
const RECEIVER_SLOT = '__gmeBridgeReceiverStop';

let captureEnabled = true;
let sendCaptureEnabled: (() => void) | null = null;

/**
 * Switches capture on or off in the MAIN world (over the port). While off the
 * hooks only pass the page's calls through: nothing is cloned, read or sent,
 * and a response already on its way here is dropped. Capture starts on and
 * stays on until this is called with `false`; a value set before the bridge
 * is connected is applied as soon as it connects.
 */
export function setBridgeCaptureEnabled(enabled: boolean): void {
  captureEnabled = enabled;
  sendCaptureEnabled?.();
}

interface Offer {
  nonce: string;
  port: MessagePort;
}

function retireAndClose(port: MessagePort): void {
  try {
    port.postMessage({ type: 'retire' });
    port.close();
  } catch {
    // Already closed.
  }
}

/**
 * Isolated-world side. Offers the MAIN world one end of a `MessageChannel`
 * (a `window` message carrying a fresh nonce and the port) and accepts the
 * port once the other side answers `hello` with that nonce over it. Captured
 * bodies then arrive over the port only. Offers again, with a new channel and
 * nonce, when the MAIN-world bridge announces itself later; once a port is
 * connected no further offer is made, so the port is never exposed again.
 * See `startMainWorldBridge` for what the handshake does and does not prove.
 *
 * Call as early as possible (document_start). Returns a stop function, which
 * also retires the MAIN-world bridge this receiver was connected to.
 */
export function startBridgeReceiver(
  win: Window,
  onPayload: (payload: BridgePayload) => void,
): () => void {
  const doc = win.document;
  const slots = win as unknown as Record<string, unknown>;
  const origin = win.location.origin;
  let offers: Offer[] = [];
  let offered = 0;
  let port: MessagePort | null = null;
  let stopped = false;

  try {
    const stopPrevious = slots[RECEIVER_SLOT];
    if (typeof stopPrevious === 'function') (stopPrevious as () => void)();
  } catch {
    // The older receiver stays; its bridge keeps feeding a script that is gone.
  }

  const sendEnabled = () => {
    try {
      port?.postMessage({ type: 'enabled', value: captureEnabled });
    } catch {
      // Port gone.
    }
  };

  const connect = (offer: Offer) => {
    port = offer.port;
    for (const other of offers) if (other !== offer) retireAndClose(other.port);
    offers = [];
    doc.removeEventListener(BRIDGE_READY_EVENT, makeOffer);
    port.onmessage = (event: MessageEvent) => {
      if (!captureEnabled) return;
      const payload = acceptPortMessage(event.data);
      if (payload) onPayload(payload);
    };
    if (!captureEnabled) sendEnabled();
  };

  function makeOffer(): void {
    if (stopped || port !== null || offered >= MAX_OFFERS) return;
    offered++;
    const nonce = createNonce();
    const channel = new MessageChannel();
    const offer: Offer = { nonce, port: channel.port1 };
    channel.port1.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; nonce?: unknown } | null;
      if (stopped || port !== null || typeof data !== 'object' || data === null) return;
      if (data.type === 'hello' && data.nonce === nonce) connect(offer);
    };
    offers.push(offer);
    try {
      win.postMessage({ source: BRIDGE_SOURCE, kind: 'offer', nonce }, origin, [channel.port2]);
    } catch {
      offers = offers.filter((o) => o !== offer);
      channel.port1.close();
    }
  }

  const stop = () => {
    if (stopped) return;
    stopped = true;
    doc.removeEventListener(BRIDGE_READY_EVENT, makeOffer);
    for (const offer of offers) retireAndClose(offer.port);
    offers = [];
    if (port) retireAndClose(port);
    port = null;
    if (sendCaptureEnabled === sendEnabled) sendCaptureEnabled = null;
    try {
      if (slots[RECEIVER_SLOT] === stop) delete slots[RECEIVER_SLOT];
    } catch {
      // Not removable: a later receiver calls a function that does nothing.
    }
  };

  sendCaptureEnabled = sendEnabled;
  try {
    Object.defineProperty(win, RECEIVER_SLOT, {
      value: stop,
      configurable: true,
      enumerable: false,
      writable: true,
    });
  } catch {
    // Not markable: a later receiver cannot stop this one.
  }

  doc.addEventListener(BRIDGE_READY_EVENT, makeOffer);
  makeOffer();
  return stop;
}
