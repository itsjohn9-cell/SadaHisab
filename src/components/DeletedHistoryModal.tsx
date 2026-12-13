import React, { useEffect, useState } from 'react';
import { Account, DeletedTransaction } from '../types';
import {
  getRestorableDeletedTransactions,
  permanentlyPurgeDeletedTransaction,
  purgeAllDeletedHistory,
  restoreDeletedTransaction
} from '../services/transactionLifecycle';
import { formatCurrencyMasked, formatDatePretty } from '../utils/formatters';
import { formatAccountDisplayName } from '../services/accountDisplay';
import { requestAppConfirm } from '../services/uiFeedback';
import { History, RotateCcw, Trash2, X } from 'lucide-react';

interface DeletedHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  onRefreshData: () => void;
  isPrivacyMasked?: boolean;
}

export const DeletedHistoryModal: React.FC<DeletedHistoryModalProps> = ({
  isOpen,
  onClose,
  accounts,
  onRefreshData,
  isPrivacyMasked = false
}) => {
  const [items, setItems] = useState<DeletedTransaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadItems = async () => {
    setLoading(true);
    try {
      const list = await getRestorableDeletedTransactions();
      setItems(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadItems();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const accountMap = new Map(accounts.map(a => [a.id, a]));

  const handleRestore = async (item: DeletedTransaction) => {
    setBusyId(item.id);
    try {
      await restoreDeletedTransaction(item.id);
      await loadItems();
      onRefreshData();
    } finally {
      setBusyId(null);
    }
  };

  const handlePurge = async (item: DeletedTransaction) => {
    if (
      !(await requestAppConfirm(
        'Permanently remove this item from Deleted History? (It will still stay blocked from Google Sheet re-import.)'
      ))
    ) {
      return;
    }
    setBusyId(item.id);
    try {
      await permanentlyPurgeDeletedTransaction(item.id);
      await loadItems();
    } finally {
      setBusyId(null);
    }
  };

  const handleEmptyTrash = async () => {
    if (items.length === 0) return;
    if (
      !(await requestAppConfirm(
        `Clear all ${items.length} item(s) from Deleted History? (They will stay blocked from Google Sheet re-import.)`
      ))
    ) {
      return;
    }
    setLoading(true);
    try {
      await purgeAllDeletedHistory();
      await loadItems();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-amber-950/60 border border-amber-800/50 text-amber-300">
              <History className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Deleted Items &amp; Version History</h3>
              <p className="text-[11px] text-slate-400">
                Restore deleted transactions across Accounts, Bills, Khums &amp; Google Sheet
              </p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={handleEmptyTrash}
                disabled={loading}
                className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-rose-300 text-xs font-semibold transition"
              >
                Empty History
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">Loading deleted history...</div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <History className="h-8 w-8 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">No deleted transactions</p>
              <p className="text-xs text-slate-500">
                Any transaction you delete from Khums, Bills, or Accounts will appear here so you can restore it anytime.
              </p>
            </div>
          ) : (
            items.map(item => {
              const tx = item.transaction;
              const srcAcc = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId) : undefined;
              const dstAcc = tx.destinationAccountId ? accountMap.get(tx.destinationAccountId) : undefined;
              const accLabel = srcAcc
                ? formatAccountDisplayName(srcAcc)
                : dstAcc
                  ? formatAccountDisplayName(dstAcc)
                  : tx.sourceAccountId || tx.destinationAccountId || 'Unknown Account';

              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-white truncate">
                        {tx.merchantOrRecipient || tx.category || 'Transaction'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                        {tx.category}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-800/40 text-[10px] text-amber-300">
                        From {item.deletedFrom}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatDatePretty(tx.date)} &bull; {accLabel} &bull; Deleted{' '}
                      {new Date(item.deletedAt).toLocaleString()}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right font-mono">
                      <div
                        className={`text-xs font-bold ${
                          tx.type === 'INCOME' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {tx.type === 'INCOME' ? '+' : '-'}
                        {formatCurrencyMasked(tx.amount, tx.currency, isPrivacyMasked)}
                      </div>
                      {tx.currency !== 'PKR' && tx.convertedAmountPKR > 0 && (
                        <div className="text-[10px] text-slate-500">
                          ≈ {formatCurrencyMasked(tx.convertedAmountPKR, 'PKR', isPrivacyMasked)}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center space-x-1.5">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleRestore(item)}
                        className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-700/60 text-emerald-300 text-xs font-semibold transition disabled:opacity-50"
                        title="Restore transaction"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restore</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handlePurge(item)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 transition disabled:opacity-50"
                        title="Remove from history"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
