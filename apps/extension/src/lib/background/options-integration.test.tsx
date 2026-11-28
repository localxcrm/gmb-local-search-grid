// @vitest-environment happy-dom
import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useVaultStatus } from '@/components/keys/useVaultStatus';
import { ApiKeys } from '@/entrypoints/options/ApiKeys';
import { createVaultClient, type VaultClient } from '@/lib/messaging/vault-client';
import {
  TEST_EXTENSION_ORIGIN,
  TEST_RUNTIME_ID,
  createStorageArea,
  extensionPageSender,
} from '@/test/chrome-mock';
import { createFetchMock, jsonResponse } from '@/test/fetch-mock';
import { click, mount, settle, typeInto } from '@/test/react';
import { createDexieKeyStore } from '../vault';
import { createByokBackground } from './byok-setup';
import { createBackground } from './router';

/**
 * The real options UI wired to the real router, vault and network guard
 * (only fetch and chrome.* are mocked). Lives here because only the service
 * worker side may import the vault.
 */

const OPENAI_KEY = ['sk', 'proj', 'ui', 'integration', '0123456789abcdef'].join('-');
let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

/** The keys section fed by the vault status, as the options page does it. */
function Keys({ client }: { client: VaultClient }) {
  const { status, setStatus, failed } = useVaultStatus(client);
  return (
    <ApiKeys
      client={client}
      requestPermission={async () => true}
      status={status}
      failed={failed}
      onStatus={setStatus}
    />
  );
}

describe('options page with the real service worker', () => {
  it('saves and tests through the router; the page never receives the key back', async () => {
    const local = createStorageArea();
    const session = createStorageArea();
    const net = createFetchMock(() => jsonResponse({ data: [] }));
    const { handleVault } = createByokBackground({
      local,
      session,
      sessionTrusted: Promise.resolve(),
      keys: createDexieKeyStore({ indexedDB: new IDBFactory(), IDBKeyRange }),
      fetch: net.fetch,
      apiBase: 'https://api.gbp-example.test',
      hasHostPermission: async () => true,
      now: () => 1_700_000_000_000,
    });
    const bg = createBackground({
      runtimeId: TEST_RUNTIME_ID,
      extensionOrigin: TEST_EXTENSION_ORIGIN,
      session,
      sync: createStorageArea(),
      now: () => 1,
      getParserMap: async () => ({ map: DEFAULT_PARSER_MAP, origin: 'fallback' }),
      sendToTab: async () => undefined,
      setBadge: () => undefined,
      openSidePanel: () => undefined,
      handleVault,
    });
    const replies: unknown[] = [];
    const client = createVaultClient(async (m) => {
      const reply = await bg.handleMessage(m, extensionPageSender('/options.html'));
      replies.push(reply);
      return reply;
    });

    view = mount(<Keys client={client} />);
    await settle();
    const card = view.$('[data-provider="openai"]')!;
    const notice = () => card.querySelector('[data-testid="notice"]')?.textContent;

    await typeInto(card.querySelector('input[name="apiKey"]'), OPENAI_KEY);
    await click(card.querySelector('button[name="save"]'));
    // Encrypting and storing the key take a few event-loop turns: wait for the answer
    // instead of a fixed number of them, so a slow CI runner does not fail the test.
    await vi.waitFor(() => expect(notice()).toContain('Saved'), { timeout: 5000 });
    await click(card.querySelector('button[name="test"]'));
    await vi.waitFor(() => expect(notice()).toBe('Connection OK.'), { timeout: 5000 });

    expect(net.requests.map((r) => r.url)).toEqual(['https://api.openai.com/v1/models']);
    expect(JSON.stringify(replies)).not.toContain(OPENAI_KEY);
    expect(view.container.innerHTML).not.toContain(OPENAI_KEY);
    expect(JSON.stringify(Object.fromEntries(local.data))).not.toContain(OPENAI_KEY);
  });
});
