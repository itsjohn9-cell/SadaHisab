import { Account, Transaction } from '../types';

export const BASELINE_CUTOFF_DATE = '2026-12-01';
const NOTIFICATION_LOG_KEY = 'sada_notification_log_v1';

export type AppNotificationKind =
  | 'SMS_PULLED'
  | 'SHEET_PULL'
  | 'SHEET_PUSH'
  | 'SAFEGUARD_FLAG'
  | 'SLIP_VARIANCE';

export interface AppNotification {
  id: string;
  timestamp: string;
  kind: AppNotificationKind;
  title: string;
  detail: string;
  severity: 'info' | 'warning' | 'error';
  read: boolean;
}

export interface SafeguardCheckResult {
  allow: boolean;
  blockReason?: string;
  warnings: string[];
}

const SAMPLE_FINGERPRINTS = [
  'inv-882194',
  'imtiaz super market',
  '4821 was used',
  'dewa dubai',
  '365 point 87'
];

/**
 * Pre-flight validation for Google Sheet sync (pull & push) and ledger entries.
 * Blocks known sample/test rows and pre-baseline (< Dec 1, 2026) rows from
 * corrupting Nov 30 baselines, and flags account-type mismatches or slip variances.
 */
export function validateTransactionSafeguard(
  tx: Transaction,
  existingTransactions: Transaction[],
  accounts: Account[],
  options: { enforceBaselineCutoff?: boolean } = {}
): SafeguardCheckResult {
  const warnings: string[] = [];
  const text = `${tx.description || ''} ${tx.merchantOrRecipient || ''}`.toLowerCase();

  if (tx.isSampleData || SAMPLE_FINGERPRINTS.some(fp => text.includes(fp))) {
    return {
      allow: false,
      blockReason: `Blocked sample/test transaction "${tx.merchantOrRecipient || tx.category}" (${tx.amount} ${tx.currency})`,
      warnings
    };
  }

  if (options.enforceBaselineCutoff && tx.date && tx.date < BASELINE_CUTOFF_DATE) {
    return {
      allow: false,
      blockReason: `Blocked pre-baseline row dated ${tx.date} (before ${BASELINE_CUTOFF_DATE}): "${tx.merchantOrRecipient || tx.category}"`,
      warnings
    };
  }

  const accMap = new Map(accounts.map(a => [a.id, a]));
  const srcAcc = tx.sourceAccountId ? accMap.get(tx.sourceAccountId) : undefined;
  const destAcc = tx.destinationAccountId ? accMap.get(tx.destinationAccountId) : undefined;

  if (srcAcc && (srcAcc.type === 'POINTS' || srcAcc.type === 'TRANSIT') && (tx.type === 'CREDIT_CARD_SWIPE' || tx.type === 'EXPENSE')) {
    warnings.push(`Account "${srcAcc.name}" is ${srcAcc.type}, not a Credit Card or Bank`);
  }

  if (tx.type === 'CREDIT_CARD_PAYMENT' && (!destAcc || destAcc.type !== 'CREDIT_CARD')) {
    warnings.push(`Credit Card payment destination "${destAcc?.name || 'Missing'}" is not a CREDIT_CARD`);
  }

  if (tx.receiptAmount !== undefined && Math.abs(Number(tx.amount || 0) - Number(tx.receiptAmount)) > 0.005) {
    const diff = Math.round((Number(tx.amount || 0) - Number(tx.receiptAmount)) * 100) / 100;
    warnings.push(`Slip ${tx.receiptAmount} vs Paid ${tx.amount} ${tx.currency} (${diff > 0 ? `+${diff} Tip/Extra` : diff})`);
  }

  const isExactDup = existingTransactions.some(
    e =>
      e.id !== tx.id &&
      e.date === tx.date &&
      e.currency === tx.currency &&
      Math.abs(Number(e.amount || 0) - Number(tx.amount || 0)) < 0.01 &&
      (e.sourceAccountId || '') === (tx.sourceAccountId || '') &&
      (e.category || '').toLowerCase() === (tx.category || '').toLowerCase()
  );
  if (isExactDup) {
    warnings.push(`Possible duplicate of existing ${tx.date} ${tx.amount} ${tx.currency} (${tx.category}) entry`);
  }

  return { allow: true, warnings };
}

export function loadAppNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(NOTIFICATION_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getUnreadNotificationCount(): number {
  return loadAppNotifications().filter(n => !n.read).length;
}

function saveNotifications(list: AppNotification[]) {
  try {
    localStorage.setItem(NOTIFICATION_LOG_KEY, JSON.stringify(list.slice(0, 100)));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sada-notifications-updated'));
    }
  } catch {}
}

export function pushAppNotification(input: Omit<AppNotification, 'id' | 'timestamp' | 'read'>): AppNotification {
  const entry: AppNotification = {
    ...input,
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    read: false
  };
  const current = loadAppNotifications();
  saveNotifications([entry, ...current]);
  return entry;
}

export function markAllNotificationsRead(): void {
  const current = loadAppNotifications();
  saveNotifications(current.map(n => ({ ...n, read: true })));
}

export function clearAppNotifications(): void {
  saveNotifications([]);
}
