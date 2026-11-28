// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { List, ListItem } from './List';

describe('List', () => {
  it('is a list of rows', () => {
    const view = render(
      <List aria-label="Saved scans" className="mt-2">
        <ListItem title="dentist near me" meta="7×7 · 2 minutes ago" />
        <ListItem title="emergency dentist" />
      </List>,
    );
    const list = view.$('ul');
    expect(list?.getAttribute('aria-label')).toBe('Saved scans');
    expect(list?.getAttribute('data-density')).toBe('normal');
    expect(list?.className).toBe('ui-list mt-2');
    expect(view.container.querySelectorAll('li').length).toBe(2);
    const compact = render(<List density="compact" />);
    expect(compact.$('ul')?.getAttribute('data-density')).toBe('compact');
  });
});

describe('ListItem', () => {
  it('shows lead, two lines, extra content and trail, with no control of its own', () => {
    const view = render(
      <List>
        <ListItem
          title="dentist near me"
          meta="7×7 · 2 minutes ago"
          lead={<span>L</span>}
          trail={<span>T</span>}
          className="py-1"
          data-testid="row"
        >
          <span>extra</span>
        </ListItem>
      </List>,
    );
    const item = view.$('li');
    expect(item?.className).toBe('ui-list__item py-1');
    expect(item?.getAttribute('data-testid')).toBe('row');
    expect(item?.hasAttribute('data-interactive')).toBe(false);
    expect(view.$('.ui-list__lead')?.textContent).toBe('L');
    expect(view.$('.ui-list__title')?.textContent).toBe('dentist near me');
    expect(view.$('.ui-list__meta')?.textContent).toBe('7×7 · 2 minutes ago');
    expect(view.$('.ui-list__content')?.textContent).toBe(
      'dentist near me7×7 · 2 minutes agoextra',
    );
    expect(view.$('.ui-list__trail')?.textContent).toBe('T');
    expect(view.$('button, a')).toBeNull();
  });

  it('with onClick is one button that holds the whole row', async () => {
    const onClick = vi.fn();
    const view = render(
      <List>
        <ListItem title="dentist near me" meta="7×7" onClick={onClick} actionTitle="Open scan" />
      </List>,
    );
    const button = view.$<HTMLButtonElement>('li > button');
    expect(view.$('li')?.getAttribute('data-interactive')).toBe('');
    expect(button?.type).toBe('button');
    expect(button?.title).toBe('Open scan');
    expect(button?.textContent).toBe('dentist near me7×7');
    expect(view.container.querySelectorAll('button').length).toBe(1);
    await click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('with href is one safe external link', () => {
    const view = render(
      <List>
        <ListItem
          title="Write a review"
          href="https://example.com/review"
          onClick={() => undefined}
        />
      </List>,
    );
    const link = view.$<HTMLAnchorElement>('li > a');
    expect(link?.getAttribute('href')).toBe('https://example.com/review');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer');
    expect(link?.textContent).toBe('Write a review');
    expect(view.$('button')).toBeNull();
  });
});
