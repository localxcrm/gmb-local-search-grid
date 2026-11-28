// @vitest-environment happy-dom
import { act, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { referencedText, render } from '@/test/kit';
import { click } from '@/test/react';
import { ConfirmDialog, Dialog } from './Dialog';

async function cancel(dialog: Element | null): Promise<Event> {
  if (!dialog) throw new Error('dialog not found');
  const event = new Event('cancel', { cancelable: true });
  await act(async () => {
    dialog.dispatchEvent(event);
  });
  return event;
}

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="opener" onClick={() => setOpen(true)}>
        Open
      </button>
      <Dialog
        open={open}
        title="Export scan"
        onClose={() => {
          setOpen(false);
          onClose?.();
        }}
        actions={
          <button type="button" data-autofocus="">
            Download
          </button>
        }
      >
        <p>Choose a format.</p>
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('renders nothing inside while closed', () => {
    const view = render(
      <Dialog open={false} onClose={() => undefined} title="Export scan">
        body
      </Dialog>,
    );
    const dialog = view.$<HTMLDialogElement>('dialog');
    expect(dialog?.open).toBe(false);
    expect(dialog?.childElementCount).toBe(0);
  });

  it('opens as a dialog named by its title and described by its content', () => {
    const view = render(
      <Dialog open onClose={() => undefined} title="Export scan" className="w-96" id="export">
        <p>Choose a format.</p>
      </Dialog>,
    );
    const dialog = view.$<HTMLDialogElement>('dialog');
    expect(dialog?.open).toBe(true);
    expect(dialog?.id).toBe('export');
    expect(dialog?.className).toBe('ui-dialog w-96');
    expect(view.$('h2')?.textContent).toBe('Export scan');
    expect(referencedText(dialog, 'aria-labelledby')).toBe('Export scan');
    expect(referencedText(dialog, 'aria-describedby')).toBe('Choose a format.');
  });

  it('is not described when it has no content', () => {
    const view = render(<Dialog open onClose={() => undefined} title="Done" />);
    expect(view.$('dialog')?.hasAttribute('aria-describedby')).toBe(false);
    expect(view.$('.ui-dialog__body')).toBeNull();
  });

  it('opens and closes with the `open` prop and starts on the control marked data-autofocus', async () => {
    const onClose = vi.fn();
    const view = render(<Harness onClose={onClose} />);
    const dialog = view.$<HTMLDialogElement>('dialog');
    expect(dialog?.open).toBe(false);
    await click(view.$('[data-testid="opener"]'));
    expect(dialog?.open).toBe(true);
    expect(document.activeElement?.textContent).toBe('Download');
    await click(view.$('button[aria-label="Close"]'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog?.open).toBe(false);
    expect(dialog?.childElementCount).toBe(0);
  });

  it('asks to close on Escape and on a click on the backdrop, not on a click inside', async () => {
    const onClose = vi.fn();
    const view = render(
      <Dialog open onClose={onClose} title="Export scan" closeLabel="Close dialog">
        <p>Choose a format.</p>
      </Dialog>,
    );
    const dialog = view.$('dialog');
    expect(view.$('button[aria-label="Close dialog"]')).not.toBeNull();
    const event = await cancel(dialog);
    // The owner decides: the native close is prevented and `open` stays the truth.
    expect(event.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    await click(view.$('.ui-dialog__body p'));
    expect(onClose).toHaveBeenCalledTimes(1);
    await click(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('cannot be dismissed when it is a blocking step', async () => {
    const onClose = vi.fn();
    const view = render(
      <Dialog open dismissable={false} onClose={onClose} title="Erasing keys">
        <p>Wait.</p>
      </Dialog>,
    );
    expect(view.$('button')).toBeNull();
    const event = await cancel(view.$('dialog'));
    expect(event.defaultPrevented).toBe(true);
    await click(view.$('dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('falls back to the open attribute where showModal does not exist', () => {
    const proto = HTMLDialogElement.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'showModal');
    Object.defineProperty(proto, 'showModal', { value: undefined, configurable: true });
    try {
      const view = render(
        <Dialog open onClose={() => undefined} title="Export scan">
          body
        </Dialog>,
      );
      expect(view.$('dialog')?.hasAttribute('open')).toBe(true);
    } finally {
      if (original) Object.defineProperty(proto, 'showModal', original);
      else delete (proto as { showModal?: unknown }).showModal;
    }
  });
});

describe('ConfirmDialog', () => {
  const base = {
    open: true,
    title: 'Erase all keys?',
    description: 'This cannot be undone.',
    confirmLabel: 'Erase keys',
  };

  it('is an alert dialog with the question as its name and the focus on Cancel', () => {
    const view = render(
      <ConfirmDialog {...base} onConfirm={() => undefined} onCancel={() => undefined} />,
    );
    const dialog = view.$('dialog');
    expect(dialog?.getAttribute('role')).toBe('alertdialog');
    expect(referencedText(dialog, 'aria-labelledby')).toBe('Erase all keys?');
    expect(referencedText(dialog, 'aria-describedby')).toBe('This cannot be undone.');
    const actions = [...view.container.querySelectorAll('.ui-dialog__actions button')];
    expect(actions.map((button) => button.textContent)).toEqual(['Cancel', 'Erase keys']);
    expect(document.activeElement).toBe(actions[0]);
    expect(actions[1]?.getAttribute('data-variant')).toBe('primary');
  });

  it('reports the answer', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const view = render(
      <ConfirmDialog
        {...base}
        tone="danger"
        cancelLabel="Keep them"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const [keep, erase] = [...view.container.querySelectorAll('.ui-dialog__actions button')];
    expect(keep?.textContent).toBe('Keep them');
    expect(erase?.getAttribute('data-variant')).toBe('danger');
    await click(erase ?? null);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await click(keep ?? null);
    expect(onCancel).toHaveBeenCalledTimes(1);
    await cancel(view.$('dialog'));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('locks while the confirmation runs', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const view = render(
      <ConfirmDialog {...base} loading onConfirm={onConfirm} onCancel={onCancel} />,
    );
    const [keep, erase] = [
      ...view.container.querySelectorAll<HTMLButtonElement>('.ui-dialog__actions button'),
    ];
    expect(view.$('button[aria-label="Close"]')).toBeNull();
    expect(keep?.disabled).toBe(true);
    expect(erase?.getAttribute('aria-busy')).toBe('true');
    await click(erase ?? null);
    await cancel(view.$('dialog'));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});
