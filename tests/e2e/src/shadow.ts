import type { Page } from '@playwright/test';

/**
 * The extension renders into CLOSED shadow roots, which page scripts and
 * Playwright locators cannot enter. The DevTools protocol can: DOM.getDocument
 * with `pierce: true` returns closed shadow roots too. Read-only.
 */

interface CdpNode {
  nodeId: number;
  nodeType: number;
  nodeName: string;
  localName?: string;
  nodeValue?: string;
  attributes?: string[];
  children?: CdpNode[];
  shadowRoots?: Array<CdpNode & { shadowRootType?: string }>;
}

export interface ShadowHostInfo {
  tag: string;
  shadowRootType: string | undefined;
  /** aria-label (or text) of the element right before the host: the item it annotates. */
  anchor: string | undefined;
  /** Text of each element with a `data-role` attribute inside the shadow root. */
  roles: Array<{ role: string; text: string }>;
  /** `data-view` of each shortcut button inside the shadow root, in order. */
  views: string[];
  /** Visible text of each of those shortcut buttons, in order (it follows the UI language). */
  viewLabels: string[];
  /** `role` of the element the host sits in, and whether the host is its last child. */
  parentRole: string | undefined;
  lastChild: boolean;
  /** aria-label of the first child of that element (a result card's covering link). */
  cardLabel: string | undefined;
  placement: string | undefined;
}

function attr(node: CdpNode, name: string): string | undefined {
  const a = node.attributes ?? [];
  for (let i = 0; i < a.length; i += 2) if (a[i] === name) return a[i + 1];
  return undefined;
}

function textOf(node: CdpNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  return [...(node.children ?? []), ...(node.shadowRoots ?? [])].map(textOf).join('');
}

function collectRoles(
  node: CdpNode,
  out: Array<{ role: string; text: string }>,
  views: string[],
  viewLabels: string[] = [],
): void {
  const role = node.nodeType === 1 ? attr(node, 'data-role') : undefined;
  if (role) out.push({ role, text: textOf(node).replace(/\s+/g, ' ').trim() });
  const view = node.nodeType === 1 ? attr(node, 'data-view') : undefined;
  if (view) {
    views.push(view);
    viewLabels.push(textOf(node).replace(/\s+/g, ' ').trim());
  }
  for (const child of node.children ?? []) collectRoles(child, out, views, viewLabels);
}

async function pierced(page: Page): Promise<{ root: CdpNode; done: () => Promise<void> }> {
  const cdp = await page.context().newCDPSession(page);
  const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
    root: CdpNode;
  };
  return { root, done: () => cdp.detach().catch(() => undefined) };
}

/**
 * Center, in page coordinates, of the element matching `inside` within the
 * shadow root of the `tag` host that sits in the card labelled `cardLabel`
 * (label prefix). For clicking a button no locator can reach.
 */
export async function shadowPoint(
  page: Page,
  tag: string,
  cardLabel: string,
  inside: { attr: string; value: string },
): Promise<{ x: number; y: number }> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: CdpNode;
    };
    let found: number | undefined;
    const search = (node: CdpNode) => {
      if (node.nodeType === 1 && attr(node, inside.attr) === inside.value) found ??= node.nodeId;
      for (const child of node.children ?? []) search(child);
    };
    const walk = (node: CdpNode) => {
      const children = node.children ?? [];
      const first = children[0];
      for (const child of children) {
        if (
          child.localName === tag &&
          first &&
          (attr(first, 'aria-label') ?? '').startsWith(cardLabel)
        ) {
          for (const shadow of child.shadowRoots ?? []) search(shadow);
        }
        walk(child);
      }
    };
    walk(root);
    if (found === undefined) throw new Error(`no [${inside.attr}="${inside.value}"] in ${tag}`);
    const { model } = (await cdp.send('DOM.getBoxModel', { nodeId: found })) as {
      model: { content: number[] };
    };
    const q = model.content;
    return {
      x: ((q[0] ?? 0) + (q[2] ?? 0)) / 2,
      y: ((q[1] ?? 0) + (q[5] ?? 0)) / 2,
    };
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/** Every element named `tag` in the page with a summary of its shadow content. */
export async function readShadowHosts(page: Page, tag: string): Promise<ShadowHostInfo[]> {
  const { root, done } = await pierced(page);
  try {
    const found: ShadowHostInfo[] = [];
    const walk = (node: CdpNode) => {
      const children = node.children ?? [];
      children.forEach((child, i) => {
        if (child.localName === tag) {
          const shadow = child.shadowRoots?.[0];
          const prev = children[i - 1];
          const first = children[0];
          const roles: Array<{ role: string; text: string }> = [];
          const views: string[] = [];
          const viewLabels: string[] = [];
          if (shadow) collectRoles(shadow, roles, views, viewLabels);
          found.push({
            tag,
            shadowRootType: shadow?.shadowRootType,
            anchor: prev
              ? (attr(prev, 'aria-label') ?? textOf(prev).replace(/\s+/g, ' ').trim())
              : undefined,
            roles,
            views,
            viewLabels,
            parentRole: attr(node, 'role'),
            lastChild: i === children.length - 1,
            cardLabel: first && first !== child ? attr(first, 'aria-label') : undefined,
            placement: attr(child, 'data-placement'),
          });
        }
      });
      for (const child of children) walk(child);
      for (const shadow of node.shadowRoots ?? []) walk(shadow);
    };
    walk(root);
    return found;
  } finally {
    await done();
  }
}
