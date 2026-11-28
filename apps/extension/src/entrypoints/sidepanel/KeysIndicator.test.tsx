// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mount, settle, submit, typeInto } from '@/test/react';
import { createFakeVaultClient } from '@/test/vault-client-fake';
import { KeysIndicator } from './KeysIndicator';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('KeysIndicator', () => {
  it('shows which providers are configured, without values', async () => {
    const { client } = createFakeVaultClient({
      configured: [{ provider: 'dataforseo', updatedAt: 1 }],
    });
    view = mount(<KeysIndicator client={client} />);
    await settle();
    const chip = (p: string) => view!.$(`[data-provider="${p}"]`);
    expect(chip('dataforseo')?.getAttribute('data-configured')).toBe('true');
    expect(chip('openai')?.getAttribute('data-configured')).toBe('false');
    expect(chip('dataforseo')?.textContent).toContain('DataForSEO: configured');
    expect(view.$('[data-testid="unlock-form"]')).toBeNull();
  });

  it('offers to unlock when the PIN is on and locked', async () => {
    const { client } = createFakeVaultClient({ pinEnabled: true, locked: true });
    view = mount(<KeysIndicator client={client} />);
    await settle();
    expect(view.container.textContent).toContain('Keys are locked');
    const form = view.$('[data-testid="unlock-form"]');
    await typeInto(form!.querySelector('input'), '12345678');
    await submit(form);
    expect(client.unlock).toHaveBeenCalledWith('12345678');
    expect(view.$('[data-testid="unlock-form"]')).toBeNull();
  });

  it('refreshes when the vault changes elsewhere', async () => {
    const { client, state } = createFakeVaultClient();
    let notify = () => {};
    view = mount(
      <KeysIndicator
        client={client}
        subscribe={(cb) => {
          notify = cb;
          return () => undefined;
        }}
      />,
    );
    await settle();
    state.status = { ...state.status, configured: [{ provider: 'openai', updatedAt: 2 }] };
    notify();
    await settle();
    expect(view.$('[data-provider="openai"]')?.getAttribute('data-configured')).toBe('true');
  });
});
