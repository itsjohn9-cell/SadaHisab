import { db, deleteReceiptBlob, recalculateAllAccountBalances } from '../db/db';
import { DeletedTransaction, Transaction, TransactionRevision } from '../types';
import { adjustKhumsPaymentDelta } from './khumsEngine';
import { pushTransactionToGoogleSheet } from './googleSheetSync';

/**
 * Normalized transaction fingerprint used to prevent Google Sheet pull
 * from resurrecting locally deleted rows even when Sheet Tx ID is missing.
 */
export function buildTransactionFingerprint(
  tx: Pick<Transaction, 'date' | 'amount' | 'currency' | 'type' | 'sourceAccountId' | 'destinationAccountId'>
): string {
  const amt = Number(tx.amount || 0).toFixed(2);
  const acc = tx.sourceAccountId || tx.destinationAccountId || '';
  return `${tx.date || ''}|${amt}|${tx.currency || ''}|${tx.type || ''}|${acc}`;
}

function getKhumsCycleYearForTx(tx: Transaction): number | undefined {
  if (typeof tx.khumsCycleYear === 'number') return tx.khumsCycleYear;
  if (tx.billingMonth && /^\d{4}$/.test(tx.billingMonth)) return Number(tx.billingMonth);
  if (tx.date && /^\d{4}/.test(tx.date)) return Number(tx.date.slice(0, 4));
  return undefined;
}

function isKhumsTx(tx: Transaction): boolean {
  return Boolean(tx.isKhumsPayment) || (tx.category || '').toLowerCase() === 'khums';
}

/**
 * Record an edit/restore/rollback revision snapshot for auditability and rollback.
 */
export async function recordTransactionRevision(params: {
  txId: string;
  action: 'EDIT' | 'RESTORE' | 'ROLLBACK';
  source: string;
  beforeSnapshot: Transaction;
  afterSnapshot: Transaction;
  summary?: string;
}): Promise<TransactionRevision> {
  const rev: TransactionRevision = {
    id: `rev-${params.txId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    txId: params.txId,
    action: params.action,
    timestamp: new Date().toISOString(),
    source: params.source,
    summary:
      params.summary ||
      `${params.action}: ${params.afterSnapshot.merchantOrRecipient || params.afterSnapshot.category} (${params.afterSnapshot.amount} ${params.afterSnapshot.currency})`,
    beforeSnapshot: { ...params.beforeSnapshot },
    afterSnapshot: { ...params.afterSnapshot }
  };
  await db.transaction_revisions.put(rev);
  return rev;
}

/**
 * List all edit/restore/rollback revisions, newest first.
 */
export async function getTransactionRevisions(): Promise<TransactionRevision[]> {
  const all = await db.transaction_revisions.toArray();
  return all.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
}

/**
 * Roll back a transaction to its `beforeSnapshot` from a recorded revision.
 */
export async function rollbackTransactionRevision(revisionId: string): Promise<Transaction | null> {
  const rev = await db.transaction_revisions.get(revisionId);
  if (!rev) return null;

  const before = rev.beforeSnapshot;
  const current = await db.transactions.get(before.id);

  await db.transactions.put(before);

  if (current) {
    const wasKhums = isKhumsTx(current);
    const isKhumsNow = isKhumsTx(before);
    const oldPKR = wasKhums ? Number(current.convertedAmountPKR || 0) : 0;
    const newPKR = isKhumsNow ? Number(before.convertedAmountPKR || 0) : 0;
    if (wasKhums && isKhumsNow && getKhumsCycleYearForTx(current) === getKhumsCycleYearForTx(before)) {
      if (Math.abs(newPKR - oldPKR) > 0.01) {
        await adjustKhumsPaymentDelta(newPKR - oldPKR, getKhumsCycleYearForTx(before));
      }
    } else {
      if (oldPKR > 0) await adjustKhumsPaymentDelta(-oldPKR, getKhumsCycleYearForTx(current));
      if (newPKR > 0) await adjustKhumsPaymentDelta(newPKR, getKhumsCycleYearForTx(before));
    }
  } else if (isKhumsTx(before) && Number(before.convertedAmountPKR || 0) > 0) {
    await adjustKhumsPaymentDelta(Number(before.convertedAmountPKR), getKhumsCycleYearForTx(before));
  }

  await recalculateAllAccountBalances();
  pushTransactionToGoogleSheet(before, 'UPDATE').catch(() => {});

  await recordTransactionRevision({
    txId: before.id,
    action: 'ROLLBACK',
    source: 'Version History',
    beforeSnapshot: current || rev.afterSnapshot,
    afterSnapshot: before,
    summary: `Rolled back to ${before.amount} ${before.currency} (${before.merchantOrRecipient || before.category})`
  });

  return before;
}

/**
 * Soft-delete a transaction into versioned Trash (`deleted_transactions`),
 * update Khums paid totals if applicable, recalculate all account balances,
 * and sync the deletion to Google Sheet.
 */
export async function deleteTransactionWithHistory(
  txOrId: Transaction | string,
  deletedFrom = 'App'
): Promise<DeletedTransaction | null> {
  const tx = typeof txOrId === 'string' ? await db.transactions.get(txOrId) : txOrId;
  if (!tx) return null;

  const entry: DeletedTransaction = {
    id: `del-${tx.id}-${Date.now()}`,
    originalTxId: tx.id,
    deletedAt: new Date().toISOString(),
    deletedFrom,
    fingerprint: buildTransactionFingerprint(tx),
    category: tx.category || 'Misc / Others',
    sourceAccountId: tx.sourceAccountId || tx.destinationAccountId,
    purged: false,
    transaction: { ...tx }
  };

  await db.deleted_transactions.put(entry);
  await db.transactions.delete(tx.id);

  if (isKhumsTx(tx) && Number(tx.convertedAmountPKR || 0) > 0) {
    await adjustKhumsPaymentDelta(-Number(tx.convertedAmountPKR), getKhumsCycleYearForTx(tx));
  }

  await recalculateAllAccountBalances();
  pushTransactionToGoogleSheet(tx, 'DELETE').catch(() => {});

  return entry;
}

/**
 * Restore a soft-deleted transaction back into `db.transactions`,
 * re-apply Khums payment delta if applicable, recalculate balances,
 * and re-push to Google Sheet.
 */
export async function restoreDeletedTransaction(
  deletedId: string,
  allowDuplicate = false
): Promise<{ restored: boolean; transaction: Transaction | null; duplicateTx?: Transaction }> {
  const entry = await db.deleted_transactions.get(deletedId);
  if (!entry) return { restored: false, transaction: null };

  const tx = entry.transaction;
  if (!allowDuplicate) {
    const existingAll = await db.transactions.toArray();
    const fp = buildTransactionFingerprint(tx);
    const duplicate = existingAll.find(
      t =>
        t.id === tx.id ||
        buildTransactionFingerprint(t) === fp ||
        (t.date === tx.date &&
          t.currency === tx.currency &&
          Math.abs(Number(t.amount || 0) - Number(tx.amount || 0)) < 0.01)
    );
    if (duplicate) {
      return { restored: false, transaction: null, duplicateTx: duplicate };
    }
  }

  await db.transactions.put(tx);
  await db.deleted_transactions.delete(deletedId);

  if (isKhumsTx(tx) && Number(tx.convertedAmountPKR || 0) > 0) {
    await adjustKhumsPaymentDelta(Number(tx.convertedAmountPKR), getKhumsCycleYearForTx(tx));
  }

  await recalculateAllAccountBalances();
  pushTransactionToGoogleSheet(tx, 'ADD').catch(() => {});

  await recordTransactionRevision({
    txId: tx.id,
    action: 'RESTORE',
    source: 'Deleted History',
    beforeSnapshot: tx,
    afterSnapshot: tx,
    summary: `Restored ${tx.amount} ${tx.currency} (${tx.merchantOrRecipient || tx.category})`
  });

  return { restored: true, transaction: tx };
}

/**
 * Permanently remove an item from the visible Trash UI while keeping a lightweight
 * tombstone (`purged: true`) so Google Sheet sync never resurrects it, and clean up blobs.
 */
export async function permanentlyPurgeDeletedTransaction(deletedId: string): Promise<void> {
  const entry = await db.deleted_transactions.get(deletedId);
  if (!entry) return;

  const tx = entry.transaction;
  if (tx.receiptBlobId) await deleteReceiptBlob(tx.receiptBlobId);
  for (const att of tx.attachments || []) {
    await deleteReceiptBlob(att.id);
  }

  await db.deleted_transactions.update(deletedId, { purged: true });
}

/**
 * Purge all currently visible items in Deleted History.
 */
export async function purgeAllDeletedHistory(): Promise<number> {
  const items = await getRestorableDeletedTransactions();
  for (const item of items) {
    await permanentlyPurgeDeletedTransaction(item.id);
  }
  return items.length;
}

/**
 * Retention policy: auto-purge visible trash older than `retentionDays` (default 90),
 * keeping lightweight `purged: true` tombstones so Google Sheet never resurrects deleted rows.
 */
export async function pruneOldDeletedHistory(retentionDays = 90): Promise<number> {
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const items = await getRestorableDeletedTransactions();
  let pruned = 0;
  for (const item of items) {
    const ts = Date.parse(item.deletedAt || '');
    if (Number.isFinite(ts) && ts < cutoffMs) {
      await permanentlyPurgeDeletedTransaction(item.id);
      pruned++;
    }
  }
  return pruned;
}

/**
 * List all restorable (non-purged) deleted transactions, newest first.
 */
export async function getRestorableDeletedTransactions(): Promise<DeletedTransaction[]> {
  const all = await db.deleted_transactions.toArray();
  return all
    .filter(item => !item.purged)
    .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
}
