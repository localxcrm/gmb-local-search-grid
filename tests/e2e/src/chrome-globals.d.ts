/**
 * The few `chrome.*` APIs the specs call inside the browser (service worker,
 * extension pages, injected isolated-world functions). Typed loosely on
 * purpose: those functions run in Chromium, not in Node.
 */
declare const chrome: {
  runtime: {
    id: string;
    sendMessage(message: unknown): Promise<unknown>;
    sendMessage(extensionId: string, message: unknown, callback: (reply: unknown) => void): void;
    lastError?: { message?: string };
  };
  storage: {
    local: { get(keys: null | string | string[]): Promise<Record<string, unknown>> };
    session: { get(keys: null | string | string[]): Promise<Record<string, unknown>> };
  };
  tabs: {
    query(query: { url?: string | string[] }): Promise<Array<{ id?: number; url?: string }>>;
  };
  scripting: {
    executeScript<T>(injection: {
      target: { tabId: number };
      world: 'ISOLATED' | 'MAIN';
      func: () => T | Promise<T>;
    }): Promise<Array<{ result?: Awaited<T> }>>;
  };
};
