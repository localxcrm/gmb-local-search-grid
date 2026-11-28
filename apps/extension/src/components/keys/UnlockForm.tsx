import { useEffect, useState } from 'react';
import { Button, Icon, Input } from '@/components/ui';
import { PIN_MAX_LENGTH, PIN_MIN_LENGTH } from '@/lib/byok/provider-meta';
import { t } from '@/lib/i18n';
import type { VaultClient } from '@/lib/messaging/vault-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { errorCodeOf, errorText, formatTime } from './messages';

/** PIN field that unlocks the vault for this browser session. */
export function UnlockForm({
  client,
  status,
  onStatus,
  compact = false,
}: {
  client: VaultClient;
  status: VaultStatus;
  onStatus: (status: VaultStatus) => void;
  compact?: boolean;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lockedOut = status.lockedOutUntil !== null;

  // Re-enable the field when the lockout ends.
  useEffect(() => {
    if (status.lockedOutUntil === null) return;
    const timer = setTimeout(
      () => client.status().then(onStatus, () => undefined),
      Math.max(0, status.lockedOutUntil - Date.now()) + 250,
    );
    return () => clearTimeout(timer);
  }, [client, onStatus, status.lockedOutUntil]);

  return (
    <form
      className="grid gap-2"
      data-testid="unlock-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || pin.length < PIN_MIN_LENGTH) return;
        setBusy(true);
        setError(null);
        client
          .unlock(pin)
          .then(
            (next) => {
              setPin('');
              onStatus(next);
            },
            (err: unknown) => {
              setError(errorText(errorCodeOf(err)));
              // Refresh to pick up the attempt counter and lockout time.
              client.status().then(onStatus, () => undefined);
            },
          )
          .finally(() => setBusy(false));
      }}
    >
      <label className={compact ? 'sr-only' : 'ui-field__label'} htmlFor="unlock-pin">
        {t('pin.enter')}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="unlock-pin"
          name="unlockPin"
          type="password"
          autoComplete="off"
          minLength={PIN_MIN_LENGTH}
          maxLength={PIN_MAX_LENGTH}
          placeholder={t('pin.enter')}
          className="w-44"
          value={pin}
          disabled={lockedOut}
          onChange={(e) => setPin(e.target.value)}
        />
        <Button
          type="submit"
          variant="primary"
          iconStart={<Icon name="lock" size={14} />}
          disabled={busy || lockedOut || pin.length < PIN_MIN_LENGTH}
        >
          {t('pin.unlock')}
        </Button>
      </div>
      <p role="alert" className="text-label text-error empty:hidden">
        {lockedOut
          ? t('pin.lockedOut', { time: formatTime(status.lockedOutUntil!) })
          : (error ?? '')}
      </p>
    </form>
  );
}
