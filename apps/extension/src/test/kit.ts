import { act, type ReactNode } from 'react';
import { afterEach } from 'vitest';
import { mount, settle } from './react';

const views: Array<ReturnType<typeof mount>> = [];

afterEach(() => {
  while (views.length > 0) views.pop()?.unmount();
});

/** `mount` that unmounts by itself after the test. For the UI kit tests. */
export function render(node: ReactNode): ReturnType<typeof mount> {
  const view = mount(node);
  views.push(view);
  return view;
}

/** Presses one key on an element (a `keydown` that bubbles). */
export async function press(el: Element | null, key: string): Promise<void> {
  if (!el) throw new Error('element not found');
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  await settle();
}

/** Picks an option of a native select. */
export async function choose(select: HTMLSelectElement | null, value: string): Promise<void> {
  if (!select) throw new Error('select not found');
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** The text of the elements an `aria-labelledby` or `aria-describedby` points at. */
export function referencedText(el: Element | null, attribute: string): string {
  if (!el) throw new Error('element not found');
  return (el.getAttribute(attribute) ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `[missing #${id}]`)
    .join(' | ');
}
