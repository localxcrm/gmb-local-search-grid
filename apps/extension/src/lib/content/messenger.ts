import {
  messageResponseSchema,
  parseBackgroundMessage,
  type BackgroundToContentMessage,
  type ContentToBackgroundMessage,
} from '@gbp/shared';
import { z } from 'zod';

const ReplyEnvelopeSchema = messageResponseSchema(z.unknown());

/** The `chrome.runtime` subset content scripts use. */
export interface RuntimeLike {
  id: string;
  sendMessage(message: unknown): Promise<unknown>;
  onMessage: {
    addListener(cb: RuntimeListener): void;
    removeListener(cb: RuntimeListener): void;
  };
}

type RuntimeListener = (
  message: unknown,
  sender: { id?: string },
  sendResponse: (response: unknown) => void,
) => void;

/** Reply to `tab/ping`: a content script of this build is alive on the tab. */
export const PING_REPLY = Object.freeze({ ok: true, data: Object.freeze({ alive: true }) });

export interface ContentMessenger {
  /** Sends a request and validates the reply envelope and data with Zod. */
  request<T extends z.ZodType>(message: ContentToBackgroundMessage, schema: T): Promise<z.infer<T>>;
  /** Fire-and-forget; errors (e.g. extension reloaded) are swallowed. */
  notify(message: ContentToBackgroundMessage): void;
  /**
   * Subscribes to validated messages from our own service worker. While
   * subscribed, `tab/ping` is answered here and not handed to the handler.
   */
  listen(handler: (message: BackgroundToContentMessage) => void): () => void;
}

export function createContentMessenger(runtime: RuntimeLike): ContentMessenger {
  return {
    async request(message, schema) {
      const envelope = ReplyEnvelopeSchema.safeParse(await runtime.sendMessage(message));
      if (!envelope.success) throw new Error('invalid_reply');
      if (!envelope.data.ok) throw new Error(envelope.data.error);
      const data = schema.safeParse(envelope.data.data);
      if (!data.success) throw new Error('invalid_reply');
      return data.data;
    },
    notify(message) {
      try {
        runtime.sendMessage(message).catch(() => undefined);
      } catch {
        // Extension context invalidated.
      }
    },
    listen(handler) {
      const listener: RuntimeListener = (raw, sender, sendResponse) => {
        if (sender.id !== runtime.id) return;
        const message = parseBackgroundMessage(raw);
        if (!message) return;
        if (message.type === 'tab/ping') {
          sendResponse(PING_REPLY);
          return;
        }
        handler(message);
      };
      runtime.onMessage.addListener(listener);
      return () => runtime.onMessage.removeListener(listener);
    },
  };
}
