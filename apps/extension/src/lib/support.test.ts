import { describe, expect, it } from 'vitest';
import { ideaMailto, supportMailto } from './support';

describe('support links', () => {
  it('names the extension and the version in the support subject', () => {
    const url = new URL(supportMailto('help@example.org', '1.2.3'));
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe('help@example.org');
    expect(url.searchParams.get('subject')).toBe('GMB Local Search Grid 1.2.3 – Support');
    expect(url.searchParams.has('body')).toBe(false);
  });

  it('pre-fills an idea e-mail with its own subject and a short template', () => {
    const url = new URL(ideaMailto('help@example.org', '1.2.3'));
    expect(url.pathname).toBe('help@example.org');
    expect(url.searchParams.get('subject')).toBe(
      'GMB Local Search Grid 1.2.3 – Idea or update request',
    );
    const body = url.searchParams.get('body') ?? '';
    expect(body).toContain('What would you like');
    expect(body).toContain('How would it help');
    expect(body).toContain('GMB Local Search Grid 1.2.3');
  });

  it('leaves the version out when it is unknown', () => {
    const url = new URL(ideaMailto('help@example.org'));
    expect(url.searchParams.get('subject')).toBe('GMB Local Search Grid – Idea or update request');
  });
});
