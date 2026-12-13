import React, { useEffect, useState } from 'react';
import { Account, AppSecuritySettings, DeletedTransaction, TimeMachineSnapshot, TransactionRevision } from '../types';
import { db } from '../db/db';
import {
  getRestorableDeletedTransactions,
  getTransactionRevisions,
  permanentlyPurgeDeletedTransaction,
  pruneOldDeletedHistory,
  purgeAllDeletedHistory,
  restoreDeletedTransaction,
  rollbackTransactionRevision
} from '../services/transactionLifecycle';
import { authenticateWithBiometrics, verifyPin } from '../services/cryptoSecurity';
import { formatCurrencyMasked, formatDatePretty } from '../utils/formatters';
import { formatAccountDisplayName } from '../services/accountDisplay';
import { requestAppConfirm, showAppToast } from '../services/uiFeedback';
import { Eye, EyeOff, Fingerprint, History, Lock, RotateCcw, ShieldCheck, Trash2, X } from 'lucide-react';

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
  const [activeTab, setActiveTab] = useState<'DELETED' | 'REVISIONS' | 'SNAPSHOTS'>('DELETED');
  const [items, setItems] = useState<DeletedTransaction[]>([]);
  const [revisions, setRevisions] = useState<TransactionRevision[]>([]);
  const [snapshots, setSnapshots] = useState<TimeMachineSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // PIN / Biometric security gate for sensitive history actions
  const [securitySettings, setSecuritySettings] = useState<AppSecuritySettings | null>(null);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [localShowAmounts, setLocalShowAmounts] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [delList, revList, snapList, secRow] = await Promise.all([
        getRestorableDeletedTransactions(),
        getTransactionRevisions(),
        db.time_machine_snapshots.toArray(),
        db.app_settings.get('security_settings')
      ]);
      setItems(delList);
      setRevisions(revList);
      setSnapshots(snapList.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')));
      const sec = (secRow?.value as AppSecuritySettings | undefined) || null;
      setSecuritySettings(sec);
      if (!sec?.isAppLockEnabled || !sec?.pinHash) {
        setIsUnlocked(true);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setPinInput('');
      setPinError('');
      setLocalShowAmounts(false);
      void loadData();
    } else {
      setIsUnlocked(false);
      setLocalShowAmounts(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const accountMap = new Map(accounts.map(a => [a.id, a]));
  const requiresAuth = Boolean(securitySettings?.isAppLockEnabled && securitySettings?.pinHash && !isUnlocked);
  const effectiveMasked = isPrivacyMasked && !localShowAmounts;

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!securitySettings?.pinHash) {
      setIsUnlocked(true);
      setLocalShowAmounts(true);
      return;
    }
    const ok = await verifyPin(pinInput, securitySettings.pinHash, securitySettings.pinSalt || '');
    if (ok) {
      setIsUnlocked(true);
      setLocalShowAmounts(true);
      setPinError('');
      setPinInput('');
    } else {
      setPinError('Incorrect PIN.');
    }
  };

  const handleBiometricUnlock = async () => {
    if (!securitySettings?.biometricCredentialId) return;
    const ok = await authenticateWithBiometrics(securitySettings.biometricCredentialId);
    if (ok) {
      setIsUnlocked(true);
      setLocalShowAmounts(true);
      setPinError('');
    } else {
      setPinError('Biometric verification failed.');
    }
  };

  const ensureAuthorized = (): boolean => {
    if (!requiresAuth) return true;
    setPinError('Unlock Version History with your PIN or biometrics first.');
    return false;
  };

  const handleRestore = async (item: DeletedTransaction) => {
    if (!ensureAuthorized()) return;
    setBusyId(item.id);
    try {
      const res = await restoreDeletedTransaction(item.id, false);
      if (!res.restored && res.duplicateTx) {
        const confirmDup = await requestAppConfirm(
          `A matching transaction (${res.duplicateTx.amount} ${res.duplicateTx.currency} on ${res.duplicateTx.date}) already exists in your ledger! Restore anyway as a second entry?`
        );
        if (!confirmDup) {
          showAppToast('Skipped duplicate restore — existing transaction kept.', 'info');
          return;
        }
        await restoreDeletedTransaction(item.id, true);
      }
      await loadData();
      onRefreshData();
      showAppToast('Transaction restored across Accounts, Bills & Khums.', 'success');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurge = async (item: DeletedTransaction) => {
    if (!ensureAuthorized()) return;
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
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleEmptyTrash = async () => {
    if (!ensureAuthorized() || items.length === 0) return;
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
      await loadData();
    } finally {
      setLoading(false);
    }
  };

  const handlePruneOld = async () => {
    if (!ensureAuthorized()) return;
    const pruned = await pruneOldDeletedHistory(90);
    await loadData();
    showAppToast(
      pruned > 0 ? `Pruned ${pruned} deleted item(s) older than 90 days.` : 'No deleted items older than 90 days.',
      'info'
    );
  };

  const handleRollback = async (rev: TransactionRevision) => {
    if (!ensureAuthorized()) return;
    if (
      !(await requestAppConfirm(
        `Roll back this transaction to ${rev.beforeSnapshot.amount} ${rev.beforeSnapshot.currency} (${rev.beforeSnapshot.merchantOrRecipient || rev.beforeSnapshot.category})?`
      ))
    ) {
      return;
    }
    setBusyId(rev.id);
    try {
      await rollbackTransactionRevision(rev.id);
      await loadData();
      onRefreshData();
      showAppToast('Transaction rolled back to previous snapshot.', 'success');
    } finally {
      setBusyId(null);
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
              <h3 className="text-sm font-bold text-white">Version History &amp; Deleted Items</h3>
              <p className="text-[11px] text-slate-400">
                Restore deleted items or roll back edits across Accounts, Bills, Khums &amp; Google Sheet
              </p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {isPrivacyMasked && (
              <button
                type="button"
                onClick={() => {
                  if (!localShowAmounts && !ensureAuthorized()) return;
                  setLocalShowAmounts(v => !v);
                }}
                className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition ${
                  localShowAmounts
                    ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-amber-300 hover:bg-slate-700'
                }`}
                title={localShowAmounts ? 'Hide amounts' : 'Reveal amounts in Version History'}
              >
                {localShowAmounts ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{localShowAmounts ? 'Hide' : 'Show'}</span>
              </button>
            )}
            {activeTab === 'DELETED' && items.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handlePruneOld}
                  disabled={loading}
                  className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold transition"
                  title="Auto-prune deleted items older than 90 days"
                >
                  Prune &gt;90d
                </button>
                <button
                  type="button"
                  onClick={handleEmptyTrash}
                  disabled={loading}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-rose-300 text-xs font-semibold transition"
                >
                  Empty History
                </button>
              </>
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

        {/* Security Gate Banner if PIN enabled */}
        {requiresAuth ? (
          <form
            onSubmit={handleVerifyPin}
            className="mx-5 mt-4 p-3.5 rounded-xl bg-amber-950/40 border border-amber-700/50 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center space-x-2 text-xs text-amber-200">
              <Lock className="h-4 w-4 text-amber-400 shrink-0" />
              <span>PIN / Biometric unlock required before restoring, rolling back, or purging history.</span>
            </div>
            <div className="flex items-center space-x-2">
              <input
                type="password"
                inputMode="numeric"
                placeholder="Enter PIN"
                value={pinInput}
                onChange={e => setPinInput(e.target.value)}
                className="w-28 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
              >
                Unlock
              </button>
              {securitySettings?.hasBiometrics && securitySettings?.biometricCredentialId && (
                <button
                  type="button"
                  onClick={handleBiometricUnlock}
                  className="p-1.5 rounded-lg bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 hover:bg-emerald-900"
                  title="Unlock with Biometrics"
                >
                  <Fingerprint className="h-4 w-4" />
                </button>
              )}
            </div>
            {pinError && <div className="w-full text-[11px] text-rose-400">{pinError}</div>}
          </form>
        ) : (
          securitySettings?.isAppLockEnabled && (
            <div className="mx-5 mt-3 px-3 py-1.5 rounded-lg bg-emerald-950/40 border border-emerald-800/50 text-[11px] text-emerald-300 flex items-center space-x-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Security verified for this session</span>
            </div>
          )
        )}

        {/* Tabs */}
        <div className="px-5 pt-3 flex items-center space-x-2 border-b border-slate-800 pb-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('DELETED')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              activeTab === 'DELETED'
                ? 'bg-amber-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Deleted Items ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('REVISIONS')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              activeTab === 'REVISIONS'
                ? 'bg-cyan-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Edit &amp; Audit Log ({revisions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('SNAPSHOTS')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              activeTab === 'SNAPSHOTS'
                ? 'bg-purple-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Global Snapshots ({snapshots.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">Loading version history...</div>
          ) : activeTab === 'DELETED' ? (
            items.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <History className="h-8 w-8 text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-300">No deleted transactions</p>
                <p className="text-xs text-slate-500">
                  Any transaction you delete from Khums, Bills, or Accounts appears here so you can restore it anytime.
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
                          {formatCurrencyMasked(tx.amount, tx.currency, effectiveMasked)}
                        </div>
                        {tx.currency !== 'PKR' && tx.convertedAmountPKR > 0 && (
                          <div className="text-[10px] text-slate-500">
                            ≈ {formatCurrencyMasked(tx.convertedAmountPKR, 'PKR', effectiveMasked)}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center space-x-1.5">
                        <button
                          type="button"
                          disabled={busyId === item.id || requiresAuth}
                          onClick={() => handleRestore(item)}
                          className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-700/60 text-emerald-300 text-xs font-semibold transition disabled:opacity-45"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id || requiresAuth}
                          onClick={() => handlePurge(item)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 transition disabled:opacity-45"
                          title="Remove from history"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : activeTab === 'REVISIONS' ? (
            revisions.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <History className="h-8 w-8 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">No edit or audit revisions yet</p>
              <p className="text-xs text-slate-500">
                Future edits, restores, and rollbacks will be logged here with before/after snapshots.
              </p>
            </div>
          ) : (
            revisions.map(rev => (
              <div
                key={rev.id}
                className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        rev.action === 'EDIT'
                          ? 'bg-cyan-950 text-cyan-300 border border-cyan-800/60'
                          : rev.action === 'RESTORE'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                            : 'bg-purple-950 text-purple-300 border border-purple-800/60'
                      }`}
                    >
                      {rev.action}
                    </span>
                    <span className="text-xs font-bold text-white truncate">{rev.summary}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Before: {rev.beforeSnapshot.amount} {rev.beforeSnapshot.currency} (
                    {rev.beforeSnapshot.category}) → After: {rev.afterSnapshot.amount}{' '}
                    {rev.afterSnapshot.currency} ({rev.afterSnapshot.category}) •{' '}
                    {new Date(rev.timestamp).toLocaleString()}
                  </div>
                </div>

                {rev.action === 'EDIT' && (
                  <button
                    type="button"
                    disabled={busyId === rev.id || requiresAuth}
                    onClick={() => handleRollback(rev)}
                    className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-cyan-950/70 hover:bg-cyan-900/80 border border-cyan-700/60 text-cyan-300 text-xs font-semibold shrink-0 disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Rollback</span>
                  </button>
                )}
              </div>
            ))
          )) : snapshots.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <History className="h-8 w-8 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">No global snapshots yet</p>
              <p className="text-xs text-slate-500">
                Time Machine &amp; auto-backup snapshots across all accounts, schedules, and Khums appear here.
              </p>
            </div>
          ) : (
            snapshots.map(snap => (
              <div
                key={snap.id}
                className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800/60 text-[10px] font-bold">
                      {snap.triggerType}
                    </span>
                    <span className="text-xs font-bold text-white truncate">{snap.label}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {new Date(snap.timestamp).toLocaleString()} &bull; {snap.accountsCount} Accounts &bull;{' '}
                    {snap.transactionsCount} Transactions
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] font-semibold text-purple-300 shrink-0">
                  {snap.accountsCount} accts • {snap.transactionsCount} txs
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
