import React, { useEffect, useMemo, useState } from 'react';
import { Account, CardMapping, Currency, DisplayCurrency, FXRate, AccountType, Transaction } from '../types';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { convertCurrencySync, convertToPKR } from '../services/fxService';
import { formatCurrencyMasked, getLocalISODate, getLocalTimeHHMM } from '../utils/formatters';
import { computeAccountTransactionDelta, createNewAccount, db, recalculateAllAccountBalances } from '../db/db';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { showAppToast } from '../services/uiFeedback';
import { ModernPicker } from './ModernPicker';
import {
  Landmark,
  CreditCard,
  Plus,
  Search,
  Edit3,
  ArrowRightLeft,
  Check,
  X,
  Gift,
  Link2,
  ChevronDown,
  ChevronUp,
  Users
} from 'lucide-react';

interface AccountsAndCardsViewProps {
  mode: 'ACCOUNTS' | 'CARDS';
  accounts: Account[];
  transactions?: Transaction[];
  cardMappings?: CardMapping[];
  fxRates: FXRate[];
  primaryCurrency: DisplayCurrency;
  isOriginalCurrencyMode?: boolean;
  isPrivacyMasked: boolean;
  onRefreshData: () => void;
  onOpenPayCard?: (cardId: string) => void;
  onOpenAccountStatement?: (account: Account, cardLast4?: string) => void;
  onOpenManagement?: (tab: 'ACCOUNTS') => void;
}

export const AccountsAndCardsView: React.FC<AccountsAndCardsViewProps> = ({
  mode,
  accounts,
  transactions = [],
  cardMappings: cardMappingsProp,
  fxRates,
  primaryCurrency,
  isOriginalCurrencyMode = true,
  isPrivacyMasked,
  onRefreshData,
  onOpenPayCard,
  onOpenAccountStatement
}) => {
  const [localCardMappings, setLocalCardMappings] = useState<CardMapping[]>([]);
  const [accountSortBy, setAccountSortBy] = useState<'NAME_ASC' | 'BALANCE_DESC' | 'BALANCE_ASC'>('NAME_ASC');
  const cardMappings = cardMappingsProp ?? localCardMappings;

  useEffect(() => {
    if (cardMappingsProp) return;
    db.card_mappings.toArray().then(setLocalCardMappings).catch(() => {});
  }, [cardMappingsProp, accounts.length, transactions.length]);
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AccountType>(mode === 'CARDS' ? 'CREDIT_CARD' : 'BANK');
  const [newCurrency, setNewCurrency] = useState<Currency>('AED');
  const [newBalance, setNewBalance] = useState('');
  const [newLast4, setNewLast4] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBal, setEditBal] = useState('');
  const [showCardPoints, setShowCardPoints] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sada_cards_show_points') === 'true';
    } catch {
      return false;
    }
  });

  // Card <-> Points linking & 1-tap Redeem state
  const [linkingCardId, setLinkingCardId] = useState<string | null>(null);
  const [linkPointsId, setLinkPointsId] = useState<string>('');
  const [linkNewPointsName, setLinkNewPointsName] = useState<string>('');
  const [linkNewPointsBal, setLinkNewPointsBal] = useState<string>('');
  const [linkMinRedeem, setLinkMinRedeem] = useState<string>('');

  const [redeemingCardId, setRedeemingCardId] = useState<string | null>(null);
  const [redeemAmount, setRedeemAmount] = useState<string>('');
  const [redeemMode, setRedeemMode] = useState<'CARD_CREDIT' | 'CHECKOUT'>('CARD_CREDIT');
  const [redeemMerchant, setRedeemMerchant] = useState<string>('');

  // Primary + Secondary Cards expandable state
  const [expandedCardsId, setExpandedCardsId] = useState<string | null>(null);
  const [addingSecondaryForId, setAddingSecondaryForId] = useState<string | null>(null);
  const [secLast4, setSecLast4] = useState('');
  const [secHolderLabel, setSecHolderLabel] = useState('');

  const pointsAccounts = useMemo(
    () => sortAccountsAlphabetically(accounts.filter(a => a.type === 'POINTS')),
    [accounts]
  );
  const pointsMap = useMemo(() => {
    const map = new Map<string, Account>();
    pointsAccounts.forEach(p => map.set(p.id, p));
    return map;
  }, [pointsAccounts]);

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

    const matches = sortAccountsAlphabetically(base).filter(a => {
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.currency.toLowerCase().includes(q) ||
        (a.cardLast4 || '').includes(q) ||
        a.type.toLowerCase().includes(q)
      );
    });
    if (accountSortBy === 'NAME_ASC') return matches;
    return [...matches].sort((a, b) => {
      const aPkr = convertCurrencySync(a.currentBalance || 0, a.currency, 'PKR', fxRates);
      const bPkr = convertCurrencySync(b.currentBalance || 0, b.currency, 'PKR', fxRates);
      return accountSortBy === 'BALANCE_DESC' ? bPkr - aPkr : aPkr - bPkr;
    });
  }, [accounts, mode, search, accountSortBy, fxRates]);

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

  const handleSavePointsLink = async (card: Account) => {
    let targetPointsId = linkPointsId;
    if (targetPointsId === '__CREATE_NEW__') {
      const name = linkNewPointsName.trim() || `${card.name} Cashback`;
      const created = await createNewAccount({
        name,
        type: 'POINTS',
        currency: card.currency,
        initialBalance: parseFloat(linkNewPointsBal) || 0,
        isKhumsExempt: false
      });
      targetPointsId = created.id;
    }
    const minVal = parseFloat(linkMinRedeem);
    await db.accounts.update(card.id, {
      linkedPointsAccountId: targetPointsId || undefined,
      minRedeemPoints: !Number.isNaN(minVal) && minVal > 0 ? minVal : undefined,
      updatedAt: new Date().toISOString()
    });
    setLinkingCardId(null);
    showAppToast(
      targetPointsId ? `Linked cashback/points to ${card.name}.` : `Unlinked points from ${card.name}.`,
      'success'
    );
    onRefreshData();
  };

  const handleExecuteRedeem = async (card: Account, pts: Account) => {
    const amt = parseFloat(redeemAmount);
    if (Number.isNaN(amt) || amt <= 0) return;
    if (amt > (pts.currentBalance || 0) + 0.005) {
      showAppToast(`Not enough points in ${pts.name}.`, 'warning');
      return;
    }
    const conv = await convertToPKR(amt, pts.currency);
    const nowIso = new Date().toISOString();
    const tx: Transaction =
      redeemMode === 'CARD_CREDIT'
        ? {
            id: `pts-redeem-${Date.now()}`,
            date: getLocalISODate(),
            transactionTime: getLocalTimeHHMM(),
            type: 'CREDIT_CARD_PAYMENT',
            amount: amt,
            currency: pts.currency,
            convertedAmountPKR: conv.amountPKR,
            fxRateUsed: conv.fxRate,
            category: 'Credit Card Payment',
            merchantOrRecipient: `Cashback Redeem -> ${card.name}`,
            sourceAccountId: pts.id,
            destinationAccountId: card.id,
            description: `Redeemed ${amt} ${pts.currency} from ${pts.name} to ${card.name}`,
            status: 'CONFIRMED',
            sourceChannel: 'MANUAL',
            createdAt: nowIso
          }
        : {
            id: `pts-spend-${Date.now()}`,
            date: getLocalISODate(),
            transactionTime: getLocalTimeHHMM(),
            type: 'EXPENSE',
            amount: amt,
            currency: pts.currency,
            convertedAmountPKR: conv.amountPKR,
            fxRateUsed: conv.fxRate,
            category: 'Misc / Others',
            merchantOrRecipient: redeemMerchant.trim() || `${pts.name} Checkout`,
            sourceAccountId: pts.id,
            description: `Paid with ${pts.name} (${amt} ${pts.currency})`,
            status: 'CONFIRMED',
            sourceChannel: 'MANUAL',
            createdAt: nowIso
          };

    await db.transactions.add(tx);
    await recalculateAllAccountBalances();
    pushTransactionToGoogleSheet(tx, 'ADD').catch(() => {});
    setRedeemingCardId(null);
    showAppToast(`Redeemed ${amt} ${pts.currency} from ${pts.name}!`, 'success');
    onRefreshData();
  };

  const handleAddSecondaryCard = async (card: Account) => {
    const cleanLast4 = secLast4.replace(/\D/g, '').slice(-4);
    if (cleanLast4.length !== 4) {
      showAppToast('Enter exact 4 digits for the secondary card.', 'warning');
      return;
    }
    const label = secHolderLabel.trim() || 'Secondary';
    const existing = cardMappings.find(c => c.last4 === cleanLast4);
    const nowIso = new Date().toISOString();
    if (existing) {
      await db.card_mappings.update(existing.id, {
        accountId: card.id,
        holderLabel: label,
        cardName: card.name,
        updatedAt: nowIso
      });
    } else {
      await db.card_mappings.add({
        id: `card-${cleanLast4}`,
        last4: cleanLast4,
        cardName: card.name,
        bankName: card.name.split(' ')[0] || 'Bank',
        network: /master/i.test(card.name) ? 'MASTERCARD' : 'VISA',
        cardKind: card.type === 'CREDIT_CARD' ? 'CREDIT' : 'DEBIT',
        holderLabel: label,
        currency: card.currency,
        accountId: card.id,
        updatedAt: nowIso
      });
    }
    setSecLast4('');
    setSecHolderLabel('');
    setAddingSecondaryForId(null);
    if (!cardMappingsProp) {
      db.card_mappings.toArray().then(setLocalCardMappings).catch(() => {});
    }
    showAppToast(`Linked *${cleanLast4} (${label}) to ${card.name}.`, 'success');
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
          <div className="min-w-[165px]">
            <ModernPicker
              title={mode === 'CARDS' ? 'Sort Cards' : 'Sort Accounts'}
              ariaLabel="Sort Accounts or Cards"
              value={accountSortBy}
              options={[
                { value: 'NAME_ASC', label: 'Sort: Name (A → Z)' },
                { value: 'BALANCE_DESC', label: 'Sort: Balance (High)' },
                { value: 'BALANCE_ASC', label: 'Sort: Balance (Low)' }
              ]}
              onChange={val => setAccountSortBy(val as any)}
              className="!px-2.5 !py-1.5 !rounded-xl !text-xs"
            />
          </div>
          {mode === 'CARDS' && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showCardPoints}
                onChange={e => {
                  const next = e.target.checked;
                  setShowCardPoints(next);
                  try {
                    localStorage.setItem('sada_cards_show_points', String(next));
                  } catch {}
                  if (!next) {
                    setLinkingCardId(null);
                    setRedeemingCardId(null);
                  }
                }}
                className="rounded border-slate-400 dark:border-slate-700 text-amber-500 focus:ring-amber-500/30 w-3.5 h-3.5"
              />
              <Gift className="h-3.5 w-3.5 text-amber-500" />
              <span>Show Card Points</span>
            </label>
          )}
          <div className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-slate-900 dark:text-white">
            {isOriginalCurrencyMode ? (() => {
              const byCur = new Map<Currency, number>();
              for (const acc of filtered) {
                byCur.set(acc.currency, (byCur.get(acc.currency) || 0) + (acc.currentBalance || 0));
              }
              const parts = Array.from(byCur.entries())
                .filter(([, val]) => Math.abs(val) > 0.005)
                .map(([cur, val]) => formatCurrencyMasked(val, cur, isPrivacyMasked));
              return parts.length > 0 ? `Totals: ${parts.join(' • ')}` : 'Total: 0';
            })() : (
              <>Total: {formatCurrencyMasked(totalDisplay, primaryCurrency, isPrivacyMasked)}</>
            )}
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
          <ModernPicker
            title={mode === 'CARDS' ? 'Card / Bank Type' : 'Account Type'}
            ariaLabel="New Account Type Picker"
            value={newType}
            options={
              mode === 'CARDS'
                ? [
                    { value: 'CREDIT_CARD', label: 'Credit Card [CC]' },
                    { value: 'BANK', label: 'Debit Card / Bank' }
                  ]
                : [
                    { value: 'BANK', label: 'Bank Account' },
                    { value: 'DIGITAL_WALLET', label: 'Digital Wallet' },
                    { value: 'CASH', label: 'Cash' },
                    { value: 'FOREIGN_CASH', label: 'Foreign Cash' },
                    { value: 'LOAN_RECEIVABLE', label: 'Loan Receivable' },
                    { value: 'STORE_WALLET', label: 'Store Wallet' },
                    { value: 'INVESTMENT', label: 'Investment' }
                  ]
            }
            onChange={val => setNewType(val as AccountType)}
            className="!px-2.5 !py-2 !bg-slate-950 !border-slate-700 !rounded-xl !text-xs"
          />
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
          const linkedPts = isCC && acc.linkedPointsAccountId ? pointsMap.get(acc.linkedPointsAccountId) : undefined;
          const isLinkingThis = linkingCardId === acc.id;
          const isRedeemingThis = redeemingCardId === acc.id;
          const minThreshold = acc.minRedeemPoints || 0;
          const ptsBal = linkedPts?.currentBalance || 0;
          const meetsThreshold = linkedPts ? ptsBal >= minThreshold && ptsBal > 0 : false;
          const linkedSubCards = mode === 'CARDS'
            ? cardMappings
                .filter(cm => cm.accountId === acc.id)
                .sort((a, b) => {
                  const aPri = (a.holderLabel || '').toLowerCase().includes('primary') ? 0 : 1;
                  const bPri = (b.holderLabel || '').toLowerCase().includes('primary') ? 0 : 1;
                  return aPri - bPri || (a.holderLabel || '').localeCompare(b.holderLabel || '');
                })
            : [];
          const isCardsExpanded = expandedCardsId === acc.id;
          return (
            <div
              key={acc.id}
              onClick={() => {
                if (!isEditing && !isLinkingThis && !isRedeemingThis && onOpenAccountStatement) {
                  onOpenAccountStatement(acc);
                }
              }}
              className={`bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3 ${
                !isEditing && !isLinkingThis && !isRedeemingThis && onOpenAccountStatement ? 'cursor-pointer hover:border-emerald-500/50 transition' : ''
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
                  {!isOriginalCurrencyMode && acc.currency !== primaryCurrency && (
                    <div className="text-[11px] text-slate-500 font-mono">
                      ≈ {formatCurrencyMasked(displayEquiv, primaryCurrency, isPrivacyMasked)}
                    </div>
                  )}
                  {isCC && acc.availableLimit !== undefined && (
                    <div className="text-[11px] text-cyan-600 dark:text-cyan-400 font-mono mt-0.5">
                      Avail Limit: {formatCurrencyMasked(acc.availableLimit, acc.availableLimitCurrency || acc.currency, isPrivacyMasked)}
                    </div>
                  )}
                  {mode === 'CARDS' && isCC && (
                    <div className="mt-2" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setExpandedCardsId(isCardsExpanded ? null : acc.id)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/50 flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300 font-medium transition"
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Users className="h-3 w-3 text-cyan-500 shrink-0" />
                          <span className="truncate">
                            {linkedSubCards.length > 1
                              ? `${linkedSubCards.length} Linked Cards (1 Primary + ${linkedSubCards.length - 1} Secondary)`
                              : linkedSubCards.length === 1
                              ? `Card *${linkedSubCards[0].last4} (${linkedSubCards[0].holderLabel || 'Primary'})`
                              : 'Link Primary / Secondary Cards'}
                          </span>
                        </span>
                        {isCardsExpanded ? <ChevronUp className="h-3.5 w-3.5 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
                      </button>

                      {isCardsExpanded && (
                        <div className="mt-1.5 bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5 text-[11px]">
                          {linkedSubCards.map(sub => {
                            const subSpend = transactions
                              .filter(t => t.sourceAccountId === acc.id && t.cardLast4 === sub.last4 && (t.type === 'EXPENSE' || t.type === 'CREDIT_CARD_SWIPE'))
                              .reduce((sum, t) => sum + Number(t.amount || 0), 0);
                            return (
                              <div
                                key={sub.id}
                                className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-900/90 border border-slate-800/80"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-200 truncate">
                                    {sub.holderLabel || 'Primary'} <span className="font-mono text-cyan-400">*{sub.last4}</span>
                                  </div>
                                  {subSpend > 0 && (
                                    <div className="text-[10px] text-slate-400 font-mono">
                                      Tagged Spend: {formatCurrencyMasked(subSpend, acc.currency, isPrivacyMasked)}
                                    </div>
                                  )}
                                </div>
                                {onOpenAccountStatement && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenAccountStatement(acc, sub.last4)}
                                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[10px] font-semibold shrink-0"
                                  >
                                    Bills
                                  </button>
                                )}
                              </div>
                            );
                          })}

                          {addingSecondaryForId === acc.id ? (
                            <div className="pt-1.5 border-t border-slate-800 space-y-1.5">
                              <div className="grid grid-cols-3 gap-1.5">
                                <input
                                  type="text"
                                  maxLength={4}
                                  placeholder="Last 4"
                                  value={secLast4}
                                  onChange={e => setSecLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                  className="px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono text-[11px]"
                                />
                                <input
                                  type="text"
                                  placeholder="Holder (e.g. Secondary - Wife)"
                                  value={secHolderLabel}
                                  onChange={e => setSecHolderLabel(e.target.value)}
                                  className="col-span-2 px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-white text-[11px]"
                                />
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleAddSecondaryCard(acc)}
                                  className="flex-1 py-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg text-[11px] font-bold"
                                >
                                  Save Card
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAddingSecondaryForId(null)}
                                  className="px-2 py-1 bg-slate-800 text-slate-300 rounded-lg text-[11px]"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setAddingSecondaryForId(acc.id);
                                setSecLast4('');
                                setSecHolderLabel('');
                              }}
                              className="w-full py-1 rounded-lg border border-dashed border-slate-700 hover:border-cyan-500 text-cyan-400 text-[10px] font-semibold"
                            >
                              + Add Secondary / Supplementary Card
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {isCC && showCardPoints && linkedPts && (
                    <div
                      className="mt-2 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 flex items-center justify-between gap-2 text-[11px]"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300 truncate">
                          <Gift className="h-3 w-3 shrink-0" />
                          <span className="truncate">{linkedPts.name}</span>
                        </div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                          {formatCurrencyMasked(ptsBal, linkedPts.currency, isPrivacyMasked)}
                          {minThreshold > 0 && (
                            <span className={`ml-1.5 text-[10px] ${meetsThreshold ? 'text-emerald-500' : 'text-slate-400'}`}>
                              {meetsThreshold ? '• Ready' : `• Min ${minThreshold}`}
                            </span>
                          )}
                        </div>
                      </div>
                      {ptsBal > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRedeemingCardId(isRedeemingThis ? null : acc.id);
                            setLinkingCardId(null);
                            setRedeemAmount(String(ptsBal));
                            setRedeemMode('CARD_CREDIT');
                            setRedeemMerchant('');
                          }}
                          className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold shrink-0"
                        >
                          Redeem
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {isCC && showCardPoints && isRedeemingThis && linkedPts && (
                <div
                  className="bg-slate-950 border border-amber-700/60 rounded-xl p-2.5 space-y-2 text-xs"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-300 text-[11px]">Redeem {linkedPts.name}</span>
                    <button type="button" onClick={() => setRedeemingCardId(null)} className="text-slate-400 hover:text-white">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRedeemMode('CARD_CREDIT')}
                      className={`py-1 rounded-lg font-semibold ${redeemMode === 'CARD_CREDIT' ? 'bg-amber-600 text-white' : 'bg-slate-900 text-slate-400'}`}
                    >
                      Credit to Card
                    </button>
                    <button
                      type="button"
                      onClick={() => setRedeemMode('CHECKOUT')}
                      className={`py-1 rounded-lg font-semibold ${redeemMode === 'CHECKOUT' ? 'bg-amber-600 text-white' : 'bg-slate-900 text-slate-400'}`}
                    >
                      Spend at Store
                    </button>
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={redeemAmount}
                    onChange={e => setRedeemAmount(e.target.value)}
                    placeholder={`Amount (${linkedPts.currency})`}
                    className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono text-xs"
                  />
                  {redeemMode === 'CHECKOUT' && (
                    <input
                      type="text"
                      value={redeemMerchant}
                      onChange={e => setRedeemMerchant(e.target.value)}
                      placeholder="Merchant (e.g. Carrefour, VOX)"
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => void handleExecuteRedeem(acc, linkedPts)}
                    className="w-full py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold"
                  >
                    Confirm Redeem
                  </button>
                </div>
              )}

              {isCC && showCardPoints && isLinkingThis && (
                <div
                  className="bg-slate-950 border border-cyan-700/60 rounded-xl p-2.5 space-y-2 text-xs"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-cyan-300 text-[11px]">Link Points / Cashback</span>
                    <button type="button" onClick={() => setLinkingCardId(null)} className="text-slate-400 hover:text-white">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <ModernPicker
                    title="Link Points / Cashback"
                    ariaLabel="Link Points Account Picker"
                    value={linkPointsId}
                    options={[
                      { value: '', label: 'None (Unlinked)' },
                      ...pointsAccounts.map(p => ({
                        value: p.id,
                        label: `${p.name} (${p.currency})`
                      })),
                      { value: '__CREATE_NEW__', label: '+ Create New Cashback/Points Pool...' }
                    ]}
                    onChange={val => setLinkPointsId(val)}
                    className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg !text-xs"
                  />
                  {linkPointsId === '__CREATE_NEW__' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={linkNewPointsName}
                        onChange={e => setLinkNewPointsName(e.target.value)}
                        placeholder={`${acc.name} Cashback`}
                        className="col-span-2 px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs"
                      />
                      <input
                        type="number"
                        step="any"
                        value={linkNewPointsBal}
                        onChange={e => setLinkNewPointsBal(e.target.value)}
                        placeholder="Current Pts"
                        className="col-span-2 px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono text-xs"
                      />
                    </div>
                  )}
                  <input
                    type="number"
                    step="any"
                    value={linkMinRedeem}
                    onChange={e => setLinkMinRedeem(e.target.value)}
                    placeholder="Min Redeem Threshold (optional, e.g. 500)"
                    className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSavePointsLink(acc)}
                    className="w-full py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg text-xs font-bold"
                  >
                    Save Points Link
                  </button>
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
                {isCC && showCardPoints && (
                  <button
                    type="button"
                    onClick={() => {
                      setLinkingCardId(isLinkingThis ? null : acc.id);
                      setRedeemingCardId(null);
                      setLinkPointsId(acc.linkedPointsAccountId || '');
                      setLinkNewPointsName(`${acc.name} Cashback`);
                      setLinkNewPointsBal('');
                      setLinkMinRedeem(acc.minRedeemPoints ? String(acc.minRedeemPoints) : '');
                    }}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-amber-500 transition"
                    title={linkedPts ? 'Manage Linked Points / Threshold' : 'Track Cashback / Link Points'}
                  >
                    <Link2 className="h-3.5 w-3.5" />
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
