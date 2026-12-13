import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

type ConfirmationRequest = Readonly<{
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
}>;

type ActionFeedback = Readonly<{
  confirm: (request: ConfirmationRequest) => Promise<boolean>;
  success: (message: string) => void;
}>;

const ActionFeedbackContext = createContext<ActionFeedback>({
  // Feature components remain usable in isolation; the application mounts the provider.
  confirm: async () => true,
  success: () => undefined,
});

export function useActionFeedback() {
  return useContext(ActionFeedbackContext);
}

export function ActionFeedbackProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmationRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const finish = useCallback((confirmed: boolean) => {
    const resolve = resolver.current;
    if (!resolve) return;
    resolver.current = null;
    if (dialog.current?.open) dialog.current.close();
    setRequest(null);
    resolve(confirmed);
  }, []);

  const confirm = useCallback((next: ConfirmationRequest) => {
    return new Promise<boolean>((resolve) => {
      if (resolver.current) finish(false);
      resolver.current = resolve;
      setRequest(next);
    });
  }, [finish]);

  const success = useCallback((message: string) => {
    setNotice(message);
  }, []);
  const value = useMemo(() => ({ confirm, success }), [confirm, success]);

  useEffect(() => {
    if (!request || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    cancelButton.current?.focus();
  }, [request]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => () => resolver.current?.(false), []);

  return (
    <ActionFeedbackContext.Provider value={value}>
      {children}
      <dialog
        ref={dialog}
        className={`action-confirmation${request?.destructive ? ' action-confirmation--destructive' : ''}`}
        aria-labelledby="action-confirmation-title"
        aria-describedby="action-confirmation-message"
        onCancel={(event) => {
          event.preventDefault();
          finish(false);
        }}
      >
        {request && (
          <>
            <div className="action-confirmation-copy">
              <span className="action-confirmation-mark" aria-hidden="true">
                {request.destructive ? '!' : 'i'}
              </span>
              <div>
                <h2 id="action-confirmation-title">{request.title}</h2>
                <p id="action-confirmation-message">{request.message}</p>
              </div>
            </div>
            <footer>
              <button ref={cancelButton} type="button" onClick={() => finish(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className={request.destructive ? 'danger-button' : 'primary-button'}
                onClick={() => finish(true)}
              >
                {request.confirmLabel ?? 'Confirmar'}
              </button>
            </footer>
          </>
        )}
      </dialog>
      {notice && (
        <div className="action-notice" role="status" aria-live="polite">
          <span className="action-notice-check" aria-hidden="true">✓</span>
          <span>{notice}</span>
          <button type="button" aria-label="Cerrar mensaje" onClick={() => setNotice(null)}>×</button>
        </div>
      )}
    </ActionFeedbackContext.Provider>
  );
}