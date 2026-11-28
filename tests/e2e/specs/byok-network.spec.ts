import { serveOwnApi } from '../src/api';
import { DFS_BALANCE, fakeKeys, saveKeysInOptions, serveProviders } from '../src/byok';
import { expect, test } from '../src/harness';
import { requestsContaining, secretVariants } from '../src/network';
import { EXPECTED_PLACE, PLACE_URL } from '../src/pages';

const OWN_API_HOST = 'api.e2e.test';

test('network: BYOK keys reach only their provider; no request to our API carries them', async ({
  context,
  net,
  openExtensionPage,
}) => {
  const keys = fakeKeys();
  await serveProviders(net);
  await serveOwnApi(net);

  // 1. Options: save a fake DataForSEO login/password and a fake OpenAI key, then test both.
  const options = await openExtensionPage('options.html');
  await saveKeysInOptions(options, keys);
  const dfs = options.locator('article[data-provider="dataforseo"]');
  await dfs.getByRole('button', { name: 'Test connection' }).click();
  await expect(dfs.getByTestId('notice')).toHaveText(
    `Connection OK. Balance: $${DFS_BALANCE.toFixed(2)}`,
  );
  const openai = options.locator('article[data-provider="openai"]');
  await openai.getByRole('button', { name: 'Test connection' }).click();
  await expect(openai.getByTestId('notice')).toHaveText('Connection OK.');

  // 2. A Maps profile: the service worker fetches the parser map from /api/config.
  const maps = await context.newPage();
  await maps.goto(PLACE_URL);
  await expect
    .poll(() => net.log.some((r) => r.url === `http://${OWN_API_HOST}/api/config`))
    .toBe(true);

  // 3. An AI generation with the user's OpenAI key (service worker -> api.openai.com).
  //    The extension is free: no account, nothing asked of our API first.
  const generated = await options.evaluate(
    (profile) =>
      chrome.runtime.sendMessage({
        type: 'ai/generate',
        params: { kind: 'post', provider: 'openai', profile, brief: 'Weekend offer' },
      }),
    { name: EXPECTED_PLACE.name, categories: EXPECTED_PLACE.categories },
  );
  expect(generated).toMatchObject({ ok: true });

  // ---- What went over the wire (every http(s) request, service worker included) ----
  const ownApi = net.log.filter((r) => r.host === OWN_API_HOST);
  // The parser map is the only thing the extension asks our API for.
  expect(new Set(ownApi.map((r) => new URL(r.url).pathname))).toEqual(new Set(['/api/config']));
  // Only the service worker talks to our API.
  expect(ownApi.filter((r) => !r.fromServiceWorker)).toEqual([]);

  const openAiSecret = secretVariants(keys.openAiKey);
  const dfsSecret = secretVariants(
    keys.dfsLogin,
    keys.dfsPassword,
    `${keys.dfsLogin}:${keys.dfsPassword}`,
  );

  // No request to our API contains any key: URL, header names/values or body.
  expect(requestsContaining(ownApi, [...openAiSecret, ...dfsSecret])).toEqual([]);

  // Each key appears only in requests to its own provider host, sent by the service worker.
  const withOpenAi = requestsContaining(net.log, openAiSecret);
  expect(withOpenAi.length).toBeGreaterThanOrEqual(2); // models (test) + chat/completions
  expect(new Set(withOpenAi.map((r) => r.host))).toEqual(new Set(['api.openai.com']));
  expect(withOpenAi.every((r) => r.fromServiceWorker)).toBe(true);
  for (const r of withOpenAi) expect(r.headers['authorization']).toBe(`Bearer ${keys.openAiKey}`);

  const withDfs = requestsContaining(net.log, dfsSecret);
  expect(withDfs.map((r) => `${r.method} ${r.url}`)).toEqual([
    'GET https://api.dataforseo.com/v3/appendix/user_data',
  ]);
  expect(withDfs[0]?.fromServiceWorker).toBe(true);
  expect(withDfs[0]?.headers['authorization']).toBe(
    `Basic ${Buffer.from(`${keys.dfsLogin}:${keys.dfsPassword}`).toString('base64')}`,
  );

  // Provider requests carry no cookies or referrer.
  for (const r of [...withOpenAi, ...withDfs]) {
    expect(r.headers['cookie']).toBeUndefined();
    expect(r.headers['referer']).toBeUndefined();
  }
});
