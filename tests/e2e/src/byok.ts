import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import type { NetworkHarness } from './network';

/** Fake BYOK credentials, fresh for every test run (nothing key-like is committed). */
export function fakeKeys() {
  return {
    openAiKey: `sk-test-${randomBytes(18).toString('hex')}`,
    dfsLogin: `e2e-${randomBytes(4).toString('hex')}@example.test`,
    dfsPassword: `pw-${randomBytes(14).toString('hex')}`,
  };
}
export type FakeKeys = ReturnType<typeof fakeKeys>;

export const DFS_BALANCE = 42.5;

/** Provider fixtures: DataForSEO and OpenAI answer like the real APIs would, nothing more. */
export async function serveProviders(net: NetworkHarness): Promise<void> {
  await net.serve('https://api.dataforseo.com/**', async (route, request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/v3/appendix/user_data') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status_code: 20000,
          status_message: 'Ok.',
          cost: 0,
          tasks: [
            {
              id: 'e2e-task',
              status_code: 20000,
              status_message: 'Ok.',
              cost: 0,
              result: [{ money: { balance: DFS_BALANCE } }],
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });

  await net.serve('https://api.openai.com/**', async (route, request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/v1/models') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ object: 'list', data: [{ id: 'gpt-e2e', object: 'model' }] }),
      });
      return;
    }
    if (path === '/v1/chat/completions') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'chatcmpl-e2e',
          object: 'chat.completion',
          model: 'gpt-e2e',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'Synthetic post.' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 12, completion_tokens: 3 },
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}

/** Saves both providers through the options page UI and checks the saved notice. */
export async function saveKeysInOptions(options: Page, keys: FakeKeys): Promise<void> {
  const dfs = options.locator('article[data-provider="dataforseo"]');
  await dfs.locator('input[name="login"]').fill(keys.dfsLogin);
  await dfs.locator('input[name="password"]').fill(keys.dfsPassword);
  await dfs.getByRole('button', { name: 'Save' }).click();
  await expect(dfs.getByTestId('notice')).toHaveText(/^Saved\./);
  await expect(dfs.getByTestId('configured')).toHaveText(/Configured/i);

  const openai = options.locator('article[data-provider="openai"]');
  await openai.locator('input[name="apiKey"]').fill(keys.openAiKey);
  await openai.getByRole('button', { name: 'Save' }).click();
  await expect(openai.getByTestId('notice')).toHaveText(/^Saved\./);

  // The form is cleared after saving and the value is never shown again.
  await expect(openai.locator('input[name="apiKey"]')).toHaveValue('');
  await expect(dfs.locator('input[name="password"]')).toHaveValue('');
}
