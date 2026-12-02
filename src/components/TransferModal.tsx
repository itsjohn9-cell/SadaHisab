import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, CreditCard, X, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Account, FXRate, Transaction } from '../types';
import { db, recalculateAllAccountBalances } from '../db/db';
import { convertCurrencySync } from '../services/fxService';
import { formatCurrencyMasked, getLocalISODate, getLocalTimeHHMM } from '../utils/formatters';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';

interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  fxRates: FXRate[];
  isPrivacyMasked: boolean;
  initialFromAccountId?: string;
  initialToAccountId?: string;
  initialMode?: 'TRANSFER' | 'CREDIT_CARD_PAYMENT' | 'LOAN_REPAYMENT';
  onCompleted: () => void;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  accounts,
  fxRates,
  isPrivacyMasked,
  initialFromAccountId,
  initialToAccountId,
  initialMode = 'TRANSFER',
  onCompleted
}) => {
  const [mode, setMode] = useState<'TRANSFER' | 'CREDIT_CARD_PAYMENT' | 'LOAN_REPAYMENT'>(initialMode);
  const [fromId, setFromId] = useState<string>(initialFromAccountId || '');
  const [toId, setToId] = useState<string>(initialToAccountId || '');
  const [amount, setAmount] = useState<string>('');
  const [destAmountOverride, setDestAmountOverride] = useState<string>('');
  const [date, setDate] = useState<string>(() => getLocalISODate());
  const [transactionTime, setTransactionTime] = useState<string>(() => getLocalTimeHHMM());
  const [note, setNote] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  const liquidSources = useMemo(
    () => accounts.filter(a => a.type !== 'CREDIT_CARD' && a.type !== 'POINTS'),
    [accounts]
  );
  const creditCards = useMemo(
    () => accounts.filter(a => a.type === 'CREDIT_CARD'),
    [accounts]
  );
  const loanReceivables = useMemo(
    () => accounts.filter(a => a.type === 'LOAN_RECEIVABLE'),
    [accounts]
  );
  const bankDestinations = useMemo(
    () => accounts.filter(a => a.type === 'BANK' || a.type === 'DIGITAL_WALLET' || a.type === 'CASH'),
    [accounts]
  );

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    const defaultFrom = initialFromAccountId || liquidSources[0]?.id || accounts[0]?.id || '';
    const targetList = initialMode === 'CREDIT_CARD_PAYMENT' && creditCards.length > 0 ? creditCards : accounts;
    const defaultTo =
      initialToAccountId ||
      targetList.find(a => a.id !== defaultFrom)?.id ||
      accounts.find(a => a.id !== defaultFrom)?.id ||
      '';
    setFromId(defaultFrom);
    setToId(defaultTo);
    if (initialMode === 'CREDIT_CARD_PAYMENT' && defaultTo) {
      const card = accounts.find(a => a.id === defaultTo);
      if (card && (card.currentBalance || 0) > 0) {
        const fromAcc = accounts.find(a => a.id === defaultFrom);
        if (fromAcc) {
          const suggested = convertCurrencySync(card.currentBalance || 0, card.currency, fromAcc.currency, fxRates);
          setAmount(suggested > 0 ? suggested.toFixed(2) : '');
        }
      } else {
        setAmount('');
      }
    } else {
      setAmount('');
    }
    setDestAmountOverride('');
    setNote('');
  }, [isOpen, initialFromAccountId, initialToAccountId, initialMode]);

  if (!isOpen) return null;

  const fromAcc = accounts.find(a => a.id === fromId);
  const toAcc = accounts.find(a => a.id === toId);
  const numAmount = parseFloat(amount) || 0;
  const isCrossCurrency = Boolean(fromAcc && toAcc && fromAcc.currency !== toAcc.currency);
  const autoConvertedDest = fromAcc && toAcc
    ? convertCurrencySync(numAmount, fromAcc.currency, toAcc.currency, fxRates)
    : numAmount;
  const finalDestAmount = destAmountOverride.trim() !== ''
    ? parseFloat(destAmountOverride) || 0
    : Number(autoConvertedDest.toFixed(2));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromAcc || !toAcc || fromAcc.id === toAcc.id || numAmount <= 0) return;

    setIsSaving(true);
    try {
      const amountPKR = convertCurrencySync(numAmount, fromAcc.currency, 'PKR', fxRates);
      const tx: Transaction = {
        id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        date,
        transactionTime: transactionTime || undefined,
        type: mode === 'LOAN_REPAYMENT' ? 'TRANSFER' : mode,
        amount: numAmount,
        currency: fromAcc.currency,
        convertedAmountPKR: amountPKR,
        fxRateUsed: numAmount > 0 ? amountPKR / numAmount : 1,
        category:
          mode === 'CREDIT_CARD_PAYMENT'
            ? 'Credit Card Bill'
            : mode === 'LOAN_REPAYMENT'
            ? 'Loan Repayment'
            : 'Transfer',
        merchantOrRecipient:
          mode === 'CREDIT_CARD_PAYMENT'
            ? `Pay ${toAcc.name}`
            : mode === 'LOAN_REPAYMENT'
            ? `Loan Repaid: ${fromAcc.name} → ${toAcc.name}`
            : `${fromAcc.name} → ${toAcc.name}`,
        sourceAccountId: fromAcc.id,
        destinationAccountId: toAcc.id,
        destinationAmount: isCrossCurrency ? finalDestAmount : numAmount,
        description:
          note.trim() ||
          (mode === 'CREDIT_CARD_PAYMENT'
            ? 'Card Settlement'
            : mode === 'LOAN_REPAYMENT'
            ? `Loan Repayment received into ${toAcc.name}`
            : 'Internal Account Transfer'),
        status: 'CONFIRMED',
        createdAt: new Date().toISOString()
      };

      await db.transactions.add(tx);
      await recalculateAllAccountBalances();
      pushTransactionToGoogleSheet(tx, 'ADD').catch(() => {});
      onCompleted();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="sada-sheet-overlay" onClick={onClose}>
      <div
        className="sada-sheet-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-w-lg p-5 sm:p-6 shadow-2xl space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center space-x-2">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              {mode === 'CREDIT_CARD_PAYMENT' ? <CreditCard className="h-4 w-4" /> : <ArrowLeftRight className="h-4 w-4" />}
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {mode === 'CREDIT_CARD_PAYMENT' ? 'Pay Credit Card' : 'Move Money / Transfer'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                1-tap multi-currency settlement across your accounts
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Toggle */}
        <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setMode('TRANSFER')}
            className={`py-2 px-1 rounded-lg transition flex items-center justify-center space-x-1 ${
              mode === 'TRANSFER'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
            <span>Transfer</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('CREDIT_CARD_PAYMENT');
              if (creditCards.length > 0 && !creditCards.some(c => c.id === toId)) {
                setToId(creditCards[0].id);
              }
            }}
            className={`py-2 px-1 rounded-lg transition flex items-center justify-center space-x-1 ${
              mode === 'CREDIT_CARD_PAYMENT'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5 shrink-0" />
            <span>Pay Card</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('LOAN_REPAYMENT');
              const activeLoan = loanReceivables.find(l => (l.currentBalance || 0) > 0) || loanReceivables[0];
              if (activeLoan) {
                setFromId(activeLoan.id);
                if ((activeLoan.currentBalance || 0) > 0) {
                  setAmount(String(activeLoan.currentBalance));
                }
              }
              if (bankDestinations.length > 0) {
                setToId(bankDestinations[0].id);
              }
            }}
            className={`py-2 px-1 rounded-lg transition flex items-center justify-center space-x-1 ${
              mode === 'LOAN_REPAYMENT'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <span>Loan Repaid</span>
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                {mode === 'LOAN_REPAYMENT' ? 'Loan Account (Being Repaid)' : 'From Account'}
              </label>
              <select
                value={fromId}
                onChange={e => {
                  setFromId(e.target.value);
                  if (mode === 'LOAN_REPAYMENT') {
                    const picked = loanReceivables.find(l => l.id === e.target.value);
                    if (picked && (picked.currentBalance || 0) > 0) {
                      setAmount(String(picked.currentBalance));
                    }
                  }
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                required
              >
                {(mode === 'LOAN_REPAYMENT' && loanReceivables.length > 0 ? loanReceivables : accounts).map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatCurrencyMasked(a.currentBalance || 0, a.currency, isPrivacyMasked)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                {mode === 'CREDIT_CARD_PAYMENT'
                  ? 'To Credit Card'
                  : mode === 'LOAN_REPAYMENT'
                  ? 'Receive Into Bank / Wallet'
                  : 'To Account'}
              </label>
              <select
                value={toId}
                onChange={e => setToId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                required
              >
                {(mode === 'CREDIT_CARD_PAYMENT' && creditCards.length > 0
                  ? creditCards
                  : mode === 'LOAN_REPAYMENT' && bankDestinations.length > 0
                  ? bankDestinations
                  : accounts
                )
                  .filter(a => a.id !== fromId)
                  .map(a => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatCurrencyMasked(a.currentBalance || 0, a.currency, isPrivacyMasked)})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                Amount ({fromAcc?.currency || 'AED'})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono font-bold text-slate-900 dark:text-white"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                required
              />
            </div>
          </div>

          {isCrossCurrency && toAcc && (
            <div className="p-3 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800/50 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-cyan-800 dark:text-cyan-200">
                <span className="flex items-center space-x-1">
                  <span>{fromAcc?.currency}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>{toAcc.currency} Live FX Credit</span>
                </span>
                <span className="font-mono font-bold">
                  Est: {autoConvertedDest.toLocaleString(undefined, { maximumFractionDigits: 2 })} {toAcc.currency}
                </span>
              </div>
              <input
                type="number"
                step="0.01"
                value={destAmountOverride}
                onChange={e => setDestAmountOverride(e.target.value)}
                placeholder={`Exact ${toAcc.currency} received (optional override)`}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-800 text-xs font-mono text-slate-900 dark:text-white"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
              Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="e.g. Monthly ADCB card settlement / Family transfer"
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || !fromAcc || !toAcc || fromAcc.id === toAcc.id || numAmount <= 0}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold flex items-center space-x-1.5 shadow-md transition"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{isSaving ? 'Settling...' : mode === 'CREDIT_CARD_PAYMENT' ? 'Confirm Card Payment' : 'Confirm Transfer'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
