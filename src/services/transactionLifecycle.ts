import { db, deleteReceiptBlob, recalculateAllAccountBalances } from '../db/db';
import { DeletedTransaction, Transaction } from '../types';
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
export async function restoreDeletedTransaction(deletedId: string): Promise<Transaction | null> {
  const entry = await db.deleted_transactions.get(deletedId);
  if (!entry) return null;

  const tx = entry.transaction;
  await db.transactions.put(tx);
  await db.deleted_transactions.delete(deletedId);

  if (isKhumsTx(tx) && Number(tx.convertedAmountPKR || 0) > 0) {
    await adjustKhumsPaymentDelta(Number(tx.convertedAmountPKR), getKhumsCycleYearForTx(tx));
  }

  await recalculateAllAccountBalances();
  pushTransactionToGoogleSheet(tx, 'ADD').catch(() => {});

  return tx;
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
 * List all restorable (non-purged) deleted transactions, newest first.
 */
export async function getRestorableDeletedTransactions(): Promise<DeletedTransaction[]> {
  const all = await db.deleted_transactions.toArray();
  return all
    .filter(item => !item.purged)
    .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
}
