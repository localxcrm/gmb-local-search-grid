// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import { SETTINGS_KEY } from '@/lib/settings';
import { GeneralSettings } from './GeneralSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const tick = () => act(async () => {});

describe('GeneralSettings', () => {
  it('shows migrated defaults and saves changes', async () => {
    const area = createStorageArea({ [SETTINGS_KEY]: { defaultKeyword: 'pizza' } });
    act(() => root.render(<GeneralSettings area={area} />));
    await tick();
    const enabled = container.querySelector<HTMLInputElement>('input[name="enabled"]')!;
    const clickOnly = container.querySelector<HTMLInputElement>('input[name="clickOnly"]')!;
    const keyword = container.querySelector<HTMLInputElement>('input[name="defaultKeyword"]')!;
    expect(enabled.checked).toBe(true);
    expect(clickOnly.checked).toBe(false);
    expect(keyword.value).toBe('pizza');

    await act(async () => clickOnly.click());
    await tick();
    expect(area.data.get(SETTINGS_KEY)).toEqual({
      version: 1,
      enabled: true,
      clickOnly: true,
      defaultKeyword: 'pizza',
      collectReviewsLimit: 2000,
      collectPostsLimit: 300,
      listCategories: 'all',
      baseMap: 'public',
      language: 'auto',
    });
    expect(container.textContent).toContain('Saved');
  });

  it('lists the languages by their own names and saves the choice', async () => {
    const area = createStorageArea();
    act(() => root.render(<GeneralSettings area={area} />));
    await tick();
    const select = container.querySelector<HTMLSelectElement>('select[name="language"]')!;
    expect(select.value).toBe('auto');
    expect([...select.options].map((o) => o.value)).toEqual(['auto', 'en', 'pt-BR', 'es']);
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Automatic (browser language)',
      'English',
      'Português (Brasil)',
      'Español',
    ]);
    await act(async () => {
      select.value = 'pt-BR';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await tick();
    expect((area.data.get(SETTINGS_KEY) as { language: string }).language).toBe('pt-BR');
  });

  it('chooses what the result list shows and whether the base map is loaded', async () => {
    const area = createStorageArea();
    act(() => root.render(<GeneralSettings area={area} />));
    await tick();
    const select = (name: string) =>
      container.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
    expect(select('listCategories').value).toBe('all');
    expect([...select('listCategories').options].map((o) => o.value)).toEqual([
      'all',
      'primary',
      'off',
    ]);
    expect(select('baseMap').value).toBe('public');
    expect([...select('baseMap').options].map((o) => o.value)).toEqual(['public', 'none']);
    // The page says who sees what when the public base map is on.
    expect(container.textContent).toContain('OpenFreeMap');
    expect(container.textContent).toMatch(/region shown and your IP address/);

    const choose = async (name: string, value: string) => {
      const el = select(name);
      await act(async () => {
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await tick();
    };
    await choose('listCategories', 'primary');
    await choose('baseMap', 'none');
    expect(area.data.get(SETTINGS_KEY)).toMatchObject({
      listCategories: 'primary',
      baseMap: 'none',
    });
    expect(select('baseMap').value).toBe('none');
  });

  it('says so when a change cannot be saved, and clears the message once one is', async () => {
    const area = createStorageArea();
    act(() => root.render(<GeneralSettings area={area} />));
    await tick();
    const set = area.set;
    area.set = async () => {
      throw new Error('QUOTA_BYTES_PER_ITEM quota exceeded');
    };
    const clickOnly = () => container.querySelector<HTMLInputElement>('input[name="clickOnly"]')!;
    await act(async () => clickOnly().click());
    await tick();
    expect(container.querySelector('[data-testid=general-error]')?.getAttribute('role')).toBe(
      'alert',
    );
    expect(clickOnly().checked).toBe(false);
    expect(container.textContent).not.toContain('Saved');

    area.set = set;
    await act(async () => clickOnly().click());
    await tick();
    expect(container.querySelector('[data-testid=general-error]')).toBeNull();
    expect(clickOnly().checked).toBe(true);
    expect(area.data.get(SETTINGS_KEY)).toMatchObject({ clickOnly: true });
  });

  it('edits the "Load all" limits, clamped to their bounds', async () => {
    const area = createStorageArea();
    act(() => root.render(<GeneralSettings area={area} />));
    await tick();
    const input = (name: string) =>
      container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    expect(input('collectReviewsLimit').value).toBe('2000');
    expect(input('collectPostsLimit').value).toBe('300');

    const set = async (name: string, value: string) => {
      const el = input(name);
      await act(async () => {
        el.value = value;
        el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      });
      await tick();
    };
    await set('collectReviewsLimit', '500');
    expect(area.data.get(SETTINGS_KEY)).toMatchObject({ collectReviewsLimit: 500 });
    await set('collectPostsLimit', '999999');
    expect(area.data.get(SETTINGS_KEY)).toMatchObject({
      collectReviewsLimit: 500,
      collectPostsLimit: 2000,
    });
    expect(input('collectPostsLimit').value).toBe('2000');
  });
});
