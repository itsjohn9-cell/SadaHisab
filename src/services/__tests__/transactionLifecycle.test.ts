import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db, recalculateAllAccountBalances } from '../../db/db';
import {
  buildTransactionFingerprint,
  deleteTransactionWithHistory,
  getRestorableDeletedTransactions,
  getTransactionRevisions,
  permanentlyPurgeDeletedTransaction,
  recordTransactionRevision,
  restoreDeletedTransaction,
  rollbackTransactionRevision
} from '../transactionLifecycle';
import { KhumsSnapshot, Transaction } from '../../types';

describe('Transaction Lifecycle & Deleted History', () => {
  beforeEach(async () => {
    await db.transactions.clear();
    await db.deleted_transactions.clear();
    await db.accounts.clear();
    await db.khums_snapshots.clear();

    await db.accounts.put({
      id: 'adcb-aed',
      name: 'ADCB',
      type: 'BANK',
      currency: 'AED',
      country: 'AE',
      initialBalance: 1000,
      currentBalance: 1000,
      isCustodial: false,
      isKhumsExempt: false,
      updatedAt: new Date().toISOString()
    });

    const snap: KhumsSnapshot = {
      year: 2026,
      cutoffDate: '2026-11-30',
      totalSavingsPKR: 1000000,
      unusedConsumables20PctPKR: 0,
      newUnusedItems25PctPKR: 0,
      loansGivenReceivablesPKR: 0,
      wifeAndCustodialSubtractPKR: 0,
      pendingLiabilitiesCCSubtractPKR: 0,
      priorYearKhumsedCapitalPKR: 0,
      netKhumsableAmountPKR: 1000000,
      khumsCalculated20PctPKR: 200000,
      extraVoluntaryPKR: 0,
      khumsPayablePKR: 200000,
      khumsPaidPKR: 35671.51,
      isLocked: true
    };
    await db.khums_snapshots.put(snap);

    const tx: Transaction = {
      id: 'tx-khums-474',
      date: '2026-12-05',
      billingMonth: '2026',
      type: 'EXPENSE',
      amount: 474.04,
      currency: 'AED',
      convertedAmountPKR: 35671.51,
      fxRateUsed: 75.25,
      category: 'Khums',
      merchantOrRecipient: 'Al Qaim',
      sourceAccountId: 'adcb-aed',
      isKhumsPayment: true,
      khumsCycleYear: 2026,
      status: 'CONFIRMED'
    };
    await db.transactions.put(tx);
    await recalculateAllAccountBalances();
  });

  it('archives deleted transaction, updates ADCB & Khums, and restores cleanly', async () => {
    const beforeAcc = await db.accounts.get('adcb-aed');
    expect(beforeAcc?.currentBalance).toBeCloseTo(1000 - 474.04, 2);

    const deleted = await deleteTransactionWithHistory('tx-khums-474', 'Khums');
    expect(deleted).not.toBeNull();
    expect(deleted?.fingerprint).toBe(
      buildTransactionFingerprint({
        date: '2026-12-05',
        amount: 474.04,
        currency: 'AED',
        type: 'EXPENSE',
        sourceAccountId: 'adcb-aed'
      })
    );

    // Removed from active transactions & ADCB recalculated
    expect(await db.transactions.get('tx-khums-474')).toBeUndefined();
    const afterDeleteAcc = await db.accounts.get('adcb-aed');
    expect(afterDeleteAcc?.currentBalance).toBeCloseTo(1000, 2);

    // Khums paid PKR decremented
    const afterDeleteSnap = await db.khums_snapshots.get(2026);
    expect(afterDeleteSnap?.khumsPaidPKR).toBeCloseTo(0, 2);

    // Appears in restorable history
    const restorable = await getRestorableDeletedTransactions();
    expect(restorable).toHaveLength(1);
    expect(restorable[0].originalTxId).toBe('tx-khums-474');

    // Restore brings it back across transactions, ADCB, and Khums
    const restoreRes = await restoreDeletedTransaction(restorable[0].id);
    expect(restoreRes.restored).toBe(true);
    expect(await db.transactions.get('tx-khums-474')).toBeDefined();
    expect((await db.accounts.get('adcb-aed'))?.currentBalance).toBeCloseTo(1000 - 474.04, 2);
    expect((await db.khums_snapshots.get(2026))?.khumsPaidPKR).toBeCloseTo(35671.51, 2);
    expect(await getRestorableDeletedTransactions()).toHaveLength(0);

    // Duplicate-safe restore guard: if a matching tx already exists, restoreDeletedTransaction blocks duplicate
    const dupDeleted = await deleteTransactionWithHistory('tx-khums-474', 'Khums');
    await db.transactions.put({
      ...(dupDeleted!.transaction),
      id: 'tx-khums-474-copy'
    });
    const blockedRes = await restoreDeletedTransaction(dupDeleted!.id, false);
    expect(blockedRes.restored).toBe(false);
    expect(blockedRes.duplicateTx?.id).toBe('tx-khums-474-copy');
  });

  it('purges from visible history while keeping sync tombstone', async () => {
    const deleted = await deleteTransactionWithHistory('tx-khums-474', 'Bills Ledger');
    expect(deleted).not.toBeNull();

    await permanentlyPurgeDeletedTransaction(deleted!.id);
    expect(await getRestorableDeletedTransactions()).toHaveLength(0);

    // Tombstone remains in deleted_transactions with purged=true to block Sheet resurrection
    const rawTombstone = await db.deleted_transactions.get(deleted!.id);
    expect(rawTombstone?.purged).toBe(true);
    expect(rawTombstone?.originalTxId).toBe('tx-khums-474');
  });

  it('records edit revisions and rolls back to beforeSnapshot', async () => {
    await db.transaction_revisions.clear();
    const before = (await db.transactions.get('tx-khums-474'))!;
    const after: Transaction = { ...before, amount: 500, convertedAmountPKR: 37625 };
    await db.transactions.put(after);
    await recalculateAllAccountBalances();

    const rev = await recordTransactionRevision({
      txId: before.id,
      action: 'EDIT',
      source: 'Edit Modal',
      beforeSnapshot: before,
      afterSnapshot: after
    });

    const revs = await getTransactionRevisions();
    expect(revs).toHaveLength(1);

    await rollbackTransactionRevision(rev.id);
    const rolledBack = await db.transactions.get('tx-khums-474');
    expect(rolledBack?.amount).toBe(474.04);
    expect((await db.accounts.get('adcb-aed'))?.currentBalance).toBeCloseTo(1000 - 474.04, 2);
  });
});
