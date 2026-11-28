// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultClient } from '@/lib/messaging/vault-client';
import { click, mount, settle, submit, typeInto } from '@/test/react';
import { createFakeVaultClient } from '@/test/vault-client-fake';
import { useVaultStatus } from '@/components/keys/useVaultStatus';
import type { ProviderId } from '@/lib/byok/provider-meta';
import { ApiKeys } from './ApiKeys';
import { PinSettings } from './PinSettings';

const OPENAI_KEY = 'sk-proj-ui-test-0123456789abcdef';
let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

/** The keys and the PIN block fed by one vault status, as the options page composes them. */
function Keys({
  client,
  requestPermission,
}: {
  client: VaultClient;
  requestPermission: (provider: ProviderId) => Promise<boolean>;
}) {
  const { status, setStatus, failed } = useVaultStatus(client);
  return (
    <>
      <ApiKeys
        client={client}
        requestPermission={requestPermission}
        status={status}
        failed={failed}
        onStatus={setStatus}
      />
      {status ? <PinSettings client={client} status={status} onStatus={setStatus} /> : null}
    </>
  );
}

async function render(client: VaultClient = createFakeVaultClient().client, granted = true) {
  const requestPermission = vi.fn(async () => granted);
  view = mount(<Keys client={client} requestPermission={requestPermission} />);
  await settle();
  const card = (provider: string) => view!.$(`[data-provider="${provider}"]`)!;
  const input = (provider: string, name: string) =>
    card(provider).querySelector<HTMLInputElement>(`input[name="${name}"]`);
  const button = (provider: string, name: string) =>
    card(provider).querySelector<HTMLButtonElement>(`button[name="${name}"]`);
  const notice = (provider: string) =>
    card(provider).querySelector('[data-testid="notice"]')?.textContent;
  return { view: view!, card, input, button, notice, requestPermission };
}

describe('API keys section', () => {
  it('shows a card per provider with password fields and DataForSEO warnings', async () => {
    const { card, input, view } = await render();
    const keyUrls: Record<string, string> = {
      openai: 'https://platform.openai.com/api-keys',
      anthropic: 'https://platform.claude.com/settings/keys',
      dataforseo: 'https://try.dataforseo.com/7z1w3brh6oaj',
    };
    for (const provider of ['openai', 'anthropic', 'dataforseo']) {
      expect(card(provider).querySelector('[data-testid="configured"]')?.textContent).toBe(
        'Not configured',
      );
      const link = card(provider).querySelector('[data-testid="get-key"]');
      expect(link?.getAttribute('href')).toBe(keyUrls[provider]);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    }
    // DataForSEO: one link, to the sign-up page, worded for the API key.
    expect(card('dataforseo').querySelector('[data-testid="get-key"]')?.textContent).toBe(
      'Get your DataForSEO API key ↗',
    );
    expect(input('openai', 'apiKey')?.type).toBe('password');
    expect(input('anthropic', 'apiKey')?.type).toBe('password');
    expect(input('dataforseo', 'password')?.type).toBe('password');
    expect(view.$('[data-testid="dfs-whitelist"]')?.textContent).toContain('40207');
    expect(view.$('[data-testid="dfs-balance-tip"]')?.textContent).toContain('small balance');
  });

  it('asks for the host permission first, saves, clears the field and shows configured', async () => {
    const { client } = createFakeVaultClient();
    const { input, button, card, notice, requestPermission, view } = await render(client);
    await typeInto(input('openai', 'apiKey'), `  ${OPENAI_KEY}  `);
    await click(button('openai', 'save'));
    expect(requestPermission).toHaveBeenCalledWith('openai');
    expect(requestPermission.mock.invocationCallOrder[0]).toBeLessThan(
      client.save.mock.invocationCallOrder[0]!,
    );
    expect(client.save).toHaveBeenCalledWith({
      provider: 'openai',
      secret: { apiKey: OPENAI_KEY },
    });
    expect(input('openai', 'apiKey')?.value).toBe('');
    expect(card('openai').querySelector('[data-testid="configured"]')?.textContent).toMatch(
      /^Configured · saved /,
    );
    expect(notice('openai')).toContain('Saved');
    expect(view.container.innerHTML).not.toContain(OPENAI_KEY);
  });

  it('does not save when the permission is refused', async () => {
    const { client } = createFakeVaultClient();
    const { input, button, notice } = await render(client, false);
    await typeInto(input('openai', 'apiKey'), OPENAI_KEY);
    await click(button('openai', 'save'));
    expect(client.save).not.toHaveBeenCalled();
    expect(notice('openai')).toContain('api.openai.com');
  });

  it('tests DataForSEO and shows the balance or the whitelist error', async () => {
    const { client } = createFakeVaultClient({
      configured: [{ provider: 'dataforseo', updatedAt: 1 }],
    });
    client.test.mockResolvedValueOnce({ status: 'ok', balanceUsd: 12.345 });
    const { button, notice, requestPermission } = await render(client);
    await click(button('dataforseo', 'test'));
    expect(requestPermission).toHaveBeenCalledWith('dataforseo');
    expect(notice('dataforseo')).toBe('Connection OK. Balance: $12.35');

    client.test.mockResolvedValueOnce({
      status: 'error',
      code: 'ip_not_whitelisted',
      detail: '40207: IP not whitelisted',
    });
    await click(button('dataforseo', 'test'));
    expect(notice('dataforseo')).toContain('whitelist');
    expect(notice('dataforseo')).toContain('Details: 40207: IP not whitelisted');
  });

  it('shows permission_required from the service worker clearly', async () => {
    const { client } = createFakeVaultClient({
      configured: [{ provider: 'openai', updatedAt: 1 }],
    });
    client.test.mockRejectedValueOnce(new Error('permission_required'));
    const { button, notice } = await render(client);
    await click(button('openai', 'test'));
    expect(notice('openai')).toContain('needs permission to reach api.openai.com');
  });

  it('deletes after a confirmation click', async () => {
    const { client } = createFakeVaultClient({
      configured: [{ provider: 'anthropic', updatedAt: 1 }],
    });
    const { button, card } = await render(client);
    await click(button('anthropic', 'delete'));
    expect(client.remove).not.toHaveBeenCalled();
    await click(button('anthropic', 'confirm-delete'));
    expect(client.remove).toHaveBeenCalledWith('anthropic');
    expect(card('anthropic').querySelector('[data-testid="configured"]')?.textContent).toBe(
      'Not configured',
    );
  });

  it('asks for the PIN when locked and disables saving', async () => {
    const { client } = createFakeVaultClient({ pinEnabled: true, locked: true });
    const { input, button, view } = await render(client);
    expect(button('openai', 'save')?.disabled).toBe(true);
    const unlock = view.$('[data-testid="unlock-form"]');
    await typeInto(unlock!.querySelector('input'), '0000');
    await submit(unlock);
    expect(unlock?.textContent).toContain('Wrong PIN.');
    await typeInto(unlock!.querySelector('input'), '12345678');
    await submit(unlock);
    expect(client.unlock).toHaveBeenLastCalledWith('12345678');
    expect(view.$('[data-testid="unlock-form"]')).toBeNull();
    expect(input('openai', 'apiKey')?.disabled).toBe(false);
  });

  it('shows the lockout time and disables the PIN field', async () => {
    const { client } = createFakeVaultClient({
      pinEnabled: true,
      locked: true,
      failedAttempts: 5,
      lockedOutUntil: Date.now() + 60_000,
    });
    const { view } = await render(client);
    const unlock = view.$('[data-testid="unlock-form"]')!;
    expect(unlock.querySelector('input')?.disabled).toBe(true);
    expect(unlock.textContent).toContain('Too many wrong PINs');
  });
});

describe('PIN settings', () => {
  it('turns the PIN on only when both entries match', async () => {
    const { client } = createFakeVaultClient();
    const { view } = await render(client);
    const form = view.$('[data-testid="pin-enable"]')!;
    await typeInto(form.querySelector('input[name="newPin"]'), '12345678');
    await typeInto(form.querySelector('input[name="confirmPin"]'), '12345679');
    await submit(form);
    expect(client.enablePin).not.toHaveBeenCalled();
    expect(view.$('[data-testid="pin-notice"]')?.textContent).toBe('The new PINs do not match.');

    await typeInto(form.querySelector('input[name="confirmPin"]'), '12345678');
    await submit(form);
    expect(client.enablePin).toHaveBeenCalledWith('12345678');
    expect(view.$('[data-testid="pin-status"]')?.textContent).toContain('unlocked');
  });

  it('changes, locks, removes the PIN and erases everything', async () => {
    const { client } = createFakeVaultClient({ pinEnabled: true });
    const { view } = await render(client);
    const change = view.$('[data-testid="pin-change"]')!;
    await typeInto(change.querySelector('input[name="currentPin"]'), '12345678');
    await typeInto(change.querySelector('input[name="newPin"]'), '56781234');
    await typeInto(change.querySelector('input[name="confirmPin"]'), '56781234');
    await submit(change);
    expect(client.changePin).toHaveBeenCalledWith('12345678', '56781234');
    expect(view.$('[data-testid="pin-notice"]')?.textContent).toBe('PIN changed.');

    await click(view.$('button[name="lock"]'));
    expect(client.lock).toHaveBeenCalled();
    expect(view.$('[data-testid="pin-status"]')?.textContent).toContain('locked');

    await typeInto(view.$('[data-testid="pin-change"] input[name="currentPin"]'), '12345678');
    await click(view.$('button[name="remove-pin"]'));
    expect(client.disablePin).toHaveBeenCalledWith('12345678');
    expect(view.$('[data-testid="pin-status"]')?.textContent).toBe('PIN is off');

    client.enablePin.mockClear();
    await (async () => {
      const form = view.$('[data-testid="pin-enable"]')!;
      await typeInto(form.querySelector('input[name="newPin"]'), '12345678');
      await typeInto(form.querySelector('input[name="confirmPin"]'), '12345678');
      await submit(form);
    })();
    await click(view.$('button[name="wipe"]'));
    expect(client.wipe).not.toHaveBeenCalled();
    await click(view.$('button[name="confirm-wipe"]'));
    expect(client.wipe).toHaveBeenCalled();
  });
});
