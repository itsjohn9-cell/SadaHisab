import { db, recalculateAllAccountBalances } from '../db/db';
import { Currency, KhumsSnapshot, Transaction } from '../types';
import { convertBetweenCurrencies, convertToPKR, getFXRateFor } from './fxService';
import { pushTransactionToGoogleSheet } from './googleSheetSync';
import { getLocalTimeHHMM } from '../utils/formatters';

export function getLocalISODate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isCutoffCrossed(year: number, cutoffMonthDay = '11-30', now = new Date()): boolean {
  const today = getLocalISODate(now);
  return today > `${year}-${cutoffMonthDay}`;
}

export function getActiveKhumsYear(cutoffMonthDay = '11-30', now = new Date()): number {
  const y = now.getFullYear();
  return isCutoffCrossed(y, cutoffMonthDay, now) ? y + 1 : y;
}

export function computeLockedPriorCapitalForYear(
  year: number,
  snapshots: KhumsSnapshot[]
): { priorCapitalPKR: number; formulaText: string } {
  const priors = snapshots
    .filter(s => s.year < year)
    .sort((a, b) => b.year - a.year);
  if (priors.length === 0) {
    return { priorCapitalPKR: 0, formulaText: 'First cycle (no prior year capital)' };
  }
  const prev = priors[0];
  const existingThisYear = snapshots.find(s => s.year === year);

  // Historical audited pre-2026 sheet rows carry exact formula outputs from the workbook
  if (year <= 2026 && existingThisYear && typeof existingThisYear.priorYearKhumsedCapitalPKR === 'number') {
    const ded = Math.max(getKhumsPayablePKR(prev), prev.khumsPaidPKR || 0);
    return {
      priorCapitalPKR: existingThisYear.priorYearKhumsedCapitalPKR,
      formulaText: `Locked from ${prev.year}: Savings (${Math.round(prev.totalSavingsPKR).toLocaleString()}) − Khums (${Math.round(ded).toLocaleString()})`
    };
  }

  const prevKhumsCharge = Math.max(getKhumsPayablePKR(prev), prev.khumsPaidPKR || 0);
  const netLeftAfterKhums = Math.max(
    0,
    Math.round((prev.totalSavingsPKR - prevKhumsCharge) * 100) / 100
  );
  return {
    priorCapitalPKR: netLeftAfterKhums,
    formulaText: `Locked Formula (${prev.year} Savings − ${prev.year} Khums)`
  };
}

export interface KhumsInputParameters {
  year: number;
  cutoffDate: string; // YYYY-11-30
  totalSavingsPKR: number;
  unusedConsumables20PctPKR: number; // Consumables / perfumes
  newUnusedItems25PctPKR: number; // Unused items
  householdLeftPKR?: number; // Household leftover items
  loansGivenReceivablesPKR: number; // Extra receivables not already in Totals
  wifeAndCustodialSubtractPKR: number; // Excluded custodial cash
  pendingLiabilitiesCCSubtractPKR: number; // CC / loans taken
  priorYearKhumsedCapitalPKR: number; // Prior year purified capital deducted
  extraVoluntaryPKR: number;
  roundUpToNearestPKR?: number; // e.g. 10000 for Sheet =ROUNDUP(..., -4)
  khumsPaidPKR?: number; // Actual payments made toward this year's Khums
  isLocked?: boolean;
  notes?: string;
}

export function computeKhums(params: KhumsInputParameters): KhumsSnapshot {
  const {
    year,
    cutoffDate,
    totalSavingsPKR,
    unusedConsumables20PctPKR,
    newUnusedItems25PctPKR,
    householdLeftPKR = 0,
    loansGivenReceivablesPKR,
    wifeAndCustodialSubtractPKR,
    pendingLiabilitiesCCSubtractPKR,
    priorYearKhumsedCapitalPKR,
    extraVoluntaryPKR,
    roundUpToNearestPKR = 0,
    khumsPaidPKR = 0,
    isLocked = false,
    notes
  } = params;

  const totalAssets =
    Number(totalSavingsPKR || 0) +
    Number(unusedConsumables20PctPKR || 0) +
    Number(newUnusedItems25PctPKR || 0) +
    Number(householdLeftPKR || 0) +
    Number(loansGivenReceivablesPKR || 0);

  const totalDeductions =
    Number(wifeAndCustodialSubtractPKR || 0) +
    Number(pendingLiabilitiesCCSubtractPKR || 0) +
    Number(priorYearKhumsedCapitalPKR || 0);

  const netKhumsable = totalAssets - totalDeductions;
  const netKhumsableAmountPKR = netKhumsable > 0 ? Math.round(netKhumsable * 100) / 100 : 0;

  // 20% Khums due on positive surplus
  const khumsCalculated20PctPKR =
    netKhumsableAmountPKR > 0 ? Math.round(netKhumsableAmountPKR * 0.2 * 100) / 100 : 0;

  const basePayable = khumsCalculated20PctPKR + Number(extraVoluntaryPKR || 0);
  const step = Number(roundUpToNearestPKR || 0);
  const roundedPayable =
    step > 0 && basePayable > 0 ? Math.ceil(basePayable / step) * step : basePayable;
  const roundUpAdjustmentPKR = Math.round(Math.max(0, roundedPayable - basePayable) * 100) / 100;
  const khumsPayablePKR = Math.round(roundedPayable * 100) / 100;

  return {
    year,
    cutoffDate: cutoffDate || `${year}-11-30`,
    totalSavingsPKR: Number(totalSavingsPKR || 0),
    unusedConsumables20PctPKR: Number(unusedConsumables20PctPKR || 0),
    newUnusedItems25PctPKR: Number(newUnusedItems25PctPKR || 0),
    householdLeftPKR: Number(householdLeftPKR || 0),
    loansGivenReceivablesPKR: Number(loansGivenReceivablesPKR || 0),
    wifeAndCustodialSubtractPKR: Number(wifeAndCustodialSubtractPKR || 0),
    pendingLiabilitiesCCSubtractPKR: Number(pendingLiabilitiesCCSubtractPKR || 0),
    priorYearKhumsedCapitalPKR: Number(priorYearKhumsedCapitalPKR || 0),
    netKhumsableAmountPKR,
    khumsCalculated20PctPKR,
    extraVoluntaryPKR: Number(extraVoluntaryPKR || 0),
    roundUpToNearestPKR: step,
    roundUpAdjustmentPKR,
    khumsPayablePKR,
    khumsPaidPKR: Math.round(Number(khumsPaidPKR || 0) * 100) / 100,
    sahmImamPKR: Math.round((khumsCalculated20PctPKR / 2) * 100) / 100,
    sahmSadatPKR: Math.round((khumsCalculated20PctPKR / 2) * 100) / 100,
    notes,
    isLocked
  };
}

export function getKhumsPayablePKR(snapshot: KhumsSnapshot): number {
  if (typeof snapshot.khumsPayablePKR === 'number') {
    return snapshot.khumsPayablePKR;
  }
  return Math.round(((snapshot.khumsCalculated20PctPKR || 0) + (snapshot.extraVoluntaryPKR || 0)) * 100) / 100;
}

export function getKhumsRemainingPKR(snapshot: KhumsSnapshot): number {
  const payable = getKhumsPayablePKR(snapshot);
  const paid = Number(snapshot.khumsPaidPKR || 0);
  const remaining = payable - paid;
  return remaining > 0.5 ? Math.round(remaining * 100) / 100 : 0;
}

// Generate live estimation for an open year, OR preserve frozen post-Nov-30 locked snapshots
export async function generateKhumsDraftFromAccounts(year: number, forceRefresh = false): Promise<KhumsSnapshot> {
  const allSnapshots = await db.khums_snapshots.toArray();
  const existing = allSnapshots.find(s => s.year === year);
  const cutoffCrossed = isCutoffCrossed(year);

  // Once Nov 30 is crossed or snapshot is locked, never let future account deductions overwrite Khums due
  if (existing && (existing.isLocked || cutoffCrossed)) {
    return existing.isLocked ? existing : { ...existing, isLocked: true };
  }
  if (existing && !forceRefresh) {
    return existing;
  }

  const [accounts, txs] = await Promise.all([
    db.accounts.toArray(),
    db.transactions.toArray()
  ]);

  let totalSavingsPKR = 0;
  let wifeAndCustodialPKR = 0;
  let ccLiabilityPKR = 0;

  for (const acc of accounts) {
    const rate = await getFXRateFor(acc.currency);
    const balancePKR = (acc.currentBalance || 0) * rate;

    if (acc.isCustodial) {
      wifeAndCustodialPKR += Math.max(0, balancePKR);
    } else if (acc.type === 'CREDIT_CARD') {
      if (balancePKR < 0) {
        // Negative CC balance = credit/cash in your favor
        totalSavingsPKR += Math.abs(balancePKR);
      } else if (balancePKR > 0) {
        // Positive CC balance = pending bill to pay
        ccLiabilityPKR += balancePKR;
      }
    } else if (acc.type === 'TRANSIT' || acc.type === 'STORE_WALLET') {
      // Transit & Store Wallets are prepaid/non-cash; excluded from Khums savings base unless explicitly moved
    } else if (balancePKR < 0) {
      ccLiabilityPKR += Math.abs(balancePKR);
    } else {
      totalSavingsPKR += balancePKR;
    }
  }

  // Add back any Khums payments specifically tagged to THIS cycle (so paying this cycle's own Khums
  // doesn't alter its own closing base). Do NOT add back prior-year Khums payments.
  const khumsTxsForYear = txs.filter(
    t =>
      t.type === 'EXPENSE' &&
      (t.category || '').toLowerCase() === 'khums' &&
      (t.billingMonth === String(year) || (!t.billingMonth && t.date?.startsWith(String(year))))
  );
  const khumsPaidFromTxsPKR = khumsTxsForYear.reduce((sum, t) => sum + (t.convertedAmountPKR || 0), 0);

  // Deduct unpaid Khums remaining from earlier locked years so unpaid 2026 dues aren't double-taxed in 2027
  const unpaidPriorKhumsPKR = allSnapshots
    .filter(s => s.year < year)
    .reduce((sum, s) => sum + getKhumsRemainingPKR(s), 0);

  const { priorCapitalPKR } = computeLockedPriorCapitalForYear(year, allSnapshots);
  const priorSnap = allSnapshots.find(s => s.year === year - 1);

  return computeKhums({
    year,
    cutoffDate: `${year}-11-30`,
    totalSavingsPKR: Math.round((totalSavingsPKR + khumsPaidFromTxsPKR) * 100) / 100,
    unusedConsumables20PctPKR: existing?.unusedConsumables20PctPKR ?? priorSnap?.unusedConsumables20PctPKR ?? 0,
    newUnusedItems25PctPKR: existing?.newUnusedItems25PctPKR ?? priorSnap?.newUnusedItems25PctPKR ?? 0,
    householdLeftPKR: existing?.householdLeftPKR ?? priorSnap?.householdLeftPKR ?? 0,
    loansGivenReceivablesPKR: existing?.loansGivenReceivablesPKR ?? 0,
    wifeAndCustodialSubtractPKR: Math.round(wifeAndCustodialPKR * 100) / 100,
    pendingLiabilitiesCCSubtractPKR: Math.round((ccLiabilityPKR + unpaidPriorKhumsPKR) * 100) / 100,
    priorYearKhumsedCapitalPKR: priorCapitalPKR,
    extraVoluntaryPKR: existing?.extraVoluntaryPKR ?? priorSnap?.extraVoluntaryPKR ?? 0,
    roundUpToNearestPKR: existing?.roundUpToNearestPKR ?? priorSnap?.roundUpToNearestPKR ?? 10000,
    khumsPaidPKR: existing ? existing.khumsPaidPKR : Math.round(khumsPaidFromTxsPKR * 100) / 100,
    isLocked: cutoffCrossed || (existing?.isLocked ?? false),
    notes: existing?.notes || `Active cycle (Nov 30, ${year})`
  });
}

/**
 * Sum all Khums payment transactions belonging to a given Khums cycle year.
 */
export function getKhumsTransactionsTotalPKR(transactions: Transaction[], year: number): number {
  const yearStr = String(year);
  return Math.round(
    transactions
      .filter(t => {
        if (t.type === 'INCOME') return false;
        const isKhums = Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums';
        if (!isKhums) return false;
        if (typeof t.khumsCycleYear === 'number') return t.khumsCycleYear === year;
        if (t.billingMonth && /^\d{4}$/.test(t.billingMonth)) {
          return Number(t.billingMonth) === year;
        }
        return Boolean(t.billingMonth?.startsWith(yearStr) || t.date?.startsWith(yearStr));
      })
      .reduce((sum, t) => sum + Number(t.convertedAmountPKR || t.amount || 0), 0) * 100
  ) / 100;
}

/**
 * Lock any snapshot whose Nov 30 cutoff has passed, reconcile paid totals from actual Khums
 * ledger transactions (without ever lowering a higher manual value), and ensure the new cycle has started.
 */
export async function syncKhumsRolloverIfNeeded(): Promise<void> {
  const [snapshots, txs] = await Promise.all([
    db.khums_snapshots.toArray(),
    db.transactions.toArray()
  ]);
  const activeYear = getActiveKhumsYear();

  for (const snap of snapshots) {
    const shouldLock = isCutoffCrossed(snap.year) && !snap.isLocked;
    const txPaidSum = getKhumsTransactionsTotalPKR(txs, snap.year);
    const shouldReconcilePaid = txPaidSum > (snap.khumsPaidPKR || 0) + 0.5;
    if (shouldLock || shouldReconcilePaid) {
      await db.khums_snapshots.put({
        ...snap,
        khumsPaidPKR: shouldReconcilePaid ? txPaidSum : snap.khumsPaidPKR,
        isLocked: snap.isLocked || isCutoffCrossed(snap.year),
        notes: snap.notes || `Locked automatically after Nov 30, ${snap.year}`
      });
    }
  }

  const hasActiveYear = snapshots.some(s => s.year === activeYear);
  if (!hasActiveYear) {
    const freshDraft = await generateKhumsDraftFromAccounts(activeYear, true);
    await db.khums_snapshots.put(freshDraft);
  }
}

export async function saveKhumsSnapshot(snapshot: KhumsSnapshot): Promise<void> {
  await db.khums_snapshots.put(snapshot);
}

export async function getDefaultKhumsPaymentYear(): Promise<number> {
  const snapshots = await db.khums_snapshots.toArray();
  const unpaid = [...snapshots]
    .sort((a, b) => b.year - a.year)
    .find(s => s.year >= 2026 && getKhumsRemainingPKR(s) > 0);
  if (unpaid) return unpaid.year;
  return getActiveKhumsYear();
}

/**
 * Increment khumsPaidPKR on the target Khums cycle snapshot when any transaction
 * (manual, SMS, or quick-action) is marked as a Khums payment.
 */
export async function applyKhumsPaymentToSnapshot(
  amountPKR: number,
  targetYear?: number
): Promise<{ year: number; remainingPKR: number }> {
  const year = targetYear || (await getDefaultKhumsPaymentYear());
  let snapshot = await db.khums_snapshots.get(year);
  if (!snapshot) {
    snapshot = await generateKhumsDraftFromAccounts(year);
  }
  const updatedPaid = Math.round(((snapshot.khumsPaidPKR || 0) + Math.max(0, amountPKR)) * 100) / 100;
  const updatedSnapshot: KhumsSnapshot = {
    ...snapshot,
    khumsPaidPKR: updatedPaid
  };
  await db.khums_snapshots.put(updatedSnapshot);

  const activeYear = getActiveKhumsYear();
  if (activeYear > year) {
    const activeSnap = await db.khums_snapshots.get(activeYear);
    if (activeSnap && !activeSnap.isLocked && !isCutoffCrossed(activeYear)) {
      const updatedActiveDraft = await generateKhumsDraftFromAccounts(activeYear, true);
      await db.khums_snapshots.put(updatedActiveDraft);
    }
  }

  return {
    year,
    remainingPKR: getKhumsRemainingPKR(updatedSnapshot)
  };
}

export async function adjustKhumsPaymentDelta(
  deltaPKR: number,
  targetYear?: number
): Promise<void> {
  if (!Number.isFinite(deltaPKR) || Math.abs(deltaPKR) < 0.01) return;
  const year = targetYear || (await getDefaultKhumsPaymentYear());
  let snapshot = await db.khums_snapshots.get(year);
  if (!snapshot) {
    snapshot = await generateKhumsDraftFromAccounts(year);
  }
  const updatedPaid = Math.max(0, Math.round(((snapshot.khumsPaidPKR || 0) + deltaPKR) * 100) / 100);
  await db.khums_snapshots.put({
    ...snapshot,
    khumsPaidPKR: updatedPaid
  });
}

/**
 * Record a Khums payment, subtract it from the selected account (converting currency if needed),
 * and increment khumsPaidPKR on the target year's snapshot.
 */
export async function recordKhumsPayment(params: {
  year: number;
  amount: number;
  inputCurrency: Currency;
  accountId: string;
  recipient: string;
  date: string;
  notes?: string;
  overrideAmountPKR?: number;
  overrideAccountAmount?: number;
}): Promise<{ amountPKR: number; accountAmount: number; accountCurrency: Currency; remainingPKR: number }> {
  const { year, amount, inputCurrency, accountId, recipient, date, notes, overrideAmountPKR, overrideAccountAmount } = params;
  const account = await db.accounts.get(accountId);
  if (!account) {
    throw new Error('Selected payment account not found.');
  }

  const [{ amountPKR: autoPKR }, { convertedAmount: autoAccountAmt, rate: crossRate }] = await Promise.all([
    convertToPKR(amount, inputCurrency),
    convertBetweenCurrencies(amount, inputCurrency, account.currency)
  ]);

  const isManualFx = Boolean(
    (overrideAmountPKR !== undefined && overrideAmountPKR > 0) ||
      (overrideAccountAmount !== undefined && overrideAccountAmount > 0)
  );
  const amountPKR =
    overrideAmountPKR !== undefined && overrideAmountPKR > 0 ? overrideAmountPKR : autoPKR;
  const accountAmount =
    overrideAccountAmount !== undefined && overrideAccountAmount > 0 ? overrideAccountAmount : autoAccountAmt;

  const txDate = date || getLocalISODate();
  const existingTxs = await db.transactions.toArray();
  const isDuplicate = existingTxs.some(
    t =>
      (Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums') &&
      t.date === txDate &&
      t.sourceAccountId === account.id &&
      Math.abs(Number(t.amount || 0) - accountAmount) < 0.01
  );
  if (isDuplicate) {
    throw new Error(
      `Duplicate Khums payment detected: ${accountAmount} ${account.currency} from ${account.name} on ${txDate} is already logged.`
    );
  }

  const tx: Transaction = {
    id: `khums-pay-${Date.now()}`,
    date: txDate,
    transactionTime: getLocalTimeHHMM(),
    billingMonth: String(year),
    type: 'EXPENSE',
    amount: accountAmount,
    currency: account.currency,
    convertedAmountPKR: amountPKR,
    fxRateUsed: crossRate,
    fxLocked: isManualFx || undefined,
    category: 'Khums',
    subCategory: recipient || 'Khums Payment',
    merchantOrRecipient: recipient || 'Khums Distribution',
    sourceAccountId: account.id,
    paymentChannel: account.name,
    description:
      notes?.trim() ||
      `Khums ${year} payment (${amount} ${inputCurrency}) deducted from ${account.name} -> ${recipient || 'Khums'}`,
    status: 'CONFIRMED',
    sourceChannel: 'MANUAL',
    isKhumsPayment: true,
    khumsCycleYear: year,
    createdAt: new Date().toISOString()
  };

  await db.transactions.add(tx);
  pushTransactionToGoogleSheet(tx, 'ADD').catch(() => {});
  await recalculateAllAccountBalances();

  let snapshot = await db.khums_snapshots.get(year);
  if (!snapshot) {
    snapshot = await generateKhumsDraftFromAccounts(year);
  }

  const updatedPaid = Math.round(((snapshot.khumsPaidPKR || 0) + amountPKR) * 100) / 100;
  const updatedSnapshot: KhumsSnapshot = {
    ...snapshot,
    khumsPaidPKR: updatedPaid
  };
  await db.khums_snapshots.put(updatedSnapshot);

  // If the new active cycle (e.g. 2027) has already started and is unlocked, keep its draft synced
  const activeYear = getActiveKhumsYear();
  if (activeYear > year) {
    const activeSnap = await db.khums_snapshots.get(activeYear);
    if (activeSnap && !activeSnap.isLocked && !isCutoffCrossed(activeYear)) {
      const updatedActiveDraft = await generateKhumsDraftFromAccounts(activeYear, true);
      await db.khums_snapshots.put(updatedActiveDraft);
    }
  }

  return {
    amountPKR,
    accountAmount,
    accountCurrency: account.currency,
    remainingPKR: getKhumsRemainingPKR(updatedSnapshot)
  };
}
