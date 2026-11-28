import { DOM_SELECTORS, findProfilePanel } from '@gbp/maps-parser';
import type { PanelView, PlaceDetails } from '@gbp/shared';
import { LIST_BADGE_HOST_TAG, OVERLAY_HOST_TAG } from '../constants';
import { renderAnalyzeButton, renderListBlock, renderProfileBadge } from '../ui/badges';
import { createShadowHost, type ShadowHost } from '../ui/shadow';
import { getLocale } from '../i18n/locale';
import { matchPlace, type ListItem } from './lists';

/** What a block shows: a change (also of the UI language) draws it again. */
function placeKey(place: PlaceDetails): string {
  return JSON.stringify([getLocale(), place.name, place.primaryCategory, place.categories]);
}

/**
 * Business name heading of the Maps place panel: the `h1` of the
 * `[role="main"]` whose `aria-label` is the business name. With a result list
 * beside the profile the page has other `h1`s ("Results", "Sponsored"), so
 * "the first h1" is only used on pages without any labelled main.
 */
export function findProfileAnchor(doc: Document): Element | null {
  const panel = findProfilePanel<Element>(doc);
  if (panel) return panel.heading;
  if (doc.querySelector(DOM_SELECTORS.main)) return null;
  return doc.querySelector('[role="main"] h1') ?? doc.querySelector('h1');
}

/**
 * Keeps one profile badge in the page: right after the business name when it
 * is found, otherwise as a small floating card. Re-inserted when the page
 * re-renders and drops it.
 */
export class ProfileBadgeMount {
  private shadow: ShadowHost | null = null;
  private key = '';

  constructor(
    private readonly doc: Document,
    private readonly css: string,
    private readonly onAction: (view: PanelView) => void,
  ) {}

  /** Exposed for tests (the shadow root is closed). */
  get root(): ShadowRoot | null {
    return this.shadow?.root ?? null;
  }

  show(place: PlaceDetails): void {
    this.shadow ??= createShadowHost(this.doc, OVERLAY_HOST_TAG, 'profile', this.css);
    const { host, root } = this.shadow;
    const key = placeKey(place);
    if (key !== this.key) {
      renderProfileBadge(root, place, this.onAction);
      this.key = key;
    }
    const anchor = findProfileAnchor(this.doc);
    if (anchor) {
      host.removeAttribute('data-floating');
      if (anchor.nextElementSibling !== host) anchor.insertAdjacentElement('afterend', host);
    } else {
      host.setAttribute('data-floating', '');
      if (host.parentNode !== this.doc.documentElement) this.doc.documentElement.append(host);
    }
  }

  hide(): void {
    this.shadow?.host.remove();
    this.key = '';
  }
}

/** What each result of a list gets (the "Categories on the result list" setting). */
export type ListMode = 'all' | 'primary' | 'off';

interface ListBlock {
  root: ShadowRoot;
  /** What is rendered: place, mode, whether it has shortcuts, expanded or not. */
  key: string;
  place: PlaceDetails;
  /** The result's link as of the last pass (the page may re-create it). */
  link?: HTMLElement;
  expanded: boolean;
}

/**
 * One block per result of a list: every category (primary first) and, on
 * results that have a link to open, shortcuts into the side panel. Each block
 * lives in its own closed shadow root, inside the result's card when there is
 * one. Re-attached when the page re-renders and drops it.
 */
export class ListChips {
  private readonly blocks = new WeakMap<Element, ListBlock>();
  private readonly hosts = new Set<Element>();
  private mode: ListMode = 'all';

  constructor(
    private readonly doc: Document,
    private readonly css: string,
    /** A shortcut of a result was clicked. `link` is that result's own link. */
    private readonly onAction?: (view: PanelView, place: PlaceDetails, link: HTMLElement) => void,
  ) {}

  /** `off` removes every block; the other modes re-render on the next `annotate`. */
  setMode(mode: ListMode): boolean {
    if (mode === this.mode) return false;
    this.mode = mode;
    if (mode === 'off') this.clear();
    return true;
  }

  /** Our host on an item, wherever the page left it. */
  hostFor(item: Pick<ListItem, 'mount' | 'attach'>): Element | null {
    if (item.attach === 'after') {
      const next = item.mount.nextElementSibling;
      return next?.localName === LIST_BADGE_HOST_TAG ? next : null;
    }
    for (const child of Array.from(item.mount.children)) {
      if (child.localName === LIST_BADGE_HOST_TAG) return child;
    }
    return null;
  }

  /** Shadow root of the block attached to an item (tests only). */
  rootFor(item: Pick<ListItem, 'mount' | 'attach'>): ShadowRoot | null {
    const host = this.hostFor(item);
    return host ? (this.blocks.get(host)?.root ?? null) : null;
  }

  private render(block: ListBlock): void {
    const mode = this.mode === 'primary' ? 'primary' : 'all';
    const actions = Boolean(this.onAction && block.link);
    const key = JSON.stringify([placeKey(block.place), mode, actions, block.expanded]);
    if (key === block.key) return;
    block.key = key;
    renderListBlock(block.root, block.place, {
      mode,
      expanded: block.expanded,
      onExpand: () => {
        block.expanded = true;
        this.render(block);
      },
      ...(actions
        ? {
            onAction: (view: PanelView) => {
              if (block.link) this.onAction?.(view, block.place, block.link);
            },
          }
        : {}),
    });
  }

  /** Adds, updates or removes blocks; returns how many items got one. */
  annotate(items: readonly ListItem[], places: readonly PlaceDetails[]): number {
    if (this.mode === 'off') return 0;
    // Hosts the page dropped together with their card are forgotten.
    for (const host of this.hosts) if (!host.isConnected) this.hosts.delete(host);
    let count = 0;
    for (const item of items) {
      const existing = this.hostFor(item);
      const place = matchPlace(item, places);
      if (!place) {
        if (existing) this.removeHost(existing);
        continue;
      }
      count++;
      const known = existing ? this.blocks.get(existing) : undefined;
      if (existing && known) {
        known.place = place;
        known.link = item.link;
        this.render(known);
        continue;
      }
      if (existing) existing.remove(); // not ours anymore (e.g. stale after reload)
      const { host, root } = createShadowHost(this.doc, LIST_BADGE_HOST_TAG, 'chip', this.css);
      host.setAttribute('data-placement', item.attach === 'append' ? 'card' : 'inline');
      const block: ListBlock = { root, key: '', place, link: item.link, expanded: false };
      this.render(block);
      this.blocks.set(host, block);
      this.hosts.add(host);
      if (item.attach === 'append') item.mount.append(host);
      else item.mount.insertAdjacentElement('afterend', host);
    }
    return count;
  }

  private removeHost(host: Element): void {
    host.remove();
    this.hosts.delete(host);
  }

  clear(): void {
    for (const host of this.hosts) host.remove();
    this.hosts.clear();
  }
}

/** The discreet "Analyze" button shown in only-on-click mode. */
export class AnalyzeButtonMount {
  private shadow: ShadowHost | null = null;

  constructor(
    private readonly doc: Document,
    private readonly css: string,
    private readonly appName: string,
    private readonly onClick: () => void,
  ) {}

  get root(): ShadowRoot | null {
    return this.shadow?.root ?? null;
  }

  private locale = '';

  show(): void {
    this.shadow ??= createShadowHost(this.doc, OVERLAY_HOST_TAG, 'analyze', this.css);
    if (this.locale !== getLocale()) {
      this.locale = getLocale();
      renderAnalyzeButton(this.shadow.root, this.appName, this.onClick);
    }
    if (!this.shadow.host.isConnected) this.doc.documentElement.append(this.shadow.host);
  }

  hide(): void {
    this.shadow?.host.remove();
  }
}
