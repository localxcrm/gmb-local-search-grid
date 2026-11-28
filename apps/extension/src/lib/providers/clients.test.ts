import { describe, expect, it } from 'vitest';
import { createFetchMock, jsonResponse, type FetchHandler } from '@/test/fetch-mock';
import { ANTHROPIC_VERSION, DEFAULT_ANTHROPIC_MODEL, createAnthropicClient } from './anthropic';
import { createDataForSeoClient, formatLocationCoordinate } from './dataforseo';
import type { ProviderError } from './errors';
import { createFetchProvider } from './fetch-provider';
import { DEFAULT_OPENAI_MODEL, createOpenAiClient } from './openai';

async function rejection(promise: Promise<unknown>): Promise<ProviderError> {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (e: unknown) => e as ProviderError,
  );
}

const DFS = { login: 'owner@example.com', password: 'dfs-pass-987654' };
const OPENAI_KEY = 'sk-test-openai-0123456789abcdef';
const ANTHROPIC_KEY = 'sk-ant-test-0123456789abcdef';

function provider(handler: FetchHandler) {
  const mock = createFetchMock(handler);
  const fetchProvider = createFetchProvider({
    fetch: mock.fetch,
    apiBase: 'https://api.example.test',
    hasHostPermission: async () => true,
  });
  return { ...mock, fetchProvider };
}

function dfsEnvelope(task: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    version: '0.1',
    status_code: 20000,
    status_message: 'Ok.',
    cost: 0.002,
    tasks_count: 1,
    tasks_error: 0,
    tasks: [{ id: '11181554-1535-0066-0000-0e4ad1b00dc6', status_code: 20000, ...task }],
    ...extra,
  };
}

const MAPS_PARAMS = {
  keyword: 'bakery',
  locationCoordinate: formatLocationCoordinate(-23.5617, -46.6559, 15),
  languageCode: 'pt',
  depth: 20,
  device: 'desktop' as const,
};

describe('DataForSEO client', () => {
  it('reads the balance with Basic auth', async () => {
    const { fetchProvider, requests } = provider(() =>
      jsonResponse(
        dfsEnvelope({ result: [{ login: DFS.login, money: { balance: 12.34 } }] }, { cost: 0 }),
      ),
    );
    const client = createDataForSeoClient(fetchProvider, DFS);
    await expect(client.userData()).resolves.toEqual({ balanceUsd: 12.34, cost: 0 });
    expect(requests[0]?.url).toBe('https://api.dataforseo.com/v3/appendix/user_data');
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.headers.authorization).toBe(
      `Basic ${btoa(`${DFS.login}:${DFS.password}`)}`,
    );
  });

  it('maps 40207 to the IP whitelist error', async () => {
    const { fetchProvider } = provider(() =>
      jsonResponse({
        status_code: 40207,
        status_message: 'Access denied. Your IP is not whitelisted.',
        tasks: [],
      }),
    );
    await expect(createDataForSeoClient(fetchProvider, DFS).userData()).rejects.toMatchObject({
      code: 'ip_not_whitelisted',
      detail: '40207: Access denied. Your IP is not whitelisted.',
    });
  });

  it('maps 401 (HTTP and JSON) to unauthorized without echoing credentials', async () => {
    const json = provider(() =>
      jsonResponse(
        {
          status_code: 40100,
          status_message: `You are not authorized: ${DFS.login} ${DFS.password}`,
        },
        401,
      ),
    );
    const err = await rejection(createDataForSeoClient(json.fetchProvider, DFS).userData());
    expect(err).toMatchObject({ code: 'unauthorized' });
    expect(err.detail).not.toContain(DFS.password);
    expect(err.detail).not.toContain(DFS.login);

    const bare = provider(() => new Response('Unauthorized', { status: 401 }));
    await expect(createDataForSeoClient(bare.fetchProvider, DFS).userData()).rejects.toMatchObject({
      code: 'unauthorized',
    });
  });

  it('treats 20000 as success and any other status_code as an error', async () => {
    const taskError = provider(() =>
      jsonResponse(dfsEnvelope({ status_code: 40501, status_message: 'Invalid Field: depth.' })),
    );
    await expect(
      createDataForSeoClient(taskError.fetchProvider, DFS).mapsLiveAdvanced(MAPS_PARAMS),
    ).rejects.toMatchObject({ code: 'api_error', detail: '40501: Invalid Field: depth.' });

    const network = provider(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(
      createDataForSeoClient(network.fetchProvider, DFS).userData(),
    ).rejects.toMatchObject({
      code: 'network',
    });
  });

  it('runs a live Maps SERP and returns its cost', async () => {
    const { fetchProvider, requests } = provider(() =>
      jsonResponse(
        dfsEnvelope({
          result: [
            {
              keyword: 'bakery',
              items_count: 1,
              items: [
                {
                  type: 'maps_search',
                  rank_group: 1,
                  rank_absolute: 1,
                  title: 'Padaria',
                  cid: '123',
                },
              ],
            },
          ],
        }),
      ),
    );
    const out = await createDataForSeoClient(fetchProvider, DFS).mapsLiveAdvanced(MAPS_PARAMS);
    expect(out.cost).toBe(0.002);
    expect(out.result?.items?.[0]).toMatchObject({ rank_group: 1, title: 'Padaria' });
    expect(requests[0]?.url).toBe('https://api.dataforseo.com/v3/serp/google/maps/live/advanced');
    expect(JSON.parse(requests[0]!.body)).toEqual([
      {
        keyword: 'bakery',
        location_coordinate: '-23.5617000,-46.6559000,15z',
        language_code: 'pt',
        depth: 20,
        device: 'desktop',
      },
    ]);
  });

  it('rejects invalid parameters before calling the network', async () => {
    const { fetchProvider, requests } = provider(() => jsonResponse({}));
    const client = createDataForSeoClient(fetchProvider, DFS);
    await expect(client.mapsLiveAdvanced({ ...MAPS_PARAMS, depth: 701 })).rejects.toThrow();
    await expect(
      client.mapsLiveAdvanced({ ...MAPS_PARAMS, locationCoordinate: 'nowhere' }),
    ).rejects.toThrow();
    await expect(client.mapsTaskPost([])).rejects.toThrow(RangeError);
    await expect(client.taskGet('../../etc')).rejects.toThrow(RangeError);
    expect(requests).toHaveLength(0);
  });

  it('posts tasks, lists ready ones and fetches results', async () => {
    const { fetchProvider, requests } = provider((req) => {
      if (req.url.endsWith('/task_post')) {
        return jsonResponse({
          status_code: 20000,
          cost: 0.0012,
          tasks: [
            { id: 'a-1', status_code: 20100, status_message: 'Task Created.', data: { tag: 'p0' } },
            {
              id: 'a-2',
              status_code: 40501,
              status_message: 'Invalid Field.',
              data: { tag: 'p1' },
            },
          ],
        });
      }
      if (req.url.endsWith('/tasks_ready')) {
        return jsonResponse(dfsEnvelope({ result: [{ id: 'a-1', tag: 'p0' }] }, { cost: 0 }));
      }
      if (req.url.endsWith('/a-1')) {
        return jsonResponse(
          dfsEnvelope({ data: { tag: 'p0' }, result: [{ items: [] }] }, { cost: 0 }),
        );
      }
      return jsonResponse(
        dfsEnvelope({ status_code: 40602, status_message: 'Task in Queue.' }, { cost: 0 }),
      );
    });
    const client = createDataForSeoClient(fetchProvider, DFS);

    const posted = await client.mapsTaskPost([
      { ...MAPS_PARAMS, tag: 'p0', priority: 1 },
      { ...MAPS_PARAMS, tag: 'p1' },
    ]);
    expect(posted.cost).toBe(0.0012);
    expect(posted.tasks.map((t) => [t.id, t.created, t.tag])).toEqual([
      ['a-1', true, 'p0'],
      ['a-2', false, 'p1'],
    ]);
    expect(JSON.parse(requests[0]!.body)[0]).toMatchObject({ tag: 'p0', priority: 1 });

    await expect(client.tasksReady()).resolves.toEqual({
      cost: 0,
      tasks: [{ id: 'a-1', tag: 'p0' }],
    });
    await expect(client.taskGet('a-1')).resolves.toEqual({
      ready: true,
      cost: 0,
      result: { items: [] },
      tag: 'p0',
    });
    await expect(client.taskGet('a-3')).resolves.toEqual({
      ready: false,
      cost: 0,
      statusCode: 40602,
    });
    expect(requests.at(-1)?.url).toBe(
      'https://api.dataforseo.com/v3/serp/google/maps/task_get/advanced/a-3',
    );
  });
});

describe('OpenAI client', () => {
  it('tests the key with GET /v1/models and a Bearer header', async () => {
    const { fetchProvider, requests } = provider(() => jsonResponse({ data: [] }));
    await createOpenAiClient(fetchProvider, { apiKey: OPENAI_KEY }).test();
    expect(requests[0]).toMatchObject({ url: 'https://api.openai.com/v1/models', method: 'GET' });
    expect(requests[0]?.headers.authorization).toBe(`Bearer ${OPENAI_KEY}`);
    expect(requests[0]?.headers['x-api-key']).toBeUndefined();
  });

  it('generates with chat completions and the default model', async () => {
    const { fetchProvider, requests } = provider(() =>
      jsonResponse({
        model: 'gpt-4o-mini-2024-07-18',
        choices: [{ message: { role: 'assistant', content: 'Hello!' } }],
        usage: { prompt_tokens: 12, completion_tokens: 3 },
      }),
    );
    const out = await createOpenAiClient(fetchProvider, { apiKey: OPENAI_KEY }).generate({
      system: 'Be brief.',
      user: 'Say hi',
      maxTokens: 50,
    });
    expect(out).toEqual({
      text: 'Hello!',
      model: 'gpt-4o-mini-2024-07-18',
      usage: { inputTokens: 12, outputTokens: 3 },
    });
    expect(requests[0]?.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(requests[0]?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(requests[0]!.body)).toEqual({
      model: DEFAULT_OPENAI_MODEL,
      messages: [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Say hi' },
      ],
      max_completion_tokens: 50,
    });
  });

  it('maps errors without echoing the key', async () => {
    const bad = provider(() =>
      jsonResponse(
        {
          error: {
            message: `Incorrect API key provided: ${OPENAI_KEY}`,
            type: 'invalid_request_error',
            code: 'invalid_api_key',
          },
        },
        401,
      ),
    );
    const err = await rejection(
      createOpenAiClient(bad.fetchProvider, { apiKey: OPENAI_KEY }).test(),
    );
    expect(err).toMatchObject({
      code: 'unauthorized',
      detail: 'HTTP 401 invalid_request_error invalid_api_key',
    });
    expect(JSON.stringify(err)).not.toContain(OPENAI_KEY);

    const quota = provider(() =>
      jsonResponse({ error: { type: 'insufficient_quota', code: 'insufficient_quota' } }, 429),
    );
    await expect(
      createOpenAiClient(quota.fetchProvider, { apiKey: OPENAI_KEY }).test(),
    ).rejects.toMatchObject({ code: 'insufficient_quota' });
  });
});

describe('Anthropic client', () => {
  const ok = () =>
    jsonResponse({
      model: DEFAULT_ANTHROPIC_MODEL,
      content: [{ type: 'text', text: 'Hi' }],
      usage: { input_tokens: 5, output_tokens: 1 },
    });

  it('tests the key with a 1-token message and the browser headers', async () => {
    const { fetchProvider, requests } = provider(ok);
    await createAnthropicClient(fetchProvider, { apiKey: ANTHROPIC_KEY }).test();
    const req = requests[0]!;
    expect(req).toMatchObject({ url: 'https://api.anthropic.com/v1/messages', method: 'POST' });
    expect(req.headers).toMatchObject({
      'x-api-key': ANTHROPIC_KEY,
      'anthropic-version': ANTHROPIC_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json',
    });
    expect(req.headers.authorization).toBeUndefined();
    expect(JSON.parse(req.body)).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 1,
      messages: [{ role: 'user', content: 'ping' }],
    });
  });

  it('generates text with the default or a given model', async () => {
    const { fetchProvider, requests } = provider(ok);
    const client = createAnthropicClient(fetchProvider, { apiKey: ANTHROPIC_KEY });
    await expect(client.generate({ system: 'S', user: 'U', maxTokens: 20 })).resolves.toEqual({
      text: 'Hi',
      model: DEFAULT_ANTHROPIC_MODEL,
      usage: { inputTokens: 5, outputTokens: 1 },
    });
    expect(JSON.parse(requests[0]!.body)).toEqual({
      model: DEFAULT_ANTHROPIC_MODEL,
      max_tokens: 20,
      system: 'S',
      messages: [{ role: 'user', content: 'U' }],
    });
    await client.generate({ system: '', user: 'U', model: 'claude-sonnet-x' });
    expect(JSON.parse(requests[1]!.body)).toMatchObject({
      model: 'claude-sonnet-x',
      max_tokens: 1024,
    });
    expect(JSON.parse(requests[1]!.body).system).toBeUndefined();
  });

  it('maps auth, credit and overload errors', async () => {
    const cases: Array<[number, unknown, string]> = [
      [
        401,
        { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
        'unauthorized',
      ],
      [
        400,
        {
          type: 'error',
          error: { type: 'invalid_request_error', message: 'Your credit balance is too low' },
        },
        'insufficient_quota',
      ],
      [
        529,
        { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
        'provider_unavailable',
      ],
      [
        429,
        { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } },
        'rate_limited',
      ],
    ];
    for (const [status, body, code] of cases) {
      const { fetchProvider } = provider(() => jsonResponse(body, status));
      await expect(
        createAnthropicClient(fetchProvider, { apiKey: ANTHROPIC_KEY }).test(),
      ).rejects.toMatchObject({ code });
    }
  });
});
