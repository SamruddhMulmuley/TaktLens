import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

/** In-app confirmation dialog and toast notifications (replaces window.confirm / alert). */

export interface ConfirmOptions {
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

type ToastKind = 'success' | 'info' | 'error';
export interface ToastAction {
  label: string;
  onClick: () => void;
}
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
}

interface Feedback {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  toast: (message: string, kind?: ToastKind, action?: ToastAction) => void;
  /** Remove toasts whose action (e.g. Undo) no longer applies. */
  clearActionToasts: () => void;
}

const FeedbackContext = createContext<Feedback | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useFeedback(): Feedback {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used inside <FeedbackProvider>');
  return ctx;
}

const TOAST_MS = 3500;
/** Toasts with an action (e.g. Undo) stay longer so there's time to use it. */
const ACTION_TOAST_MS = 7000;

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ ...opts, resolve })), []);

  const toast = useCallback((message: string, kind: ToastKind = 'success', action?: ToastAction) => {
    const id = nextId.current++;
    // Keep at most three on screen; the newest is the one that matters.
    setToasts((t) => [...t.slice(-2), { id, kind, message, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? ACTION_TOAST_MS : TOAST_MS);
  }, []);

  const clearActionToasts = useCallback(() => setToasts((t) => t.filter((x) => !x.action)), []);

  const close = useCallback(
    (result: boolean) => {
      dialog?.resolve(result);
      setDialog(null);
    },
    [dialog],
  );

  return (
    <FeedbackContext.Provider value={{ confirm, toast, clearActionToasts }}>
      {children}
      {dialog && <ConfirmDialog opts={dialog} onClose={close} />}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <span aria-hidden>{t.kind === 'success' ? '✓' : t.kind === 'error' ? '⚠' : 'ℹ'}</span>
            <span className="toast-msg">{t.message}</span>
            {t.action && (
              <button
                className="toast-action"
                onClick={() => {
                  t.action!.onClick();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
            <button className="icon-btn" aria-label="Dismiss notification" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
              ✕
            </button>
          </div>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}

function ConfirmDialog({ opts, onClose }: { opts: ConfirmOptions; onClose: (result: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    // Default focus on the safe choice for destructive actions.
    (opts.danger ? cancelRef : confirmRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(false);
      if (e.key === 'Tab') {
        // Keep focus inside the dialog's two buttons.
        const els = [cancelRef.current, confirmRef.current].filter(Boolean) as HTMLElement[];
        const i = els.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length].focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [opts.danger, onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="modal-title" aria-describedby="modal-body">
        <h3 id="modal-title">{opts.title}</h3>
        <div id="modal-body" className="modal-body">
          {opts.message}
        </div>
        <div className="btn-row modal-actions">
          <button ref={cancelRef} className="btn" onClick={() => onClose(false)}>
            {opts.cancelLabel ?? 'Cancel'}
          </button>
          <button ref={confirmRef} className={opts.danger ? 'btn btn-danger-solid' : 'btn btn-primary'} onClick={() => onClose(true)}>
            {opts.confirmLabel ?? 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}
