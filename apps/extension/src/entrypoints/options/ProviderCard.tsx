import { useState } from 'react';
import { Badge, Button, Field, GlassCard, Icon, Input, Notice, Spinner } from '@/components/ui';
import { errorCodeOf, errorText, formatTime, formatUsd } from '@/components/keys/messages';
import { normalizeDataForSeoCredentials } from '@/lib/byok/dataforseo-credentials';
import {
  PROVIDER_HOSTS,
  PROVIDER_KEY_URLS,
  type ConfiguredProvider,
  type ProviderId,
} from '@/lib/byok/provider-meta';
import { t, type MessageKey } from '@/lib/i18n';
import type { VaultClient } from '@/lib/messaging/vault-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';

interface FieldDef {
  name: 'apiKey' | 'login' | 'password';
  label: MessageKey;
  type: 'password' | 'text';
}

const FIELDS: Record<ProviderId, FieldDef[]> = {
  openai: [{ name: 'apiKey', label: 'byok.field.apiKey', type: 'password' }],
  anthropic: [{ name: 'apiKey', label: 'byok.field.apiKey', type: 'password' }],
  dataforseo: [
    // Same order as the e-mail DataForSEO sends: the API password first, then the API login.
    { name: 'password', label: 'byok.field.password', type: 'password' },
    { name: 'login', label: 'byok.field.login', type: 'text' },
  ],
};

type Result = { kind: 'ok' | 'error'; text: string } | null;

export interface ProviderCardProps {
  provider: ProviderId;
  configured: ConfiguredProvider | undefined;
  locked: boolean;
  client: VaultClient;
  /** `permissions.request` for the provider host; called first thing in the click handler. */
  requestPermission: (provider: ProviderId) => Promise<boolean>;
  onStatus: (status: VaultStatus) => void;
}

/** One BYOK provider: fields, Save, Test connection, Delete. Saved values are never shown. */
export function ProviderCard({
  provider,
  configured,
  locked,
  client,
  requestPermission,
  onStatus,
}: ProviderCardProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fields = FIELDS[provider];
  const filled = fields.every((f) => (values[f.name] ?? '').trim() !== '');

  function run(task: () => Promise<Result>, withPermission: boolean) {
    // permissions.request must start synchronously inside the click (user gesture).
    const permission = withPermission ? requestPermission(provider) : Promise.resolve(true);
    setBusy(true);
    setNotice(null);
    permission
      .then((granted) =>
        granted
          ? task()
          : {
              kind: 'error' as const,
              text: t('byok.permissionDenied', { host: PROVIDER_HOSTS[provider] }),
            },
      )
      .then(setNotice, (err: unknown) =>
        setNotice({ kind: 'error', text: errorText(errorCodeOf(err), provider) }),
      )
      .finally(() => setBusy(false));
  }

  const save = () =>
    run(async () => {
      const next = await client.save(
        provider === 'dataforseo'
          ? {
              provider,
              secret: normalizeDataForSeoCredentials(values.login ?? '', values.password ?? ''),
            }
          : { provider, secret: { apiKey: (values.apiKey ?? '').trim() } },
      );
      setValues({});
      onStatus(next);
      return { kind: 'ok', text: t('byok.saved') };
    }, true);

  const test = () =>
    run(async () => {
      const result = await client.test(provider);
      if (result.status === 'error') {
        return { kind: 'error', text: errorText(result.code, provider, result.detail) };
      }
      const balance =
        result.balanceUsd !== undefined
          ? ` ${t('byok.balance', { amount: formatUsd(result.balanceUsd) })}`
          : '';
      return { kind: 'ok', text: `${t('byok.testOk')}${balance}` };
    }, true);

  const remove = () =>
    run(async () => {
      setConfirmDelete(false);
      onStatus(await client.remove(provider));
      return { kind: 'ok', text: t('byok.deleted') };
    }, false);

  return (
    <GlassCard
      as="article"
      data-provider={provider}
      aria-labelledby={`${provider}-title`}
      className="grid content-start gap-3"
    >
      <header className="grid justify-items-start gap-1.5">
        <h3 id={`${provider}-title`} className="text-body font-semibold text-ink">
          {t(`byok.provider.${provider}`)}
        </h3>
        {configured ? (
          // Too long for a badge at card width: a status line with the same mark.
          <p data-testid="configured" className="flex items-start gap-1 text-label text-ok">
            <Icon name="check" size={14} className="mt-0.5 flex-none" />
            {t('byok.configured', { date: formatTime(configured.updatedAt) })}
          </p>
        ) : (
          <Badge data-testid="configured">{t('byok.notConfigured')}</Badge>
        )}
        <p className="text-label text-ink-2">{t(`byok.providerHelp.${provider}`)}</p>
        <a
          href={PROVIDER_KEY_URLS[provider]}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-link text-label"
          data-testid="get-key"
        >
          {provider === 'dataforseo'
            ? t('byok.getKey.dataforseo')
            : t('byok.getKey', { provider: t(`byok.provider.${provider}`) })}
        </a>
      </header>

      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && filled && !locked) save();
        }}
      >
        {fields.map((f) => (
          <Field key={f.name} label={t(f.label)}>
            <Input
              name={f.name}
              type={f.type}
              mono
              autoComplete="off"
              spellCheck={false}
              value={values[f.name] ?? ''}
              disabled={locked}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
            />
          </Field>
        ))}
        {configured ? <p className="text-label text-ink-3">{t('byok.keepHint')}</p> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            name="save"
            size="sm"
            variant="primary"
            disabled={busy || !filled || locked}
          >
            {t('byok.save')}
          </Button>
          <Button name="test" size="sm" disabled={busy || !configured || locked} onClick={test}>
            {t('byok.test')}
          </Button>
          {confirmDelete ? (
            <>
              <Button
                name="confirm-delete"
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={remove}
              >
                {t('byok.confirmDelete')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                tone="neutral"
                onClick={() => setConfirmDelete(false)}
              >
                {t('byok.cancel')}
              </Button>
            </>
          ) : (
            <Button
              name="delete"
              size="sm"
              variant="ghost"
              tone="neutral"
              iconStart={<Icon name="trash" size={14} />}
              disabled={busy || !configured}
              onClick={() => setConfirmDelete(true)}
            >
              {t('byok.delete')}
            </Button>
          )}
        </div>
      </form>

      {/* Always in the page, so a screen reader hears the result; it takes no room while empty. */}
      <div role="status" data-testid="notice" className="empty:-mt-3">
        {busy ? (
          <p className="flex items-center gap-2 text-label text-ink-2">
            <Spinner />
            {t('byok.working')}
          </p>
        ) : notice ? (
          <Notice tone={notice.kind} role="presentation">
            {notice.text}
          </Notice>
        ) : null}
      </div>
    </GlassCard>
  );
}
