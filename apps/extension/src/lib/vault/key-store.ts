import Dexie, { type DexieOptions, type Table } from 'dexie';

/**
 * Vault key material in the extension origin's IndexedDB (its own database
 * and table). CryptoKey objects are structured-cloneable, so non-extractable
 * keys are stored as-is and never exist as raw bytes. Content scripts run in
 * the page's origin and cannot open this database.
 */

/**
 * Key the secrets were under before the PIN was turned on or off. Present only
 * while that switch is unfinished (see `enablePin` / `disablePin` in vault.ts):
 * records still carrying its `kid` are read with it, then it is dropped.
 */
export interface PreviousKey {
  kid: string;
  /** Non-extractable AES-GCM key. */
  key: CryptoKey;
}

/** No PIN: secrets are encrypted directly with a non-extractable device key. */
export interface DeviceMasterRow {
  id: 'master';
  mode: 'device';
  kid: string;
  key: CryptoKey;
  previous?: PreviousKey;
}

/** PIN on: the DEK is wrapped by a PBKDF2-derived AES-KW key. */
export interface PinMasterRow {
  id: 'master';
  mode: 'pin';
  kid: string;
  wrappedDek: Uint8Array<ArrayBuffer>;
  salt: Uint8Array<ArrayBuffer>;
  iterations: number;
  failedAttempts: number;
  lockedUntil: number | null;
  previous?: PreviousKey;
}

/** Non-extractable AES-KW key that wraps the session copy of the DEK. */
export interface SessionKekRow {
  id: 'session-kek';
  key: CryptoKey;
}

export type MasterRow = DeviceMasterRow | PinMasterRow;
export type VaultKeyRow = MasterRow | SessionKekRow;

export interface VaultKeyStore {
  getMaster(): Promise<MasterRow | undefined>;
  putMaster(row: MasterRow): Promise<void>;
  getSessionKek(): Promise<CryptoKey | undefined>;
  putSessionKek(key: CryptoKey): Promise<void>;
  deleteSessionKek(): Promise<void>;
  clear(): Promise<void>;
}

export const VAULT_DB_NAME = 'gbp-vault';

class VaultDb extends Dexie {
  keys!: Table<VaultKeyRow, string>;

  constructor(options?: DexieOptions) {
    super(VAULT_DB_NAME, options);
    this.version(1).stores({ keys: 'id' });
  }
}

/** `options` lets tests pass fake-indexeddb; the service worker uses the real IndexedDB. */
export function createDexieKeyStore(options?: DexieOptions): VaultKeyStore {
  const db = new VaultDb(options);
  return {
    async getMaster() {
      const row = await db.keys.get('master');
      return row && row.id === 'master' ? row : undefined;
    },
    async putMaster(row) {
      await db.keys.put(row);
    },
    async getSessionKek() {
      const row = await db.keys.get('session-kek');
      return row && row.id === 'session-kek' ? row.key : undefined;
    },
    async putSessionKek(key) {
      await db.keys.put({ id: 'session-kek', key });
    },
    async deleteSessionKek() {
      await db.keys.delete('session-kek');
    },
    async clear() {
      await db.keys.clear();
    },
  };
}
