import { describe, expect, it } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import { makeReviews, reportPayloads } from '@/test/report-fixtures';
import { createModuleClient } from '../messaging/module-client';
import {
  REPORT_KEY_RE,
  REPORT_MAX_CHARS,
  REPORT_MAX_ENTRIES,
  REPORT_TOTAL_MAX_BYTES,
  REPORT_TTL_MS,
  type ReportPayload,
} from '../messaging/report-messages';
import { createPageModules } from './modules';
import {
  REPORT_INDEX_KEY,
  createReportModule,
  randomReportKey,
  reportEntryKey,
} from './report-setup';

function setup(
  opts: {
    keys?: string[];
    maxChars?: number;
    maxTotalBytes?: number;
  } = {},
) {
  const session = createStorageArea();
  let now = 1_000_000;
  let n = 0;
  const module = createReportModule({
    session,
    now: () => now,
    newKey: () => opts.keys?.[n++] ?? (n++).toString(16).padStart(32, '0'),
    ...(opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}),
    ...(opts.maxTotalBytes !== undefined ? { maxTotalBytes: opts.maxTotalBytes } : {}),
  });
  const route = createPageModules([module.pageModule]);
  const send = async (m: unknown) => route(m);
  return {
    session,
    module,
    send,
    client: createModuleClient(send),
    tick: (ms: number) => (now += ms),
    now: () => now,
  };
}

const payloads = reportPayloads();

describe('report hand-over (storage.session)', () => {
  it('keeps a report under a random key and gives it back', async () => {
    const t = setup();
    const ticket = await t.client.report.put(payloads.basic_audit);
    expect(ticket.key).toMatch(REPORT_KEY_RE);
    expect(ticket.expiresAt).toBe(t.now() + REPORT_TTL_MS);
    expect(REPORT_TTL_MS).toBe(10 * 60_000);

    const entry = await t.client.report.get(ticket.key);
    expect(entry).toEqual({
      createdAt: t.now(),
      expiresAt: ticket.expiresAt,
      payload: payloads.basic_audit,
    });
    // It lives in storage.session only, under its own key.
    expect([...t.session.data.keys()].sort()).toEqual(
      [REPORT_INDEX_KEY, reportEntryKey(ticket.key)].sort(),
    );
    // Reloading the report page works for as long as the report is kept.
    await expect(t.client.report.get(ticket.key)).resolves.toMatchObject({
      payload: { type: 'basic_audit' },
    });
  });

  it('makes real keys from 128 random bits', () => {
    const keys = new Set(Array.from({ length: 50 }, randomReportKey));
    expect(keys.size).toBe(50);
    for (const key of keys) expect(key).toMatch(REPORT_KEY_RE);
  });

  it('expires a report after ten minutes and removes it by itself', async () => {
    const t = setup();
    const { key } = await t.client.report.put(payloads.geogrid);
    t.tick(REPORT_TTL_MS - 1);
    await expect(t.client.report.get(key)).resolves.toMatchObject({ payload: { type: 'geogrid' } });
    t.tick(1);
    await expect(t.client.report.get(key)).rejects.toMatchObject({ code: 'not_found' });
    // Gone from the store, not just hidden.
    expect(t.session.data.has(reportEntryKey(key))).toBe(false);
    expect(t.session.data.get(REPORT_INDEX_KEY)).toEqual([]);
  });

  it('sweeps expired reports whenever another one is handed over', async () => {
    const t = setup();
    const first = await t.client.report.put(payloads.basic_audit);
    t.tick(REPORT_TTL_MS + 1);
    const second = await t.client.report.put(payloads.posts);
    expect(t.session.data.has(reportEntryKey(first.key))).toBe(false);
    expect(t.session.data.get(REPORT_INDEX_KEY)).toEqual([
      { key: second.key, expiresAt: second.expiresAt, size: expect.any(Number) },
    ]);
    await t.module.sweep();
    expect(t.session.data.has(reportEntryKey(second.key))).toBe(true);
  });

  it('keeps at most a handful of reports, dropping the oldest', async () => {
    const t = setup();
    const keys: string[] = [];
    for (let i = 0; i < REPORT_MAX_ENTRIES + 2; i++) {
      keys.push((await t.client.report.put(payloads.basic_audit)).key);
      t.tick(1000);
    }
    const stored = [...t.session.data.keys()].filter((k) => k !== REPORT_INDEX_KEY);
    expect(stored).toHaveLength(REPORT_MAX_ENTRIES);
    await expect(t.client.report.get(keys[0]!)).rejects.toMatchObject({ code: 'not_found' });
    await expect(t.client.report.get(keys[1]!)).rejects.toMatchObject({ code: 'not_found' });
    await expect(t.client.report.get(keys.at(-1)!)).resolves.toBeTruthy();
    await expect(t.client.report.get(keys[2]!)).resolves.toBeTruthy();
  });

  it('answers not_found for an unknown key and for a record that is not a report', async () => {
    const t = setup();
    await expect(t.client.report.get('f'.repeat(32))).rejects.toMatchObject({ code: 'not_found' });
    const { key } = await t.client.report.put(payloads.basic_audit);
    // Something else wrote over the record: it is checked again on the way out.
    await t.session.set({ [reportEntryKey(key)]: { payload: { type: 'vault', secret: 'x' } } });
    await expect(t.client.report.get(key)).rejects.toMatchObject({ code: 'not_found' });
    // A record the index does not list is never served.
    const stray = 'e'.repeat(32);
    await t.session.set({
      [reportEntryKey(stray)]: {
        createdAt: t.now(),
        expiresAt: t.now() + 1000,
        payload: payloads.basic_audit,
      },
    });
    await expect(t.client.report.get(stray)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses a payload too large for storage.session', async () => {
    const t = setup();
    const big = payloads.reviews as Extract<ReportPayload, { type: 'reviews' }>;
    const text = 'x'.repeat(2000);
    const huge: ReportPayload = {
      ...big,
      data: {
        ...big.data,
        reviews: makeReviews(200).map((r) => ({
          ...r,
          text,
          ownerResponse: { text, dateApproximate: false },
        })),
      },
    };
    expect(JSON.stringify(huge).length).toBeLessThan(REPORT_MAX_CHARS);
    await expect(t.client.report.put(huge)).resolves.toBeTruthy();
    // The schemas bound every field now, so the limit itself is lowered to pass it.
    const small = setup({ maxChars: JSON.stringify(payloads.posts).length - 1 });
    await expect(small.send({ type: 'report/put', payload: payloads.posts })).resolves.toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(small.session.data.size).toBe(0);
    expect([...t.session.data.keys()].filter((k) => k !== REPORT_INDEX_KEY)).toHaveLength(1);
  });

  /** The largest reviews report the schema allows, its texts made of `char`. */
  const fullReviews = (char: string): ReportPayload => {
    const base = payloads.reviews as Extract<ReportPayload, { type: 'reviews' }>;
    const text = char.repeat(2000);
    return {
      ...base,
      data: {
        ...base.data,
        reviews: makeReviews(200).map((r) => ({
          ...r,
          text,
          ownerResponse: { text, dateApproximate: false },
        })),
      },
    };
  };
  const entryKeys = (session: ReturnType<typeof createStorageArea>) =>
    [...session.data.keys()].filter((k) => k !== REPORT_INDEX_KEY);
  const indexOf = (session: ReturnType<typeof createStorageArea>) =>
    session.data.get(REPORT_INDEX_KEY) as Array<{ key: string; size?: number }>;

  it('keeps all reports together well under the storage.session quota, counted in bytes', async () => {
    // Plain text: under a megabyte each, so the six kept reports fit.
    const plain = setup();
    for (let i = 0; i < REPORT_MAX_ENTRIES; i++) {
      await plain.client.report.put(fullReviews('x'));
      plain.tick(1000);
    }
    expect(entryKeys(plain.session)).toHaveLength(REPORT_MAX_ENTRIES);

    // The same reports in three-byte characters: 2.4 MB each, the same number of characters.
    const t = setup();
    const wide = fullReviews('☕');
    expect(JSON.stringify(wide).length).toBeLessThan(1_000_000);
    const keys: string[] = [];
    for (let i = 0; i < 4; i++) {
      keys.push((await t.client.report.put(wide)).key);
      t.tick(1000);
    }
    // Two of them fit in the budget: the older ones were dropped, payload included.
    expect(entryKeys(t.session).sort()).toEqual(keys.slice(2).map(reportEntryKey).sort());
    const total = indexOf(t.session).reduce((sum, e) => sum + (e.size ?? 0), 0);
    expect(total).toBeGreaterThan(4_000_000);
    expect(total).toBeLessThanOrEqual(REPORT_TOTAL_MAX_BYTES);
    await expect(t.client.report.get(keys[1]!)).rejects.toMatchObject({ code: 'not_found' });
    await expect(t.client.report.get(keys[3]!)).resolves.toBeTruthy();
    // Small reports still share what is left.
    await t.client.report.put(payloads.basic_audit);
    expect(entryKeys(t.session)).toHaveLength(3);
  });

  it('refuses a report that alone is larger than the whole budget', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(payloads.posts)).length;
    const t = setup({ maxTotalBytes: bytes - 1 });
    await expect(t.send({ type: 'report/put', payload: payloads.posts })).resolves.toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(t.session.data.size).toBe(0);
    const fits = setup({ maxTotalBytes: bytes });
    await expect(fits.client.report.put(payloads.posts)).resolves.toBeTruthy();
    // The next one takes its place: both together are over the budget.
    await fits.client.report.put(payloads.posts);
    expect(entryKeys(fits.session)).toHaveLength(1);
  });

  it('answers too_large when storage.session is full, leaving nothing behind', async () => {
    const session = createStorageArea();
    let full = false;
    const module = createReportModule({
      session: {
        get: (k) => session.get(k),
        remove: (k) => session.remove(k),
        set: async (items) => {
          if (full) throw new Error('Session storage quota bytes exceeded.');
          await session.set(items);
        },
      },
      now: () => 1_000_000,
    });
    const route = createPageModules([module.pageModule]);
    const first = (await route({ type: 'report/put', payload: payloads.basic_audit })) as {
      ok: true;
      data: { key: string };
    };
    full = true;
    await expect(route({ type: 'report/put', payload: payloads.basic_audit })).resolves.toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(entryKeys(session)).toEqual([reportEntryKey(first.data.key)]);
    expect(indexOf(session).map((e) => e.key)).toEqual([first.data.key]);
    // The next one works again once there is room.
    full = false;
    await expect(
      route({ type: 'report/put', payload: payloads.basic_audit }),
    ).resolves.toMatchObject({ ok: true });
  });

  it('does not lose a report when several are handed over at the same time', async () => {
    const t = setup();
    const tickets = await Promise.all(
      Array.from({ length: 4 }, () => t.client.report.put(payloads.basic_audit)),
    );
    expect(new Set(tickets.map((x) => x.key)).size).toBe(4);
    expect(
      indexOf(t.session)
        .map((e) => e.key)
        .sort(),
    ).toEqual(tickets.map((x) => x.key).sort());
    expect(entryKeys(t.session)).toHaveLength(4);
    for (const ticket of tickets) {
      await expect(t.client.report.get(ticket.key)).resolves.toBeTruthy();
    }
    // More than fit, all at once: the index and the stored payloads still agree.
    await Promise.all(
      Array.from({ length: REPORT_MAX_ENTRIES }, () => t.client.report.put(payloads.basic_audit)),
    );
    expect(entryKeys(t.session).sort()).toEqual(
      indexOf(t.session)
        .map((e) => reportEntryKey(e.key))
        .sort(),
    );
    expect(entryKeys(t.session)).toHaveLength(REPORT_MAX_ENTRIES);
  });

  it('still serves an entry indexed before sizes were tracked', async () => {
    const t = setup();
    const key = 'a'.repeat(32);
    const entry = {
      createdAt: t.now(),
      expiresAt: t.now() + 60_000,
      payload: payloads.basic_audit,
    };
    await t.session.set({
      [reportEntryKey(key)]: entry,
      [REPORT_INDEX_KEY]: [{ key, expiresAt: entry.expiresAt }],
    });
    await expect(t.client.report.get(key)).resolves.toEqual(entry);
    await t.client.report.put(payloads.basic_audit);
    await expect(t.client.report.get(key)).resolves.toEqual(entry);
  });

  it('refuses malformed messages without storing anything', async () => {
    const t = setup();
    for (const msg of [
      { type: 'report/put' },
      { type: 'report/put', payload: { type: 'basic_audit', place: {} } },
      { type: 'report/get', key: 'nope' },
      { type: 'report/delete', key: 'f'.repeat(32) },
    ]) {
      await expect(t.send(msg)).resolves.toEqual({ ok: false, error: 'invalid_message' });
    }
    expect(t.session.data.size).toBe(0);
  });
});
