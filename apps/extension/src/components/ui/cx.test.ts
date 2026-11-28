import { describe, expect, it } from 'vitest';
import { cx, flag } from './cx';

describe('cx', () => {
  it('joins class names and skips what is falsy', () => {
    expect(cx('ui-btn', undefined, false, null, '', 'mt-2')).toBe('ui-btn mt-2');
    expect(cx()).toBe('');
  });
});

describe('flag', () => {
  it('turns true into an empty attribute and anything else into none', () => {
    expect(flag(true)).toBe('');
    expect(flag(false)).toBeUndefined();
    expect(flag(undefined)).toBeUndefined();
  });
});
