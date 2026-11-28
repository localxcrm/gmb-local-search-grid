/**
 * Leftovers of the license system that older versions used before the extension became
 * free (2026-11-28). Older installs still hold these in `chrome.storage.local`
 * and in `chrome.alarms`; the service worker drops them once, on update.
 */

/** Daily renewal alarm the license service created. */
export const LEGACY_LICENSE_ALARM = 'license-refresh';

/** License record (tokens, account e-mail), its change mark and the device id. */
export const LEGACY_LICENSE_KEYS = ['license:v1', 'license:rev', 'license:device'] as const;

export interface LegacyCleanupDeps {
  local: { remove(keys: string[]): Promise<unknown> };
  alarms: { clear(name: string): Promise<unknown> };
}

/** Removes what the license system left behind. Never throws. */
export async function removeLegacyLicenseData(deps: LegacyCleanupDeps): Promise<void> {
  await Promise.all([
    deps.alarms.clear(LEGACY_LICENSE_ALARM).catch(() => undefined),
    deps.local.remove([...LEGACY_LICENSE_KEYS]).catch(() => undefined),
  ]);
}
