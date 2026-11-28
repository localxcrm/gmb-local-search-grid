import { describe, expect, it, vi } from 'vitest';
import { ModuleError, createModuleClient } from './module-client';

describe('module client', () => {
  it('returns checked data and turns failures into coded errors', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: { imported: 3 } })
      .mockResolvedValueOnce({ ok: false, error: 'invalid_file' })
      .mockResolvedValueOnce({ ok: true, data: { imported: 'three' } })
      .mockResolvedValueOnce(undefined);
    const client = createModuleClient(send);
    await expect(client.history.import('{}')).resolves.toEqual({ imported: 3 });
    expect(send).toHaveBeenLastCalledWith({ type: 'history/import', text: '{}' });
    await expect(client.history.import('{}')).rejects.toEqual(new ModuleError('invalid_file'));
    await expect(client.history.import('{}')).rejects.toMatchObject({ code: 'invalid_reply' });
    await expect(client.history.import('{}')).rejects.toMatchObject({ code: 'invalid_reply' });
  });

  it('sends the documented message shapes', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true, data: null });
    const client = createModuleClient(send);
    await client.history.delete('x');
    expect(send).toHaveBeenLastCalledWith({ type: 'history/delete', id: 'x' });
    await client.history.export().catch(() => undefined);
    expect(send).toHaveBeenLastCalledWith({ type: 'history/export' });
    await client.geogrid.cancel('j').catch(() => undefined);
    expect(send).toHaveBeenLastCalledWith({ type: 'geogrid/cancel', jobId: 'j' });
  });
});
