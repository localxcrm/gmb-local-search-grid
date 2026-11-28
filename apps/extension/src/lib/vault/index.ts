// Service-worker only. ESLint forbids importing this module outside
// src/lib/background and src/entrypoints/background.ts (see eslint.config.js).
export { createDexieKeyStore, VAULT_DB_NAME, type VaultKeyStore } from './key-store';
export {
  createVault,
  lockoutDuration,
  MAX_PIN_ATTEMPTS,
  secretStorageKey,
  VAULT_REV_KEY,
  VAULT_SESSION_KEY,
  VaultError,
  type Vault,
  type VaultDeps,
} from './vault';
