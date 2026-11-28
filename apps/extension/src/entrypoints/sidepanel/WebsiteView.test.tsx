// @vitest-environment happy-dom
import type { PlaceDetails } from '@gbp/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPageModules } from '@/lib/background/modules';
import { createSiteFetcher } from '@/lib/background/website-fetch';
import { createWebsiteModule } from '@/lib/background/website-setup';
import { createModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { createMemoryWebsiteAuditStore } from '@/lib/website/store';
import { GOOD_HOME, PARTIAL_HOME, PROFILE, US_PROFILE } from '@/test/site-fixtures';
import { click, mount, settle, submit, typeInto } from '@/test/react';
import { WebsiteView } from './WebsiteView';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const vault = (...providers: string[]): VaultStatus => ({
  pinEnabled: false,
  locked: false,
  failedAttempts: 0,
  lockedOutUntil: null,
  configured: providers.map((provider) => ({ provider })) as VaultStatus['configured'],
});
const placeOf = (profile: typeof PROFILE | typeof US_PROFILE, website: string): PlaceDetails => ({
  name: profile.name,
  primaryCategory: profile.primaryCategory,
  categories: [profile.primaryCategory],
  address: profile.address,
  phone: profile.phone,
  website,
});
const buttonByText = (text: string) =>
  [...(view?.container.querySelectorAll('button') ?? [])].find((b) => b.textContent === text) ??
  null;

function setup(page: string, granted = true) {
  const fetchMock = vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response(page, { headers: { 'content-type': 'text/html' } }),
  );
  const generate = vi.fn(async () => ({
    text: 'Title: Better title\nDescription: Better description.',
    model: 'm',
    usage: { inputTokens: 1, outputTokens: 1 },
  }));
  const route = createPageModules([
    createWebsiteModule({
      store: createMemoryWebsiteAuditStore(),
      fetchPage: createSiteFetcher({ fetch: fetchMock, hasHostPermission: async () => granted }),
      generate,
      configured: async () => ['openai'],
      now: () => Date.UTC(2026, 10, 18),
      newId: () => 'w1',
    }),
  ]);
  return { fetchMock, generate, client: createModuleClient(async (m) => route(m)) };
}

describe('WebsiteView', () => {
  it('prefills from the profile, asks Chrome for that one site and shows the audit', async () => {
    const s = setup(GOOD_HOME);
    const requestPermission = vi.fn(async (_origins: string[]) => true);
    const download = vi.fn();
    view = mount(
      <WebsiteView
        place={placeOf(PROFILE, 'https://www.padarialuanova.example/')}
        client={s.client}
        vault={vault('openai')}
        download={download}
        requestPermission={requestPermission}
        now={() => Date.UTC(2026, 10, 18)}
      />,
    );
    await settle();
    expect(view.$<HTMLInputElement>('input[name=website-url]')?.value).toBe(
      'https://www.padarialuanova.example/',
    );
    // City and neighborhood are guessed from the address.
    expect(view.$<HTMLInputElement>('input[name=website-city]')?.value).toBe('São Paulo');
    expect(view.$<HTMLInputElement>('input[name=website-neighborhood]')?.value).toBe('Bela Vista');
    expect(view.$('[data-testid=website-permission-note]')?.textContent).toContain(
      'this one website',
    );

    await submit(view.$('form'));
    expect(requestPermission).toHaveBeenCalledExactlyOnceWith([
      'https://www.padarialuanova.example/*',
      'http://www.padarialuanova.example/*',
      'https://padarialuanova.example/*',
      'http://padarialuanova.example/*',
    ]);
    expect(
      Number(view.$('[data-testid=website-score]')?.textContent?.split('/')[0]),
    ).toBeGreaterThan(90);
    expect(view.$('[data-check="nap.phone"]')?.getAttribute('data-status')).toBe('pass');
    expect(view.$('[data-check="nap.phone"]')?.textContent).toContain('match');
    const hours = view.$('[data-check="hours"]');
    expect(hours?.getAttribute('data-status')).toBe('na');
    expect(hours?.textContent).toContain('not available yet');

    await click(view.$('[data-testid=website-suggest]'));
    expect(s.generate).toHaveBeenCalledOnce();
    expect(view.$('[data-testid=website-suggestion]')?.textContent).toContain('Better title');

    await click(buttonByText('Export JSON'));
    expect(download.mock.calls[0]?.[0]).toBe('website-audit-2026-11-18.json');
    expect(String(download.mock.calls[0]?.[1])).not.toContain('"primaryCategory"');
  });

  it('reads nothing when Chrome denies the permission', async () => {
    const s = setup(GOOD_HOME);
    view = mount(
      <WebsiteView
        place={placeOf(PROFILE, 'https://www.padarialuanova.example/')}
        client={s.client}
        vault={vault()}
        download={() => undefined}
        requestPermission={async () => false}
      />,
    );
    await settle();
    await submit(view.$('form'));
    expect(view.$('[role=alert]')?.textContent).toContain('Chrome did not grant access');
    expect(s.fetchMock).not.toHaveBeenCalled();
    expect(view.$('[data-testid=website-result]')).toBeNull();
    // No AI key: no suggestion button either way.
    expect(view.$('[data-testid=website-suggest]')).toBeNull();
  });

  it('refuses a local address without asking Chrome for anything', async () => {
    const s = setup(GOOD_HOME);
    const requestPermission = vi.fn(async () => true);
    view = mount(
      <WebsiteView
        place={placeOf(PROFILE, '')}
        client={s.client}
        vault={vault()}
        download={() => undefined}
        requestPermission={requestPermission}
      />,
    );
    await settle();
    await typeInto(view.$<HTMLInputElement>('input[name=website-url]'), 'http://192.168.0.1/');
    await submit(view.$('form'));
    expect(view.$('[role=alert]')?.textContent).toContain('Only public websites are read');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(s.fetchMock).not.toHaveBeenCalled();
  });

  it('refuses Google and the providers without asking Chrome for anything', async () => {
    const s = setup(GOOD_HOME);
    const requestPermission = vi.fn(async () => true);
    const releasePermission = vi.fn(async () => undefined);
    view = mount(
      <WebsiteView
        place={placeOf(PROFILE, '')}
        client={s.client}
        vault={vault()}
        download={() => undefined}
        requestPermission={requestPermission}
        releasePermission={releasePermission}
      />,
    );
    await settle();
    for (const url of ['google.com', 'https://maps.google.com/', 'www.api.openai.com']) {
      await typeInto(view.$<HTMLInputElement>('input[name=website-url]'), url);
      await submit(view.$('form'));
      expect(view.$('[role=alert]')?.textContent, url).toContain('Only public websites are read');
    }
    expect(requestPermission).not.toHaveBeenCalled();
    expect(releasePermission).not.toHaveBeenCalled();
    expect(s.fetchMock).not.toHaveBeenCalled();
  });

  it('gives the access back when the audit is refused or fails, not when it finishes', async () => {
    const origins = [
      'https://www.padarialuanova.example/*',
      'http://www.padarialuanova.example/*',
      'https://padarialuanova.example/*',
      'http://padarialuanova.example/*',
    ];
    const render = (client: ReturnType<typeof setup>['client']) => {
      const releasePermission = vi.fn(async (_origins: string[]) => undefined);
      view?.unmount();
      view = mount(
        <WebsiteView
          place={placeOf(PROFILE, 'https://www.padarialuanova.example/')}
          client={client}
          vault={vault()}
          download={() => undefined}
          requestPermission={async () => true}
          releasePermission={releasePermission}
        />,
      );
      return releasePermission;
    };

    // The worker answers with an error (here: the fetch is refused).
    const refused = render(setup(GOOD_HOME, false).client);
    await settle();
    await submit(view!.$('form'));
    expect(view!.$('[data-testid=website-result]')).toBeNull();
    expect(refused).toHaveBeenCalledExactlyOnceWith(origins);

    // The message never gets an answer (the worker stopped): same thing.
    const dead = render(
      createModuleClient(async (m) => {
        if ((m as { type?: string }).type === 'website/run') throw new Error('worker gone');
        return { ok: true, data: [] };
      }),
    );
    await settle();
    await submit(view!.$('form'));
    expect(view!.$('[role=alert]')).not.toBeNull();
    expect(dead).toHaveBeenCalledExactlyOnceWith(origins);

    // A finished audit: the service worker already gave the access back.
    const done = render(setup(GOOD_HOME).client);
    await settle();
    await submit(view!.$('form'));
    expect(view!.$('[data-testid=website-result]')).not.toBeNull();
    expect(done).not.toHaveBeenCalled();
  });

  it('follows the business in the tab and keeps edits while it stays the same', async () => {
    const s = setup(GOOD_HOME);
    const props = {
      client: s.client,
      allowed: true,
      vault: vault(),
      download: () => undefined,
      requestPermission: async () => true,
    };
    const value = (name: string) => view?.$<HTMLInputElement>(`input[name=${name}]`)?.value;
    const a = { ...placeOf(PROFILE, 'https://www.padarialuanova.example/'), cid: '111' };
    view = mount(<WebsiteView place={a} {...props} />);
    await settle();
    await typeInto(view.$<HTMLInputElement>('input[name=website-phone]'), '+55 11 0000-0000');

    // The same business read again (a new object): the edit stays.
    view.rerender(<WebsiteView place={{ ...a }} {...props} />);
    await settle();
    expect(value('website-phone')).toBe('+55 11 0000-0000');
    expect(value('website-name')).toBe(PROFILE.name);

    // Another business, without a website: nothing of the first one is left.
    const b = { ...placeOf(US_PROFILE, ''), cid: '222' };
    view.rerender(<WebsiteView place={b} {...props} />);
    await settle();
    expect(value('website-url')).toBe('');
    expect(value('website-name')).toBe(US_PROFILE.name);
    expect(value('website-address')).toBe(US_PROFILE.address);
    expect(value('website-phone')).toBe(US_PROFILE.phone);

    // The tab leaves the profile: the form is kept as it is.
    view.rerender(<WebsiteView place={null} {...props} />);
    await settle();
    expect(value('website-name')).toBe(US_PROFILE.name);
  });

  it('shows partial NAP with the call-tracking warning and the fix list', async () => {
    const s = setup(PARTIAL_HOME);
    view = mount(
      <WebsiteView
        place={placeOf(US_PROFILE, 'acme.example')}
        client={s.client}
        vault={vault()}
        download={() => undefined}
        requestPermission={async () => true}
      />,
    );
    await settle();
    await submit(view.$('form'));
    expect(s.fetchMock.mock.calls[0]?.[0]).toBe('https://acme.example/');
    const phone = view.$('[data-check="nap.phone"]');
    expect(phone?.getAttribute('data-status')).toBe('warn');
    expect(phone?.textContent).toContain('partial');
    expect(phone?.querySelector('[data-note=call_tracking]')?.textContent).toContain(
      'call-tracking number',
    );
    expect(view.$('[data-check="nap.address"]')?.textContent).toContain('missing');
    const fixes = [...(view.$('[data-testid=website-fixes]')?.querySelectorAll('li') ?? [])];
    expect(fixes[0]?.getAttribute('data-fix')).toBe('nap.address');
    expect(view.$('[data-testid=website-history]')?.querySelectorAll('li')).toHaveLength(1);
  });
});
