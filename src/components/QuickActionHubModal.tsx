import React, { useState, useEffect } from 'react';
import {
  X,
  Wallet,
  Receipt,
  CalendarPlus,
  Scale,
  ClipboardPaste,
  ScanLine,
  Mic,
  ArrowLeft
} from 'lucide-react';
import { Account, Currency, FXRate, RosterItem } from '../types';
import { adjustAccountBalance, db } from '../db/db';
import { DEFAULT_EXPENSE_CATEGORIES } from '../db/defaultData';
import { convertBetweenCurrencies, getSupportedEntryCurrencies } from '../services/fxService';
import { FeatureRegistryState } from '../services/featureFlags';
import { formatCurrency } from '../utils/formatters';

export type PlusMenuMode = 'MENU' | 'ACCOUNT_AMOUNT' | 'NEW_BILL';

interface QuickActionHubModalProps {
  isOpen: boolean;
  initialMode?: PlusMenuMode;
  initialAccountId?: string;
  onClose: () => void;
  accounts: Account[];
  fxRates: FXRate[];
  featureState: FeatureRegistryState;
  onOpenTransactionModal: () => void;
  onOpenKhumsPayment: () => void;
  onOpenQuickPaste: () => void;
  onOpenBillScanner: () => void;
  onOpenVoiceLogger: () => void;
  onSuccess: (toast?: string) => void;
}

export const QuickActionHubModal: React.FC<QuickActionHubModalProps> = ({
  isOpen,
  initialMode = 'MENU',
  initialAccountId,
  onClose,
  accounts,
  featureState,
  onOpenTransactionModal,
  onOpenKhumsPayment,
  onOpenQuickPaste,
  onOpenBillScanner,
  onOpenVoiceLogger,
  onSuccess
}) => {
  const [mode, setMode] = useState<PlusMenuMode>(initialMode);
  const supportedCurrencies = getSupportedEntryCurrencies();

  // Account amount form state
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [balMode, setBalMode] = useState<'ADD' | 'SUBTRACT' | 'SET'>('ADD');
  const [amount, setAmount] = useState<string>('');
  const [inputCurrency, setInputCurrency] = useState<Currency>('PKR');
  const [note, setNote] = useState<string>('');
  const [previewAccountAmt, setPreviewAccountAmt] = useState<number>(0);

  // New bill form state
  const [billName, setBillName] = useState<string>('');
  const [billAmount, setBillAmount] = useState<string>('');
  const [billCurrency, setBillCurrency] = useState<Currency>('PKR');
  const [billCategory, setBillCategory] = useState<string>('Bill Payment');
  const [billAccountId, setBillAccountId] = useState<string>('al-habib-pkr');
  const [billDay, setBillDay] = useState<number>(1);
  const [billNotes, setBillNotes] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    const target =
      accounts.find(a => a.id === initialAccountId) ||
      accounts.find(a => a.id === 'al-habib-pkr') ||
      accounts[0];
    if (target) {
      setSelectedAccountId(target.id);
      setInputCurrency(target.currency);
      setBillAccountId(target.id);
    }
    setAmount('');
    setNote('');
  }, [isOpen, initialMode, initialAccountId, accounts]);

  const selectedAccount = accounts.find(a => a.id === selectedAccountId);

  useEffect(() => {
    let cancelled = false;
    async function calcPreview() {
      const val = parseFloat(amount);
      if (!selectedAccount || isNaN(val) || val <= 0) {
        if (!cancelled) setPreviewAccountAmt(0);
        return;
      }
      const res = await convertBetweenCurrencies(val, inputCurrency, selectedAccount.currency);
      if (!cancelled) setPreviewAccountAmt(res.convertedAmount);
    }
    calcPreview();
    return () => {
      cancelled = true;
    };
  }, [amount, inputCurrency, selectedAccount]);

  if (!isOpen) return null;

  const handleSaveAccountAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(amount);
    if (!selectedAccountId || isNaN(num) || (balMode !== 'SET' && num <= 0) || num < 0) return;
    setIsSaving(true);
    try {
      const res = await adjustAccountBalance({
        accountId: selectedAccountId,
        amount: num,
        inputCurrency,
        mode: balMode,
        note
      });
      onSuccess(
        `Updated ${res.accountName} -> ${formatCurrency(res.newBalance, res.accountCurrency)}`
      );
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveNewBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(billAmount);
    if (!billName.trim() || isNaN(num) || num <= 0) return;
    setIsSaving(true);
    try {
      const item: RosterItem = {
        id: `roster-custom-${Date.now()}`,
        name: billName.trim(),
        category: billCategory,
        defaultAmount: num,
        currency: billCurrency,
        sourceAccountId: billAccountId,
        defaultDay: Math.min(31, Math.max(1, Number(billDay) || 1)),
        notes: billNotes.trim() || undefined,
        isActive: true,
        isBillReminder: true,
        reminderType: 'FIXED_BILL'
      };
      await db.roster_items.add(item);
      onSuccess(`Saved monthly bill: ${item.name} (${formatCurrency(item.defaultAmount, item.currency)})`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 my-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center space-x-2">
            {mode !== 'MENU' && (
              <button
                type="button"
                onClick={() => setMode('MENU')}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <h3 className="text-base font-bold text-white">
                {mode === 'MENU'
                  ? 'What would you like to add?'
                  : mode === 'ACCOUNT_AMOUNT'
                  ? 'Add or Set Account / Category Amount'
                  : 'Add New Monthly Bill or Label'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {mode === 'MENU'
                  ? 'Pick a quick action below — enter amounts in any currency'
                  : mode === 'ACCOUNT_AMOUNT'
                  ? 'Example: Add 500 USD to Wise, or set Al Habib - Rs exact total'
                  : 'Example: Internet 4,460 PKR every 5th of the month'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === 'MENU' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setMode('ACCOUNT_AMOUNT')}
              className="w-full p-3.5 rounded-xl bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-700/50 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400 shrink-0">
                <Wallet className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Add or Set Amount on Any Account</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  e.g. "+500 AED to ADCB", "+100 KWD to Wise", or set exact balance
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTransactionModal();
              }}
              className="w-full p-3.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-cyan-500/20 text-cyan-400 shrink-0">
                <Receipt className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Log Expense, Income, or Transfer</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  e.g. "Paid 340 AED for DEWA" or "Groceries 8,500 PKR" in any currency
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('NEW_BILL')}
              className="w-full p-3.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400 shrink-0">
                <CalendarPlus className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Add New Monthly Bill / Label</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  e.g. "Etisalat 389 AED on day 20" or a recurring sponsorship
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenKhumsPayment();
              }}
              className="w-full p-3.5 rounded-xl bg-purple-950/40 hover:bg-purple-900/50 border border-purple-700/50 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-purple-500/20 text-purple-300 shrink-0">
                <Scale className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Pay Khums & Subtract from Account</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  e.g. "Paid 200 PKR from Al Habib - Rs to Al Qaim" — updates Remaining Due
                </div>
              </div>
            </button>

            {(featureState.sms_paste?.enabled ||
              featureState.bill_scanner?.enabled ||
              featureState.voice_logger?.enabled) && (
              <div className="pt-2 border-t border-slate-800">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                  Enabled Quick Tools (toggle in More)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {featureState.sms_paste?.enabled && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenQuickPaste();
                      }}
                      className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-emerald-300 flex flex-col items-center gap-1"
                    >
                      <ClipboardPaste className="h-4 w-4" />
                      <span>Paste SMS</span>
                    </button>
                  )}
                  {featureState.bill_scanner?.enabled && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenBillScanner();
                      }}
                      className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-teal-300 flex flex-col items-center gap-1"
                    >
                      <ScanLine className="h-4 w-4" />
                      <span>Scan Bill</span>
                    </button>
                  )}
                  {featureState.voice_logger?.enabled && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenVoiceLogger();
                      }}
                      className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-rose-300 flex flex-col items-center gap-1"
                    >
                      <Mic className="h-4 w-4" />
                      <span>Voice</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'ACCOUNT_AMOUNT' && (
          <form onSubmit={handleSaveAccountAmount} className="space-y-4">
            <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-bold">
              <button
                type="button"
                onClick={() => setBalMode('ADD')}
                className={`py-2 rounded-lg transition ${
                  balMode === 'ADD' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                + Add Amount
              </button>
              <button
                type="button"
                onClick={() => setBalMode('SUBTRACT')}
                className={`py-2 rounded-lg transition ${
                  balMode === 'SUBTRACT' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                - Subtract
              </button>
              <button
                type="button"
                onClick={() => setBalMode('SET')}
                className={`py-2 rounded-lg transition ${
                  balMode === 'SET' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                = Set Exact Total
              </button>
            </div>

            <div>
              <label className="text-xs text-slate-400">Account / Category</label>
              <select
                value={selectedAccountId}
                onChange={e => setSelectedAccountId(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
              >
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="text-xs text-slate-400">Amount</label>
                <input
                  type="number"
                  step="any"
                  required
                  autoFocus
                  placeholder="e.g. 500"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-base font-mono font-bold text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400">Currency</label>
                <select
                  value={inputCurrency}
                  onChange={e => setInputCurrency(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white"
                >
                  {supportedCurrencies.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedAccount && parseFloat(amount) > 0 && inputCurrency !== selectedAccount.currency && (
              <div className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs flex justify-between font-mono">
                <span className="text-slate-400">Converts to account ({selectedAccount.currency}):</span>
                <span className="text-emerald-400 font-bold">
                  {formatCurrency(previewAccountAmt, selectedAccount.currency)}
                </span>
              </div>
            )}

            <div>
              <label className="text-xs text-slate-400">Note (optional)</label>
              <input
                type="text"
                placeholder="e.g. Salary deposit, Cash top-up, Updated from bank app"
                value={note}
                onChange={e => setNote(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold"
              >
                {isSaving ? 'Saving...' : 'Save Amount'}
              </button>
            </div>
          </form>
        )}

        {mode === 'NEW_BILL' && (
          <form onSubmit={handleSaveNewBill} className="space-y-4">
            <div>
              <label className="text-xs text-slate-400">Bill / Payment Name</label>
              <input
                type="text"
                required
                autoFocus
                placeholder="e.g. Home Fiber Internet, School Fee, Charity"
                value={billName}
                onChange={e => setBillName(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="text-xs text-slate-400">Monthly Amount</label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="e.g. 4460"
                  value={billAmount}
                  onChange={e => setBillAmount(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-base font-mono font-bold text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400">Currency</label>
                <select
                  value={billCurrency}
                  onChange={e => setBillCurrency(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white"
                >
                  {supportedCurrencies.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400">Category / Label</label>
                <select
                  value={billCategory}
                  onChange={e => setBillCategory(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                >
                  {DEFAULT_EXPENSE_CATEGORIES.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400">Due Day (1–31)</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={billDay}
                  onChange={e => setBillDay(parseInt(e.target.value, 10) || 1)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-slate-400">Default Paid From Account</label>
              <select
                value={billAccountId}
                onChange={e => setBillAccountId(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              >
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-400">Notes (optional)</label>
              <input
                type="text"
                placeholder="e.g. Paid via IBFT or auto-debit"
                value={billNotes}
                onChange={e => setBillNotes(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold"
              >
                {isSaving ? 'Saving...' : 'Add Monthly Bill'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
