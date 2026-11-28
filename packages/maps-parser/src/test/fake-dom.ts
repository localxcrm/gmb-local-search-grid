import type { DomElementLike, DomRootLike } from '../dom.js';
import type { DomItemLike, DomItemsRootLike } from '../items.js';

/** Tiny fake DOM for tests (no happy-dom/jsdom in the workspace). */
export interface FakeElement extends DomElementLike, DomItemLike {
  tag: string;
  attrs: Record<string, string>;
  children: FakeElement[];
  querySelector(selectors: string): FakeElement | null;
  querySelectorAll(selectors: string): FakeElement[];
}

type AttrTest = { name: string; op?: string; value?: string };

/** Supports `tag`, `[attr]`, `[attr="v"]`, `[attr^="v"]`, `[attr*="v"]` and combinations. */
function compile(selector: string): (e: FakeElement) => boolean {
  const m = /^([a-z0-9]*)((?:\[[^\]]+\])*)$/i.exec(selector.trim());
  if (!m) throw new SyntaxError(`unsupported selector: ${selector}`);
  const tag = m[1]?.toLowerCase() ?? '';
  const tests: AttrTest[] = [];
  for (const a of (m[2] ?? '').matchAll(/\[([\w-]+)(?:([*^]?=)"([^"]*)")?\]/g)) {
    tests.push({ name: a[1] ?? '', op: a[2], value: a[3] });
  }
  return (e) =>
    (tag === '' || e.tag === tag) &&
    tests.every(({ name, op, value = '' }) => {
      const actual = e.attrs[name];
      if (actual === undefined) return false;
      if (op === '=') return actual === value;
      if (op === '^=') return actual.startsWith(value);
      if (op === '*=') return actual.includes(value);
      return true;
    });
}

/** Every element of `list` and their descendants, in document order. */
function walk(list: FakeElement[]): FakeElement[] {
  const out: FakeElement[] = [];
  for (const e of list) out.push(e, ...walk(e.children));
  return out;
}

export function el(
  tag: string,
  attrs: Record<string, string> = {},
  text = '',
  children: FakeElement[] = [],
): FakeElement {
  return {
    tag,
    attrs,
    children,
    textContent: text || children.map((c) => c.textContent ?? '').join(' '),
    getAttribute: (name) => (name in attrs ? (attrs[name] ?? null) : null),
    querySelector: (s) => walk(children).find(compile(s)) ?? null,
    querySelectorAll: (s) => walk(children).filter(compile(s)),
  };
}

export function fakeRoot(elements: FakeElement[]): DomRootLike & DomItemsRootLike {
  return {
    querySelector: (s) => walk(elements).find(compile(s)) ?? null,
    querySelectorAll: (s) => walk(elements).filter(compile(s)),
  };
}
