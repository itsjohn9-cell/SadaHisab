import { db, recalculateAllAccountBalances } from '../db/db';
import { Currency, KhumsSnapshot, Transaction } from '../types';
import { convertBetweenCurrencies, convertToPKR, getFXRateFor } from './fxService';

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

  const khumsPayablePKR =
    Math.round((khumsCalculated20PctPKR + Number(extraVoluntaryPKR || 0)) * 100) / 100;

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

// Generate live estimation for any year based on live account balances
export async function generateKhumsDraftFromAccounts(year: number, forceRefresh = false): Promise<KhumsSnapshot> {
  const existing = await db.khums_snapshots.get(year);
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
    } else if (acc.type === 'CREDIT_CARD' || balancePKR < 0) {
      ccLiabilityPKR += Math.abs(balancePKR);
    } else {
      totalSavingsPKR += balancePKR;
    }
  }

  // Add back any Khums payments already logged for this cycle so paying Khums from an account
  // doesn't shrink the year's closing wealth base while reducing remaining due.
  const khumsTxsForYear = txs.filter(
    t =>
      t.type === 'EXPENSE' &&
      (t.category || '').toLowerCase() === 'khums' &&
      (t.billingMonth?.startsWith(String(year)) || t.date?.startsWith(String(year)))
  );
  const khumsPaidFromTxsPKR = khumsTxsForYear.reduce((sum, t) => sum + (t.convertedAmountPKR || 0), 0);

  const priorRecords = await db.khums_snapshots
    .where('year')
    .below(year)
    .reverse()
    .sortBy('year');

  let priorCapital = existing?.priorYearKhumsedCapitalPKR || 0;
  if (!existing && priorRecords.length > 0) {
    const latestPrior = priorRecords[0];
    priorCapital = Math.max(
      0,
      latestPrior.totalSavingsPKR -
        latestPrior.wifeAndCustodialSubtractPKR -
        latestPrior.pendingLiabilitiesCCSubtractPKR -
        (latestPrior.khumsPaidPKR || 0)
    );
  }

  return computeKhums({
    year,
    cutoffDate: `${year}-11-30`,
    totalSavingsPKR: Math.round((totalSavingsPKR + khumsPaidFromTxsPKR) * 100) / 100,
    unusedConsumables20PctPKR: existing?.unusedConsumables20PctPKR ?? 0,
    newUnusedItems25PctPKR: existing?.newUnusedItems25PctPKR ?? 0,
    householdLeftPKR: existing?.householdLeftPKR ?? 0,
    loansGivenReceivablesPKR: existing?.loansGivenReceivablesPKR ?? 0,
    wifeAndCustodialSubtractPKR: Math.round(wifeAndCustodialPKR * 100) / 100,
    pendingLiabilitiesCCSubtractPKR: Math.round(ccLiabilityPKR * 100) / 100,
    priorYearKhumsedCapitalPKR: Math.round(priorCapital * 100) / 100,
    extraVoluntaryPKR: existing?.extraVoluntaryPKR ?? 0,
    khumsPaidPKR: existing ? existing.khumsPaidPKR : Math.round(khumsPaidFromTxsPKR * 100) / 100,
    isLocked: existing?.isLocked ?? false,
    notes: existing?.notes || `Calculated Nov 30 ${year} snapshot`
  });
}

export async function saveKhumsSnapshot(snapshot: KhumsSnapshot): Promise<void> {
  await db.khums_snapshots.put(snapshot);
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
}): Promise<{ amountPKR: number; accountAmount: number; accountCurrency: Currency; remainingPKR: number }> {
  const { year, amount, inputCurrency, accountId, recipient, date, notes } = params;
  const account = await db.accounts.get(accountId);
  if (!account) {
    throw new Error('Selected payment account not found.');
  }

  const [{ amountPKR }, { convertedAmount: accountAmount, rate: crossRate }] = await Promise.all([
    convertToPKR(amount, inputCurrency),
    convertBetweenCurrencies(amount, inputCurrency, account.currency)
  ]);

  const tx: Transaction = {
    id: `khums-pay-${Date.now()}`,
    date: date || new Date().toISOString().split('T')[0],
    billingMonth: String(year),
    type: 'EXPENSE',
    amount: accountAmount,
    currency: account.currency,
    convertedAmountPKR: amountPKR,
    fxRateUsed: crossRate,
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
    createdAt: new Date().toISOString()
  };

  await db.transactions.add(tx);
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

  return {
    amountPKR,
    accountAmount,
    accountCurrency: account.currency,
    remainingPKR: getKhumsRemainingPKR(updatedSnapshot)
  };
}
