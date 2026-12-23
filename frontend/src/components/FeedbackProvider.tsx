"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type FeedbackKind = "success" | "error" | "warning" | "info";

type ToastItem = {
  id: number;
  kind: FeedbackKind;
  message: string;
};

type Confirmation = {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
};

type FeedbackContextValue = {
  notify: (kind: FeedbackKind, message: string) => void;
  confirmAction: (options: Partial<Confirmation> & { message: string }) => Promise<boolean>;
};

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

const icons: Record<FeedbackKind, string> = {
  success: "✓",
  error: "!",
  warning: "⚠",
  info: "i",
};

const labels: Record<FeedbackKind, string> = {
  success: "تم بنجاح",
  error: "حدث خطأ",
  warning: "تنبيه",
  info: "معلومة",
};

export function useFeedback() {
  const context = useContext(FeedbackContext);
  if (!context) {
    throw new Error("useFeedback must be used inside FeedbackProvider");
  }
  return context;
}

export default function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback((kind: FeedbackKind, message: string) => {
    const cleanMessage = message.trim();
    if (!cleanMessage) return;

    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-2), { id, kind, message: cleanMessage }]);
  }, []);

  const confirmAction = useCallback(
    (options: Partial<Confirmation> & { message: string }) =>
      new Promise<boolean>((resolve) => {
        if (resolver.current) resolver.current(false);
        resolver.current = resolve;
        setConfirmation({
          title: options.title || "تأكيد العملية",
          message: options.message,
          confirmLabel: options.confirmLabel || "تأكيد",
          cancelLabel: options.cancelLabel || "رجوع",
          danger: options.danger ?? false,
        });
      }),
    []
  );

  const finishConfirmation = useCallback((accepted: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setConfirmation(null);
    resolve?.(accepted);
  }, []);

  useEffect(() => {
    const timers = toasts.map((toast) =>
      window.setTimeout(() => dismissToast(toast.id), 5000)
    );
    return () => timers.forEach(window.clearTimeout);
  }, [toasts, dismissToast]);

  useEffect(() => {
    if (!confirmation) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finishConfirmation(false);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [confirmation, finishConfirmation]);

  return (
    <FeedbackContext.Provider value={{ notify, confirmAction }}>
      {children}

      <div className="ebaiddor-toast-stack" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div key={toast.id} className={`ebaiddor-toast ebaiddor-toast-${toast.kind}`} role="status">
            <span className="ebaiddor-toast-icon" aria-hidden="true">{icons[toast.kind]}</span>
            <div className="min-w-0 flex-1">
              <p className="ebaiddor-toast-label">{labels[toast.kind]}</p>
              <p className="ebaiddor-toast-message">{toast.message}</p>
            </div>
            <button
              type="button"
              className="ebaiddor-toast-close"
              onClick={() => dismissToast(toast.id)}
              aria-label="إغلاق الإشعار"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {confirmation && (
        <div className="ebaiddor-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) finishConfirmation(false);
        }}>
          <section
            className="ebaiddor-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ebaiddor-confirm-title"
            aria-describedby="ebaiddor-confirm-message"
            dir="rtl"
          >
            <div className="ebaiddor-confirm-emblem" aria-hidden="true">E</div>
            <p className="ebaiddor-confirm-eyebrow">عبيد للتجارة · تأكيد</p>
            <h2 id="ebaiddor-confirm-title">{confirmation.title}</h2>
            <p id="ebaiddor-confirm-message">{confirmation.message}</p>
            <div className="ebaiddor-confirm-actions">
              <button type="button" onClick={() => finishConfirmation(false)} className="ebaiddor-confirm-cancel">
                {confirmation.cancelLabel}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => finishConfirmation(true)}
                className={`ebaiddor-confirm-accept ${confirmation.danger ? "is-danger" : ""}`}
              >
                {confirmation.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}
    </FeedbackContext.Provider>
  );
}
