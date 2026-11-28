import { useState } from 'react';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  GlassCard,
  Icon,
  Input,
  KeyStatus,
  Notice,
  PageShell,
  Section,
  Segmented,
  Select,
  Stat,
  Switch,
  type BadgeTone,
} from '@/components/ui';
import { EXTENSION_NAME } from '@/lib/constants';
import { NON_AFFILIATION, providers } from '../data';

type Provider = (typeof providers)[number];

const STATE_BADGE: Record<Provider['state'], { tone: BadgeTone; text: string }> = {
  connected: { tone: 'ok', text: 'Connected' },
  missing: { tone: 'neutral', text: 'Not set' },
  rejected: { tone: 'error', text: 'Key rejected' },
};

function ProviderCard({ provider }: { provider: Provider }) {
  const badge = STATE_BADGE[provider.state];
  const isDataForSeo = provider.id === 'dataforseo';
  return (
    <GlassCard
      as="section"
      aria-labelledby={`provider-${provider.id}`}
      className="grid content-start gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={`provider-${provider.id}`} className="text-body font-semibold">
            {provider.name}
          </h3>
          <p className="text-label text-ink-2">{provider.use}</p>
        </div>
        <Badge tone={badge.tone}>{badge.text}</Badge>
      </div>
      {isDataForSeo ? (
        <>
          <Field label="API password">
            <Input type="password" mono defaultValue="galleryvalue1234" autoComplete="off" />
          </Field>
          <Field label="API login" hint="The e-mail of your DataForSEO account.">
            <Input type="email" defaultValue="owner@example.com" autoComplete="off" />
          </Field>
          <Stat flat label="Balance" value="$18.42" hint="checked just now" />
        </>
      ) : (
        <Field
          label="API key"
          error={
            provider.state === 'rejected'
              ? 'The provider refused this key (401). Paste it again.'
              : undefined
          }
          hint={provider.state === 'missing' ? 'Stored encrypted on this device only.' : undefined}
        >
          <Input
            type="password"
            mono
            autoComplete="off"
            placeholder="Paste your API key"
            defaultValue={provider.state === 'rejected' ? 'galleryvalue1234' : ''}
          />
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary">
          Save
        </Button>
        <Button size="sm" loading={isDataForSeo}>
          Test connection
        </Button>
        {provider.state === 'missing' ? null : (
          <Button
            size="sm"
            variant="ghost"
            tone="neutral"
            iconStart={<Icon name="trash" size={14} />}
          >
            Remove
          </Button>
        )}
      </div>
    </GlassCard>
  );
}

/** The options page: API keys, PIN, general settings. */
export function OptionsScreen({ confirmOpen = false }: { confirmOpen?: boolean }) {
  const [confirming, setConfirming] = useState(confirmOpen);
  const [clickOnly, setClickOnly] = useState(false);
  const [pin, setPin] = useState(true);
  const [baseMap, setBaseMap] = useState<'public' | 'off'>('public');

  return (
    <PageShell title="Settings" subtitle={EXTENSION_NAME} footer={<p>{NON_AFFILIATION}</p>}>
      <Section
        size="lg"
        title="API keys"
        description="Your own keys. Encrypted on this device, read only by the extension’s background worker, never sent to our servers."
        actions={
          <KeyStatus
            label="Saved"
            items={providers.map((p) => ({
              id: p.id,
              name: p.name,
              configured: p.state === 'connected',
            }))}
          />
        }
      >
        <Notice tone="info" title="DataForSEO checks your IP address">
          If your account restricts API access by IP, add the address of this computer to its
          whitelist, or the connection test fails with a 401.
        </Notice>
        <div className="grid gap-4 md:grid-cols-3">
          {providers.map((provider) => (
            <ProviderCard key={provider.id} provider={provider} />
          ))}
        </div>
      </Section>

      <div className="grid items-start gap-6 md:grid-cols-2">
        <Section size="lg" title="General" card>
          <div className="grid gap-4">
            <Switch
              layout="row"
              label="Run on Maps and Search"
              hint="Turn off to pause the extension everywhere."
              defaultChecked
            />
            <Switch
              layout="row"
              label="Only on click"
              hint="Nothing is read until you press Analyze or open the panel."
              checked={clickOnly}
              onChange={(event) => setClickOnly(event.target.checked)}
            />
            <hr className="ui-divider" />
            <Field label="Default keyword" hint="Prefills Geogrid and Teleport.">
              <Input defaultValue="dentist near me" />
            </Field>
            <Field label="Image model">
              <Select defaultValue="mini">
                <option value="mini">gpt-image-1-mini (cheaper)</option>
                <option value="full">gpt-image-1</option>
              </Select>
            </Field>
            <Field
              label="Base map"
              group
              hint="Public tiles show the provider which area you look at."
            >
              <Segmented
                label="Base map"
                value={baseMap}
                onChange={setBaseMap}
                options={[
                  { value: 'public', label: 'Public tiles' },
                  { value: 'off', label: 'Off (drawn map)' },
                ]}
              />
            </Field>
          </div>
        </Section>

        <div className="grid gap-6">
          <Section size="lg" title="PIN lock" card>
            <div className="grid gap-4">
              <Switch
                layout="row"
                label="Ask for a PIN to use the keys"
                hint="The keys stay locked until you type it, once per browser session."
                checked={pin}
                onChange={(event) => setPin(event.target.checked)}
              />
              <div className="grid grid-cols-2 gap-3">
                <Field label="New PIN" hint="4 to 64 characters.">
                  <Input type="password" autoComplete="new-password" disabled={!pin} />
                </Field>
                <Field label="Repeat PIN">
                  <Input type="password" autoComplete="new-password" disabled={!pin} />
                </Field>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="primary" disabled={!pin}>
                  Save PIN
                </Button>
                <Button variant="danger" onClick={() => setConfirming(true)}>
                  Erase all keys
                </Button>
              </div>
            </div>
          </Section>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        tone="danger"
        title="Erase all keys?"
        description="The three API keys and the PIN are removed from this device. This cannot be undone; you will have to paste the keys again."
        confirmLabel="Erase keys"
        onConfirm={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </PageShell>
  );
}
