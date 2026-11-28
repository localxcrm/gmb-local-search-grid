// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Badge } from './Badge';
import { Icon } from './icons';

describe('Badge', () => {
  it('says its status in words, neutral by default', () => {
    const view = render(<Badge>Not set</Badge>);
    const badge = view.$('.ui-badge');
    expect(badge?.tagName).toBe('SPAN');
    expect(badge?.textContent).toBe('Not set');
    expect(badge?.getAttribute('data-tone')).toBe('neutral');
  });

  it('takes a tone, a decorative icon, classes and attributes', () => {
    const view = render(
      <Badge
        tone="ok"
        icon={<Icon name="shield" size={12} />}
        className="ml-auto"
        title="Checked today"
      >
        Key saved
      </Badge>,
    );
    const badge = view.$('.ui-badge');
    expect(badge?.getAttribute('data-tone')).toBe('ok');
    expect(badge?.className).toBe('ui-badge ml-auto');
    expect(badge?.getAttribute('title')).toBe('Checked today');
    expect(badge?.textContent).toBe('Key saved');
    expect(badge?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });
});
