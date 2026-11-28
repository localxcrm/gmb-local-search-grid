/**
 * Minimal structural types for the `chrome.*` pieces our core modules use.
 * Core logic receives these as dependencies so it can be unit-tested with the
 * local mock in `src/test/chrome-mock.ts`; entrypoints pass the real APIs.
 */

export interface StorageAreaLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface MessageSenderLike {
  id?: string;
  url?: string;
  origin?: string;
  frameId?: number;
  tab?: { id?: number; url?: string; windowId?: number };
}
