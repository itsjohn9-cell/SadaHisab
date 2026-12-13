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
  ArrowLeft,
  Landmark,
  PlusCircle,
  Paperclip,
  Trash2,
  Camera
} from 'lucide-react';
import { Account, AccountCountry, AccountType, Currency, FXRate, RosterItem, TransactionAttachment } from '../types';
import { adjustAccountBalance, createNewAccount, db, deleteReceiptBlob, saveAccountCardLast4, saveReceiptAttachment } from '../db/db';
import { CategorySettings, DEFAULT_CATEGORY_SETTINGS, loadCategorySettings, saveCategorySettings } from '../services/categoryService';
import { convertBetweenCurrencies, convertToPKR, getSupportedEntryCurrencies } from '../services/fxService';
import { applyKhumsPaymentToSnapshot } from '../services/khumsEngine';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { FeatureRegistryState } from '../services/featureFlags';
import { formatCurrency } from '../utils/formatters';
import { filterPaymentAccounts, formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { ModernPicker } from './ModernPicker';

export type PlusMenuMode = 'MENU' | 'ACCOUNT_AMOUNT' | 'NEW_ACCOUNT' | 'NEW_BILL';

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
  const [previousMode, setPreviousMode] = useState<PlusMenuMode | null>(null);
  const supportedCurrencies = getSupportedEntryCurrencies();

  // Account amount form state
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [balMode, setBalMode] = useState<'ADD' | 'SUBTRACT' | 'SET'>('ADD');
  const [amount, setAmount] = useState<string>('');
  const [inputCurrency, setInputCurrency] = useState<Currency>('PKR');
  const [balCategory, setBalCategory] = useState<string>('Balance Update');
  const [balCustomCategory, setBalCustomCategory] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [previewAccountAmt, setPreviewAccountAmt] = useState<number>(0);
  const [balIsKhumsPayment, setBalIsKhumsPayment] = useState<boolean>(false);
  const [balItemizedList, setBalItemizedList] = useState<string>('');
  const [balAttachments, setBalAttachments] = useState<TransactionAttachment[]>([]);

  // New account / sub-account / Others form state
  const [newAccType, setNewAccType] = useState<AccountType>('BANK');
  const [newAccName, setNewAccName] = useState<string>('');
  const [newAccSubName, setNewAccSubName] = useState<string>('');
  const [newAccCounterpartyType, setNewAccCounterpartyType] = useState<
    'PERSON' | 'COMPANY' | 'FAMILY' | 'INSTITUTION' | 'OTHER'
  >('PERSON');
  const [newAccCustomLabel, setNewAccCustomLabel] = useState<string>('');
  const [newAccCurrency, setNewAccCurrency] = useState<Currency>('PKR');
  const [newAccBalance, setNewAccBalance] = useState<string>('0');
  const [newAccCountry, setNewAccCountry] = useState<AccountCountry>('PK');
  const [newAccKhumsExempt, setNewAccKhumsExempt] = useState<boolean>(false);
  const [newAccDueDate, setNewAccDueDate] = useState<string>('');
  const [newAccNotes, setNewAccNotes] = useState<string>('');
  const [newAccCardLast4, setNewAccCardLast4] = useState<string>('');
  const [newAccCompanyName, setNewAccCompanyName] = useState<string>('');
  const [newAccShareQuantity, setNewAccShareQuantity] = useState<string>('');
  const [newAccShareTicker, setNewAccShareTicker] = useState<string>('');
  const [editCardLast4, setEditCardLast4] = useState<string>('');

  // New bill form state
  const [billName, setBillName] = useState<string>('');
  const [billAmount, setBillAmount] = useState<string>('');
  const [billCurrency, setBillCurrency] = useState<Currency>('PKR');
  const [billCategory, setBillCategory] = useState<string>('Bill Payment');
  const [billCustomCategory, setBillCustomCategory] = useState<string>('');
  const [billAccountId, setBillAccountId] = useState<string>('al-habib-pkr');
  const [billDay, setBillDay] = useState<number>(1);
  const [billNotes, setBillNotes] = useState<string>('');
  const [categorySettings, setCategorySettings] = useState<CategorySettings>(DEFAULT_CATEGORY_SETTINGS);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    loadCategorySettings().then(setCategorySettings).catch(() => {});
    setMode(initialMode);
    const target =
      accounts.find(a => a.id === initialAccountId) ||
      accounts.find(a => a.id === 'al-habib-pkr') ||
      accounts[0];
    if (target) {
      setSelectedAccountId(target.id);
      setInputCurrency(target.currency);
      setBillAccountId(target.id);
      setEditCardLast4(target.cardLast4 || '');
    }
    setAmount('');
    setBalCategory('Balance Update');
    setBalCustomCategory('');
    setBalIsKhumsPayment(false);
    setNote('');
    setNewAccName('');
    setNewAccSubName('');
    setNewAccCustomLabel('');
    setNewAccBalance('0');
    setNewAccDueDate('');
    setNewAccNotes('');
    setNewAccCardLast4('');
    setNewAccKhumsExempt(false);
    setBillCustomCategory('');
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
      const resolvedCategory =
        balCategory === 'Others' && balCustomCategory.trim()
          ? balCustomCategory.trim()
          : balCategory || 'Balance Update';
      const res = await adjustAccountBalance({
        accountId: selectedAccountId,
        amount: num,
        inputCurrency,
        mode: balMode,
        category: resolvedCategory,
        note,
        itemizedList: balItemizedList,
        attachments: balAttachments
      });
      if (res.transaction) {
        pushTransactionToGoogleSheet(res.transaction, 'ADD').catch(() => {});
      }
      setBalItemizedList('');
      setBalAttachments([]);
      if (balMode === 'SUBTRACT' && (balIsKhumsPayment || resolvedCategory.toLowerCase() === 'khums')) {
        const { amountPKR } = await convertToPKR(num, inputCurrency);
        await applyKhumsPaymentToSnapshot(amountPKR);
      }
      if (editCardLast4.trim().length === 4) {
        await saveAccountCardLast4(selectedAccountId, editCardLast4);
      }
      onSuccess(
        `Updated ${res.accountName} -> ${formatCurrency(res.newBalance, res.accountCurrency)}`
      );
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveNewAccount = async (e: React.FormEvent) => {
    e.preventDefault();
      const resolvedName =
        newAccName.trim() ||
        (newAccType === 'LOAN_RECEIVABLE' && newAccSubName.trim()
          ? `${newAccSubName.trim()} Loan`
          : newAccType === 'INVESTMENT' && newAccCompanyName.trim()
          ? `${newAccCompanyName.trim()} (Company Shares)`
          : '');
      if (!resolvedName) return;

      setIsSaving(true);
      try {
        const bal = parseFloat(newAccBalance) || 0;
        const parsedQty = parseFloat(newAccShareQuantity);
        const created = await createNewAccount({
          name: resolvedName,
          type: newAccType,
          currency: newAccCurrency,
          initialBalance: bal,
          country: newAccCountry,
          isCustodial: newAccType === 'CUSTODIAL',
          isKhumsExempt: newAccKhumsExempt || newAccType === 'CUSTODIAL',
          subAccountName: newAccSubName.trim() || undefined,
          counterpartyType: newAccType === 'LOAN_RECEIVABLE' ? newAccCounterpartyType : undefined,
          customCategoryLabel: newAccType === 'OTHER' ? newAccCustomLabel.trim() || 'Others' : undefined,
          dueDate: newAccType === 'LOAN_RECEIVABLE' ? newAccDueDate || undefined : undefined,
          cardLast4: newAccCardLast4.trim() || undefined,
          companyName: newAccType === 'INVESTMENT' ? newAccCompanyName.trim() || undefined : undefined,
          shareQuantity:
            newAccType === 'INVESTMENT' && !Number.isNaN(parsedQty) && parsedQty > 0 ? parsedQty : undefined,
          shareTicker: newAccType === 'INVESTMENT' ? newAccShareTicker.trim() || undefined : undefined,
          notes: newAccNotes.trim() || undefined
        });
      onSuccess(
        `Created account "${created.name}" (${formatCurrency(created.currentBalance, created.currency)})`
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
      const resolvedBillCat =
        billCategory === 'Others' && billCustomCategory.trim()
          ? billCustomCategory.trim()
          : billCategory;
      const item: RosterItem = {
        id: `roster-custom-${Date.now()}`,
        name: billName.trim(),
        category: resolvedBillCat,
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
    <div className="sada-sheet-overlay">
      <div className="sada-sheet-card bg-slate-900 border border-slate-800 max-w-lg p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center space-x-2 min-w-0">
            {mode !== 'MENU' && (
              <button
                type="button"
                onClick={() => {
                  if (previousMode) {
                    setMode(previousMode);
                    setPreviousMode(null);
                  } else {
                    setMode('MENU');
                  }
                }}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h3 className="text-base font-bold text-white truncate">
                {mode === 'MENU'
                  ? 'What would you like to add?'
                  : mode === 'ACCOUNT_AMOUNT'
                  ? 'Add or Set Account Amount'
                  : mode === 'NEW_ACCOUNT'
                  ? 'Create New Account / Loan / Others'
                  : 'Add New Monthly Bill or Label'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {mode === 'MENU'
                  ? 'Pick a quick action below — enter amounts in any currency'
                  : mode === 'ACCOUNT_AMOUNT'
                  ? 'Example: Add 500 USD to Wise, or set Al Habib - Rs exact total'
                  : mode === 'NEW_ACCOUNT'
                  ? 'Add Bank, Loan (with Loaned To person/company), Custodial, or Others'
                  : 'Example: Internet 4,460 PKR every 5th of the month'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white shrink-0">
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === 'MENU' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTransactionModal();
              }}
              className="w-full p-3.5 rounded-xl bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-700/50 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400 shrink-0">
                <Receipt className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Log Expense, Income, or Transfer</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Same unified options as SMS Inbox: Income, Expense/Card, Transfer, Give Loan, Loan Repaid, CC Pay &amp; FX Lock
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('ACCOUNT_AMOUNT')}
              className="w-full p-3.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-cyan-500/20 text-cyan-400 shrink-0">
                <Wallet className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Add or Set Amount on Existing Account</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Quick balance adjustment (+500 AED, or set exact balance)
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setPreviousMode('MENU');
                setMode('NEW_ACCOUNT');
              }}
              className="w-full p-3.5 rounded-xl bg-indigo-950/40 hover:bg-indigo-900/50 border border-indigo-700/50 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-300 shrink-0">
                <Landmark className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Create New Account, Loan, or Others</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Add a new Bank, Wallet, Cash, Loan (Loaned To person/company), or Others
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
                onOpenBillScanner();
              }}
              className="w-full p-3.5 rounded-xl bg-teal-950/40 hover:bg-teal-900/50 border border-teal-700/50 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-teal-500/20 text-teal-300 shrink-0">
                <Camera className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Add Bill from Picture / PDF (OCR)</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Take a photo, upload a screenshot or PDF, and review/edit details before saving
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQuickPaste();
              }}
              className="w-full p-3.5 rounded-xl bg-cyan-950/40 hover:bg-cyan-900/50 border border-cyan-700/50 text-left flex items-start space-x-3 transition"
            >
              <div className="p-2 rounded-lg bg-cyan-500/20 text-cyan-300 shrink-0">
                <ClipboardPaste className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Smart Text / Paste Bank SMS (1 or More)</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Type or paste 1 or multiple expenses/SMS — Ledger recognizes &amp; suggests entries to save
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
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1.5">
                1. Is this Income or Expense?
              </label>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setBalMode('ADD')}
                  className={`py-2 rounded-lg transition ${
                    balMode === 'ADD' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  + Income (Add)
                </button>
                <button
                  type="button"
                  onClick={() => setBalMode('SUBTRACT')}
                  className={`py-2 rounded-lg transition ${
                    balMode === 'SUBTRACT' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  − Expense (Sub)
                </button>
                <button
                  type="button"
                  onClick={() => setBalMode('SET')}
                  className={`py-2 rounded-lg transition ${
                    balMode === 'SET' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  = Set Exact
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs text-slate-400">Select Account</label>
                <button
                  type="button"
                  onClick={() => {
                    setPreviousMode('ACCOUNT_AMOUNT');
                    setMode('NEW_ACCOUNT');
                  }}
                  className="inline-flex items-center space-x-1 text-[11px] font-bold text-indigo-400 hover:text-indigo-300"
                >
                  <PlusCircle className="h-3 w-3" />
                  <span>+ New Account / Others</span>
                </button>
              </div>
              <ModernPicker
                title="Select Account or Credit Card"
                ariaLabel="Account or Card Picker"
                value={selectedAccountId}
                options={sortAccountsAlphabetically(accounts).map(a => ({
                  value: a.id,
                  label: `${formatAccountDisplayName(a)}${a.cardLast4 ? ` (*${a.cardLast4})` : ''}${a.subAccountName ? ` • ${a.subAccountName}` : ''} (${a.currency})`,
                  subtitle: `${a.type === 'CREDIT_CARD' ? 'Credit Card [CC]' : a.type === 'POINTS' ? 'Reward Points & Cashback [Points]' : a.type.replace(/_/g, ' ')} • Bal: ${formatCurrency(a.currentBalance || 0, a.currency)}`
                }))}
                onChange={id => {
                  setSelectedAccountId(id);
                  const found = accounts.find(a => a.id === id);
                  if (found) setEditCardLast4(found.cardLast4 || '');
                }}
                actionLabel="Add New Credit Card / Account"
                onActionClick={() => {
                  setPreviousMode('ACCOUNT_AMOUNT');
                  setMode('NEW_ACCOUNT');
                }}
                className="mt-1 !py-2 !text-sm"
              />
              {(selectedAccount?.type === 'CREDIT_CARD' || selectedAccount?.type === 'BANK') && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={4}
                    inputMode="numeric"
                    placeholder="Card last 4 digits (e.g. 4805)"
                    value={editCardLast4}
                    onChange={e => setEditCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="flex-1 px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-white"
                  />
                  <button
                    type="button"
                    disabled={editCardLast4.length !== 4}
                    onClick={async () => {
                      if (!selectedAccountId) return;
                      const saved = await saveAccountCardLast4(selectedAccountId, editCardLast4);
                      if (saved) onSuccess(`Linked card *${saved} to ${selectedAccount?.name}`);
                    }}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-emerald-300 border border-slate-700 rounded-lg text-[11px] font-semibold"
                  >
                    Save Card *Digits
                  </button>
                </div>
              )}
            </div>

            {balMode !== 'SET' && (
              <div className="space-y-2">
                <div>
                  <label className="text-xs text-slate-400">Category / Purpose</label>
                  <ModernPicker
                    title="Category / Purpose"
                    ariaLabel="Balance Update Category Picker"
                    value={balCategory}
                    options={[
                      { value: 'Balance Update', label: 'Balance Update (General)' },
                      ...categorySettings.expenseCategories.map(c => ({ value: c, label: c }))
                    ]}
                    onChange={val => setBalCategory(val)}
                    allowAddNew
                    addNewLabel="Add new category"
                    onAddNew={async val => {
                      const trimmed = val.trim();
                      if (!trimmed) return;
                      const next: CategorySettings = {
                        ...categorySettings,
                        expenseCategories: Array.from(new Set([...categorySettings.expenseCategories, trimmed]))
                      };
                      setCategorySettings(next);
                      await saveCategorySettings(next);
                    }}
                    className="mt-1"
                  />
                </div>
                {balCategory === 'Others' && (
                  <input
                    type="text"
                    placeholder="Enter custom category label..."
                    value={balCustomCategory}
                    onChange={e => setBalCustomCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white"
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="text-xs text-slate-400">Amount</label>
                <input
                  type="number"
                  step="any"
                  required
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

            {selectedAccount && (
              <div className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2 font-mono">
                <span className="text-slate-400">
                  Previous: <strong className="text-slate-200">{formatCurrency(selectedAccount.currentBalance || 0, selectedAccount.currency)}</strong>
                </span>
                <span className={balMode === 'SUBTRACT' ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                  {(() => {
                    const prev = selectedAccount.currentBalance || 0;
                    const delta = parseFloat(amount) > 0 ? previewAccountAmt : 0;
                    const next =
                      balMode === 'SET'
                        ? parseFloat(amount) > 0
                          ? delta
                          : prev
                        : balMode === 'ADD'
                        ? prev + delta
                        : prev - delta;
                    return `New Balance: ${formatCurrency(Math.round(next * 100) / 100, selectedAccount.currency)}`;
                  })()}
                </span>
              </div>
            )}

            {balMode === 'SUBTRACT' && featureState.khums?.enabled && (
              <label className="flex items-center space-x-2 text-xs text-purple-200 bg-purple-950/30 border border-purple-800/50 rounded-xl px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={balIsKhumsPayment || balCategory.toLowerCase() === 'khums'}
                  onChange={e => {
                    setBalIsKhumsPayment(e.target.checked);
                    if (e.target.checked) setBalCategory('Khums');
                  }}
                  className="rounded border-purple-700 bg-slate-900 text-purple-500"
                />
                <Scale className="h-3.5 w-3.5 text-purple-400" />
                <span>Count as Khums Payment (updates Khums Remaining Due)</span>
              </label>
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

            {balMode !== 'SET' && (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2">
                <input
                  type="text"
                  placeholder="Bill details / grocery list (optional)..."
                  value={balItemizedList}
                  onChange={e => setBalItemizedList(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white"
                />
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-semibold flex items-center space-x-1.5">
                    <Paperclip className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Bill Snapshot / PDF ({balAttachments.length})</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <label className="cursor-pointer px-2 py-1 bg-emerald-950 hover:bg-emerald-900 text-emerald-200 border border-emerald-800/60 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1">
                      <Camera className="h-3 w-3" />
                      <span>Camera</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={async e => {
                          const files = e.target.files;
                          if (!files || files.length === 0) return;
                          const added: TransactionAttachment[] = [];
                          for (let i = 0; i < files.length; i++) {
                            added.push(await saveReceiptAttachment(files[i]));
                          }
                          setBalAttachments(prev => [...prev, ...added]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <label className="cursor-pointer px-2.5 py-1 bg-cyan-950 hover:bg-cyan-900 text-cyan-200 border border-cyan-800/60 rounded-lg text-[11px] font-semibold">
                      + PDF / File
                      <input
                        type="file"
                        multiple
                        accept="image/*,application/pdf,.txt,.csv,.doc,.docx,.xls,.xlsx"
                        className="hidden"
                        onChange={async e => {
                          const files = e.target.files;
                          if (!files || files.length === 0) return;
                          const added: TransactionAttachment[] = [];
                          for (let i = 0; i < files.length; i++) {
                            added.push(await saveReceiptAttachment(files[i]));
                          }
                          setBalAttachments(prev => [...prev, ...added]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                {balAttachments.length > 0 && (
                  <div className="space-y-1">
                    {balAttachments.map(att => (
                      <div key={att.id} className="flex items-center justify-between text-[11px] bg-slate-900 px-2.5 py-1 rounded border border-slate-800">
                        <span className="text-slate-200 truncate">{att.name}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteReceiptBlob(att.id);
                            setBalAttachments(prev => prev.filter(a => a.id !== att.id));
                          }}
                          className="text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {selectedAccount && (selectedAccount.type === 'CREDIT_CARD' || selectedAccount.type === 'BANK') && (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-1.5">
                <label className="text-[11px] text-slate-400 block">
                  SMS Card Last 4 Digits (for Auto-SMS matching)
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    maxLength={4}
                    inputMode="numeric"
                    placeholder="e.g. 4805"
                    value={editCardLast4}
                    onChange={e => setEditCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="flex-1 px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-white"
                  />
                  <button
                    type="button"
                    disabled={editCardLast4.length !== 4}
                    onClick={async () => {
                      const saved = await saveAccountCardLast4(selectedAccount.id, editCardLast4);
                      if (saved) {
                        onSuccess(`Linked card *${saved} to ${selectedAccount.name}`);
                      }
                    }}
                    className="px-3 py-1.5 bg-cyan-700 hover:bg-cyan-600 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold"
                  >
                    Save Digits
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  if (previousMode) {
                    setMode(previousMode);
                    setPreviousMode(null);
                  } else {
                    onClose();
                  }
                }}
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

        {mode === 'NEW_ACCOUNT' && (
          <form onSubmit={handleSaveNewAccount} className="space-y-3.5">
            <div>
              <label className="text-xs text-slate-400">Account Category / Type</label>
              <select
                value={newAccType}
                onChange={e => {
                  const next = e.target.value as AccountType;
                  setNewAccType(next);
                  if (next === 'CUSTODIAL') setNewAccKhumsExempt(true);
                }}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-semibold"
              >
                <option value="BANK">Bank Account</option>
                <option value="DIGITAL_WALLET">Digital Wallet (Wise, PayPal, Noon, JazzCash...)</option>
                <option value="CASH">Cash in Hand / Home</option>
                <option value="FOREIGN_CASH">Foreign Currency Cash</option>
                <option value="LOAN_RECEIVABLE">Loan Given (With Sub-Account: Loaned To)</option>
                <option value="INVESTMENT">Investment / Shares / Points</option>
                <option value="PRIZE_BOND">Prize Bond</option>
                <option value="CUSTODIAL">Custodial / Amanat (Wife / Kids / Held)</option>
                <option value="CREDIT_CARD">Credit Card / Payable</option>
                <option value="OTHER">Others (Custom Category)</option>
              </select>
            </div>

            {newAccType === 'INVESTMENT' && (
              <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-800/50 space-y-2.5">
                <div className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider">
                  Company Shares / Investment Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] text-slate-300">Company Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Alec Holdings"
                      value={newAccCompanyName}
                      onChange={e => {
                        setNewAccCompanyName(e.target.value);
                        if (!newAccName || newAccName.endsWith(' (Company Shares)')) {
                          setNewAccName(e.target.value ? `${e.target.value} (Company Shares)` : '');
                        }
                      }}
                      className="w-full mt-1 px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-300">No. of Shares</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="e.g. 2017"
                      value={newAccShareQuantity}
                      onChange={e => setNewAccShareQuantity(e.target.value)}
                      className="w-full mt-1 px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300">Ticker / Symbol (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. ALEC"
                    value={newAccShareTicker}
                    onChange={e => setNewAccShareTicker(e.target.value.toUpperCase())}
                    className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono"
                  />
                </div>
              </div>
            )}

            {newAccType === 'LOAN_RECEIVABLE' && (
              <div className="p-3 rounded-xl bg-indigo-950/30 border border-indigo-800/50 space-y-2.5">
                <div className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
                  Loan Sub-Account Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-300">Loaned To (Person / Company)</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Haris, ABC Trading LLC"
                      value={newAccSubName}
                      onChange={e => {
                        setNewAccSubName(e.target.value);
                        if (!newAccName || newAccName.endsWith(' Loan')) {
                          setNewAccName(e.target.value ? `${e.target.value} Loan` : '');
                        }
                      }}
                      className="w-full mt-1 px-3 py-2 bg-slate-950 border border-indigo-700/60 rounded-xl text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-300">Counterparty Type</label>
                    <select
                      value={newAccCounterpartyType}
                      onChange={e => setNewAccCounterpartyType(e.target.value as any)}
                      className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                    >
                      <option value="PERSON">Person / Friend</option>
                      <option value="FAMILY">Family Member</option>
                      <option value="COMPANY">Company / Business</option>
                      <option value="INSTITUTION">Bank / Institution</option>
                      <option value="OTHER">Others</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Expected Return Date (Optional)</label>
                  <input
                    type="date"
                    value={newAccDueDate}
                    onChange={e => setNewAccDueDate(e.target.value)}
                    className="w-full mt-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                  />
                </div>
              </div>
            )}

            {newAccType === 'OTHER' && (
              <div>
                <label className="text-xs text-slate-400">Custom Category Label (Others)</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Security Deposit, Gold Savings, Committee / Kemati"
                  value={newAccCustomLabel}
                  onChange={e => setNewAccCustomLabel(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white"
                />
              </div>
            )}

            {newAccType !== 'LOAN_RECEIVABLE' && newAccType !== 'OTHER' && (
              <div>
                <label className="text-xs text-slate-400">
                  {newAccType === 'CUSTODIAL'
                    ? 'Sub-Account / Held For (e.g. Wife, Children, Hajj)'
                    : 'Sub-Account / Tag (Optional, e.g. Salary, Travel, Cashback)'}
                </label>
                <input
                  type="text"
                  placeholder="Optional sub-account label..."
                  value={newAccSubName}
                  onChange={e => setNewAccSubName(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
            )}

            <div>
              <label className="text-xs text-slate-400">Account Name</label>
              <input
                type="text"
                required
                placeholder={
                  newAccType === 'LOAN_RECEIVABLE'
                    ? 'e.g. Haris Loan'
                    : 'e.g. Emirates NBD Saver, SadaPay, Petty Cash'
                }
                value={newAccName}
                onChange={e => setNewAccName(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="text-xs text-slate-400">Currency</label>
                <select
                  value={newAccCurrency}
                  onChange={e => {
                    const cur = e.target.value as Currency;
                    setNewAccCurrency(cur);
                    if (cur === 'PKR') setNewAccCountry('PK');
                    else if (cur === 'AED') setNewAccCountry('AE');
                    else setNewAccCountry('INTL');
                  }}
                  className="w-full mt-1 px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white"
                >
                  {supportedCurrencies.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400">Opening Balance</label>
                <input
                  type="number"
                  step="any"
                  value={newAccBalance}
                  onChange={e => setNewAccBalance(e.target.value)}
                  className="w-full mt-1 px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-mono font-bold text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400">Region</label>
                <select
                  value={newAccCountry}
                  onChange={e => setNewAccCountry(e.target.value as AccountCountry)}
                  className="w-full mt-1 px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-semibold text-white"
                >
                  <option value="PK">Pakistan</option>
                  <option value="AE">UAE</option>
                  <option value="INTL">Global</option>
                </select>
              </div>
            </div>

            <label className="flex items-center space-x-2 text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newAccKhumsExempt}
                onChange={e => setNewAccKhumsExempt(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-emerald-500"
              />
              <span>Exclude from Khums calculations (e.g. Custodial / Doubtful Loan)</span>
            </label>

            {(newAccType === 'CREDIT_CARD' || newAccType === 'BANK') && (
              <div>
                <label className="text-xs text-slate-400">SMS Card Last 4 Digits (Optional)</label>
                <input
                  type="text"
                  maxLength={4}
                  inputMode="numeric"
                  placeholder="e.g. 4805 (auto-matches bank SMS alerts)"
                  value={newAccCardLast4}
                  onChange={e => setNewAccCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-mono text-white"
                />
              </div>
            )}

            <div>
              <label className="text-xs text-slate-400">Notes (optional)</label>
              <input
                type="text"
                placeholder="Any note or reference..."
                value={newAccNotes}
                onChange={e => setNewAccNotes(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  if (previousMode) {
                    setMode(previousMode);
                    setPreviousMode(null);
                  } else {
                    onClose();
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold"
              >
                {isSaving ? 'Creating...' : 'Create Account'}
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
                <ModernPicker
                  title="Bill Category"
                  ariaLabel="New Bill Category Picker"
                  value={billCategory}
                  options={categorySettings.expenseCategories.map(c => ({ value: c, label: c }))}
                  onChange={val => setBillCategory(val)}
                  allowAddNew
                  addNewLabel="Add new category"
                  onAddNew={async val => {
                    const trimmed = val.trim();
                    if (!trimmed) return;
                    const next: CategorySettings = {
                      ...categorySettings,
                      expenseCategories: Array.from(new Set([...categorySettings.expenseCategories, trimmed]))
                    };
                    setCategorySettings(next);
                    await saveCategorySettings(next);
                  }}
                  className="mt-1"
                />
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

            {billCategory === 'Others' && (
              <div>
                <label className="text-xs text-slate-400">Custom Bill Category (Others)</label>
                <input
                  type="text"
                  required
                  placeholder="Type custom bill category..."
                  value={billCustomCategory}
                  onChange={e => setBillCustomCategory(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-amber-700/60 rounded-xl text-xs text-white"
                />
              </div>
            )}

            <div>
              <label className="text-xs text-slate-400">Default Paid From Account</label>
              <ModernPicker
                title="Default Paid From Account"
                ariaLabel="Default Bill Account Picker"
                value={billAccountId}
                options={sortAccountsAlphabetically(filterPaymentAccounts(accounts)).map(a => ({
                  value: a.id,
                  label: `${formatAccountDisplayName(a)} (${a.currency})`,
                  subtitle: a.type === 'CREDIT_CARD' ? 'Credit Card [CC]' : a.type.replace(/_/g, ' ')
                }))}
                onChange={val => setBillAccountId(val)}
                actionLabel="Add New Credit Card / Account"
                onActionClick={() => {
                  setPreviousMode('NEW_BILL');
                  setMode('NEW_ACCOUNT');
                }}
                className="mt-1"
              />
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
                onClick={() => {
                  if (previousMode) {
                    setMode(previousMode);
                    setPreviousMode(null);
                  } else {
                    onClose();
                  }
                }}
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
