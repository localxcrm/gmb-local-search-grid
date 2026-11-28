import type { HTMLAttributes } from 'react';
import { cx } from './cx';
import { Icon } from './icons';
import { t } from '@/lib/i18n';

export interface KeyStatusItem {
  /** Provider id ("openai"); kept as `data-provider`. */
  id: string;
  /** Provider name as shown ("OpenAI"). */
  name: string;
  configured: boolean;
}

export interface KeyStatusProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Names the group ("API keys"). */
  label: string;
  items: readonly KeyStatusItem[];
  /** Spoken state of a configured key. */
  configuredText?: (name: string) => string;
  /** Spoken state of a missing key. */
  missingText?: (name: string) => string;
}

/**
 * Which of the user's own API keys are saved: one chip per provider. A saved key is
 * solid with a check, a missing one is dashed with a dash, and each says so in words.
 */
export function KeyStatus({
  label,
  items,
  configuredText = (name) => t('keys.configured', { name }),
  missingText = (name) => t('keys.missing', { name }),
  className,
  ...rest
}: KeyStatusProps) {
  return (
    <div className={cx('ui-keys', className)} role="group" aria-label={label} {...rest}>
      <span className="ui-keys__label" aria-hidden="true">
        {label}
      </span>
      <ul className="ui-keys__list">
        {items.map((item) => {
          const state = item.configured ? configuredText(item.name) : missingText(item.name);
          return (
            <li
              key={item.id}
              className="ui-key"
              data-provider={item.id}
              data-configured={item.configured}
              title={state}
            >
              <Icon name={item.configured ? 'check' : 'minus'} size={12} />
              <span aria-hidden="true">{item.name}</span>
              <span className="sr-only">{state}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
