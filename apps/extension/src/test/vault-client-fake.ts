import { vi } from 'vitest';
import { VaultClientError, type VaultClient } from '@/lib/messaging/vault-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';

export const EMPTY_STATUS: VaultStatus = {
  pinEnabled: false,
  locked: false,
  failedAttempts: 0,
  lockedOutUntil: null,
  configured: [],
};

/** In-memory stand-in for the service worker vault routes. The PIN is "12345678". */
export function createFakeVaultClient(initial: Partial<VaultStatus> = {}) {
  const state = { status: { ...EMPTY_STATUS, ...initial } };
  const set = (patch: Partial<VaultStatus>) => (state.status = { ...state.status, ...patch });
  const checkPin = (pin: string) => {
    if (pin !== '12345678') throw new VaultClientError('pin_invalid');
  };
  const client = {
    status: vi.fn(async () => state.status),
    save: vi.fn(async (entry: Parameters<VaultClient['save']>[0]) =>
      set({
        configured: [
          ...state.status.configured.filter((c) => c.provider !== entry.provider),
          { provider: entry.provider, updatedAt: 1_700_000_000_000 },
        ],
      }),
    ),
    test: vi.fn<VaultClient['test']>(async () => ({ status: 'ok' })),
    remove: vi.fn(async (provider: string) =>
      set({ configured: state.status.configured.filter((c) => c.provider !== provider) }),
    ),
    enablePin: vi.fn(async () => set({ pinEnabled: true, locked: false })),
    changePin: vi.fn(async (current: string) => {
      checkPin(current);
      return state.status;
    }),
    disablePin: vi.fn(async (pin: string) => {
      checkPin(pin);
      return set({ pinEnabled: false, locked: false });
    }),
    unlock: vi.fn(async (pin: string) => {
      checkPin(pin);
      return set({ locked: false, failedAttempts: 0 });
    }),
    lock: vi.fn(async () => set({ locked: true })),
    wipe: vi.fn(async () => set({ ...EMPTY_STATUS })),
  } satisfies VaultClient;
  return { client, state };
}
