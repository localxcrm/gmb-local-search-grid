// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixturePlace } from '@/test/fixtures';
import { AuditView } from './AuditView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AuditView', () => {
  it('renders every field with a copy button', () => {
    act(() => root.render(<AuditView place={fixturePlace()} source="network" />));
    const row = (id: string) => container.querySelector(`[data-field="${id}"]`);
    expect(row('placeId')?.textContent).toContain('ChIJSyntheticPadariaLua0001');
    expect(row('cid')?.textContent).toContain('16406829232824261652');
    expect(row('kgId')?.textContent).toContain('/g/11synthetic01');
    expect(row('coordinates')?.textContent).toContain('-23.5617, -46.6559');
    expect(row('website')?.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
    // Every field but `claimed`, which Maps payloads do not expose at a known position.
    const copyButtons = container.querySelectorAll('[data-field] button');
    expect(copyButtons).toHaveLength(13);
    expect(row('claimed')?.textContent).toBe('ClaimedUnknown');
    expect(row('claimed')?.querySelector('button')).toBeNull();
    expect(container.querySelector('[data-check="claimed"]')?.getAttribute('data-status')).toBe(
      'unknown',
    );
    expect(container.querySelector('[data-testid="audit-score"]')?.textContent).toBe(
      '6 of 7 checks passed',
    );

    act(() => root.render(<AuditView place={{ ...fixturePlace(), claimed: false }} />));
    expect(row('claimed')?.textContent).toContain('No');
    expect(container.querySelector('[data-check="claimed"]')?.getAttribute('data-status')).toBe(
      'fail',
    );
    act(() =>
      root.render(<AuditView place={{ ...fixturePlace(), claimed: true }} source="network" />),
    );
    expect(container.querySelectorAll('[data-field] button')).toHaveLength(14);
    expect(container.textContent).toContain('Source: network');
  });

  it('says clearly when a field was not found', () => {
    const { placeId: _p, kgId: _k, phone: _ph, ...rest } = fixturePlace();
    act(() => root.render(<AuditView place={rest} />));
    const placeRow = container.querySelector('[data-field="placeId"]');
    expect(placeRow?.textContent).toContain('Not found on this page');
    expect(placeRow?.querySelector('button')).toBeNull();
    expect(container.querySelector('[data-link="writeReview"]')?.textContent).toContain(
      'Needs Place ID',
    );
    expect(container.querySelector('[data-check="phone"]')?.getAttribute('data-status')).toBe(
      'fail',
    );
  });

  it('copies a value to the clipboard', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    act(() => root.render(<AuditView place={fixturePlace()} />));
    const button = container.querySelector<HTMLButtonElement>('[data-field="cid"] button')!;
    await act(async () => {
      button.click();
    });
    expect(writeText).toHaveBeenCalledWith('16406829232824261652');
    // An icon button: the confirmation is its state and a polite status next to it.
    expect(button.getAttribute('aria-label')).toBe('Copy CID');
    expect(button.getAttribute('data-state')).toBe('done');
    expect(container.querySelector('[data-field="cid"] [role=status]')?.textContent).toBe(
      'Copied: CID',
    );
  });

  it('offers the "Find more categories" shortcut when a handler is given', () => {
    const onFindCategories = vi.fn();
    act(() =>
      root.render(<AuditView place={fixturePlace()} onFindCategories={onFindCategories} />),
    );
    const button = container.querySelector<HTMLButtonElement>('[data-testid=find-categories]');
    expect(button?.textContent).toBe('Find more categories');
    act(() => button?.click());
    expect(onFindCategories).toHaveBeenCalledOnce();
    act(() => root.render(<AuditView place={fixturePlace()} />));
    expect(container.querySelector('[data-testid=find-categories]')).toBeNull();
  });
});
