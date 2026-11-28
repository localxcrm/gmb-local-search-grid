export type HostVariant = 'profile' | 'chip' | 'analyze';

export interface ShadowHost {
  host: HTMLElement;
  /** Closed root: only reachable through this reference. */
  root: ShadowRoot;
}

const sheets = new WeakMap<Document, Map<string, CSSStyleSheet>>();

/** One constructable stylesheet per document and CSS text, shared by every host. */
export function sharedSheet(doc: Document, css: string): CSSStyleSheet {
  let byCss = sheets.get(doc);
  if (!byCss) {
    byCss = new Map();
    sheets.set(doc, byCss);
  }
  let sheet = byCss.get(css);
  if (!sheet) {
    const win = doc.defaultView ?? window;
    sheet = new win.CSSStyleSheet();
    sheet.replaceSync(css);
    byCss.set(css, sheet);
  }
  return sheet;
}

/**
 * Creates a custom element with a CLOSED shadow root styled through
 * `adoptedStyleSheets` (no <link>/<style> in the page, no
 * web_accessible_resources). Page scripts cannot reach inside.
 */
export function createShadowHost(
  doc: Document,
  tag: string,
  variant: HostVariant,
  css: string,
): ShadowHost {
  const host = doc.createElement(tag);
  host.setAttribute('data-variant', variant);
  const root = host.attachShadow({ mode: 'closed' });
  root.adoptedStyleSheets = [sharedSheet(doc, css)];
  return { host, root };
}

/** Small `createElement` helper that only ever sets text (never HTML). */
export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: { className?: string; text?: string; title?: string; attrs?: Record<string, string> } = {},
  children: Node[] = [],
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.title) node.title = props.title;
  for (const [k, v] of Object.entries(props.attrs ?? {})) node.setAttribute(k, v);
  node.append(...children);
  return node;
}
