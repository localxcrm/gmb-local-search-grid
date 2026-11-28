// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { REPORT_HEADER_KEY } from '@/lib/report/header';
import { createStorageArea } from '@/test/chrome-mock';
import { mount, settle, submit, typeInto } from '@/test/react';
import { ReportHeaderSettings } from './ReportHeaderSettings';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const field = (name: string) => view!.$(`input[name="${name}"]`) as HTMLInputElement;

describe('ReportHeaderSettings', () => {
  it('starts empty and saves the agency name and the contact line on this device', async () => {
    const local = createStorageArea();
    view = mount(<ReportHeaderSettings area={local} />);
    await settle();
    expect(view.container.textContent).toContain('Report header');
    expect(view.container.textContent).toContain('stay on this device');
    expect(field('reportAuthor').value).toBe('');
    expect(field('reportContact').value).toBe('');
    // No logo upload for now: text fields only.
    expect(view.container.querySelectorAll('input[type="file"]')).toHaveLength(0);

    await typeInto(field('reportAuthor'), '  Lua Local SEO ');
    await typeInto(field('reportContact'), 'hello@lualocal.example · +55 11 5555-0100');
    expect(local.data.has(REPORT_HEADER_KEY)).toBe(false);
    await submit(view.$('form'));
    expect(local.data.get(REPORT_HEADER_KEY)).toEqual({
      author: 'Lua Local SEO',
      contact: 'hello@lualocal.example · +55 11 5555-0100',
    });
    expect(field('reportAuthor').value).toBe('Lua Local SEO');
    expect(view.container.textContent).toContain('Saved');
  });

  it('shows what was saved and saves an edit when the field is left', async () => {
    const local = createStorageArea({
      [REPORT_HEADER_KEY]: { author: 'Lua Local SEO', contact: 'hello@lualocal.example' },
    });
    view = mount(<ReportHeaderSettings area={local} />);
    await settle();
    expect(field('reportAuthor').value).toBe('Lua Local SEO');
    expect(field('reportContact').value).toBe('hello@lualocal.example');

    await typeInto(field('reportContact'), '');
    await act(async () => {
      field('reportContact').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await settle();
    expect(local.data.get(REPORT_HEADER_KEY)).toEqual({ author: 'Lua Local SEO', contact: '' });
  });
});
