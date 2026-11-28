// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { CheckItem, CheckList } from './CheckList';

describe('CheckList', () => {
  it('is a list whose items say their state in words', () => {
    const view = render(
      <CheckList aria-label="Profile checklist" className="mt-2">
        <CheckItem status="pass">Has a website</CheckItem>
        <CheckItem status="fail">Has opening hours</CheckItem>
        <CheckItem status="unknown" note="not available yet">
          Posts in the last 30 days
        </CheckItem>
      </CheckList>,
    );
    const list = view.$('ul');
    expect(list?.getAttribute('aria-label')).toBe('Profile checklist');
    expect(list?.className).toBe('ui-checks mt-2');
    const items = [...view.container.querySelectorAll('li')];
    expect(items.map((item) => item.getAttribute('data-status'))).toEqual([
      'pass',
      'fail',
      'unknown',
    ]);
    expect(items.map((item) => item.textContent)).toEqual([
      'Passed: Has a website',
      'Failed: Has opening hours',
      'Not checked: Posts in the last 30 days (not available yet)',
    ]);
  });

  it('draws a different, decorative icon shape per state', () => {
    const view = render(
      <CheckList>
        <CheckItem status="pass">a</CheckItem>
        <CheckItem status="fail">b</CheckItem>
        <CheckItem status="unknown">c</CheckItem>
      </CheckList>,
    );
    const icons = [...view.container.querySelectorAll('.ui-checks__icon svg')];
    expect(new Set(icons.map((icon) => icon.getAttribute('data-icon'))).size).toBe(3);
    expect(icons.every((icon) => icon.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('takes the spoken state and attributes from the caller', () => {
    const view = render(
      <CheckList>
        <CheckItem status="pass" statusText="Aprovado" className="py-1" data-check="website">
          Tem site
        </CheckItem>
      </CheckList>,
    );
    const item = view.$('li');
    expect(item?.textContent).toBe('Aprovado: Tem site');
    expect(item?.className).toBe('ui-checks__item py-1');
    expect(item?.getAttribute('data-check')).toBe('website');
    expect(view.$('.ui-checks__note')).toBeNull();
  });
});
