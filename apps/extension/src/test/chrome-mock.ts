import type { MessageSenderLike, StorageAreaLike } from '@/lib/platform';

/** In-memory `chrome.storage.*` area with deep-copied values, like the real one. */
export interface MockStorageArea extends StorageAreaLike {
  data: Map<string, unknown>;
  listeners: Array<(changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => void>;
}

const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));

export function createStorageArea(initial: Record<string, unknown> = {}): MockStorageArea {
  const data = new Map<string, unknown>(Object.entries(clone(initial)));
  const listeners: MockStorageArea['listeners'] = [];
  const emit = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => {
    for (const l of listeners) l(changes);
  };
  return {
    data,
    listeners,
    async get(keys) {
      const out: Record<string, unknown> = {};
      const wanted =
        keys === null || keys === undefined
          ? [...data.keys()]
          : Array.isArray(keys)
            ? keys
            : [keys];
      for (const k of wanted) if (data.has(k)) out[k] = clone(data.get(k));
      return out;
    },
    async set(items) {
      const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: clone(data.get(k)), newValue: clone(v) };
        data.set(k, clone(v));
      }
      emit(changes);
    },
    async remove(keys) {
      const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        changes[k] = { oldValue: clone(data.get(k)) };
        data.delete(k);
      }
      emit(changes);
    },
  };
}

export const TEST_RUNTIME_ID = 'abcdefghijklmnopabcdefghijklmnop';
export const TEST_EXTENSION_ORIGIN = `chrome-extension://${TEST_RUNTIME_ID}`;

/** Sender of a content script running in the top frame of tab `tabId`. */
export function contentSender(
  url = 'https://www.google.com/maps/place/Example/@1,2,15z',
  tabId = 7,
  overrides: Partial<MessageSenderLike> = {},
): MessageSenderLike {
  return {
    id: TEST_RUNTIME_ID,
    url,
    frameId: 0,
    tab: { id: tabId, url, windowId: 1 },
    ...overrides,
  };
}

/** Sender of one of our extension pages (side panel by default). */
export function extensionPageSender(path = '/sidepanel.html'): MessageSenderLike {
  return {
    id: TEST_RUNTIME_ID,
    url: `${TEST_EXTENSION_ORIGIN}${path}`,
    origin: TEST_EXTENSION_ORIGIN,
  };
}
