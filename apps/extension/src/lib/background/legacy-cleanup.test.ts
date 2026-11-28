import { describe, expect, it, vi } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import {
  LEGACY_LICENSE_ALARM,
  LEGACY_LICENSE_KEYS,
  removeLegacyLicenseData,
} from './legacy-cleanup';

describe('removeLegacyLicenseData', () => {
  it('drops the old license record, its mark, the device id and the renewal alarm', async () => {
    const local = createStorageArea();
    await local.set({
      'license:v1': { token: 'old' },
      'license:rev': 1,
      'license:device': 'id',
      'vault:keep': 'still here',
    });
    const alarms = { clear: vi.fn(async () => true) };
    await removeLegacyLicenseData({ local, alarms });
    expect(alarms.clear).toHaveBeenCalledExactlyOnceWith(LEGACY_LICENSE_ALARM);
    expect(await local.get([...LEGACY_LICENSE_KEYS])).toEqual({});
    expect(await local.get('vault:keep')).toEqual({ 'vault:keep': 'still here' });
  });

  it('never throws when the browser refuses', async () => {
    await expect(
      removeLegacyLicenseData({
        local: { remove: async () => Promise.reject(new Error('x')) },
        alarms: { clear: async () => Promise.reject(new Error('y')) },
      }),
    ).resolves.toBeUndefined();
  });
});
