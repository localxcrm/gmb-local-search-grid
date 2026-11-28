import { describe, expect, it } from 'vitest';
import {
  TEST_EXTENSION_ORIGIN,
  TEST_RUNTIME_ID,
  contentSender,
  extensionPageSender,
} from '@/test/chrome-mock';
import { isTrustedExtensionPage, trustedContentSender } from './sender';

const ctx = { runtimeId: TEST_RUNTIME_ID, extensionOrigin: TEST_EXTENSION_ORIGIN };

describe('trustedContentSender', () => {
  it('accepts our content script on Maps and Search', () => {
    expect(trustedContentSender(contentSender(), ctx)).toEqual({
      tabId: 7,
      url: 'https://www.google.com/maps/place/Example/@1,2,15z',
    });
    const search = 'https://www.google.com/search?q=bakery&tbm=lcl';
    expect(trustedContentSender(contentSender(search, 3), ctx)?.tabId).toBe(3);
  });

  it('rejects other extensions, sub-frames and senders without a tab', () => {
    expect(trustedContentSender(contentSender(undefined, 7, { id: 'other' }), ctx)).toBeNull();
    expect(trustedContentSender(contentSender(undefined, 7, { frameId: 2 }), ctx)).toBeNull();
    expect(trustedContentSender(extensionPageSender(), ctx)).toBeNull();
    expect(trustedContentSender(undefined, ctx)).toBeNull();
  });

  it('rejects tabs outside the fixed host permissions', () => {
    for (const url of [
      'https://evil.example/maps/place/x',
      'http://www.google.com/maps/place/x',
      'https://www.google.com/mail/',
      'https://www.google.com/searchfoo',
      'https://maps.google.com/maps/place/x',
      'https://user:pw@www.google.com/maps/place/x',
    ]) {
      expect(trustedContentSender(contentSender(url), ctx), url).toBeNull();
    }
    // Tab URL fine but frame URL not allowed.
    const mixed = contentSender(undefined, 7, { url: 'https://evil.example/' });
    expect(trustedContentSender(mixed, ctx)).toBeNull();
  });
});

describe('isTrustedExtensionPage', () => {
  it('accepts our own pages only', () => {
    expect(isTrustedExtensionPage(extensionPageSender(), ctx)).toBe(true);
    expect(isTrustedExtensionPage(extensionPageSender('/options.html'), ctx)).toBe(true);
    expect(isTrustedExtensionPage({ ...extensionPageSender(), id: 'other' }, ctx)).toBe(false);
    expect(
      isTrustedExtensionPage({ id: TEST_RUNTIME_ID, url: 'chrome-extension://other/x.html' }, ctx),
    ).toBe(false);
    expect(isTrustedExtensionPage(contentSender(), ctx)).toBe(false);
  });

  it('accepts our page opened as a regular tab (top frame only)', () => {
    const url = `${TEST_EXTENSION_ORIGIN}/options.html`;
    const inTab = { ...extensionPageSender('/options.html'), frameId: 0, tab: { id: 9, url } };
    expect(isTrustedExtensionPage(inTab, ctx)).toBe(true);
    // Tab URL hidden from us: the frame URL alone decides.
    expect(isTrustedExtensionPage({ ...inTab, tab: { id: 9 } }, ctx)).toBe(true);
    expect(isTrustedExtensionPage({ ...inTab, frameId: 1 }, ctx)).toBe(false);
    // Our page framed inside another site's tab.
    const framed = { ...inTab, tab: { id: 9, url: 'https://www.google.com/maps/place/x' } };
    expect(isTrustedExtensionPage(framed, ctx)).toBe(false);
    // A content script stays a content script, whatever its tab.
    expect(isTrustedExtensionPage(contentSender(), ctx)).toBe(false);
  });
});
