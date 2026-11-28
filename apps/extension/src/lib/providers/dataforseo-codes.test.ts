import { describe, expect, it } from 'vitest';
import { createDataForSeoClient, dataForSeoError } from './dataforseo';

const secret = { login: 'me@example.com', password: 'pw-for-tests' };
const params = {
  keyword: 'dentist',
  locationCoordinate: '41.9098943,-71.9155573,15z',
  languageCode: 'en',
  depth: 20,
  device: 'desktop' as const,
};

function clientReturning(task: Record<string, unknown>) {
  return createDataForSeoClient(
    async () => ({
      status: 200,
      body: { status_code: 20000, status_message: 'Ok.', cost: 0.002, tasks: [task] },
    }),
    secret,
  );
}

describe('DataForSEO status codes', () => {
  it('only 40100 means rejected credentials', () => {
    expect(dataForSeoError(40100, 'no', []).code).toBe('unauthorized');
    expect(dataForSeoError(40101, 'Internal SE Server Error.', []).code).toBe(
      'provider_unavailable',
    );
    expect(dataForSeoError(40103, 'Task execution failed', []).code).toBe('provider_unavailable');
    expect(dataForSeoError(40104, 'Please verify your account', []).code).toBe('forbidden');
    expect(dataForSeoError(40202, 'rate', []).code).toBe('rate_limited');
    expect(dataForSeoError(40210, 'Insufficient Funds.', []).code).toBe('insufficient_quota');
    expect(dataForSeoError(40501, 'Invalid Field.', []).code).toBe('api_error');
    expect(dataForSeoError(40104, 'Please verify your account', []).detail).toContain('40104');
  });

  it('live: "No Search Results" is an empty answer, not an error', async () => {
    const client = clientReturning({
      id: 't1',
      status_code: 40102,
      status_message: 'No Search Results.',
      result: null,
    });
    await expect(client.mapsLiveAdvanced(params)).resolves.toEqual({
      taskId: 't1',
      cost: 0.002,
      result: null,
    });
  });

  it('task_get: "No Search Results" is ready with no result', async () => {
    const client = clientReturning({
      id: 't1',
      status_code: 40102,
      status_message: 'No Search Results.',
      result: null,
    });
    await expect(client.taskGet('t1')).resolves.toMatchObject({ ready: true, result: null });
  });

  it('live: a failed task is retryable, never "unauthorized"', async () => {
    const client = clientReturning({
      id: 't1',
      status_code: 40103,
      status_message: 'Task execution failed, please try to resubmit the task.',
      result: null,
    });
    await expect(client.mapsLiveAdvanced(params)).rejects.toMatchObject({
      code: 'provider_unavailable',
    });
  });
});
