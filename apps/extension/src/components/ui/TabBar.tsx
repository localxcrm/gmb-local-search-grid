import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cx } from './cx';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  /** Decorative icon before the label, e.g. `<Icon name="audit" />`. */
  icon?: ReactNode;
  disabled?: boolean;
}

/** Id of the tab button of `id`; use it in `aria-labelledby` of the panel. */
export function tabId(prefix: string, id: string): string {
  return `${prefix}-tab-${id}`;
}

/** Id of the panel of `id`; the tab points at it with `aria-controls`. */
export function tabPanelId(prefix: string, id: string): string {
  return `${prefix}-panel-${id}`;
}

export interface TabBarProps<T extends string> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'onChange'
> {
  /** Accessible name of the tab list ("Modules"). */
  label: string;
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  /** Prefix of the tab and panel ids (see `tabId` and `tabPanelId`). */
  idPrefix: string;
  /**
   * `scroll` (default): tabs keep their width and the row scrolls sideways, with a
   * fade on the side that has more. `fill`: a few tabs share the row equally.
   */
  variant?: 'scroll' | 'fill';
}

type Fade = 'start' | 'end' | 'both' | undefined;

/**
 * Tabs for switching views. Roving tabindex: Tab enters on the selected tab,
 * Left/Right/Home/End move and select, the selected tab is scrolled into view.
 */
export function TabBar<T extends string>({
  label,
  items,
  value,
  onChange,
  idPrefix,
  variant = 'scroll',
  className,
  ...rest
}: TabBarProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState<Fade>(undefined);

  const updateFade = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const start = list.scrollLeft > 2;
    const end = list.scrollLeft + list.clientWidth < list.scrollWidth - 2;
    setFade(start && end ? 'both' : start ? 'start' : end ? 'end' : undefined);
  }, []);

  useEffect(() => {
    updateFade();
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateFade);
    observer.observe(list);
    return () => observer.disconnect();
  }, [updateFade, items.length]);

  // Keep the selected tab fully visible, clear of the fades.
  useEffect(() => {
    const list = listRef.current;
    const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !tab) return;
    const margin = 36;
    const left = tab.offsetLeft - list.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < list.scrollLeft + margin) {
      list.scrollLeft = Math.max(0, left - margin);
    } else if (right > list.scrollLeft + list.clientWidth - margin) {
      list.scrollLeft = right - list.clientWidth + margin;
    }
    updateFade();
  }, [value, updateFade]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabled = items.filter((item) => !item.disabled);
    const current = enabled.findIndex((item) => item.id === value);
    if (enabled.length === 0) return;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = (current + 1) % enabled.length;
        break;
      case 'ArrowLeft':
        next = (current - 1 + enabled.length) % enabled.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = enabled.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = enabled[next];
    if (!target) return;
    onChange(target.id);
    listRef.current
      ?.querySelector<HTMLElement>(`#${CSS.escape(tabId(idPrefix, target.id))}`)
      ?.focus();
  };

  return (
    <div className={cx('ui-tabs', className)} data-variant={variant} data-fade={fade} {...rest}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        aria-orientation="horizontal"
        className="ui-tabs__list"
        onKeyDown={onKeyDown}
        onScroll={updateFade}
      >
        {items.map((item) => {
          const selected = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={tabId(idPrefix, item.id)}
              aria-selected={selected}
              aria-controls={tabPanelId(idPrefix, item.id)}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              className="ui-tab"
              data-tab={item.id}
              onClick={() => onChange(item.id)}
            >
              {item.icon ? (
                <span className="ui-tab__icon" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
