import {
  useEffect,
  useId,
  useRef,
  type DialogHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Button } from './Button';
import { cx } from './cx';
import { IconButton } from './IconButton';
import { Icon } from './icons';
import { t } from '@/lib/i18n';

export interface DialogProps extends Omit<
  DialogHTMLAttributes<HTMLDialogElement>,
  'title' | 'open' | 'onClose'
> {
  open: boolean;
  /** Called on Escape, on a click outside and on the close button. */
  onClose: () => void;
  /** The heading; it names the dialog. */
  title: ReactNode;
  /** Buttons at the bottom, the main one last. */
  actions?: ReactNode;
  closeLabel?: string;
  /**
   * `false` hides the close button and ignores Escape and outside clicks (a blocking step).
   * To choose where the focus starts, put `data-autofocus` on one control inside.
   */
  dismissable?: boolean;
  children?: ReactNode;
}

/**
 * A modal dialog on the native `<dialog>`: the browser traps the focus, puts it back
 * when it closes and renders it above everything. The backdrop is the only other
 * blurred layer of a page.
 */
export function Dialog({
  open,
  onClose,
  title,
  actions,
  closeLabel = t('ui.close'),
  dismissable = true,
  className,
  children,
  ...rest
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      // The browser focuses the first control (the close button). A dialog may name
      // a better start with `data-autofocus`: the safe choice of a confirmation.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  const onBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (dismissable && event.target === ref.current) onClose();
  };

  return (
    <dialog
      ref={ref}
      className={cx('ui-dialog', className)}
      aria-labelledby={titleId}
      aria-describedby={children ? bodyId : undefined}
      onCancel={(event) => {
        // Escape: let the owner decide, so `open` stays the single source of truth.
        event.preventDefault();
        if (dismissable) onClose();
      }}
      onClick={onBackdropClick}
      {...rest}
    >
      {open ? (
        <div className="ui-dialog__inner">
          <div className="ui-dialog__head">
            <h2 id={titleId} className="ui-dialog__title">
              {title}
            </h2>
            {dismissable ? (
              <IconButton label={closeLabel} size="sm" onClick={onClose}>
                <Icon name="close" size={14} />
              </IconButton>
            ) : null}
          </div>
          {children ? (
            <div id={bodyId} className="ui-dialog__body">
              {children}
            </div>
          ) : null}
          {actions ? <div className="ui-dialog__actions">{actions}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  /** The question ("Erase all keys?"). */
  title: ReactNode;
  /** What will happen, and whether it can be undone. */
  description?: ReactNode;
  /** Says what the button does ("Erase keys"), not "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` for something that cannot be undone. */
  tone?: 'default' | 'danger';
  /** The confirmation is running. */
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** A yes/no question before an action. The focus starts on Cancel, the safe choice. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = t('ui.cancel'),
  tone = 'default',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      dismissable={!loading}
      role="alertdialog"
      actions={
        <>
          <Button data-autofocus="" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description}
    </Dialog>
  );
}
