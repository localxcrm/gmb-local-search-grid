import type { PanelView, PlaceDetails } from '@gbp/shared';
import { ct, type ContentMessageKey } from '../content/strings';
import { el } from './shadow';

export const PROFILE_ACTIONS: ReadonlyArray<{ view: PanelView; label: ContentMessageKey }> = [
  { view: 'audit', label: 'action.audit' },
  { view: 'geogrid', label: 'action.geogrid' },
  { view: 'teleport', label: 'action.teleport' },
  { view: 'ai', label: 'action.ai' },
  { view: 'reviews', label: 'action.reviews' },
  { view: 'posts', label: 'action.posts' },
];

/** Shortcuts of a result of the list: the profile's, minus the AI writer. */
export const LIST_ACTIONS = PROFILE_ACTIONS.filter(({ view }) => view !== 'ai');

/** Secondary categories shown on a result before the rest folds into "+N". */
export const MAX_LIST_SECONDARY = 10;

/** Secondary categories: every category except the primary, without duplicates. */
export function secondaryCategories(place: PlaceDetails): string[] {
  const primary = place.primaryCategory.trim().toLowerCase();
  const seen = new Set<string>([primary]);
  const out: string[] = [];
  for (const category of place.categories) {
    const key = category.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(category);
  }
  return out;
}

/**
 * Renders the profile badge (primary category with a star, secondary
 * categories, module buttons) into a shadow root, replacing its content.
 */
export function renderProfileBadge(
  root: ShadowRoot,
  place: PlaceDetails,
  onAction: (view: PanelView) => void,
): void {
  const doc = root.ownerDocument;
  const secondary = secondaryCategories(place);
  const cats = el(doc, 'div', { className: 'gme-cats' }, [
    el(doc, 'span', {
      className: 'gme-chip gme-primary',
      text: `★ ${place.primaryCategory}`,
      title: ct('content.primary'),
      attrs: { 'data-role': 'primary' },
    }),
    ...(secondary.length > 0
      ? secondary.map((c) =>
          el(doc, 'span', {
            className: 'gme-chip',
            text: c,
            title: ct('content.secondary'),
            attrs: { 'data-role': 'secondary' },
          }),
        )
      : [el(doc, 'span', { className: 'gme-chip gme-muted', text: ct('content.noSecondary') })]),
  ]);

  const actions = el(
    doc,
    'div',
    { className: 'gme-actions' },
    PROFILE_ACTIONS.map(({ view, label }) => {
      const button = el(doc, 'button', {
        className: 'gme-action',
        text: ct(label),
        attrs: { type: 'button', 'data-view': view },
      });
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        onAction(view);
      });
      return button;
    }),
  );

  root.replaceChildren(
    el(doc, 'div', { className: 'gme-card', attrs: { role: 'group', 'aria-label': place.name } }, [
      cats,
      actions,
    ]),
  );
}

export interface ListBlockOptions {
  /** `all`: primary, secondary categories and the shortcuts. `primary`: the primary alone. */
  mode: 'all' | 'primary';
  /** Show every secondary category instead of folding the rest into "+N". */
  expanded?: boolean;
  /** Shortcut clicked. Without it (no link to open the place with) no shortcut is drawn. */
  onAction?: (view: PanelView) => void;
  /** "+N" clicked. */
  onExpand?: () => void;
}

function onClick(button: HTMLElement, handler: () => void): void {
  button.addEventListener('click', (event) => {
    // Ours alone: the page never sees it, so the result is not opened by it.
    event.preventDefault();
    event.stopPropagation();
    handler();
  });
}

/**
 * Renders the block of one result of a list into a shadow root, replacing
 * its content: the primary category with a star, the secondary ones (wrapping,
 * at most `MAX_LIST_SECONDARY` before "+N") and compact shortcuts. Whatever
 * the place has is shown: a sponsored result only carries its primary
 * category. Only the buttons take clicks (see src/styles/content-next.css).
 */
export function renderListBlock(
  root: ShadowRoot,
  place: PlaceDetails,
  options: ListBlockOptions,
): void {
  const doc = root.ownerDocument;
  const all = options.mode === 'all';
  const secondary = all ? secondaryCategories(place) : [];
  const shown = options.expanded ? secondary : secondary.slice(0, MAX_LIST_SECONDARY);
  const hidden = secondary.slice(shown.length);

  const cats = el(doc, 'div', { className: 'gme-cats' }, [
    el(doc, 'span', {
      className: 'gme-chip gme-primary',
      text: `★ ${place.primaryCategory}`,
      title: ct('content.primary'),
      attrs: { 'data-role': 'primary' },
    }),
    ...shown.map((c) =>
      el(doc, 'span', {
        className: 'gme-chip',
        text: c,
        title: ct('content.secondary'),
        attrs: { 'data-role': 'secondary' },
      }),
    ),
  ]);
  if (hidden.length > 0) {
    const more = el(doc, 'button', {
      className: 'gme-chip gme-more',
      text: `+${hidden.length}`,
      title: hidden.join(', '),
      attrs: {
        type: 'button',
        'data-role': 'more',
        'aria-label': ct('content.moreCategories', { count: hidden.length }),
      },
    });
    onClick(more, () => options.onExpand?.());
    cats.append(more);
  }

  const children: Node[] = [cats];
  const onAction = options.onAction;
  if (all && onAction) {
    children.push(
      el(
        doc,
        'div',
        { className: 'gme-actions' },
        LIST_ACTIONS.map(({ view, label }) => {
          const button = el(doc, 'button', {
            className: 'gme-action',
            text: ct(label),
            title: ct('content.openIn', { section: ct(label), name: place.name }),
            attrs: { type: 'button', 'data-view': view },
          });
          onClick(button, () => onAction(view));
          return button;
        }),
      ),
    );
  }

  root.replaceChildren(
    el(doc, 'div', { className: 'gme-list', attrs: { role: 'group', 'aria-label': place.name } }, [
      ...children,
    ]),
  );
}

/** Renders the discreet "Analyze" button for only-on-click mode. */
export function renderAnalyzeButton(root: ShadowRoot, appName: string, onClick: () => void): void {
  const doc = root.ownerDocument;
  const button = el(doc, 'button', {
    className: 'gme-analyze',
    text: ct('content.analyze'),
    title: ct('content.analyzeTitle', { name: appName }),
    attrs: { type: 'button' },
  });
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClick();
  });
  root.replaceChildren(button);
}
