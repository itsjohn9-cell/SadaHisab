import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import {
  CONFIRM_EVENT,
  ConfirmPayload,
  TOAST_EVENT,
  ToastPayload
} from '../services/uiFeedback';

export const AppFeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastPayload[]>([]);
  const [confirmQueue, setConfirmQueue] = useState<ConfirmPayload[]>([]);

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<ToastPayload>).detail;
      if (!detail) return;
      setToasts(prev => [...prev.slice(-2), detail]);
      setTimeout(() => {
        setToasts(prev => prev.filter(t => t.id !== detail.id));
      }, 3600);
    };

    const onConfirm = (e: Event) => {
      const detail = (e as CustomEvent<ConfirmPayload>).detail;
      if (!detail) return;
      setConfirmQueue(prev => [...prev, detail]);
    };

    window.addEventListener(TOAST_EVENT, onToast);
    window.addEventListener(CONFIRM_EVENT, onConfirm);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      window.removeEventListener(CONFIRM_EVENT, onConfirm);
    };
  }, []);

  const activeConfirm = confirmQueue[0] || null;

  const handleConfirmChoice = (accepted: boolean) => {
    if (!activeConfirm) return;
    activeConfirm.resolve(accepted);
    setConfirmQueue(prev => prev.slice(1));
  };

  useEffect(() => {
    if (!activeConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleConfirmChoice(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeConfirm]);

  return (
    <>
      {toasts.length > 0 && (
        <div className="fixed bottom-20 sm:bottom-6 right-4 z-[90] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
          {toasts.map(t => {
            const toneStyles =
              t.tone === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-100'
                : t.tone === 'warning'
                ? 'bg-amber-950/95 border-amber-500/60 text-amber-100'
                : t.tone === 'error'
                ? 'bg-rose-950/95 border-rose-500/60 text-rose-100'
                : 'bg-slate-900/95 border-slate-700 text-slate-100';
            const Icon =
              t.tone === 'success'
                ? CheckCircle2
                : t.tone === 'warning'
                ? AlertTriangle
                : t.tone === 'error'
                ? XCircle
                : Info;
            return (
              <div
                key={t.id}
                className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-2xl border shadow-xl text-xs font-medium backdrop-blur-md ${toneStyles}`}
              >
                <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="flex-1 leading-relaxed">{t.message}</span>
                <button
                  type="button"
                  onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}
                  className="text-slate-400 hover:text-white shrink-0"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {activeConfirm && (
        <div
          className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => handleConfirmChoice(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Please Confirm</h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeConfirm.message}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleConfirmChoice(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                {activeConfirm.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmChoice(true)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition"
              >
                {activeConfirm.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
