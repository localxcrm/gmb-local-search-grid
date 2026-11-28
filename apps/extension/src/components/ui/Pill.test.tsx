// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { CategoryPills, Pill } from './Pill';

describe('Pill', () => {
  it('is a plain span with the category', () => {
    const view = render(<Pill>Cosmetic dentist</Pill>);
    const pill = view.$('.ui-pill');
    expect(pill?.tagName).toBe('SPAN');
    expect(pill?.textContent).toBe('Cosmetic dentist');
    expect(pill?.hasAttribute('data-primary')).toBe(false);
    expect(pill?.hasAttribute('data-muted')).toBe(false);
    expect(view.$('svg')).toBeNull();
  });

  it('tells the primary category apart by a star and by words, not only colour', () => {
    const view = render(<Pill primary>Dentist</Pill>);
    const pill = view.$('.ui-pill');
    expect(pill?.getAttribute('data-primary')).toBe('');
    expect(view.$('.ui-pill__icon svg')?.getAttribute('data-icon')).toBe('star');
    expect(view.$('.ui-pill__icon svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(view.$('.sr-only')?.textContent).toBe('Primary category: ');
    expect(pill?.textContent).toBe('Primary category: Dentist');
  });

  it('takes the spoken prefix, the muted state and attributes', () => {
    const view = render(
      <>
        <Pill primary primaryLabel="Categoria principal">
          Dentista
        </Pill>
        <Pill muted className="italic" data-testid="none">
          No secondary categories
        </Pill>
      </>,
    );
    expect(view.$('.sr-only')?.textContent).toBe('Categoria principal: ');
    const muted = view.$('[data-testid="none"]');
    expect(muted?.getAttribute('data-muted')).toBe('');
    expect(muted?.className).toBe('ui-pill italic');
  });
});

describe('CategoryPills', () => {
  it('is a named list with the primary category first', () => {
    const view = render(
      <CategoryPills
        label="Categories"
        primary="Dentist"
        secondary={['Cosmetic dentist', 'Emergency dental service']}
      />,
    );
    const list = view.$('ul');
    expect(list?.getAttribute('aria-label')).toBe('Categories');
    const items = [...view.container.querySelectorAll('li')];
    expect(items.map((item) => item.textContent)).toEqual([
      'Primary category: Dentist',
      'Cosmetic dentist',
      'Emergency dental service',
    ]);
    expect(items.map((item) => item.hasAttribute('data-primary'))).toEqual([true, false, false]);
  });

  it('keeps repeated categories and shows a muted placeholder when there is no secondary one', () => {
    const repeated = render(
      <CategoryPills label="Categories" secondary={['Dentist', 'Dentist']} />,
    );
    expect(repeated.container.querySelectorAll('li').length).toBe(2);

    const empty = render(
      <CategoryPills
        label="Categories"
        primary="Dentist"
        primaryLabel="Main"
        emptyLabel="No secondary categories"
        className="mt-2"
      />,
    );
    const items = [...empty.container.querySelectorAll('li')];
    expect(items.map((item) => item.textContent)).toEqual([
      'Main: Dentist',
      'No secondary categories',
    ]);
    expect(items[1]?.getAttribute('data-muted')).toBe('');
    expect(empty.$('ul')?.className).toBe('ui-pills mt-2');

    const silent = render(<CategoryPills label="Categories" primary="Dentist" />);
    expect(silent.container.querySelectorAll('li').length).toBe(1);
  });
});
