import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react';
import { cx, flag } from './cx';
import { IconButton, type IconButtonProps } from './IconButton';
import { Icon } from './icons';
import { t } from '@/lib/i18n';

/** Writes to the clipboard; falls back to a hidden textarea when the API refuses. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Clipboard API refused (no focus, no permission): use the selection instead.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

export interface CopyButtonProps extends Omit<IconButtonProps, 'label' | 'children' | 'onCopy'> {
  /** What gets copied. */
  value: string;
  /** Name of the value ("Place ID"): the button is called "Copy Place ID". */
  label: string;
  copyLabel?: string;
  copiedLabel?: string;
  /** Replaces the clipboard write (tests, custom handling). */
  onCopy?: (value: string) => void | Promise<void>;
  /** How long the "copied" state lasts, in ms. */
  feedbackMs?: number;
}

/** An icon button that copies a value and confirms it for 1.5 s, also to screen readers. */
export function CopyButton({
  value,
  label,
  copyLabel = t('common.copy'),
  copiedLabel = t('common.copied'),
  onCopy = copyText,
  feedbackMs = 1500,
  size = 'sm',
  ...rest
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), feedbackMs);
    return () => clearTimeout(timer);
  }, [copied, feedbackMs]);

  return (
    <>
      <IconButton
        label={`${copyLabel} ${label}`}
        size={size}
        data-state={copied ? 'done' : undefined}
        onClick={() => {
          void Promise.resolve(onCopy(value)).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
        {...rest}
      >
        <Icon name={copied ? 'check' : 'copy'} size={14} />
      </IconButton>
      <span className="sr-only" role="status">
        {copied ? `${copiedLabel}: ${label}` : ''}
      </span>
    </>
  );
}

export interface CopyFieldProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onCopy'
> {
  /** Name of the value ("Place ID"). */
  label: string;
  /** The value. `undefined` shows `missing` and no copy button. */
  value?: string;
  /** Makes the value a link (it is still what gets copied). */
  href?: string;
  /** Text shown when there is no value ("Not found"). */
  missing?: ReactNode;
  /** Normal text instead of monospace (names, addresses). */
  plain?: boolean;
  copyLabel?: string;
  copiedLabel?: string;
  onCopy?: (value: string) => void | Promise<void>;
}

/**
 * One row of a `CopyFieldList`: name, value, copy button. Long values wrap; nothing
 * is cut. Use it for ids, coordinates and links of the audit.
 */
export function CopyField({
  label,
  value,
  href,
  missing = t('ui.notFound'),
  plain = false,
  copyLabel,
  copiedLabel,
  onCopy,
  className,
  ...rest
}: CopyFieldProps) {
  return (
    <div className={cx('ui-copyfield', className)} {...rest}>
      <dt className="ui-copyfield__label">{label}</dt>
      <dd className="ui-copyfield__data">
        {value === undefined ? (
          <span className="ui-copyfield__value ui-copyfield__missing">{missing}</span>
        ) : href ? (
          <a
            className="ui-copyfield__value ui-link"
            data-plain=""
            href={href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {value}
          </a>
        ) : (
          <span className="ui-copyfield__value" data-plain={flag(plain)}>
            {value}
          </span>
        )}
        {value === undefined ? (
          <span className="ui-copyfield__spacer" aria-hidden="true" />
        ) : (
          <CopyButton
            value={value}
            label={label}
            copyLabel={copyLabel}
            copiedLabel={copiedLabel}
            onCopy={onCopy}
          />
        )}
      </dd>
    </div>
  );
}

/** The `<dl>` that holds `CopyField` rows. Put it in a `GlassCard padding="none"`. */
export function CopyFieldList({ className, ...rest }: HTMLAttributes<HTMLDListElement>) {
  return <dl className={cx('ui-kv', className)} {...rest} />;
}
