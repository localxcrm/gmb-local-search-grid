import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import { describe, expect, it } from 'vitest';
import {
  TEST_EXTENSION_ORIGIN,
  TEST_RUNTIME_ID,
  contentSender,
  createStorageArea,
  extensionPageSender,
} from '@/test/chrome-mock';
import { reportPayloads } from '@/test/report-fixtures';
import { createPageModules } from './modules';
import { REPORT_INDEX_KEY, createReportModule, reportEntryKey } from './report-setup';
import { createBackground } from './router';

const PLACE_URL = 'https://www.google.com/maps/place/Padaria+Lua/@-23.56,-46.65,17z';
const KEY = 'c'.repeat(32);

function setup() {
  const session = createStorageArea();
  const report = createReportModule({
    session,
    now: () => 1_000,
    newKey: () => KEY,
  });
  const bg = createBackground({
    runtimeId: TEST_RUNTIME_ID,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    session,
    sync: createStorageArea(),
    now: () => 1_000,
    getParserMap: async () => ({ map: DEFAULT_PARSER_MAP, origin: 'fallback' as const }),
    sendToTab: async () => undefined,
    setBadge: () => undefined,
    openSidePanel: () => undefined,
    handlePageModule: createPageModules([report.pageModule]),
  });
  return { bg, session };
}

const PUT = { type: 'report/put', payload: reportPayloads().basic_audit };
const GET = { type: 'report/get', key: KEY };

describe('report routes and senders', () => {
  it('serves both routes to our extension pages (side panel and report page)', async () => {
    const { bg, session } = setup();
    await expect(bg.handleMessage(PUT, extensionPageSender('/sidepanel.html'))).resolves.toEqual({
      ok: true,
      data: { key: KEY, expiresAt: 1_000 + 600_000 },
    });
    expect(session.data.has(reportEntryKey(KEY))).toBe(true);
    // The report page is a normal tab of the extension.
    const fromReportTab = {
      ...extensionPageSender('/report.html'),
      frameId: 0,
      tab: { id: 12, url: `${TEST_EXTENSION_ORIGIN}/report.html#kind=temp&key=${KEY}` },
    };
    await expect(bg.handleMessage(GET, fromReportTab)).resolves.toMatchObject({
      ok: true,
      data: { payload: { type: 'basic_audit', place: { name: 'Padaria Lua' } } },
    });
  });

  it('refuses them from content scripts: a Google page can neither plant nor read a report', async () => {
    const { bg, session } = setup();
    await expect(bg.handleMessage(PUT, contentSender(PLACE_URL))).resolves.toEqual({
      ok: false,
      error: 'invalid_message',
    });
    expect(session.data.size).toBe(0);

    await bg.handleMessage(PUT, extensionPageSender());
    await expect(bg.handleMessage(GET, contentSender(PLACE_URL))).resolves.toEqual({
      ok: false,
      error: 'invalid_message',
    });
    // Still there, untouched, for the page it was meant for.
    expect(session.data.get(REPORT_INDEX_KEY)).toHaveLength(1);
  });

  it('ignores them from web pages, other extensions and frames inside our tabs', async () => {
    const { bg, session } = setup();
    await bg.handleMessage(PUT, extensionPageSender());
    const before = session.data.size;
    expect(
      bg.handleMessage(GET, { url: 'https://evil.example/', origin: 'https://evil.example' }),
    ).toBeNull();
    expect(
      bg.handleMessage(GET, { id: 'other-extension', url: 'chrome-extension://other/x.html' }),
    ).toBeNull();
    // An embedded frame of our own tab is not the page itself.
    expect(
      bg.handleMessage(PUT, {
        ...extensionPageSender('/report.html'),
        frameId: 3,
        tab: { id: 12, url: `${TEST_EXTENSION_ORIGIN}/report.html` },
      }),
    ).toBeNull();
    expect(session.data.size).toBe(before);
  });
});
