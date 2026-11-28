import { fakeKeys, saveKeysInOptions, serveProviders } from '../src/byok';
import { expect, test } from '../src/harness';
import { secretVariants } from '../src/network';
import { PLACE_URL } from '../src/pages';
import { readShadowHosts } from '../src/shadow';

const REFUSED = { ok: false, error: 'invalid_message' };

test('content scripts cannot read the keys: storage holds only ciphertext and vault/ai routes refuse them', async ({
  context,
  net,
  serviceWorker,
  openExtensionPage,
}) => {
  const keys = fakeKeys();
  await serveProviders(net);
  const options = await openExtensionPage('options.html');
  await saveKeysInOptions(options, keys);
  const secrets = secretVariants(keys.openAiKey, keys.dfsLogin, keys.dfsPassword);

  const maps = await context.newPage();
  await maps.goto(PLACE_URL);
  // Content script is up on the tab (profile badge rendered).
  await expect
    .poll(async () => (await readShadowHosts(maps, 'gbp-maps-extension-root')).length)
    .toBe(1);

  // 1. What the extension stores, read from the service worker: ciphertext only.
  const stored = await serviceWorker.evaluate(async () => ({
    local: await chrome.storage.local.get(null),
    session: await chrome.storage.session.get(null),
  }));
  const storedJson = JSON.stringify(stored);
  for (const s of secrets) expect(storedJson).not.toContain(s);
  for (const provider of ['openai', 'dataforseo']) {
    const record = stored.local[`vault:secret:${provider}`] as Record<string, unknown> | undefined;
    expect(record, `vault record for ${provider}`).toMatchObject({
      v: 1,
      kid: expect.any(String),
      iv: expect.stringMatching(/^[A-Za-z0-9+/]+=*$/),
      ct: expect.stringMatching(/^[A-Za-z0-9+/]+=*$/),
    });
  }
  // The DEK in session storage is itself wrapped (no raw key bytes, no plaintext).
  // Besides it, only per-tab records: the tab state and the counts of what the tab loaded
  // (the fixture profile loads its updates on start; the items themselves are in IndexedDB).
  const sessionKeys = Object.keys(stored.session);
  expect(
    sessionKeys.every(
      (k) =>
        k === 'vault:session' ||
        k === 'reinject:done' ||
        // Ids of the tabs with a state record, nothing else.
        k === 'tabs:index' ||
        k.startsWith('tab:') ||
        k.startsWith('loaded:'),
    ),
  ).toBe(true);
  for (const key of sessionKeys.filter((k) => k.startsWith('loaded:'))) {
    expect(Object.keys(stored.session[key] as object).sort()).toEqual(
      ['collect', 'postCount', 'reviewCount', 'route', 'updatedAt', 'url'].sort(),
    );
  }

  // 2. Code running in the content scripts' ISOLATED world of the Maps tab
  //    (injected by the service worker with chrome.scripting, same world and
  //    same sender identity as our content scripts). `scripting` is added only
  //    to the e2e manifest by build-e2e.mjs; the store build does not have it.
  const probe = await serviceWorker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.google.com/maps/*' });
    if (tab?.id === undefined) throw new Error('Maps tab not found');
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'ISOLATED',
      func: async () => {
        const send = async (message: unknown) => {
          try {
            return await chrome.runtime.sendMessage(message);
          } catch (err) {
            return { thrown: String(err) };
          }
        };
        let session: { value?: unknown; error?: string };
        try {
          session = { value: await chrome.storage.session.get(null) };
        } catch (err) {
          session = { error: String(err) };
        }
        let local: { value?: unknown; error?: string };
        try {
          local = { value: await chrome.storage.local.get(null) };
        } catch (err) {
          local = { error: String(err) };
        }
        const profile = { name: 'Probe', categories: ['Probe'] };
        return {
          extensionWorld: typeof chrome.runtime.id === 'string',
          href: location.href,
          replies: {
            vaultStatus: await send({ type: 'vault/status' }),
            vaultTest: await send({ type: 'vault/test', provider: 'openai' }),
            vaultWipe: await send({ type: 'vault/wipe' }),
            aiGenerate: await send({
              type: 'ai/generate',
              params: { kind: 'post', provider: 'openai', profile },
            }),
            aiHistory: await send({ type: 'ai/history-list' }),
          },
          // Control: a content-script route still answers from this world.
          ping: await send({ type: 'ping' }),
          session,
          local,
          databases: (await indexedDB.databases()).map((d) => d.name ?? ''),
        };
      },
    });
    return injection?.result;
  });

  expect(probe?.extensionWorld).toBe(true);
  expect(probe?.href).toBe(PLACE_URL);
  expect(probe?.ping).toEqual({ ok: true, data: null });
  expect(probe?.replies).toEqual({
    vaultStatus: REFUSED,
    vaultTest: REFUSED,
    vaultWipe: REFUSED,
    aiGenerate: REFUSED,
    aiHistory: REFUSED,
  });
  // storage.session (unlocked vault key) is out of reach of content scripts (TRUSTED_CONTEXTS).
  expect(probe?.session.error).toBeTruthy();
  expect(probe?.session.value).toBeUndefined();
  // storage.local (extension token, vault ciphertexts) is out of reach there too.
  expect(probe?.local.error).toBeTruthy();
  expect(probe?.local.value).toBeUndefined();
  // The vault's key database lives on the extension origin, not on the page's.
  expect(probe?.databases.filter((n) => n.startsWith('gbp-'))).toEqual([]);
  const swDatabases = await serviceWorker.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name ?? ''),
  );
  expect(swDatabases).toContain('gbp-vault');

  // 3. The page's own (MAIN) world cannot message the extension at all.
  const pageWorld = await maps.evaluate(() => {
    const c = (globalThis as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome;
    return typeof c?.runtime?.sendMessage;
  });
  expect(pageWorld).toBe('undefined');

  // 4. The refused wipe did nothing; no provider was called by the probe.
  const status = (await options.evaluate(() =>
    chrome.runtime.sendMessage({ type: 'vault/status' }),
  )) as {
    ok: boolean;
    data: { configured: Array<{ provider: string }> };
  };
  expect(status.ok).toBe(true);
  expect(status.data.configured.map((c) => c.provider).sort()).toEqual(['dataforseo', 'openai']);
  expect(
    net.log.filter((r) => r.host === 'api.openai.com' || r.host === 'api.dataforseo.com'),
  ).toEqual([]);
});
