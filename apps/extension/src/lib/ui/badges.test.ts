// @vitest-environment happy-dom
import type { PlaceDetails } from '@gbp/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListChips, ProfileBadgeMount } from '../content/mounts';
import { LIST_BADGE_HOST_TAG, OVERLAY_HOST_TAG } from '../constants';
import {
  MAX_LIST_SECONDARY,
  renderListBlock,
  renderProfileBadge,
  secondaryCategories,
} from './badges';
import { createShadowHost } from './shadow';

const CSS = '.gme-chip { color: red; }';
const place: PlaceDetails = {
  name: 'Alpha Bakery',
  primaryCategory: 'Bakery',
  categories: ['Bakery', 'Cafe', 'bakery', 'Dessert shop'],
};

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.querySelectorAll(OVERLAY_HOST_TAG).forEach((n) => n.remove());
});

describe('secondaryCategories', () => {
  it('drops the primary and duplicates', () => {
    expect(secondaryCategories(place)).toEqual(['Cafe', 'Dessert shop']);
  });
});

describe('profile badge', () => {
  it('renders in a closed shadow root with adopted styles', () => {
    const { host, root } = createShadowHost(document, OVERLAY_HOST_TAG, 'profile', CSS);
    expect(host.shadowRoot).toBeNull(); // closed: not reachable from the page
    expect(root.adoptedStyleSheets).toHaveLength(1);
    const onAction = vi.fn();
    renderProfileBadge(root, place, onAction);

    expect(root.querySelector('[data-role="primary"]')?.textContent).toBe('★ Bakery');
    expect(
      Array.from(root.querySelectorAll('[data-role="secondary"]'), (n) => n.textContent),
    ).toEqual(['Cafe', 'Dessert shop']);
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Audit',
      'Geogrid',
      'Teleport',
      'AI',
      'Reviews',
      'Posts',
    ]);
    buttons[1]?.click();
    expect(onAction).toHaveBeenCalledWith('geogrid');
  });

  it('never interprets names as HTML', () => {
    const { root } = createShadowHost(document, OVERLAY_HOST_TAG, 'profile', CSS);
    renderProfileBadge(
      root,
      { ...place, primaryCategory: '<img src=x onerror=alert(1)>' },
      () => {},
    );
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('[data-role="primary"]')?.textContent).toContain('<img');
  });

  it('mounts after the business name and re-inserts after a re-render', () => {
    document.body.innerHTML = '<div role="main"><h1>Alpha Bakery</h1><div>rest</div></div>';
    const mount = new ProfileBadgeMount(document, CSS, () => {});
    mount.show(place);
    const h1 = document.querySelector('h1')!;
    expect(h1.nextElementSibling?.tagName.toLowerCase()).toBe(OVERLAY_HOST_TAG);
    expect(mount.root?.querySelector('[data-role="primary"]')?.textContent).toBe('★ Bakery');

    h1.nextElementSibling?.remove(); // page re-render dropped it
    mount.show(place);
    expect(h1.nextElementSibling?.tagName.toLowerCase()).toBe(OVERLAY_HOST_TAG);
    expect(document.querySelectorAll(OVERLAY_HOST_TAG)).toHaveLength(1);
  });

  it('falls back to a floating card without a name heading', () => {
    const mount = new ProfileBadgeMount(document, CSS, () => {});
    mount.show(place);
    const host = document.documentElement.querySelector(OVERLAY_HOST_TAG)!;
    expect(host.hasAttribute('data-floating')).toBe(true);
    mount.hide();
    expect(host.isConnected).toBe(false);
  });
});

describe('list block', () => {
  const texts = (root: ShadowRoot, selector: string) =>
    Array.from(root.querySelectorAll(selector), (n) => n.textContent);

  it('renders every category, primary first, and the shortcuts', () => {
    const { root } = createShadowHost(document, LIST_BADGE_HOST_TAG, 'chip', CSS);
    const onAction = vi.fn();
    renderListBlock(root, place, { mode: 'all', onAction });
    expect(root.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Alpha Bakery');
    expect(texts(root, '[data-role="primary"]')).toEqual(['★ Bakery']);
    expect(texts(root, '[data-role="secondary"]')).toEqual(['Cafe', 'Dessert shop']);
    expect(root.querySelector('[data-role="more"]')).toBeNull();
    expect(texts(root, 'button[data-view]')).toEqual([
      'Audit',
      'Geogrid',
      'Teleport',
      'Reviews',
      'Posts',
    ]);
    root.querySelector<HTMLButtonElement>('button[data-view="teleport"]')?.click();
    expect(onAction).toHaveBeenCalledWith('teleport');
  });

  it('shows the primary alone in "primary" mode, and no shortcut without a handler', () => {
    const { root } = createShadowHost(document, LIST_BADGE_HOST_TAG, 'chip', CSS);
    renderListBlock(root, place, { mode: 'primary', onAction: () => {} });
    expect(texts(root, '[data-role]')).toEqual(['★ Bakery']);
    expect(root.querySelector('button')).toBeNull();
    renderListBlock(root, place, { mode: 'all' });
    expect(texts(root, '[data-role]')).toEqual(['★ Bakery', 'Cafe', 'Dessert shop']);
    expect(root.querySelector('button')).toBeNull();
    // A sponsored result: whatever it has.
    renderListBlock(
      root,
      { name: 'Ad', primaryCategory: 'Bakery', categories: ['Bakery'] },
      {
        mode: 'all',
      },
    );
    expect(texts(root, '[data-role]')).toEqual(['★ Bakery']);
  });

  it(`folds what is beyond ${MAX_LIST_SECONDARY} secondary categories into "+N"`, () => {
    const many = Array.from({ length: 14 }, (_, i) => `Category ${i + 1}`);
    const big: PlaceDetails = {
      name: 'Big',
      primaryCategory: 'Main',
      categories: ['Main', ...many],
    };
    const { root } = createShadowHost(document, LIST_BADGE_HOST_TAG, 'chip', CSS);
    const onExpand = vi.fn();
    renderListBlock(root, big, { mode: 'all', onExpand });
    expect(texts(root, '[data-role="secondary"]')).toEqual(many.slice(0, 10));
    const more = root.querySelector<HTMLButtonElement>('[data-role="more"]')!;
    expect(more.textContent).toBe('+4');
    expect(more.title).toBe('Category 11, Category 12, Category 13, Category 14');
    more.click();
    expect(onExpand).toHaveBeenCalledOnce();
    renderListBlock(root, big, { mode: 'all', expanded: true });
    expect(texts(root, '[data-role="secondary"]')).toEqual(many);
    expect(root.querySelector('[data-role="more"]')).toBeNull();
  });

  it('never interprets a category as HTML', () => {
    const { root } = createShadowHost(document, LIST_BADGE_HOST_TAG, 'chip', CSS);
    renderListBlock(
      root,
      { ...place, categories: ['Bakery', '<img src=x onerror=alert(1)>'] },
      { mode: 'all' },
    );
    expect(root.querySelector('img')).toBeNull();
    expect(texts(root, '[data-role="secondary"]')).toEqual(['<img src=x onerror=alert(1)>']);
  });

  it('annotates matching items once, inside the card, and removes stale blocks', () => {
    document.body.innerHTML = `<div role="feed">
      <div class="card" id="ca"><a id="a" aria-label="Alpha Bakery" href="/maps/place/Alpha"></a><p>Alpha</p></div>
      <div class="card" id="cb"><a id="b" aria-label="Unknown Place" href="/maps/place/Unknown"></a></div>
    </div>`;
    const onAction = vi.fn();
    const chips = new ListChips(document, CSS, onAction);
    const ca = document.getElementById('ca')!;
    const a = document.getElementById('a')!;
    const items = [
      { mount: ca, attach: 'append' as const, link: a, name: 'Alpha Bakery' },
      {
        mount: document.getElementById('cb')!,
        attach: 'append' as const,
        link: document.getElementById('b')!,
        name: 'Unknown Place',
      },
    ];
    expect(chips.annotate(items, [place])).toBe(1);
    expect(chips.annotate(items, [place])).toBe(1);
    expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(1);
    const host = ca.lastElementChild!;
    expect(host.localName).toBe(LIST_BADGE_HOST_TAG);
    expect(host.getAttribute('data-placement')).toBe('card');
    expect((host as HTMLElement).shadowRoot).toBeNull(); // closed
    expect(host.textContent).toBe(''); // nothing in the light DOM
    const root = chips.rootFor(items[0]!)!;
    expect(texts(root, '[data-role]')).toEqual(['★ Bakery', 'Cafe', 'Dessert shop']);
    // Scroll container and its children are untouched apart from the block.
    expect(document.querySelector('[role="feed"]')!.children).toHaveLength(2);
    expect(ca.children).toHaveLength(3);

    root.querySelector<HTMLButtonElement>('button[data-view="audit"]')?.click();
    expect(onAction).toHaveBeenCalledWith('audit', place, a);

    // The page appended something after our block: it is still found, not doubled.
    ca.append(document.createElement('span'));
    expect(chips.annotate(items, [place])).toBe(1);
    expect(ca.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(1);

    chips.annotate(items, []);
    expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(0);
  });

  it('"+N" expands in place; the modes switch what is drawn; "off" removes everything', () => {
    const many = Array.from({ length: 12 }, (_, i) => `Category ${i + 1}`);
    const big: PlaceDetails = {
      name: 'Big',
      primaryCategory: 'Main',
      categories: ['Main', ...many],
    };
    document.body.innerHTML = `<div role="feed"><div id="c"><a id="l" aria-label="Big" href="/maps/place/Big"></a></div></div>`;
    const chips = new ListChips(document, CSS, () => {});
    const items = [
      {
        mount: document.getElementById('c')!,
        attach: 'append' as const,
        link: document.getElementById('l')!,
        name: 'Big',
      },
    ];
    chips.annotate(items, [big]);
    const root = chips.rootFor(items[0]!)!;
    expect(root.querySelectorAll('[data-role="secondary"]')).toHaveLength(10);
    root.querySelector<HTMLButtonElement>('[data-role="more"]')?.click();
    expect(root.querySelectorAll('[data-role="secondary"]')).toHaveLength(12);
    chips.annotate(items, [big]); // stays expanded
    expect(root.querySelectorAll('[data-role="secondary"]')).toHaveLength(12);

    expect(chips.setMode('primary')).toBe(true);
    expect(chips.setMode('primary')).toBe(false);
    chips.annotate(items, [big]);
    expect(texts(root, '[data-role]')).toEqual(['★ Main']);
    expect(root.querySelector('button')).toBeNull();

    chips.setMode('off');
    expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(0);
    expect(chips.annotate(items, [big])).toBe(0);
    expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(0);
  });

  it('search results without a link get the categories after the heading, no shortcuts', () => {
    document.body.innerHTML = `<div data-cid="1"><div role="heading" id="h">Alpha Bakery</div></div>`;
    const chips = new ListChips(document, CSS, () => {});
    const items = [
      { mount: document.getElementById('h')!, attach: 'after' as const, name: 'Alpha Bakery' },
    ];
    chips.annotate(items, [place]);
    const host = document.getElementById('h')!.nextElementSibling!;
    expect(host.getAttribute('data-placement')).toBe('inline');
    const root = chips.rootFor(items[0]!)!;
    expect(texts(root, '[data-role]')).toEqual(['★ Bakery', 'Cafe', 'Dessert shop']);
    expect(root.querySelector('button')).toBeNull();
  });
});
