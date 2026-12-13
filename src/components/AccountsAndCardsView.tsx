import React, { useMemo, useState } from 'react';
import { Account, Currency, DisplayCurrency, FXRate, AccountType } from '../types';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { convertCurrencySync } from '../services/fxService';
import { formatCurrencyMasked } from '../utils/formatters';
import { computeAccountTransactionDelta, createNewAccount, db } from '../db/db';
import { showAppToast } from '../services/uiFeedback';
import {
  Landmark,
  CreditCard,
  Plus,
  Search,
  Edit3,
  ArrowRightLeft,
  Check,
  X
} from 'lucide-react';

interface AccountsAndCardsViewProps {
  mode: 'ACCOUNTS' | 'CARDS';
  accounts: Account[];
  fxRates: FXRate[];
  primaryCurrency: DisplayCurrency;
  isPrivacyMasked: boolean;
  onRefreshData: () => void;
  onOpenPayCard?: (cardId: string) => void;
  onOpenAccountStatement?: (account: Account) => void;
  onOpenManagement?: (tab: 'ACCOUNTS') => void;
}

export const AccountsAndCardsView: React.FC<AccountsAndCardsViewProps> = ({
  mode,
  accounts,
  fxRates,
  primaryCurrency,
  isPrivacyMasked,
  onRefreshData,
  onOpenPayCard,
  onOpenAccountStatement
}) => {
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AccountType>(mode === 'CARDS' ? 'CREDIT_CARD' : 'BANK');
  const [newCurrency, setNewCurrency] = useState<Currency>('AED');
  const [newBalance, setNewBalance] = useState('');
  const [newLast4, setNewLast4] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBal, setEditBal] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      mode === 'CARDS'
        ? accounts.filter(
            a =>
              a.type === 'CREDIT_CARD' ||
              /debit|card/i.test(a.name) ||
              Boolean(a.cardLast4)
          )
        : accounts.filter(a => a.type !== 'CREDIT_CARD');

    return sortAccountsAlphabetically(base).filter(a => {
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.currency.toLowerCase().includes(q) ||
        (a.cardLast4 || '').includes(q) ||
        a.type.toLowerCase().includes(q)
      );
    });
  }, [accounts, mode, search]);

  const totalDisplay = useMemo(() => {
    return filtered.reduce((sum, acc) => {
      const val = convertCurrencySync(acc.currentBalance || 0, acc.currency, primaryCurrency, fxRates);
      return sum + val;
    }, 0);
  }, [filtered, primaryCurrency, fxRates]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await createNewAccount({
      name: newName.trim(),
      type: newType,
      currency: newCurrency,
      initialBalance: parseFloat(newBalance) || 0,
      cardLast4: newLast4.replace(/\D/g, '').slice(-4) || undefined
    });
    setNewName('');
    setNewBalance('');
    setNewLast4('');
    setShowAdd(false);
    showAppToast(`${mode === 'CARDS' ? 'Card' : 'Account'} added.`, 'success');
    onRefreshData();
  };

  const handleSaveBalance = async (acc: Account) => {
    const val = parseFloat(editBal);
    if (Number.isNaN(val)) return;
    const txs = await db.transactions.toArray();
    const txDelta = computeAccountTransactionDelta(acc, txs);
    const roundedTarget = Math.round(val * 100) / 100;
    await db.accounts.update(acc.id, {
      initialBalance: Math.round((roundedTarget - txDelta) * 100) / 100,
      currentBalance: roundedTarget,
      updatedAt: new Date().toISOString()
    });
    setEditingId(null);
    showAppToast(`Updated ${acc.name} balance.`, 'success');
    onRefreshData();
  };

  return (
    <div className="space-y-4">
      {/* Header Summary */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
            mode === 'CARDS'
              ? 'bg-purple-500/15 text-purple-500 border border-purple-500/30'
              : 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
          }`}>
            {mode === 'CARDS' ? <CreditCard className="h-5 w-5" /> : <Landmark className="h-5 w-5" />}
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {mode === 'CARDS' ? `Cards (${filtered.length})` : `Accounts (${filtered.length})`}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'CARDS'
                ? 'Credit Cards (+ = pending, − = in your favor) & linked Debit Cards'
                : 'Banks, Wallets, Cash, Loans Receivable & Investments (A–Z)'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-slate-900 dark:text-white">
            Total: {formatCurrencyMasked(totalDisplay, primaryCurrency, isPrivacyMasked)}
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(v => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{mode === 'CARDS' ? 'Add Card' : 'Add Account'}</span>
          </button>
        </div>
      </div>

      {/* Quick Add Form */}
      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="bg-slate-900/95 border border-emerald-700/50 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5"
        >
          <input
            type="text"
            required
            placeholder={mode === 'CARDS' ? 'Card name (e.g. ADCB Lulu)' : 'Account / Wallet name'}
            value={newName}
            onChange={e => setNewName(e.target.value)}
            className="sm:col-span-2 px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
          />
          <select
            value={newType}
            onChange={e => setNewType(e.target.value as AccountType)}
            className="px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
          >
            {mode === 'CARDS' ? (
              <>
                <option value="CREDIT_CARD">Credit Card [CC]</option>
                <option value="BANK">Debit Card / Bank</option>
              </>
            ) : (
              <>
                <option value="BANK">Bank Account</option>
                <option value="DIGITAL_WALLET">Digital Wallet</option>
                <option value="CASH">Cash</option>
                <option value="FOREIGN_CASH">Foreign Cash</option>
                <option value="LOAN_RECEIVABLE">Loan Receivable</option>
                <option value="STORE_WALLET">Store Wallet</option>
                <option value="INVESTMENT">Investment</option>
              </>
            )}
          </select>
          <div className="flex gap-2">
            <select
              value={newCurrency}
              onChange={e => setNewCurrency(e.target.value as Currency)}
              className="w-20 px-2 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
            >
              {(['AED', 'PKR', 'USD', 'GBP', 'SAR', 'EUR'] as Currency[]).map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="number"
              step="any"
              placeholder="Balance"
              value={newBalance}
              onChange={e => setNewBalance(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white font-mono"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={4}
              placeholder="Last 4"
              value={newLast4}
              onChange={e => setNewLast4(e.target.value)}
              className="w-20 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white font-mono"
            />
            <button
              type="submit"
              className="flex-1 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={`Search ${mode === 'CARDS' ? 'cards, *last4, currency' : 'accounts, wallets, currency'}...`}
          className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white"
        />
      </div>

      {/* Cards / Accounts Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map(acc => {
          const isCC = acc.type === 'CREDIT_CARD';
          const displayEquiv = convertCurrencySync(acc.currentBalance || 0, acc.currency, primaryCurrency, fxRates);
          const isEditing = editingId === acc.id;
          return (
            <div
              key={acc.id}
              onClick={() => {
                if (!isEditing && onOpenAccountStatement) {
                  onOpenAccountStatement(acc);
                }
              }}
              className={`bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3 ${
                !isEditing && onOpenAccountStatement ? 'cursor-pointer hover:border-emerald-500/50 transition' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {formatAccountDisplayName(acc)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1.5 mt-0.5">
                    <span>{acc.type.replace(/_/g, ' ')}</span>
                    <span>•</span>
                    <span>{acc.currency}</span>
                    {acc.cardLast4 && (
                      <>
                        <span>•</span>
                        <span>*{acc.cardLast4}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    if (isEditing) {
                      setEditingId(null);
                    } else {
                      setEditingId(acc.id);
                      setEditBal(String(acc.currentBalance || 0));
                    }
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Edit Balance"
                >
                  {isEditing ? <X className="h-3.5 w-3.5" /> : <Edit3 className="h-3.5 w-3.5" />}
                </button>
              </div>

              {isEditing ? (
                <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                  <input
                    type="number"
                    step="any"
                    value={editBal}
                    onChange={e => setEditBal(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 bg-slate-950 border border-emerald-500/60 rounded-lg text-xs text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveBalance(acc)}
                    className="px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center gap-1"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              ) : (
                <div>
                  <div className={`text-lg font-extrabold font-mono ${
                    isCC
                      ? (acc.currentBalance || 0) > 0
                        ? 'text-rose-500'
                        : 'text-emerald-500'
                      : 'text-slate-900 dark:text-white'
                  }`}>
                    {formatCurrencyMasked(acc.currentBalance || 0, acc.currency, isPrivacyMasked)}
                  </div>
                  {acc.currency !== primaryCurrency && (
                    <div className="text-[11px] text-slate-500 font-mono">
                      ≈ {formatCurrencyMasked(displayEquiv, primaryCurrency, isPrivacyMasked)}
                    </div>
                  )}
                  {isCC && acc.availableLimit !== undefined && (
                    <div className="text-[11px] text-cyan-600 dark:text-cyan-400 font-mono mt-0.5">
                      Avail Limit: {formatCurrencyMasked(acc.availableLimit, acc.availableLimitCurrency || acc.currency, isPrivacyMasked)}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800" onClick={e => e.stopPropagation()}>
                {onOpenAccountStatement && (
                  <button
                    type="button"
                    onClick={() => onOpenAccountStatement(acc)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold transition"
                  >
                    Statement
                  </button>
                )}
                {isCC && onOpenPayCard && (
                  <button
                    type="button"
                    onClick={() => onOpenPayCard(acc.id)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center justify-center gap-1 transition"
                  >
                    <ArrowRightLeft className="h-3 w-3" />
                    <span>Pay Card</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
