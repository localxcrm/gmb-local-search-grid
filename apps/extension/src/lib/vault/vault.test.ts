import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import {
  IV_BYTES,
  MIN_PBKDF2_ITERATIONS,
  base64ToBytes,
  decryptText,
  encryptText,
  generateDeviceKey,
  secretAad,
} from './crypto';
import { createDexieKeyStore, type VaultKeyStore } from './key-store';
import {
  BASE_LOCKOUT_MS,
  MAX_PIN_ATTEMPTS,
  VAULT_SESSION_KEY,
  createVault,
  lockoutDuration,
  secretStorageKey,
  type VaultDeps,
} from './vault';

const OPENAI = { apiKey: 'sk-test-openai-0123456789abcdef' };
const ANTHROPIC = { apiKey: 'sk-ant-test-0123456789abcdef' };
const DFS = { login: 'owner@example.com', password: 'dfs-password-123' };

function setup(overrides: Partial<VaultDeps> = {}) {
  const idb = new IDBFactory();
  const clock = { now: 1_000_000 };
  const local = createStorageArea();
  const session = createStorageArea();
  const deps: VaultDeps = {
    local,
    session,
    keys: createDexieKeyStore({ indexedDB: idb, IDBKeyRange }),
    now: () => clock.now,
    pbkdf2Iterations: MIN_PBKDF2_ITERATIONS,
    ...overrides,
  };
  const vault = createVault(deps);
  /** A second vault over the same storage, like a restarted service worker. */
  const restart = () =>
    createVault({ ...deps, keys: createDexieKeyStore({ indexedDB: idb, IDBKeyRange }) });
  return { vault, deps, local, session, clock, restart };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

describe('vault crypto', () => {
  it('uses a fresh 12-byte IV for every encryption', async () => {
    const key = await generateDeviceKey();
    const a = await encryptText(key, 'same', secretAad('openai'));
    const b = await encryptText(key, 'same', secretAad('openai'));
    expect(a.iv).toHaveLength(IV_BYTES);
    expect(a.iv).not.toEqual(b.iv);
    expect(a.ct).not.toEqual(b.ct);
    await expect(decryptText(key, a, secretAad('openai'))).resolves.toBe('same');
  });

  it('fails to decrypt with the AAD of another provider', async () => {
    const key = await generateDeviceKey();
    const c = await encryptText(key, 'secret', secretAad('openai'));
    await expect(decryptText(key, c, secretAad('anthropic'))).rejects.toThrow();
  });

  it('generates a master key that cannot be exported', async () => {
    const key = await generateDeviceKey();
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });
});

describe('vault without PIN', () => {
  it('round-trips every provider and stores only ciphertext', async () => {
    const { vault, local } = setup();
    await vault.setSecret('openai', OPENAI);
    await vault.setSecret('anthropic', ANTHROPIC);
    await vault.setSecret('dataforseo', DFS);
    await expect(vault.getSecret('openai')).resolves.toEqual(OPENAI);
    await expect(vault.getSecret('anthropic')).resolves.toEqual(ANTHROPIC);
    await expect(vault.getSecret('dataforseo')).resolves.toEqual(DFS);

    const stored = JSON.stringify(Object.fromEntries(local.data));
    for (const secret of [OPENAI.apiKey, ANTHROPIC.apiKey, DFS.login, DFS.password]) {
      expect(stored).not.toContain(secret);
    }
    const record = local.data.get(secretStorageKey('openai')) as { iv: string };
    expect(base64ToBytes(record.iv)).toHaveLength(IV_BYTES);
  });

  it('writes a new IV each time the same secret is saved', async () => {
    const { vault, local } = setup();
    await vault.setSecret('openai', OPENAI);
    const first = structuredClone(local.data.get(secretStorageKey('openai')));
    await vault.setSecret('openai', OPENAI);
    const second = local.data.get(secretStorageKey('openai'));
    expect(second).toMatchObject({ v: 1 });
    expect((second as { iv: string }).iv).not.toBe((first as { iv: string }).iv);
  });

  it('refuses a ciphertext moved to another provider slot (AAD)', async () => {
    const { vault, local } = setup();
    await vault.setSecret('openai', OPENAI);
    await local.set({
      [secretStorageKey('anthropic')]: local.data.get(secretStorageKey('openai')),
    });
    await expectCode(vault.getSecret('anthropic'), 'vault_corrupted');
  });

  it('keeps the master key non-extractable in IndexedDB', async () => {
    const { vault, deps } = setup();
    await vault.setSecret('openai', OPENAI);
    const master = await deps.keys.getMaster();
    expect(master?.mode).toBe('device');
    if (master?.mode !== 'device') throw new Error('unreachable');
    expect(master.key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', master.key)).rejects.toThrow();
  });

  it('lists configured providers with dates only, deletes and wipes', async () => {
    const { vault, clock } = setup();
    expect(await vault.getSecret('openai')).toBeNull();
    await vault.setSecret('dataforseo', DFS);
    clock.now += 5;
    await vault.setSecret('openai', OPENAI);
    const list = await vault.listConfigured();
    expect(list).toEqual([
      { provider: 'openai', updatedAt: 1_000_005 },
      { provider: 'dataforseo', updatedAt: 1_000_000 },
    ]);
    expect(JSON.stringify(list)).not.toContain(DFS.password);

    await vault.deleteSecret('openai');
    expect(await vault.getSecret('openai')).toBeNull();
    await vault.wipeAll();
    expect(await vault.listConfigured()).toEqual([]);
    expect(await vault.status()).toMatchObject({ pinEnabled: false, configured: [] });
  });

  it('validates secrets before saving', async () => {
    const { vault } = setup();
    await expect(vault.setSecret('openai', { apiKey: 'has space in it' })).rejects.toThrow();
    await expect(
      vault.setSecret('dataforseo', { login: '', password: 'x' } as typeof DFS),
    ).rejects.toThrow();
  });

  it('survives a service worker restart', async () => {
    const { vault, restart } = setup();
    await vault.setSecret('openai', OPENAI);
    await expect(restart().getSecret('openai')).resolves.toEqual(OPENAI);
  });

  it('refuses PBKDF2 settings below the minimum', () => {
    expect(() => setup({ pbkdf2Iterations: MIN_PBKDF2_ITERATIONS - 1 })).toThrow(RangeError);
  });
});

describe('vault with PIN', () => {
  it('enables, changes and disables the PIN without losing secrets', async () => {
    const { vault, deps } = setup();
    await vault.setSecret('openai', OPENAI);
    await vault.setSecret('dataforseo', DFS);

    await vault.enablePin('1234');
    const master = await deps.keys.getMaster();
    expect(master).toMatchObject({ mode: 'pin', iterations: MIN_PBKDF2_ITERATIONS });
    if (master?.mode !== 'pin') throw new Error('unreachable');
    expect(master.salt).toHaveLength(16);
    expect(await vault.status()).toMatchObject({ pinEnabled: true, locked: false });
    await expect(vault.getSecret('openai')).resolves.toEqual(OPENAI);

    await vault.changePin('1234', 'new-pin-5678');
    await vault.lock();
    await expectCode(vault.unlock('1234'), 'pin_invalid');
    await vault.unlock('new-pin-5678');
    await expect(vault.getSecret('dataforseo')).resolves.toEqual(DFS);

    await vault.disablePin('new-pin-5678');
    expect(await vault.status()).toMatchObject({ pinEnabled: false, locked: false });
    expect((await deps.keys.getMaster())?.mode).toBe('device');
    await expect(vault.getSecret('openai')).resolves.toEqual(OPENAI);
    await expect(vault.getSecret('dataforseo')).resolves.toEqual(DFS);
  });

  it('keeps no raw key in session storage and no extractable key in IndexedDB', async () => {
    const { vault, deps, session } = setup();
    await vault.setSecret('openai', OPENAI);
    await vault.enablePin('1234');
    const record = session.data.get(VAULT_SESSION_KEY) as { wrappedDek: string };
    // AES-KW output of a 32-byte key is 40 bytes: the session holds a wrapped key, not raw bytes.
    expect(base64ToBytes(record.wrappedDek)).toHaveLength(40);
    const kek = await deps.keys.getSessionKek();
    expect(kek?.extractable).toBe(false);
  });

  it('is locked when the browser session is cleared', async () => {
    const { vault, session, restart } = setup();
    await vault.setSecret('openai', OPENAI);
    await vault.enablePin('1234');
    // Restarted service worker, same browser session: still unlocked.
    await expect(restart().getSecret('openai')).resolves.toEqual(OPENAI);

    session.data.clear(); // Browser closed.
    expect(await vault.status()).toMatchObject({ pinEnabled: true, locked: true });
    await expectCode(vault.getSecret('openai'), 'vault_locked');
    await expectCode(vault.setSecret('anthropic', ANTHROPIC), 'vault_locked');
    expect(await vault.listConfigured()).toHaveLength(1);

    await vault.unlock('1234');
    await expect(vault.getSecret('openai')).resolves.toEqual(OPENAI);
  });

  it('locks on demand and still allows deleting while locked', async () => {
    const { vault } = setup();
    await vault.setSecret('openai', OPENAI);
    await vault.enablePin('1234');
    await vault.lock();
    expect((await vault.status()).locked).toBe(true);
    await vault.deleteSecret('openai');
    expect(await vault.listConfigured()).toEqual([]);
  });

  it('locks out after 5 wrong PINs with a growing wait', async () => {
    const { vault, clock } = setup();
    await vault.setSecret('openai', OPENAI);
    await vault.enablePin('1234');
    await vault.lock();

    for (let i = 1; i < MAX_PIN_ATTEMPTS; i++)
      await expectCode(vault.unlock('0000'), 'pin_invalid');
    expect((await vault.status()).failedAttempts).toBe(MAX_PIN_ATTEMPTS - 1);
    await expectCode(vault.unlock('0000'), 'pin_locked_out');
    let status = await vault.status();
    expect(status.lockedOutUntil).toBe(clock.now + BASE_LOCKOUT_MS);

    // Even the right PIN is refused during the lockout.
    await expectCode(vault.unlock('1234'), 'pin_locked_out');
    await expectCode(vault.disablePin('1234'), 'pin_locked_out');

    clock.now += BASE_LOCKOUT_MS;
    await expectCode(vault.unlock('0000'), 'pin_locked_out');
    status = await vault.status();
    expect(status.lockedOutUntil).toBe(clock.now + 2 * BASE_LOCKOUT_MS);

    clock.now += 2 * BASE_LOCKOUT_MS;
    await vault.unlock('1234');
    status = await vault.status();
    expect(status).toMatchObject({ locked: false, failedAttempts: 0, lockedOutUntil: null });
  });

  it('a clock set back neither ends the lockout nor makes it longer than it was', async () => {
    const { vault, clock } = setup();
    await vault.enablePin('1234');
    await vault.lock();
    for (let i = 1; i < MAX_PIN_ATTEMPTS; i++)
      await expectCode(vault.unlock('0000'), 'pin_invalid');
    await expectCode(vault.unlock('0000'), 'pin_locked_out');

    clock.now -= 24 * 60 * 60_000;
    await expectCode(vault.unlock('1234'), 'pin_locked_out');
    // The wait starts over from the new time instead of lasting a day.
    expect((await vault.status()).lockedOutUntil).toBe(clock.now + BASE_LOCKOUT_MS);
    clock.now += BASE_LOCKOUT_MS - 1;
    await expectCode(vault.unlock('1234'), 'pin_locked_out');
    expect((await vault.status()).failedAttempts).toBe(MAX_PIN_ATTEMPTS);
    clock.now += 1;
    await vault.unlock('1234');
    expect(await vault.status()).toMatchObject({ locked: false, failedAttempts: 0 });
  });

  it('caps the lockout wait', () => {
    expect(lockoutDuration(4)).toBe(0);
    expect(lockoutDuration(5)).toBe(BASE_LOCKOUT_MS);
    expect(lockoutDuration(6)).toBe(2 * BASE_LOCKOUT_MS);
    expect(lockoutDuration(50)).toBe(60 * 60_000);
  });

  it('wipes everything when the PIN is forgotten', async () => {
    const { vault, session } = setup();
    await vault.setSecret('openai', OPENAI);
    await vault.enablePin('1234');
    await vault.lock();
    await vault.wipeAll();
    expect(session.data.size).toBe(0);
    expect(await vault.status()).toEqual({
      pinEnabled: false,
      locked: false,
      failedAttempts: 0,
      lockedOutUntil: null,
      configured: [],
    });
    await vault.setSecret('openai', OPENAI);
    await expect(vault.getSecret('openai')).resolves.toEqual(OPENAI);
  });

  it('rejects PIN operations in the wrong state', async () => {
    const { vault } = setup();
    await expectCode(vault.unlock('1234'), 'pin_not_enabled');
    await vault.enablePin('1234');
    await expectCode(vault.enablePin('5678'), 'pin_already_enabled');
    await expectCode(vault.changePin('9999', '5678'), 'pin_invalid');
  });
});

describe('PIN switch interrupted (service worker stopped half-way)', () => {
  const SECRET_PREFIX = 'vault:secret:';

  /** Storage that can be made to stop at one write, like a worker killed there. */
  function crashSetup() {
    const idb = new IDBFactory();
    const clock = { now: 1_000_000 };
    const local = createStorageArea();
    const session = createStorageArea();
    const fault = {
      /** Calls to `putMaster` left before one fails (-1: never). */
      putMaster: -1,
      /** Next write of secret records: fails before anything, or after the first record. */
      records: 'ok' as 'ok' | 'none' | 'partial',
    };
    const realKeys = () => createDexieKeyStore({ indexedDB: idb, IDBKeyRange });
    const keys = (): VaultKeyStore => {
      const store = realKeys();
      return {
        ...store,
        putMaster: async (row) => {
          if (fault.putMaster === 0) {
            fault.putMaster = -1;
            throw new Error('stopped');
          }
          if (fault.putMaster > 0) fault.putMaster--;
          await store.putMaster(row);
        },
      };
    };
    const faultyLocal: VaultDeps['local'] = {
      get: (k) => local.get(k),
      remove: (k) => local.remove(k),
      set: async (items) => {
        const secrets = Object.keys(items).filter((k) => k.startsWith(SECRET_PREFIX));
        if (secrets.length > 0 && fault.records !== 'ok') {
          const mode = fault.records;
          fault.records = 'ok';
          if (mode === 'partial') await local.set({ [secrets[0]!]: items[secrets[0]!] });
          throw new Error('stopped');
        }
        await local.set(items);
      },
    };
    /** A vault over the same storage, like the service worker starting again. */
    const start = () =>
      createVault({
        local: faultyLocal,
        session,
        keys: keys(),
        now: () => clock.now,
        pbkdf2Iterations: MIN_PBKDF2_ITERATIONS,
      });
    /** The switch is finished: no previous key left, every record under the current key. */
    const expectSettled = async () => {
      const master = await realKeys().getMaster();
      expect(master).toBeDefined();
      expect(master!.previous).toBeUndefined();
      for (const [key, value] of local.data) {
        if (key.startsWith(SECRET_PREFIX)) expect(value).toMatchObject({ kid: master!.kid });
      }
      return master!;
    };
    return { local, session, fault, start, expectSettled, realKeys };
  }

  async function seeded() {
    const t = crashSetup();
    const vault = t.start();
    await vault.setSecret('openai', OPENAI);
    await vault.setSecret('dataforseo', DFS);
    return { ...t, vault };
  }

  const readBoth = async (vault: ReturnType<typeof createVault>) => {
    await expect(vault.getSecret('openai')).resolves.toEqual(OPENAI);
    await expect(vault.getSecret('dataforseo')).resolves.toEqual(DFS);
  };

  it('enablePin stopped before the master row: nothing changed', async () => {
    const t = await seeded();
    t.fault.putMaster = 0;
    await expect(t.vault.enablePin('1234')).rejects.toThrow('stopped');
    const vault = t.start();
    expect(await vault.status()).toMatchObject({ pinEnabled: false, locked: false });
    await readBoth(vault);
    expect((await t.expectSettled()).mode).toBe('device');
  });

  for (const records of ['none', 'partial'] as const) {
    it(`enablePin stopped while writing the records (${records} written)`, async () => {
      const t = await seeded();
      t.fault.records = records;
      await expect(t.vault.enablePin('1234')).rejects.toThrow('stopped');
      expect((await t.realKeys().getMaster())!.previous).toBeDefined();

      const vault = t.start();
      expect(await vault.status()).toMatchObject({ pinEnabled: true, locked: false });
      // Each record is read with the key it is under, and the switch is finished on the way.
      await readBoth(vault);
      expect((await t.expectSettled()).mode).toBe('pin');
      await readBoth(t.start());
    });

    it(`enablePin stopped while writing the records (${records} written), then the browser closed`, async () => {
      const t = await seeded();
      t.fault.records = records;
      await expect(t.vault.enablePin('1234')).rejects.toThrow('stopped');
      t.session.data.clear();

      const vault = t.start();
      expect(await vault.status()).toMatchObject({ pinEnabled: true, locked: true });
      await expectCode(vault.getSecret('openai'), 'vault_locked');
      await vault.unlock('1234');
      expect((await t.expectSettled()).mode).toBe('pin');
      await readBoth(vault);
    });

    it(`disablePin stopped while writing the records (${records} written)`, async () => {
      const t = await seeded();
      await t.vault.enablePin('1234');
      t.fault.records = records;
      await expect(t.vault.disablePin('1234')).rejects.toThrow('stopped');
      const pending = (await t.realKeys().getMaster())!;
      expect(pending.mode).toBe('device');
      // The old DEK is kept as a key that cannot be exported.
      expect(pending.previous!.key.extractable).toBe(false);

      const vault = t.start();
      expect(await vault.status()).toMatchObject({ pinEnabled: false, locked: false });
      await readBoth(vault);
      expect((await t.expectSettled()).mode).toBe('device');
      await readBoth(t.start());
    });
  }

  it('enablePin stopped before the previous key is dropped', async () => {
    const t = await seeded();
    t.fault.putMaster = 1;
    await expect(t.vault.enablePin('1234')).rejects.toThrow('stopped');
    expect((await t.realKeys().getMaster())!.previous).toBeDefined();
    const vault = t.start();
    await readBoth(vault);
    expect((await t.expectSettled()).mode).toBe('pin');
  });

  it('disablePin stopped before the master row: the PIN is still on', async () => {
    const t = await seeded();
    await t.vault.enablePin('1234');
    t.fault.putMaster = 0;
    await expect(t.vault.disablePin('1234')).rejects.toThrow('stopped');
    const vault = t.start();
    expect(await vault.status()).toMatchObject({ pinEnabled: true, locked: false });
    await readBoth(vault);
    expect((await t.expectSettled()).mode).toBe('pin');
  });

  it('disablePin stopped before the previous key is dropped', async () => {
    const t = await seeded();
    await t.vault.enablePin('1234');
    t.fault.putMaster = 1;
    await expect(t.vault.disablePin('1234')).rejects.toThrow('stopped');
    const vault = t.start();
    await readBoth(vault);
    expect((await t.expectSettled()).mode).toBe('device');
  });

  it('an unfinished switch does not get in the way of the next PIN change', async () => {
    const t = await seeded();
    t.fault.records = 'partial';
    await expect(t.vault.enablePin('1234')).rejects.toThrow('stopped');
    let vault = t.start();
    await vault.changePin('1234', '5678');
    await t.expectSettled();
    await readBoth(vault);

    // The same from the other side: PIN removal stopped, then turned on again.
    t.fault.records = 'partial';
    await expect(vault.disablePin('5678')).rejects.toThrow('stopped');
    vault = t.start();
    await vault.enablePin('4321');
    expect((await t.expectSettled()).mode).toBe('pin');
    await readBoth(vault);
    // A new secret saved in between is kept too.
    t.fault.records = 'none';
    await expect(vault.disablePin('4321')).rejects.toThrow('stopped');
    vault = t.start();
    await vault.setSecret('anthropic', ANTHROPIC);
    await t.expectSettled();
    await readBoth(vault);
    await expect(vault.getSecret('anthropic')).resolves.toEqual(ANTHROPIC);
  });

  it('reads a record under the previous key even when the switch cannot be finished yet', async () => {
    const t = await seeded();
    t.fault.records = 'none';
    await expect(t.vault.enablePin('1234')).rejects.toThrow('stopped');
    // Storage still refuses the write: the read works anyway.
    t.fault.records = 'none';
    const vault = t.start();
    await expect(vault.getSecret('openai')).resolves.toEqual(OPENAI);
    expect((await t.realKeys().getMaster())!.previous).toBeDefined();
    await readBoth(vault);
    await t.expectSettled();
  });
});
