import React, { useState, useEffect } from 'react';
import {
  Account,
  Currency,
  TransactionType,
  Transaction,
  TransactionAttachment,
  FXRate
} from '../types';
import {
  extractPakistaniPhone,
  extractPaymentChannel
} from '../services/excelHealer';
import {
  convertBetweenCurrencies,
  convertToPKR,
  getSupportedEntryCurrencies
} from '../services/fxService';
import { formatCurrency } from '../utils/formatters';
import { db, deleteReceiptBlob, recalculateAllAccountBalances, saveReceiptAttachment } from '../db/db';
import {
  adjustKhumsPaymentDelta,
  applyKhumsPaymentToSnapshot,
  getDefaultKhumsPaymentYear
} from '../services/khumsEngine';
import { DEFAULT_EXPENSE_CATEGORIES } from '../db/defaultData';
import { X, Phone, CreditCard, Scale, Paperclip, Trash2, ListChecks } from 'lucide-react';

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  fxRates?: FXRate[];
  editingTransaction?: Transaction | null;
  onSuccess: () => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  onClose,
  accounts,
  editingTransaction,
  onSuccess
}) => {
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [amount, setAmount] = useState<number>(0);
  const [currency, setCurrency] = useState<Currency>('PKR');
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [category, setCategory] = useState<string>('Household');
  const [customCategory, setCustomCategory] = useState<string>('');
  const [merchantOrRecipient, setMerchantOrRecipient] = useState<string>('');
  const [sourceAccountId, setSourceAccountId] = useState<string>('');
  const [destinationAccountId, setDestinationAccountId] = useState<string>('');
  const [beneficiaryPhone, setBeneficiaryPhone] = useState<string>('');
  const [paymentChannel, setPaymentChannel] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [itemizedList, setItemizedList] = useState<string>('');
  const [attachments, setAttachments] = useState<TransactionAttachment[]>([]);
  const [isUploadingFile, setIsUploadingFile] = useState<boolean>(false);
  const [convertedPKR, setConvertedPKR] = useState<number>(0);
  const [convertedInAccountCur, setConvertedInAccountCur] = useState<number>(0);
  const [convertedDestCur, setConvertedDestCur] = useState<number>(0);
  const [fxRateUsed, setFxRateUsed] = useState<number>(1.0);
  const [isKhumsPayment, setIsKhumsPayment] = useState<boolean>(false);
  const [khumsCycleYear, setKhumsCycleYear] = useState<number>(2026);
  const [availableKhumsYears, setAvailableKhumsYears] = useState<number[]>([2026, 2027]);

  const supportedCurrencies = getSupportedEntryCurrencies();

  useEffect(() => {
    if (!isOpen) return;
    getDefaultKhumsPaymentYear().then(y => {
      if (!editingTransaction?.khumsCycleYear) setKhumsCycleYear(y);
    });
    db.khums_snapshots.toArray().then(snaps => {
      const yrs = Array.from(new Set([...snaps.map(s => s.year).filter(y => y >= 2026), 2026, 2027])).sort((a, b) => b - a);
      setAvailableKhumsYears(yrs);
    });

    if (editingTransaction) {
      setType(editingTransaction.type);
      setAmount(editingTransaction.amount);
      setCurrency(editingTransaction.currency);
      setDate(editingTransaction.date || new Date().toISOString().split('T')[0]);
      const cat = editingTransaction.category || 'Household';
      if (DEFAULT_EXPENSE_CATEGORIES.includes(cat) || cat === 'Khums') {
        setCategory(cat);
        setCustomCategory('');
      } else {
        setCategory('Others');
        setCustomCategory(cat);
      }
      setMerchantOrRecipient(editingTransaction.merchantOrRecipient || '');
      setSourceAccountId(editingTransaction.sourceAccountId || '');
      setDestinationAccountId(editingTransaction.destinationAccountId || '');
      setBeneficiaryPhone(editingTransaction.beneficiaryPhone || '');
      setPaymentChannel(editingTransaction.paymentChannel || '');
      setDescription(editingTransaction.description || '');
      setItemizedList(editingTransaction.itemizedList || '');
      setAttachments(editingTransaction.attachments || []);
      const wasKhums =
        Boolean(editingTransaction.isKhumsPayment) ||
        (editingTransaction.category || '').toLowerCase() === 'khums';
      setIsKhumsPayment(wasKhums);
      if (editingTransaction.khumsCycleYear) {
        setKhumsCycleYear(editingTransaction.khumsCycleYear);
      } else if (wasKhums && editingTransaction.billingMonth && /^\d{4}$/.test(editingTransaction.billingMonth)) {
        setKhumsCycleYear(Number(editingTransaction.billingMonth));
      }
    } else {
      setType('EXPENSE');
      setAmount(0);
      setCurrency('PKR');
      setDate(new Date().toISOString().split('T')[0]);
      setCategory('Household');
      setCustomCategory('');
      setMerchantOrRecipient('');
      setBeneficiaryPhone('');
      setPaymentChannel('');
      setDescription('');
      setItemizedList('');
      setAttachments([]);
      setIsKhumsPayment(false);
    }
  }, [isOpen, editingTransaction]);

  useEffect(() => {
    if (!editingTransaction && category.toLowerCase() === 'khums' && type === 'EXPENSE') {
      setIsKhumsPayment(true);
    }
  }, [category, type, editingTransaction]);

  useEffect(() => {
    if (!isOpen || editingTransaction) return;
    const defaultAcc =
      accounts.find(a => a.currency === currency && a.currentBalance > 0) ||
      accounts.find(a => a.currency === currency) ||
      accounts[0];
    if (type === 'INCOME') {
      if (defaultAcc) setDestinationAccountId(defaultAcc.id);
    } else if (type === 'CREDIT_CARD_PAYMENT') {
      const bankAcc = accounts.find(a => a.type === 'BANK' && a.currency === currency) || defaultAcc;
      const ccAcc = accounts.find(a => a.type === 'CREDIT_CARD' && a.currency === currency) || accounts.find(a => a.type === 'CREDIT_CARD');
      if (bankAcc && !sourceAccountId) setSourceAccountId(bankAcc.id);
      if (ccAcc && !destinationAccountId) setDestinationAccountId(ccAcc.id);
    } else if (type === 'TRANSFER') {
      if (defaultAcc && !sourceAccountId) setSourceAccountId(defaultAcc.id);
    } else if (defaultAcc) {
      setSourceAccountId(defaultAcc.id);
    }
  }, [currency, accounts, isOpen, type, editingTransaction]);

  useEffect(() => {
    async function updateConversion() {
      if (amount <= 0) {
        setConvertedPKR(0);
        setConvertedInAccountCur(0);
        setConvertedDestCur(0);
        return;
      }
      const res = await convertToPKR(amount, currency);
      setConvertedPKR(res.amountPKR);
      setFxRateUsed(res.fxRate);

      const srcId = type === 'INCOME' ? destinationAccountId : sourceAccountId;
      const srcAcc = accounts.find(a => a.id === srcId);
      if (srcAcc && srcAcc.currency !== currency) {
        const conv = await convertBetweenCurrencies(amount, currency, srcAcc.currency);
        setConvertedInAccountCur(conv.convertedAmount);
      } else {
        setConvertedInAccountCur(amount);
      }

      const dstAcc = accounts.find(a => a.id === destinationAccountId);
      if (dstAcc && dstAcc.currency !== currency) {
        const convDst = await convertBetweenCurrencies(amount, currency, dstAcc.currency);
        setConvertedDestCur(convDst.convertedAmount);
      } else {
        setConvertedDestCur(amount);
      }
    }
    updateConversion();
  }, [amount, currency, sourceAccountId, destinationAccountId, type, accounts]);

  const handleMerchantChange = (text: string) => {
    setMerchantOrRecipient(text);
    const phone = extractPakistaniPhone(text);
    if (phone && !beneficiaryPhone) setBeneficiaryPhone(phone);
    const channel = extractPaymentChannel(text);
    if (channel && !paymentChannel) setPaymentChannel(channel);
  };

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingFile(true);
    try {
      const added: TransactionAttachment[] = [];
      for (let i = 0; i < files.length; i++) {
        const meta = await saveReceiptAttachment(files[i]);
        added.push(meta);
      }
      setAttachments(prev => [...prev, ...added]);
    } finally {
      setIsUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleRemoveAttachment = async (attId: string) => {
    setAttachments(prev => prev.filter(a => a.id !== attId));
    await deleteReceiptBlob(attId);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) return;

    const srcAcc = accounts.find(a => a.id === sourceAccountId);
    const dstAcc = accounts.find(a => a.id === destinationAccountId);
    const isTwoSided = type === 'TRANSFER' || type === 'CREDIT_CARD_PAYMENT';

    let finalAmount = Number(amount);
    let finalCurrency = currency;
    let destinationAmount: number | undefined;
    let noteSuffix = '';

    if (isTwoSided) {
      if (srcAcc && srcAcc.currency !== currency) {
        const convSrc = await convertBetweenCurrencies(amount, currency, srcAcc.currency);
        finalAmount = convSrc.convertedAmount;
        finalCurrency = srcAcc.currency;
        noteSuffix = ` (Entered as ${amount} ${currency})`;
      }
      if (dstAcc && dstAcc.currency !== finalCurrency) {
        const convDst = await convertBetweenCurrencies(finalAmount, finalCurrency, dstAcc.currency);
        destinationAmount = convDst.convertedAmount;
      } else if (dstAcc) {
        destinationAmount = finalAmount;
      }
    } else {
      const targetAcc = type === 'INCOME' ? dstAcc : srcAcc;
      if (targetAcc && targetAcc.currency !== currency) {
        const conv = await convertBetweenCurrencies(amount, currency, targetAcc.currency);
        finalAmount = conv.convertedAmount;
        finalCurrency = targetAcc.currency;
        noteSuffix = ` (Entered as ${amount} ${currency})`;
      }
    }

    const resolvedCategory =
      isKhumsPayment
        ? 'Khums'
        : category === 'Others' && customCategory.trim()
        ? customCategory.trim()
        : category.trim() || 'Misc';

    const newTx: Transaction = {
      ...(editingTransaction || {}),
      id: editingTransaction?.id || `tx-${Date.now()}`,
      date,
      billingMonth: isKhumsPayment ? String(khumsCycleYear) : date.slice(0, 7),
      type,
      amount: finalAmount,
      currency: finalCurrency,
      convertedAmountPKR: convertedPKR,
      fxRateUsed,
      category: resolvedCategory,
      merchantOrRecipient: merchantOrRecipient.trim() || undefined,
      sourceAccountId: type !== 'INCOME' && sourceAccountId ? sourceAccountId : undefined,
      destinationAccountId:
        type === 'TRANSFER' || type === 'INCOME' || type === 'CREDIT_CARD_PAYMENT'
          ? destinationAccountId || undefined
          : undefined,
      destinationAmount,
      beneficiaryPhone: beneficiaryPhone.trim() || undefined,
      paymentChannel: paymentChannel.trim() || undefined,
      description: `${description.trim()}${noteSuffix}`.trim() || undefined,
      itemizedList: itemizedList.trim() || undefined,
      attachments: attachments.length > 0 ? attachments : undefined,
      receiptBlobId: attachments[0]?.id || editingTransaction?.receiptBlobId,
      status: editingTransaction?.status || 'CONFIRMED',
      sourceChannel: editingTransaction?.sourceChannel || 'MANUAL',
      isKhumsPayment: isKhumsPayment || undefined,
      khumsCycleYear: isKhumsPayment ? khumsCycleYear : undefined,
      createdAt: editingTransaction?.createdAt || new Date().toISOString()
    };

    if (editingTransaction) {
      await db.transactions.put(newTx);
      const oldWasKhums =
        Boolean(editingTransaction.isKhumsPayment) ||
        (editingTransaction.category || '').toLowerCase() === 'khums';
      const oldYear =
        editingTransaction.khumsCycleYear ||
        (editingTransaction.billingMonth && /^\d{4}$/.test(editingTransaction.billingMonth)
          ? Number(editingTransaction.billingMonth)
          : undefined);
      const oldPKR = oldWasKhums ? Number(editingTransaction.convertedAmountPKR || 0) : 0;
      const newPKR = isKhumsPayment ? convertedPKR : 0;
      if (oldWasKhums && isKhumsPayment && oldYear === khumsCycleYear) {
        await adjustKhumsPaymentDelta(newPKR - oldPKR, khumsCycleYear);
      } else {
        if (oldPKR > 0) await adjustKhumsPaymentDelta(-oldPKR, oldYear);
        if (newPKR > 0) await adjustKhumsPaymentDelta(newPKR, khumsCycleYear);
      }
    } else {
      await db.transactions.add(newTx);
      if (isKhumsPayment) {
        await applyKhumsPaymentToSnapshot(convertedPKR, khumsCycleYear);
      }
    }
    await recalculateAllAccountBalances();
    setAmount(0);
    setCustomCategory('');
    setMerchantOrRecipient('');
    setDescription('');
    setItemizedList('');
    setAttachments([]);
    setIsKhumsPayment(false);
    onSuccess();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="sada-modal-overlay">
      <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-lg p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h3 className="text-lg font-bold text-white tracking-tight">
            {editingTransaction ? 'Edit Transaction' : 'Log Expense, Income or Transfer'}
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1.5">
              1. Is this Income or Expense?
            </label>
            <div className="grid grid-cols-5 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-semibold">
              {(
                [
                  { id: 'INCOME', label: '+ Income', cls: 'bg-emerald-950 text-emerald-300 border border-emerald-800' },
                  { id: 'EXPENSE', label: '− Expense', cls: 'bg-rose-950 text-rose-300 border border-rose-800' },
                  { id: 'TRANSFER', label: 'Transfer', cls: 'bg-blue-950 text-blue-300 border border-blue-800' },
                  { id: 'CREDIT_CARD_SWIPE', label: 'CC Swipe', cls: 'bg-purple-950 text-purple-300 border border-purple-800' },
                  { id: 'CREDIT_CARD_PAYMENT', label: 'CC Pay', cls: 'bg-cyan-950 text-cyan-300 border border-cyan-800' }
                ] as const
              ).map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setType(t.id)}
                  className={`py-1.5 rounded-lg transition ${
                    type === t.id ? t.cls : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="text-xs text-slate-400">Amount</label>
              <input
                type="number"
                step="any"
                required
                placeholder="e.g. 2500"
                value={amount || ''}
                onChange={e => setAmount(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-base font-mono font-bold text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">Currency</label>
              <select
                value={currency}
                onChange={e => setCurrency(e.target.value as Currency)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white focus:outline-none focus:border-emerald-500"
              >
                {supportedCurrencies.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {currency !== 'PKR' && amount > 0 && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 text-xs flex items-center justify-between font-mono">
              <span className="text-slate-400">Equivalent in PKR:</span>
              <span className="text-emerald-400 font-bold">≈ {formatCurrency(convertedPKR, 'PKR')}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {type !== 'INCOME' && (
              <div className={type !== 'TRANSFER' && type !== 'CREDIT_CARD_PAYMENT' ? 'sm:col-span-2' : ''}>
                <label className="text-xs text-slate-400">
                  {type === 'TRANSFER' || type === 'CREDIT_CARD_PAYMENT'
                    ? 'Paid From (Source Account)'
                    : 'Paid From Account'}
                </label>
                <select
                  value={sourceAccountId}
                  onChange={e => setSourceAccountId(e.target.value)}
                  className="w-full mt-1 px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                >
                  {type === 'CREDIT_CARD_PAYMENT' && <option value="">Optional (Card only)</option>}
                  {accounts.map(a => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency}: {formatCurrency(a.currentBalance || 0, a.currency)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(type === 'TRANSFER' || type === 'INCOME' || type === 'CREDIT_CARD_PAYMENT') && (
              <div className={type === 'INCOME' ? 'sm:col-span-2' : ''}>
                <label className="text-xs text-slate-400">
                  {type === 'INCOME'
                    ? 'Deposited Into Account'
                    : type === 'CREDIT_CARD_PAYMENT'
                    ? 'Credit Card Paid (To)'
                    : 'To Destination Account'}
                </label>
                <select
                  value={destinationAccountId}
                  onChange={e => setDestinationAccountId(e.target.value)}
                  className="w-full mt-1 px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                >
                  <option value="">Select Account...</option>
                  {accounts.map(a => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency}: {formatCurrency(a.currentBalance || 0, a.currency)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {(() => {
            const srcAcc = type !== 'INCOME' ? accounts.find(a => a.id === sourceAccountId) : undefined;
            const dstAcc =
              type === 'INCOME' || type === 'TRANSFER' || type === 'CREDIT_CARD_PAYMENT'
                ? accounts.find(a => a.id === destinationAccountId)
                : undefined;
            if (!srcAcc && !dstAcc) return null;
            return (
              <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs space-y-1 font-mono">
                {srcAcc && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-400">
                      From ({srcAcc.name}): <strong className="text-slate-200">{formatCurrency(srcAcc.currentBalance || 0, srcAcc.currency)}</strong>
                    </span>
                    <span className="text-rose-400 font-bold">
                      New: {formatCurrency(Math.round(((srcAcc.currentBalance || 0) - convertedInAccountCur) * 100) / 100, srcAcc.currency)}
                    </span>
                  </div>
                )}
                {dstAcc && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-400">
                      To ({dstAcc.name}): <strong className="text-slate-200">{formatCurrency(dstAcc.currentBalance || 0, dstAcc.currency)}</strong>
                    </span>
                    <span className="text-emerald-400 font-bold">
                      New: {formatCurrency(Math.round(((dstAcc.currentBalance || 0) + convertedDestCur) * 100) / 100, dstAcc.currency)}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400">Date</label>
              <input
                type="date"
                required
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full mt-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">Category / Label</label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                {DEFAULT_EXPENSE_CATEGORIES.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {category === 'Others' && (
            <div>
              <label className="text-xs text-slate-400">Custom Category Name (Others)</label>
              <input
                type="text"
                required
                placeholder="Type custom category..."
                value={customCategory}
                onChange={e => setCustomCategory(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {['Grocery', 'Bill Payment', 'Donation', 'Khums', 'Petrol', 'School', 'Household', 'Family', 'Others'].map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold transition ${
                  category === c
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div>
            <label className="text-xs text-slate-400">Paid To / Description</label>
            <input
              type="text"
              placeholder="e.g. Carrefour, Al Qaim, DEWA..."
              value={merchantOrRecipient}
              onChange={e => handleMerchantChange(e.target.value)}
              className="w-full mt-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 flex items-center space-x-1">
                <Phone className="h-3 w-3 text-emerald-400" />
                <span>Phone (optional)</span>
              </label>
              <input
                type="text"
                placeholder="03xxxxxxxxx"
                value={beneficiaryPhone}
                onChange={e => setBeneficiaryPhone(e.target.value)}
                className="w-full mt-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-emerald-300 font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 flex items-center space-x-1">
                <CreditCard className="h-3 w-3 text-cyan-400" />
                <span>Note (optional)</span>
              </label>
              <input
                type="text"
                placeholder="Optional note..."
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full mt-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              />
            </div>
          </div>

          {/* Grocery List / Itemized Notes & Invoice / Receipt Attachments */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
            <div>
              <label className="text-xs text-slate-300 font-semibold flex items-center space-x-1.5 mb-1">
                <ListChecks className="h-3.5 w-3.5 text-emerald-400" />
                <span>Grocery List / Invoice Items (searchable)</span>
              </label>
              <textarea
                rows={2}
                placeholder="e.g. Milk 2L, Bread, Eggs 30pcs, Chicken, Rice 5kg..."
                value={itemizedList}
                onChange={e => setItemizedList(e.target.value)}
                className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300 font-semibold flex items-center space-x-1.5">
                  <Paperclip className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Invoices, Receipts &amp; Files ({attachments.length})</span>
                </span>
                <label className="cursor-pointer px-2.5 py-1 bg-cyan-950/80 hover:bg-cyan-900/80 text-cyan-200 border border-cyan-800/60 rounded-lg text-[11px] font-semibold transition">
                  <span>{isUploadingFile ? 'Saving...' : '+ Attach Photo / PDF / File'}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf,.txt,.csv,.doc,.docx,.xls,.xlsx"
                    onChange={handleAttachFiles}
                    className="hidden"
                  />
                </label>
              </div>

              {attachments.length > 0 && (
                <div className="mt-2 space-y-1">
                  {attachments.map(att => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1 bg-slate-900 border border-slate-800 rounded-lg text-[11px]"
                    >
                      <span className="text-slate-200 truncate">{att.name}</span>
                      <button
                        type="button"
                        onClick={() => void handleRemoveAttachment(att.id)}
                        className="text-slate-400 hover:text-rose-400 p-0.5 shrink-0"
                        title="Remove attachment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Khums Payment & Surplus Impact */}
          <div className="bg-purple-950/30 border border-purple-800/50 rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center space-x-2 text-xs text-purple-200 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={isKhumsPayment}
                  onChange={e => setIsKhumsPayment(e.target.checked)}
                  className="rounded border-purple-700 bg-slate-900 text-purple-500"
                />
                <Scale className="h-3.5 w-3.5 text-purple-400" />
                <span>Count as Khums Payment (updates Remaining Due)</span>
              </label>
              {isKhumsPayment && (
                <select
                  value={khumsCycleYear}
                  onChange={e => setKhumsCycleYear(Number(e.target.value))}
                  className="px-2 py-1 bg-slate-950 border border-purple-700 rounded-lg text-[11px] text-purple-200 font-semibold"
                >
                  {availableKhumsYears.map(y => (
                    <option key={y} value={y}>
                      Khums {y}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {!isKhumsPayment && (
              <p className="text-[11px] text-slate-400">
                {(() => {
                  const targetAcc = accounts.find(
                    a => a.id === (type === 'INCOME' ? destinationAccountId : sourceAccountId)
                  );
                  if (targetAcc?.isCustodial || targetAcc?.isKhumsExempt) {
                    return 'Selected account is Custodial / Khums-exempt — excluded from year-end Khums surplus.';
                  }
                  return `Automatically affects year-end Khumsable savings (${type === 'INCOME' ? '+increases' : '−reduces'} surplus).`;
                })()}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800">
            {editingTransaction ? (
              <button
                type="button"
                onClick={async () => {
                  if (!confirm('Delete this transaction and recalculate account balances?')) return;
                  await db.transactions.delete(editingTransaction.id);
                  if (editingTransaction.receiptBlobId) await deleteReceiptBlob(editingTransaction.receiptBlobId);
                  for (const att of editingTransaction.attachments || []) {
                    await deleteReceiptBlob(att.id);
                  }
                  const wasKhums =
                    Boolean(editingTransaction.isKhumsPayment) ||
                    (editingTransaction.category || '').toLowerCase() === 'khums';
                  if (wasKhums && editingTransaction.convertedAmountPKR > 0) {
                    const yr =
                      editingTransaction.khumsCycleYear ||
                      (editingTransaction.billingMonth && /^\d{4}$/.test(editingTransaction.billingMonth)
                        ? Number(editingTransaction.billingMonth)
                        : undefined);
                    await adjustKhumsPaymentDelta(-Number(editingTransaction.convertedAmountPKR), yr);
                  }
                  await recalculateAllAccountBalances();
                  onSuccess();
                  onClose();
                }}
                className="flex items-center space-x-1 px-3 py-2 bg-rose-950/60 hover:bg-rose-900/70 text-rose-300 border border-rose-800/60 rounded-xl text-xs font-semibold transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            ) : (
              <div />
            )}
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
