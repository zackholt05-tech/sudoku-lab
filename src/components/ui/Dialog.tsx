/**
 * Accessible modal dialog built on the native <dialog> element: focus is
 * trapped by the browser, Esc closes, focus returns to the opener.
 */
'use client';

import { type ReactNode, useEffect, useId, useRef } from 'react';
import { IconClose } from './icons';
import { cx } from './primitives';

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Unique per dialog: a confirm dialog can open on top of another one.
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby={titleId}
      className={cx(
        'm-auto max-h-[min(90vh,820px)] w-[calc(100vw-24px)] overflow-hidden border border-line-strong bg-panel p-0 text-fg backdrop:bg-black/55',
        wide ? 'max-w-3xl' : 'max-w-lg',
      )}
    >
      {open ? (
        <div className="flex max-h-[inherit] flex-col">
          <header className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 id={titleId} className="text-base font-medium">
              {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 text-fg-3 hover:bg-elevated hover:text-fg">
              <IconClose />
            </button>
          </header>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/** Confirmation dialog for destructive or replacing actions. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  danger,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <button type="button" onClick={onCancel} className="h-10 border border-line px-3.5 text-sm text-fg-2 hover:text-fg">
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={cx(
              'h-10 border px-3.5 text-sm font-medium',
              danger ? 'border-err/50 bg-err-surface text-err' : 'metal-polished',
            )}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-sm text-fg-2">{children}</div>
    </Dialog>
  );
}
