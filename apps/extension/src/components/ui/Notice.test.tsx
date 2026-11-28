// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { Notice, type NoticeTone } from './Notice';

describe('Notice', () => {
  it('announces by tone: errors at once, the rest politely, plain hints not at all', () => {
    const roleOf = (tone: NoticeTone) =>
      render(<Notice tone={tone}>text</Notice>)
        .$('.ui-notice')
        ?.getAttribute('role') ?? null;
    expect(roleOf('error')).toBe('alert');
    expect(roleOf('warn')).toBe('status');
    expect(roleOf('ok')).toBe('status');
    expect(roleOf('info')).toBe('status');
    expect(roleOf('neutral')).toBeNull();
  });

  it('is neutral by default and lets the caller change the role', () => {
    const plain = render(<Notice>text</Notice>);
    expect(plain.$('.ui-notice')?.getAttribute('data-tone')).toBe('neutral');
    const quiet = render(
      <Notice tone="error" role="status">
        text
      </Notice>,
    );
    expect(quiet.$('.ui-notice')?.getAttribute('role')).toBe('status');
  });

  it('gives each tone its own icon shape, hidden from screen readers', () => {
    const iconOf = (tone: NoticeTone) =>
      render(<Notice tone={tone}>text</Notice>).$('.ui-notice__icon svg');
    const names = (['info', 'ok', 'warn', 'error'] as const).map((tone) =>
      iconOf(tone)?.getAttribute('data-icon'),
    );
    expect(new Set(names).size).toBe(4);
    expect(iconOf('warn')?.getAttribute('aria-hidden')).toBe('true');
    const custom = render(<Notice icon="shield">text</Notice>);
    expect(custom.$('.ui-notice__icon svg')?.getAttribute('data-icon')).toBe('shield');
  });

  it('shows the title, the text and the actions', () => {
    const view = render(
      <Notice
        tone="warn"
        title="2 recent reviews have no reply"
        actions={<button type="button">Draft replies</button>}
      >
        Replies in the first week are the ones people read.
      </Notice>,
    );
    expect(view.$('.ui-notice__title')?.textContent).toBe('2 recent reviews have no reply');
    expect(view.$('.ui-notice__body')?.textContent).toBe(
      'Replies in the first week are the ones people read.',
    );
    expect(view.$('.ui-notice__actions button')?.textContent).toBe('Draft replies');
    expect(view.$('.ui-notice__dismiss')).toBeNull();
  });

  it('has a named close button when it can be dismissed', async () => {
    const onDismiss = vi.fn();
    const view = render(
      <Notice tone="info" onDismiss={onDismiss} dismissLabel="Hide tip">
        text
      </Notice>,
    );
    const button = view.$('button[aria-label="Hide tip"]');
    await click(button);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    const fallback = render(<Notice onDismiss={onDismiss}>text</Notice>);
    expect(fallback.$('button')?.getAttribute('aria-label')).toBe('Dismiss');
  });
});
