import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, CreditCard, X, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Account, Currency, FXRate, Transaction } from '../types';
import { db, recalculateAllAccountBalances } from '../db/db';
import { convertCurrencySync } from '../services/fxService';
import { formatCurrencyMasked, getLocalISODate, getLocalTimeHHMM } from '../utils/formatters';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { ModernPicker } from './ModernPicker';

const GENERAL_LOAN_OPTION_ID = '__GENERAL_LOAN__';

interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  fxRates: FXRate[];
  isPrivacyMasked: boolean;
  initialFromAccountId?: string;
  initialToAccountId?: string;
  initialMode?: 'TRANSFER' | 'CREDIT_CARD_PAYMENT' | 'LOAN_REPAYMENT' | 'GIVE_LOAN';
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
  const [mode, setMode] = useState<'TRANSFER' | 'CREDIT_CARD_PAYMENT' | 'LOAN_REPAYMENT' | 'GIVE_LOAN'>(initialMode);
  const [fromId, setFromId] = useState<string>(initialFromAccountId || '');
  const [toId, setToId] = useState<string>(initialToAccountId || '');
  const [amount, setAmount] = useState<string>('');
  const [destAmountOverride, setDestAmountOverride] = useState<string>('');
  const [isDestManualLock, setIsDestManualLock] = useState<boolean>(false);
  const [date, setDate] = useState<string>(() => getLocalISODate());
  const [transactionTime, setTransactionTime] = useState<string>(() => getLocalTimeHHMM());
  const [beneficiary, setBeneficiary] = useState<string>('');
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
    let defaultFrom = initialFromAccountId || liquidSources[0]?.id || accounts[0]?.id || '';
    if (initialMode === 'LOAN_REPAYMENT' && !initialFromAccountId) {
      const activeLoan = loanReceivables.find(l => (l.currentBalance || 0) > 0) || loanReceivables[0];
      defaultFrom = activeLoan?.id || GENERAL_LOAN_OPTION_ID;
    } else if (initialMode === 'GIVE_LOAN' && !initialFromAccountId) {
      defaultFrom = bankDestinations[0]?.id || liquidSources[0]?.id || accounts[0]?.id || '';
    }

    const targetList =
      initialMode === 'CREDIT_CARD_PAYMENT' && creditCards.length > 0
        ? creditCards
        : initialMode === 'LOAN_REPAYMENT' && bankDestinations.length > 0
        ? bankDestinations
        : initialMode === 'GIVE_LOAN'
        ? loanReceivables
        : accounts;
    let defaultTo =
      initialToAccountId ||
      targetList.find(a => a.id !== defaultFrom)?.id ||
      (initialMode === 'GIVE_LOAN' ? GENERAL_LOAN_OPTION_ID : accounts.find(a => a.id !== defaultFrom)?.id || '');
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
    } else if (initialMode === 'LOAN_REPAYMENT' && defaultFrom !== GENERAL_LOAN_OPTION_ID) {
      const loanAcc = accounts.find(a => a.id === defaultFrom);
      setAmount(loanAcc && (loanAcc.currentBalance || 0) > 0 ? String(loanAcc.currentBalance) : '');
    } else {
      setAmount('');
    }
    setDestAmountOverride('');
    setIsDestManualLock(false);
    setBeneficiary('');
    setNote('');
  }, [isOpen, initialFromAccountId, initialToAccountId, initialMode]);

  if (!isOpen) return null;

  const fromAcc = accounts.find(a => a.id === fromId);
  const toAcc = accounts.find(a => a.id === toId);
  const effectiveCurrency: Currency = (fromAcc?.currency || toAcc?.currency || 'AED') as Currency;
  const numAmount = parseFloat(amount) || 0;
  const isCrossCurrency = Boolean(fromAcc && toAcc && fromAcc.currency !== toAcc.currency);
  const autoConvertedDest = fromAcc && toAcc
    ? convertCurrencySync(numAmount, fromAcc.currency, toAcc.currency, fxRates)
    : numAmount;
  const finalDestAmount = destAmountOverride.trim() !== ''
    ? parseFloat(destAmountOverride) || 0
    : Number(autoConvertedDest.toFixed(2));

  const ensureGeneralLoanAccount = async (cur: Currency): Promise<Account> => {
    const generalId = `general-loan-${cur.toLowerCase()}`;
    const existing = await db.accounts.get(generalId);
    if (existing) return existing;
    const created: Account = {
      id: generalId,
      name: `General Loan (${cur})`,
      type: 'LOAN_RECEIVABLE',
      currency: cur,
      initialBalance: 0,
      currentBalance: 0,
      isCustodial: false,
      isKhumsExempt: false,
      country: cur === 'AED' ? 'AE' : 'PK'
    };
    await db.accounts.add(created);
    return created;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmount <= 0) return;
    if (fromId !== GENERAL_LOAN_OPTION_ID && !fromAcc) return;
    if (toId !== GENERAL_LOAN_OPTION_ID && !toAcc) return;
    if (fromId === toId) return;

    setIsSaving(true);
    try {
      const fallbackCurrency = (fromAcc?.currency || toAcc?.currency || 'AED') as Currency;
      const resolvedFromAcc = fromId === GENERAL_LOAN_OPTION_ID
        ? await ensureGeneralLoanAccount(fallbackCurrency)
        : fromAcc!;
      const resolvedToAcc = toId === GENERAL_LOAN_OPTION_ID
        ? await ensureGeneralLoanAccount(fallbackCurrency)
        : toAcc!;

      if (resolvedFromAcc.id === resolvedToAcc.id) return;

      const trimmedBeneficiary = beneficiary.trim();
      const amountPKR = convertCurrencySync(numAmount, resolvedFromAcc.currency, 'PKR', fxRates);
      const isLoanMode = mode === 'LOAN_REPAYMENT' || mode === 'GIVE_LOAN';
      const tx: Transaction = {
        id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        date,
        transactionTime: transactionTime || undefined,
        type: isLoanMode ? 'TRANSFER' : mode,
        amount: numAmount,
        currency: resolvedFromAcc.currency,
        convertedAmountPKR: amountPKR,
        fxRateUsed: numAmount > 0 ? amountPKR / numAmount : 1,
        fxLocked: isDestManualLock || undefined,
        category:
          mode === 'CREDIT_CARD_PAYMENT'
            ? 'Credit Card Bill'
            : isLoanMode
            ? 'Loan'
            : 'Transfer',
        subCategory:
          mode === 'GIVE_LOAN'
            ? 'Loan Given'
            : mode === 'LOAN_REPAYMENT'
            ? 'Loan Repayment'
            : undefined,
        subBeneficiary: isLoanMode ? (trimmedBeneficiary || undefined) : undefined,
        merchantOrRecipient:
          mode === 'CREDIT_CARD_PAYMENT'
            ? `Pay ${resolvedToAcc.name}`
            : mode === 'GIVE_LOAN'
            ? (trimmedBeneficiary ? `Loan Given: ${trimmedBeneficiary}` : `Loan Given: ${resolvedFromAcc.name} → ${resolvedToAcc.name}`)
            : mode === 'LOAN_REPAYMENT'
            ? (trimmedBeneficiary ? `Loan Repaid: ${trimmedBeneficiary}` : `Loan Repaid: ${resolvedFromAcc.name} → ${resolvedToAcc.name}`)
            : `${resolvedFromAcc.name} → ${resolvedToAcc.name}`,
        sourceAccountId: resolvedFromAcc.id,
        destinationAccountId: resolvedToAcc.id,
        destinationAmount: resolvedFromAcc.currency !== resolvedToAcc.currency ? finalDestAmount : numAmount,
        description:
          note.trim() ||
          (mode === 'CREDIT_CARD_PAYMENT'
            ? 'Card Settlement'
            : mode === 'GIVE_LOAN'
            ? `Loan given from ${resolvedFromAcc.name}${trimmedBeneficiary ? ` to ${trimmedBeneficiary}` : ''}`
            : mode === 'LOAN_REPAYMENT'
            ? `Loan Repayment received into ${resolvedToAcc.name}${trimmedBeneficiary ? ` from ${trimmedBeneficiary}` : ''}`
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
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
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
              setMode('GIVE_LOAN');
              const defFrom = bankDestinations[0]?.id || liquidSources[0]?.id || accounts[0]?.id || '';
              setFromId(defFrom);
              const defTo = loanReceivables[0]?.id || GENERAL_LOAN_OPTION_ID;
              setToId(defTo);
              setAmount('');
            }}
            className={`py-2 px-1 rounded-lg transition flex items-center justify-center space-x-1 ${
              mode === 'GIVE_LOAN'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <span>Give Loan</span>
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
              } else {
                setFromId(GENERAL_LOAN_OPTION_ID);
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
                {mode === 'LOAN_REPAYMENT'
                  ? 'Loan Account (Being Repaid)'
                  : mode === 'GIVE_LOAN'
                  ? 'From Bank / Wallet / Cash'
                  : 'From Account'}
              </label>
              <ModernPicker
                title={
                  mode === 'LOAN_REPAYMENT'
                    ? 'Loan Account (Being Repaid)'
                    : mode === 'GIVE_LOAN'
                    ? 'From Bank / Wallet / Cash'
                    : 'From Account'
                }
                ariaLabel="Transfer Source Account Picker"
                value={fromId}
                options={
                  mode === 'LOAN_REPAYMENT'
                    ? [
                        ...sortAccountsAlphabetically(loanReceivables).map(a => ({
                          value: a.id,
                          label: `${formatAccountDisplayName(a)} (${formatCurrencyMasked(a.currentBalance || 0, a.currency, isPrivacyMasked)})`
                        })),
                        ...(!loanReceivables.some(a => a.id === `general-loan-${effectiveCurrency.toLowerCase()}`)
                          ? [{ value: GENERAL_LOAN_OPTION_ID, label: 'General Loan (No Named Person)' }]
                          : [])
                      ]
                    : sortAccountsAlphabetically(
                        mode === 'GIVE_LOAN' && bankDestinations.length > 0 ? bankDestinations : accounts
                      ).map(a => ({
                        value: a.id,
                        label: `${formatAccountDisplayName(a)} (${formatCurrencyMasked(a.currentBalance || 0, a.currency, isPrivacyMasked)})`
                      }))
                }
                onChange={val => {
                  setFromId(val);
                  if (mode === 'LOAN_REPAYMENT') {
                    const picked = loanReceivables.find(l => l.id === val);
                    if (picked && (picked.currentBalance || 0) > 0) {
                      setAmount(String(picked.currentBalance));
                    }
                  }
                }}
                className="!px-3 !py-2.5 !rounded-xl !text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                {mode === 'CREDIT_CARD_PAYMENT'
                  ? 'To Credit Card'
                  : mode === 'LOAN_REPAYMENT'
                  ? 'Receive Into Bank / Wallet'
                  : mode === 'GIVE_LOAN'
                  ? 'To Loan Receivable'
                  : 'To Account'}
              </label>
              <ModernPicker
                title={
                  mode === 'CREDIT_CARD_PAYMENT'
                    ? 'To Credit Card'
                    : mode === 'LOAN_REPAYMENT'
                    ? 'Receive Into Bank / Wallet'
                    : mode === 'GIVE_LOAN'
                    ? 'To Loan Receivable'
                    : 'To Account'
                }
                ariaLabel="Transfer Destination Account Picker"
                value={toId}
                options={
                  mode === 'GIVE_LOAN'
                    ? [
                        ...sortAccountsAlphabetically(loanReceivables).map(a => ({
                          value: a.id,
                          label: `${formatAccountDisplayName(a)} (${formatCurrencyMasked(a.currentBalance || 0, a.currency, isPrivacyMasked)})`
                        })),
                        ...(!loanReceivables.some(a => a.id === `general-loan-${effectiveCurrency.toLowerCase()}`)
                          ? [{ value: GENERAL_LOAN_OPTION_ID, label: 'General Loan (No Named Person)' }]
                          : [])
                      ]
                    : sortAccountsAlphabetically(
                        (mode === 'CREDIT_CARD_PAYMENT' && creditCards.length > 0
                          ? creditCards
                          : mode === 'LOAN_REPAYMENT' && bankDestinations.length > 0
                          ? bankDestinations
                          : accounts
                        ).filter(a => a.id !== fromId)
                      ).map(a => ({
                        value: a.id,
                        label: `${formatAccountDisplayName(a)} (${formatCurrencyMasked(a.currentBalance || 0, a.currency, isPrivacyMasked)})`
                      }))
                }
                onChange={val => setToId(val)}
                className="!px-3 !py-2.5 !rounded-xl !text-xs"
              />
            </div>
          </div>

          {(mode === 'GIVE_LOAN' || mode === 'LOAN_REPAYMENT') && (
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                Person / Beneficiary (Optional)
              </label>
              <input
                type="text"
                value={beneficiary}
                onChange={e => setBeneficiary(e.target.value)}
                placeholder="e.g. Ali, Friend, Colleague (leave blank for General)"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                {isCrossCurrency ? `Source Cost (${effectiveCurrency})` : `Amount (${effectiveCurrency})`}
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
                  <span>{toAcc.currency} {isDestManualLock ? 'Manual Lock' : 'Auto Live FX'}</span>
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isDestManualLock}
                    onChange={e => {
                      const next = e.target.checked;
                      setIsDestManualLock(next);
                      if (!next) {
                        setDestAmountOverride('');
                      } else if (!destAmountOverride) {
                        setDestAmountOverride(String(Number(autoConvertedDest.toFixed(2))));
                      }
                    }}
                    className="rounded border-cyan-400"
                  />
                  <span>Edit &amp; Lock</span>
                </label>
              </div>
              <input
                type="number"
                step="0.01"
                readOnly={!isDestManualLock}
                value={isDestManualLock ? destAmountOverride : Number(autoConvertedDest.toFixed(2)) || ''}
                onChange={e => {
                  if (!isDestManualLock) return;
                  const valStr = e.target.value;
                  setDestAmountOverride(valStr);
                  const valNum = parseFloat(valStr);
                  if ((!amount || parseFloat(amount) <= 0) && fromAcc && toAcc && !isNaN(valNum) && valNum > 0) {
                    const estSrc = convertCurrencySync(valNum, toAcc.currency, fromAcc.currency, fxRates);
                    if (estSrc > 0) setAmount(estSrc.toFixed(2));
                  }
                }}
                placeholder={`Auto-calculated ${toAcc.currency}`}
                className={`w-full px-3 py-1.5 rounded-lg text-xs font-mono ${
                  isDestManualLock
                    ? 'bg-white dark:bg-slate-900 border border-amber-400 text-slate-900 dark:text-white'
                    : 'bg-slate-100 dark:bg-slate-950/60 border border-cyan-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 cursor-not-allowed'
                }`}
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
