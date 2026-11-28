import { useState } from 'react';
import { errorCodeOf, errorText } from '@/components/keys/messages';
import { Badge, Button, Field, Icon, Input, Notice, Section } from '@/components/ui';
import { NEW_PIN_MIN_LENGTH, PIN_MAX_LENGTH, PIN_MIN_LENGTH } from '@/lib/byok/provider-meta';
import { t, type MessageKey } from '@/lib/i18n';
import type { VaultClient } from '@/lib/messaging/vault-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';

type Result = { kind: 'ok' | 'error'; text: string } | null;

function PinInput({
  name,
  label,
  value,
  onChange,
}: {
  name: string;
  label: MessageKey;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={t(label)}>
      <Input
        name={name}
        type="password"
        autoComplete="off"
        minLength={PIN_MIN_LENGTH}
        maxLength={PIN_MAX_LENGTH}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

/** PIN controls: turn on, change, remove, lock now, and erase everything (forgotten PIN). */
export function PinSettings({
  client,
  status,
  onStatus,
}: {
  client: VaultClient;
  status: VaultStatus;
  onStatus: (status: VaultStatus) => void;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [notice, setNotice] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);

  function run(task: () => Promise<VaultStatus>, done: MessageKey) {
    setBusy(true);
    setNotice(null);
    task()
      .then(
        (s) => {
          setCurrent('');
          setNext('');
          setConfirm('');
          setConfirmWipe(false);
          onStatus(s);
          setNotice({ kind: 'ok', text: t(done) });
        },
        (err: unknown) => {
          setNotice({ kind: 'error', text: errorText(errorCodeOf(err)) });
          client.status().then(onStatus, () => undefined);
        },
      )
      .finally(() => setBusy(false));
  }

  /** Validates the new PIN pair; returns an error text or null. */
  function newPinError(): string | null {
    if (next.length < NEW_PIN_MIN_LENGTH) return t('pin.tooShort', { min: NEW_PIN_MIN_LENGTH });
    if (next !== confirm) return t('pin.mismatch');
    return null;
  }

  function submitNewPin(task: () => Promise<VaultStatus>, done: MessageKey) {
    const error = newPinError();
    if (error) setNotice({ kind: 'error', text: error });
    else run(task, done);
  }

  const lockedOut = status.lockedOutUntil !== null;
  const state = !status.pinEnabled ? 'off' : status.locked ? 'locked' : 'unlocked';

  return (
    <Section size="lg" title={t('pin.title')} titleId="pin-title" description={t('pin.intro')} card>
      <div className="grid gap-4">
        <Badge
          data-testid="pin-status"
          tone={state === 'off' ? 'neutral' : state === 'locked' ? 'warn' : 'ok'}
          className="justify-self-start"
          icon={<Icon name={state === 'unlocked' ? 'check' : 'lock'} size={12} />}
        >
          {state === 'off'
            ? t('pin.statusOff')
            : state === 'locked'
              ? t('pin.statusLocked')
              : t('pin.statusUnlocked')}
        </Badge>

        {!status.pinEnabled ? (
          <form
            data-testid="pin-enable"
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              submitNewPin(() => client.enablePin(next), 'pin.msg.enabled');
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <PinInput name="newPin" label="pin.new" value={next} onChange={setNext} />
              <PinInput
                name="confirmPin"
                label="pin.confirm"
                value={confirm}
                onChange={setConfirm}
              />
            </div>
            <div>
              <Button type="submit" variant="primary" disabled={busy}>
                {t('pin.enable')}
              </Button>
            </div>
          </form>
        ) : (
          <>
            {!status.locked ? (
              <div>
                <Button
                  name="lock"
                  size="sm"
                  iconStart={<Icon name="lock" size={14} />}
                  disabled={busy}
                  onClick={() => run(() => client.lock(), 'pin.msg.locked')}
                >
                  {t('pin.lockNow')}
                </Button>
              </div>
            ) : null}

            <form
              data-testid="pin-change"
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                submitNewPin(() => client.changePin(current, next), 'pin.msg.changed');
              }}
            >
              <PinInput
                name="currentPin"
                label="pin.current"
                value={current}
                onChange={setCurrent}
              />
              <div className="grid grid-cols-2 gap-3">
                <PinInput name="newPin" label="pin.new" value={next} onChange={setNext} />
                <PinInput
                  name="confirmPin"
                  label="pin.confirm"
                  value={confirm}
                  onChange={setConfirm}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="primary" disabled={busy || lockedOut}>
                  {t('pin.change')}
                </Button>
                <Button
                  name="remove-pin"
                  disabled={busy || lockedOut || current.length < PIN_MIN_LENGTH}
                  onClick={() => run(() => client.disablePin(current), 'pin.msg.removed')}
                >
                  {t('pin.remove')}
                </Button>
              </div>
            </form>

            <hr className="ui-divider" />

            <div className="grid justify-items-start gap-2">
              <p className="text-label text-ink-2">{t('pin.forgot')}</p>
              {confirmWipe ? (
                <Button
                  name="confirm-wipe"
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => run(() => client.wipe(), 'pin.msg.wiped')}
                >
                  {t('pin.confirmWipe')}
                </Button>
              ) : (
                <Button
                  name="wipe"
                  size="sm"
                  variant="danger"
                  iconStart={<Icon name="trash" size={14} />}
                  onClick={() => setConfirmWipe(true)}
                >
                  {t('pin.wipe')}
                </Button>
              )}
            </div>
          </>
        )}

        {/* Always in the page, so a screen reader hears the result; it takes no room while empty. */}
        <div role="status" data-testid="pin-notice" className="empty:-mt-4">
          {notice ? (
            <Notice tone={notice.kind} role="presentation">
              {notice.text}
            </Notice>
          ) : null}
        </div>
      </div>
    </Section>
  );
}
