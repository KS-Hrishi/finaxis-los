import { createContext, useCallback, useContext, useState, ReactNode } from 'react';

type ToastKind = 'success' | 'error' | 'info';
interface Toast { id: number; kind: ToastKind; message: string; }

interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ToastApi {
  toast: (message: string, kind?: ToastKind) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  /** Promise-based replacement for window.confirm — resolves true/false. */
  confirm: (opts: ConfirmOptions | string) => Promise<boolean>;
}

const Ctx = createContext<ToastApi>({
  toast: () => {}, success: () => {}, error: () => {}, confirm: async () => false,
});
export const useToast = () => useContext(Ctx);

const ICON: Record<ToastKind, string> = { success: '✓', error: '!', info: 'i' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirmState] = useState<
    (ConfirmOptions & { resolve: (v: boolean) => void }) | null
  >(null);

  const toast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, message }]);
    // errors linger longer — they usually need reading
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);

  const success = useCallback((m: string) => toast(m, 'success'), [toast]);
  const error = useCallback((m: string) => toast(m, 'error'), [toast]);

  const confirm = useCallback((opts: ConfirmOptions | string) => {
    const o = typeof opts === 'string' ? { message: opts } : opts;
    return new Promise<boolean>((resolve) => setConfirmState({ ...o, resolve }));
  }, []);

  const settle = (value: boolean) => {
    confirmState?.resolve(value);
    setConfirmState(null);
  };

  return (
    <Ctx.Provider value={{ toast, success, error, confirm }}>
      {children}

      <div className="toast-wrap">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
            <span className={`toast-ico toast-ico-${t.kind}`}>{ICON[t.kind]}</span>
            <span className="toast-msg">{t.message}</span>
          </div>
        ))}
      </div>

      {confirmState && (
        <div className="modal-backdrop" onClick={() => settle(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="modal-head"><h3>{confirmState.title || 'Please confirm'}</h3></div>
            <div className="modal-body">
              <p style={{ margin: '0 0 18px', fontSize: 13.5, lineHeight: 1.55, whiteSpace: 'pre-line' }}>{confirmState.message}</p>
              <div className="flex" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" onClick={() => settle(false)}>{confirmState.cancelLabel || 'Cancel'}</button>
                <button
                  className={`btn ${confirmState.danger ? 'btn-danger-solid' : 'btn-primary'}`}
                  autoFocus
                  onClick={() => settle(true)}
                >
                  {confirmState.confirmLabel || 'Confirm'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
