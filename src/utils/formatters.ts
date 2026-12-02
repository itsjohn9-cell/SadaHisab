import { Currency } from '../types';

export function formatCurrency(amount: number, currency: Currency = 'PKR'): string {
  const rounded = Math.round(amount * 100) / 100;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(rounded);

  switch (currency) {
    case 'PKR':
      return `Rs ${formatted}`;
    case 'AED':
      return `AED ${formatted}`;
    case 'USD':
      return `$${formatted}`;
    case 'GBP':
      return `£${formatted}`;
    case 'SAR':
      return `SAR ${formatted}`;
    case 'MYR':
      return `RM ${formatted}`;
    case 'IQD':
      return `IQD ${formatted}`;
    case 'KWD':
      return `KWD ${formatted}`;
    case 'EUR':
      return `€${formatted}`;
    default:
      return `${currency} ${formatted}`;
  }
}

export function formatCurrencyMasked(
  amount: number,
  currency: Currency = 'PKR',
  isMasked: boolean = false
): string {
  if (isMasked) {
    switch (currency) {
      case 'PKR': return 'Rs •••••••';
      case 'AED': return 'AED ••••••';
      case 'USD': return '$••••••';
      case 'GBP': return '£••••••';
      default: return `${currency} ••••••`;
    }
  }
  return formatCurrency(amount, currency);
}

export function formatNumberOnly(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(amount);
}

export function formatDatePretty(isoDate: string): string {
  if (!isoDate) return '-';
  try {
    const parts = isoDate.split('-');
    if (parts.length === 3) {
      const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    return isoDate;
  } catch {
    return isoDate;
  }
}

export function getLocalISODate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalYearMonth(now = new Date()): string {
  return getLocalISODate(now).slice(0, 7);
}

export function getLocalTimeHHMM(now = new Date()): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/**
 * Returns a deterministic sortable string `YYYY-MM-DDTHH:mm:ss` based on the
 * transaction's actual date and transactionTime (never `createdAt`, which is when logged).
 */
export function getTransactionDateTimeKey(tx: { date?: string; transactionTime?: string }): string {
  const datePart = (tx.date || '0000-00-00').trim().slice(0, 10);
  const rawTime = (tx.transactionTime || '').trim();
  const timeMatch = rawTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  const timePart = timeMatch
    ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}:${timeMatch[3] || '00'}`
    : '00:00:00';
  return `${datePart}T${timePart}`;
}

export function compareTransactionsDateTimeDesc(
  a: { date?: string; transactionTime?: string; id?: string },
  b: { date?: string; transactionTime?: string; id?: string }
): number {
  const cmp = getTransactionDateTimeKey(b).localeCompare(getTransactionDateTimeKey(a));
  if (cmp !== 0) return cmp;
  return (b.id || '').localeCompare(a.id || '');
}

export function compareTransactionsDateTimeAsc(
  a: { date?: string; transactionTime?: string; id?: string },
  b: { date?: string; transactionTime?: string; id?: string }
): number {
  return -compareTransactionsDateTimeDesc(a, b);
}

