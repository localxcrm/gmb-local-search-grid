import { describe, expect, it } from 'vitest';
import reviewsPayload from '../fixtures/reviews-network.txt?raw';
import { extractAppInitializationState } from './app-state.js';
import { unwrapBatchExecute } from './batchexecute.js';
import { parseAnyDate } from './dates.js';

/** Generous for a linear pass over 5 MB; the quadratic version takes minutes. */
const BUDGET_MS = 3000;

function timed<T>(run: () => T): { value: T; ms: number } {
  const started = Date.now();
  const value = run();
  return { value, ms: Date.now() - started };
}

describe('unwrapBatchExecute on unbalanced input', () => {
  it('stays linear on a large body made of lines that open and never close', () => {
    const body = `)]}'\n"wrb.fr"\n${'[\n'.repeat(2_500_000)}`;
    expect(body.length).toBeGreaterThan(5_000_000);
    const { value, ms } = timed(() => unwrapBatchExecute(body));
    expect(value).toEqual([]);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('still reads the chunks before a truncated one', () => {
    const whole = unwrapBatchExecute(reviewsPayload);
    expect(whole.length).toBeGreaterThan(0);
    const cut = `${reviewsPayload}\n40\n[["wrb.fr","qv9Egd","[1,[2`;
    expect(unwrapBatchExecute(cut)).toEqual(whole);
  });

  it('still finds a chunk on a later line after an unbalanced one', () => {
    const body = `)]}'\n[["broken\n25\n[["wrb.fr","qv9Egd","[1]"]]\n`;
    expect(unwrapBatchExecute(body)).toEqual([{ rpcId: 'qv9Egd', payload: [1] }]);
  });
});

describe('extractAppInitializationState on unbalanced input', () => {
  it('stays linear on many assignments that never close', () => {
    const text = 'APP_INITIALIZATION_STATE=[\n'.repeat(200_000);
    expect(text.length).toBeGreaterThan(5_000_000);
    const { value, ms } = timed(() => extractAppInitializationState(text));
    expect(value).toBeNull();
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('stays linear on nested assignments that close but are not JSON', () => {
    const depth = 150_000;
    const text = `${'APP_INITIALIZATION_STATE=[x,'.repeat(depth)}${']'.repeat(depth)}`;
    const { value, ms } = timed(() => extractAppInitializationState(text));
    expect(value).toBeNull();
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('skips assignments that are not arrays without spending attempts', () => {
    const text = `${'APP_INITIALIZATION_STATE=null;'.repeat(50)}APP_INITIALIZATION_STATE=[1,[2]];`;
    expect(extractAppInitializationState(text)).toEqual([1, [2]]);
  });
});

describe('parseAnyDate on ISO-like strings', () => {
  const NOW = Date.UTC(2026, 10, 18);

  it('accepts real calendar dates', () => {
    expect(parseAnyDate('2026-01-31', null, NOW)).toEqual({
      date: '2026-01-31',
      approximate: false,
    });
    expect(parseAnyDate('2024-02-29T10:00:00Z', null, NOW)).toEqual({
      date: '2024-02-29',
      approximate: false,
    });
  });

  it('refuses months outside 01-12 and days outside the month', () => {
    for (const text of [
      '2026-13-01',
      '2026-99-01',
      '2026-00-10',
      '2026-01-00',
      '2026-01-32',
      '2026-02-30',
      '2025-02-29',
      '2026-04-31',
    ]) {
      expect(parseAnyDate(text, null, NOW), text).toBeUndefined();
    }
  });
});
