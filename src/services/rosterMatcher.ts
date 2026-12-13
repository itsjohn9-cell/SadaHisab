import { RosterItem, Transaction } from '../types';

export type RosterMonthStatus = 'PENDING' | 'COMPLETED' | 'PASSED';

export interface RosterMonthResolution {
  item: RosterItem;
  monthYM: string;
  status: RosterMonthStatus;
  matchedTransactions: Transaction[];
  explicitlyLinkedIds: string[];
  actualSentAmount: number;
  actualSentPKR: number;
  variance: number;
  overrideNote?: string;
}

export interface MonthlyRosterReport {
  monthYM: string;
  rows: RosterMonthResolution[];
  completedCount: number;
  pendingCount: number;
  passedCount: number;
  totalSentPKR: number;
}

/**
 * Check if a transaction matches a RosterItem by name, keyword aliases, and optional ±15% amount tolerance.
 */
export function doesTransactionMatchRosterItem(item: RosterItem, tx: Transaction): boolean {
  if (tx.type === 'INCOME') return false;
  if (tx.rosterItemId && tx.rosterItemId === item.id) return true;

  const haystack = [
    tx.merchantOrRecipient || '',
    tx.subBeneficiary || '',
    tx.description || ''
  ]
    .join(' ')
    .toLowerCase();

  const candidates = [item.name, ...(item.merchantKeywords || [])]
    .map(s => (s || '').trim().toLowerCase())
    .filter(s => s.length >= 2);

  const nameMatch = candidates.some(kw => haystack.includes(kw));
  if (!nameMatch) return false;

  if (item.isVariableAmount) {
    return true;
  }

  if (tx.currency !== item.currency) return false;
  const base = Math.max(1, Number(item.defaultAmount || 0));
  return Math.abs(Number(tx.amount || 0) - base) / base <= 0.15;
}

/**
 * 1-to-many matcher for incoming SMS/Bank transactions:
 * Returns ALL active Planned Schedules whose name or merchantKeywords appear in
 * the transaction's Paid To, Sub-Beneficiary, Description, or Itemized List
 * (ignoring single-item ±15% amount cap because one transfer can cover multiple deliverables).
 */
export function findMatchingRosterItemsForTransaction(
  items: RosterItem[],
  tx: Pick<
    Transaction,
    'type' | 'merchantOrRecipient' | 'subBeneficiary' | 'description' | 'itemizedList' | 'rosterItemId'
  >
): RosterItem[] {
  if (tx.type === 'INCOME') return [];
  const haystack = [
    tx.merchantOrRecipient || '',
    tx.subBeneficiary || '',
    tx.description || '',
    tx.itemizedList || ''
  ]
    .join(' ')
    .toLowerCase();

  return items.filter(item => {
    if (!item.isActive) return false;
    if (tx.rosterItemId && tx.rosterItemId === item.id) return true;
    const candidates = [item.name, ...(item.merchantKeywords || [])]
      .map(s => (s || '').trim().toLowerCase())
      .filter(s => s.length >= 2);
    return candidates.some(kw => haystack.includes(kw));
  });
}

/**
 * Resolve the effective status and linked/matched transactions for a RosterItem in a given YYYY-MM month.
 */
export function resolveRosterMonthState(
  item: RosterItem,
  monthYM: string,
  allTransactions: Transaction[]
): RosterMonthResolution {
  const monthTxs = allTransactions.filter(
    t => t.type !== 'INCOME' && (t.date?.startsWith(monthYM) || t.billingMonth === monthYM)
  );
  const override = item.monthlyOverrides?.[monthYM];
  const explicitIds = new Set<string>(override?.linkedTxIds || []);

  const matchedTransactions = monthTxs.filter(t => {
    if (explicitIds.has(t.id) || t.rosterItemId === item.id) return true;
    // If user explicitly marked PENDING for this month with no explicit links, don't force-complete via fuzzy match
    if (override?.status === 'PENDING' && explicitIds.size === 0) return false;
    return doesTransactionMatchRosterItem(item, t);
  });

  let status: RosterMonthStatus = 'PENDING';
  if (override?.status === 'PASSED') {
    status = 'PASSED';
  } else if (override?.status === 'COMPLETED' || matchedTransactions.length > 0) {
    status = 'COMPLETED';
  } else if (override?.status === 'PENDING') {
    status = 'PENDING';
  }

  const actualSentAmount =
    Math.round(
      matchedTransactions.reduce((sum, t) => {
        if (t.currency === item.currency) return sum + Number(t.amount || 0);
        return sum;
      }, 0) * 100
    ) / 100;

  const actualSentPKR =
    Math.round(
      matchedTransactions.reduce((sum, t) => sum + Number(t.convertedAmountPKR || 0), 0) * 100
    ) / 100;

  const variance = Math.round((actualSentAmount - Number(item.defaultAmount || 0)) * 100) / 100;

  return {
    item,
    monthYM,
    status,
    matchedTransactions,
    explicitlyLinkedIds: Array.from(explicitIds),
    actualSentAmount,
    actualSentPKR,
    variance,
    overrideNote: override?.note
  };
}

/**
 * Build a complete monthly report across all active (or overridden) RosterItems.
 */
export function buildMonthlyRosterReport(
  items: RosterItem[],
  allTransactions: Transaction[],
  monthYM: string
): MonthlyRosterReport {
  const rows = items.map(item => resolveRosterMonthState(item, monthYM, allTransactions));
  return {
    monthYM,
    rows,
    completedCount: rows.filter(r => r.status === 'COMPLETED').length,
    pendingCount: rows.filter(r => r.status === 'PENDING').length,
    passedCount: rows.filter(r => r.status === 'PASSED').length,
    totalSentPKR: Math.round(rows.reduce((s, r) => s + r.actualSentPKR, 0) * 100) / 100
  };
}
