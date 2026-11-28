// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { referencedText, render } from '@/test/kit';
import { Section } from './Section';

describe('Section', () => {
  it('is a region named by its heading', () => {
    const view = render(
      <Section title="Identifiers" description="Read from the page">
        <p>body</p>
      </Section>,
    );
    const section = view.$('section');
    expect(referencedText(section, 'aria-labelledby')).toBe('Identifiers');
    expect(view.$('h2')?.className).toBe('ui-section__title');
    expect(view.$('.ui-section__desc')?.textContent).toBe('Read from the page');
    expect(view.$('.ui-section__body')?.textContent).toBe('body');
    expect(section?.getAttribute('data-size')).toBe('md');
  });

  it('takes the heading level, the eyebrow kind and a fixed heading id', () => {
    const view = render(
      <Section title="Links" level={3} kind="eyebrow" titleId="links-title" size="lg">
        body
      </Section>,
    );
    const heading = view.$('h3');
    expect(heading?.id).toBe('links-title');
    expect(heading?.className).toBe('ui-eyebrow');
    expect(view.$('h2')).toBeNull();
    expect(view.$('section')?.getAttribute('aria-labelledby')).toBe('links-title');
    expect(view.$('section')?.getAttribute('data-size')).toBe('lg');
  });

  it('gives two sections different heading ids', () => {
    const view = render(
      <>
        <Section title="One">a</Section>
        <Section title="Two">b</Section>
      </>,
    );
    const ids = [...view.container.querySelectorAll('h2')].map((heading) => heading.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('wraps the content in a card when asked, with the card options', () => {
    const plain = render(<Section title="Plain">body</Section>);
    expect(plain.$('.ui-card')).toBeNull();

    const card = render(
      <Section title="Card" card>
        body
      </Section>,
    );
    expect(card.$('.ui-section__body')?.classList.contains('ui-card')).toBe(true);
    expect(card.$('.ui-card')?.getAttribute('data-padding')).toBe('md');

    const flush = render(
      <Section title="Flush" card={{ padding: 'none', tone: 'solid' }}>
        body
      </Section>,
    );
    expect(flush.$('.ui-card')?.getAttribute('data-padding')).toBe('none');
    expect(flush.$('.ui-card')?.getAttribute('data-tone')).toBe('solid');
  });

  it('shows the actions and leaves the body out when there is no content', () => {
    const view = render(
      <Section title="Scans" actions={<button type="button">Refresh</button>} card />,
    );
    expect(view.$('.ui-section__actions button')?.textContent).toBe('Refresh');
    expect(view.$('.ui-section__body')).toBeNull();
  });
});
