import { describe, expect, it } from 'vitest';
import { normalizeDataForSeoCredentials } from './dataforseo-credentials';

const token = (text: string) => btoa(text);

describe('normalizeDataForSeoCredentials', () => {
  it('trims spaces, line breaks and quotes', () => {
    expect(normalizeDataForSeoCredentials('  me@example.com\n', ' "abc123def" \n')).toEqual({
      login: 'me@example.com',
      password: 'abc123def',
    });
  });

  it('accepts the Base64 token pasted as the password', () => {
    const t = token('me@example.com:abc123def');
    expect(normalizeDataForSeoCredentials('me@example.com', t)).toEqual({
      login: 'me@example.com',
      password: 'abc123def',
    });
    expect(normalizeDataForSeoCredentials('', `Basic ${t}`)).toEqual({
      login: 'me@example.com',
      password: 'abc123def',
    });
  });

  it('accepts the token pasted in both fields', () => {
    const t = token('me@example.com:abc123def');
    expect(normalizeDataForSeoCredentials(t, t).login).toBe('me@example.com');
  });

  it('keeps a password that merely looks like Base64', () => {
    expect(normalizeDataForSeoCredentials('me@example.com', 'abcd1234efgh5678')).toEqual({
      login: 'me@example.com',
      password: 'abcd1234efgh5678',
    });
  });

  it('keeps what was typed when a token names another login', () => {
    const t = token('other@example.com:abc123def');
    expect(normalizeDataForSeoCredentials('me@example.com', t)).toEqual({
      login: 'me@example.com',
      password: t,
    });
  });
});
