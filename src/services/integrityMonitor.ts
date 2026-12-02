import { db, computeAccountTransactionDelta, recalculateAllAccountBalances } from '../db/db';
import { DEFAULT_LIQUID_CASH_CONFIG } from './categoryService';
import { getGoogleSheetConfig, getSheetOutboxCount } from './googleSheetSync';
import {
  computeCurrencyTotals,
  computeHoldingCategoryTotals,
  computePortfolioBalanceBreakdown
} from './portfolioMath';
import { BASELINE_CUTOFF_DATE, pushAppNotification, validateTransactionSafeguard } from './syncGuard';

export type IntegrityStatus = 'PASS' | 'WARN' | 'FAIL';

export interface IntegrityCheckItem {
  id: string;
  label: string;
  status: IntegrityStatus;
  detail: string;
  repairable?: boolean;
}

export interface IntegrityReport {
  checkedAt: string;
  scorePct: number;
  overallStatus: IntegrityStatus;
  checks: IntegrityCheckItem[];
}

const EXCLUDED_NET_WORTH_CATS = new Set(['Points', 'Store Wallets', 'Transit']);

/**
 * Runs 6 deterministic integrity checks across IndexedDB accounts, transactions,
 * portfolio reconciliation math, Khums payments, and Google Sheet sync state.
 */
export async function runInAppIntegrityCheck(): Promise<IntegrityReport> {
  const [accounts, transactions, fxRates, khumsSnapshots] = await Promise.all([
    db.accounts.toArray(),
    db.transactions.toArray(),
    db.fx_rates.toArray(),
    db.khums_snapshots.toArray()
  ]);

  const checks: IntegrityCheckItem[] = [];

  // 1. Account Balance Equation (currentBalance === initialBalance + txDelta)
  const driftedAccounts: string[] = [];
  for (const acc of accounts) {
    const expected = Math.round((Number(acc.initialBalance || 0) + computeAccountTransactionDelta(acc, transactions)) * 100) / 100;
    const actual = Math.round(Number(acc.currentBalance || 0) * 100) / 100;
    if (Math.abs(expected - actual) >= 0.02) {
      driftedAccounts.push(`${acc.name} (${actual} vs ${expected})`);
    }
  }
  checks.push({
    id: 'balance_equation',
    label: 'Account Balance Equations',
    status: driftedAccounts.length === 0 ? 'PASS' : 'FAIL',
    detail:
      driftedAccounts.length === 0
        ? `All ${accounts.length} accounts match initial + transactions.`
        : `${driftedAccounts.length} drifted: ${driftedAccounts.slice(0, 2).join(', ')}`,
    repairable: driftedAccounts.length > 0
  });

  // 2. Portfolio & Currency Reconciliation
  const breakdown = computePortfolioBalanceBreakdown(accounts, fxRates, DEFAULT_LIQUID_CASH_CONFIG);
  const holdings = computeHoldingCategoryTotals(accounts, fxRates);
  const currencies = computeCurrencyTotals(accounts, fxRates);

  const holdingSum = holdings.reduce((s, h) => {
    if (EXCLUDED_NET_WORTH_CATS.has(h.category)) return s;
    return s + (h.category === 'Credit Card' ? -h.totalPKR : h.totalPKR);
  }, 0);
  const currencySum = currencies.reduce((s, c) => s + c.pkrEquiv, 0);
  const mathDiff = Math.max(
    Math.abs(holdingSum - breakdown.totalNetWorthPKR),
    Math.abs(currencySum - breakdown.totalNetWorthPKR)
  );
  checks.push({
    id: 'portfolio_math',
    label: 'Category & Currency Reconciliation',
    status: mathDiff < 0.1 ? 'PASS' : 'FAIL',
    detail:
      mathDiff < 0.1
        ? `Categories & ${currencies.length} currencies reconcile to ${Math.round(breakdown.totalNetWorthPKR).toLocaleString()} PKR.`
        : `Reconciliation diff detected: ${mathDiff.toFixed(2)} PKR.`
  });

  // 3. Khums 2026 Lock & Payment Sync
  const snap2026 = khumsSnapshots.find(s => s.year === 2026);
  const khumsTxSum = transactions
    .filter(t => Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums')
    .reduce((s, t) => s + Number(t.convertedAmountPKR || t.amount || 0), 0);
  const khumsDrift = snap2026 ? Math.abs((snap2026.khumsPaidPKR || 0) - khumsTxSum) : 0;
  checks.push({
    id: 'khums_sync',
    label: '2026 Khums Lock & Payments',
    status: !snap2026 ? 'WARN' : !snap2026.isLocked || (khumsTxSum > 0 && khumsDrift >= 1) ? 'WARN' : 'PASS',
    detail: !snap2026
      ? '2026 Khums snapshot missing.'
      : `Locked: ${snap2026.isLocked ? 'Yes' : 'No'} • Paid: ${Math.round(snap2026.khumsPaidPKR || 0).toLocaleString()} PKR (Ledger: ${Math.round(khumsTxSum).toLocaleString()} PKR)`,
    repairable: Boolean(snap2026 && khumsTxSum > 0 && khumsDrift >= 1)
  });

  // 4. Sample / Pre-Baseline Contamination Scan
  const contaminated: string[] = [];
  for (const tx of transactions) {
    const check = validateTransactionSafeguard(tx, [], accounts, { enforceBaselineCutoff: true });
    if (!check.allow) {
      contaminated.push(tx.merchantOrRecipient || tx.category || tx.id);
    }
  }
  checks.push({
    id: 'contamination_scan',
    label: 'Sample & Pre-Baseline Guard',
    status: contaminated.length === 0 ? 'PASS' : 'FAIL',
    detail:
      contaminated.length === 0
        ? `0 sample or pre-${BASELINE_CUTOFF_DATE} transactions in ledger.`
        : `${contaminated.length} flagged row(s): ${contaminated.slice(0, 2).join(', ')}`,
    repairable: contaminated.length > 0
  });

  // 5. Account Routing & Duplicate Scan
  const routingOrDupWarnings: string[] = [];
  for (const tx of transactions) {
    const check = validateTransactionSafeguard(tx, transactions, accounts, { enforceBaselineCutoff: false });
    if (check.warnings.length > 0) {
      routingOrDupWarnings.push(`${tx.merchantOrRecipient || tx.category}: ${check.warnings[0]}`);
    }
  }
  checks.push({
    id: 'routing_and_dups',
    label: 'Account Routing & Duplicates',
    status: routingOrDupWarnings.length === 0 ? 'PASS' : 'WARN',
    detail:
      routingOrDupWarnings.length === 0
        ? `All ${transactions.length} transactions cleanly routed with no duplicates.`
        : `${routingOrDupWarnings.length} notice(s): ${routingOrDupWarnings[0]}`
  });

  // 6. Google Sheet Outbox & Sync State
  const outboxCount = getSheetOutboxCount();
  const sheetCfg = getGoogleSheetConfig();
  checks.push({
    id: 'sheet_sync_health',
    label: 'Google Sheet Sync & Outbox',
    status: sheetCfg.syncStatus === 'ERROR' ? 'FAIL' : outboxCount > 0 ? 'WARN' : 'PASS',
    detail:
      sheetCfg.syncStatus === 'ERROR'
        ? `Sync error: ${sheetCfg.lastSyncMessage || 'Check connection'}`
        : outboxCount > 0
        ? `${outboxCount} queued update(s) waiting to flush.`
        : 'Outbox empty • 2-way sync healthy.'
  });

  const passCount = checks.filter(c => c.status === 'PASS').length;
  const hasFail = checks.some(c => c.status === 'FAIL');
  const hasWarn = checks.some(c => c.status === 'WARN');

  return {
    checkedAt: new Date().toISOString(),
    scorePct: Math.round((passCount / checks.length) * 100),
    overallStatus: hasFail ? 'FAIL' : hasWarn ? 'WARN' : 'PASS',
    checks
  };
}

/**
 * 1-click auto-repair for repairable integrity findings:
 * removes sample/test contamination, recalculates all account balances,
 * and aligns 2026 Khums paid total with actual Khums ledger transactions.
 */
export async function runIntegrityAutoRepair(): Promise<{ fixedCount: number; report: IntegrityReport }> {
  let fixedCount = 0;
  const [accounts, txs] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);

  for (const tx of txs) {
    const check = validateTransactionSafeguard(tx, [], accounts, { enforceBaselineCutoff: false });
    if (!check.allow) {
      await db.transactions.delete(tx.id);
      fixedCount++;
    }
  }

  await recalculateAllAccountBalances();

  const updatedTxs = await db.transactions.toArray();
  const khumsTxSum = updatedTxs
    .filter(t => Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums')
    .reduce((s, t) => s + Number(t.convertedAmountPKR || t.amount || 0), 0);
  const snap2026 = await db.khums_snapshots.get(2026);
  if (snap2026 && khumsTxSum > 0 && Math.abs((snap2026.khumsPaidPKR || 0) - khumsTxSum) >= 1) {
    await db.khums_snapshots.put({
      ...snap2026,
      khumsPaidPKR: Math.round(khumsTxSum * 100) / 100
    });
    fixedCount++;
  }

  const report = await runInAppIntegrityCheck();
  pushAppNotification({
    kind: 'SAFEGUARD_FLAG',
    title: `Integrity Auto-Repair Complete (${report.scorePct}%)`,
    detail: `Resolved ${fixedCount} item(s) and recalculated all account balances.`,
    severity: report.overallStatus === 'PASS' ? 'info' : 'warning'
  });

  return { fixedCount, report };
}
