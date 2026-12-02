export type FeedbackTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastPayload {
  id: string;
  message: string;
  tone: FeedbackTone;
}

export interface ConfirmPayload {
  id: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  resolve: (accepted: boolean) => void;
}

const TOAST_EVENT = 'sada:ui-toast';
const CONFIRM_EVENT = 'sada:ui-confirm';

export function showAppToast(message: string, tone: FeedbackTone = 'info'): void {
  if (typeof window === 'undefined') return;
  const payload: ToastPayload = {
    id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    message,
    tone
  };
  window.dispatchEvent(new CustomEvent<ToastPayload>(TOAST_EVENT, { detail: payload }));
}

export function requestAppConfirm(
  message: string,
  options?: { confirmLabel?: string; cancelLabel?: string }
): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(true);
  return new Promise<boolean>(resolve => {
    const payload: ConfirmPayload = {
      id: `confirm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      message,
      confirmLabel: options?.confirmLabel || 'Confirm',
      cancelLabel: options?.cancelLabel || 'Cancel',
      resolve
    };
    window.dispatchEvent(new CustomEvent<ConfirmPayload>(CONFIRM_EVENT, { detail: payload }));
  });
}

export { TOAST_EVENT, CONFIRM_EVENT };
