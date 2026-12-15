import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  parseSMSMessage,
  parseBulkSMSMessages
} from '../services/smsParser';
import { stageParsedResults } from '../services/magicQueue';
import {
  ParsedSMSResult,
  Account,
  Transaction,
  TransactionType,
  TransactionAttachment
} from '../types';
import {
  db,
  deleteReceiptBlob,
  learnMerchantRule,
  recalculateAllAccountBalances,
  recordCardAvailableLimit,
  saveAccountCardLast4,
  saveReceiptAttachment
} from '../db/db';
import { applyKhumsPaymentToSnapshot } from '../services/khumsEngine';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import {
  CategorySettings,
  DEFAULT_CATEGORY_SETTINGS,
  loadCategorySettings,
  saveCategorySettings,
  normalizeCategoryName
} from '../services/categoryService';
import {
  filterPaymentAccounts,
  formatAccountDisplayName,
  sortAccountsAlphabetically
} from '../services/accountDisplay';
import { ModernPicker } from './ModernPicker';
import { convertBetweenCurrencies, convertToPKR, getSupportedEntryCurrencies } from '../services/fxService';
import { formatCurrency, getLocalISODate, getLocalTimeHHMM } from '../utils/formatters';
import {
  ShieldAlert,
  X,
  Check,
  BookmarkPlus,
  Phone,
  Fuel,
  ClipboardPaste,
  Edit3,
  Inbox,
  Sparkles,
  CreditCard,
  Scale,
  Paperclip,
  Trash2,
  Camera
} from 'lucide-react';
import { CardRegistryModal } from './CardRegistryModal';

interface QuickPasteModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  initialPastedText?: string;
  onSuccess: (msg?: string) => void;
}

export const QuickPasteModal: React.FC<QuickPasteModalProps> = ({
  isOpen,
  onClose,
  accounts,
  initialPastedText = '',
  onSuccess
}) => {
  const [parsed, setParsed] = useState<ParsedSMSResult | null>(null);
  const [multiItems, setMultiItems] = useState<Array<ParsedSMSResult & { _selected: boolean; _id: string; destinationAccountId?: string }>>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [rememberCardLast4, setRememberCardLast4] = useState(true);
  const [customCardName, setCustomCardName] = useState('');
  const [saveEntryType, setSaveEntryType] = useState<'CARD' | 'BANK' | 'OTHER'>('CARD');
  const [isCardRegistryOpen, setIsCardRegistryOpen] = useState(false);
  const [quickCounterpartyAccountId, setQuickCounterpartyAccountId] = useState('');
  const [quickDestAmount, setQuickDestAmount] = useState('');
  const [isQuickDestManual, setIsQuickDestManual] = useState(false);
  const [clipboardHint, setClipboardHint] = useState<string | null>(null);
  const [categorySettings, setCategorySettings] = useState<CategorySettings>(DEFAULT_CATEGORY_SETTINGS);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastParsedTextRef = useRef<string>('');

  const supportedCurrencies = getSupportedEntryCurrencies();
  const paymentAccounts = React.useMemo(
    () => sortAccountsAlphabetically(filterPaymentAccounts(accounts)),
    [accounts]
  );

  useEffect(() => {
    loadCategorySettings().then(setCategorySettings).catch(() => {});
    const onCatsUpdated = () => {
      loadCategorySettings().then(setCategorySettings).catch(() => {});
    };
    window.addEventListener('sada-categories-updated', onCatsUpdated);
    return () => window.removeEventListener('sada-categories-updated', onCatsUpdated);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function syncQuickDest() {
      if (!parsed || isQuickDestManual) return;
      const isTransfer = parsed.direction === 'TRANSFER';
      const isCCPay = parsed.direction === 'CREDIT_CARD_PAYMENT';
      if (!isTransfer && !isCCPay) return;
      const dstId = isCCPay ? parsed.inferredAccountId : quickCounterpartyAccountId;
      const dstAcc = accounts.find(a => a.id === dstId);
      if (!dstAcc || parsed.amount <= 0) {
        if (!cancelled) setQuickDestAmount('');
        return;
      }
      if (dstAcc.currency !== parsed.currency) {
        const conv = await convertBetweenCurrencies(parsed.amount, parsed.currency, dstAcc.currency);
        if (!cancelled) setQuickDestAmount(String(conv.convertedAmount));
      } else {
        if (!cancelled) setQuickDestAmount(String(parsed.amount));
      }
    }
    syncQuickDest();
    return () => {
      cancelled = true;
    };
  }, [parsed, quickCounterpartyAccountId, accounts, isQuickDestManual]);

  const handleParse = useCallback(
    async (val: string) => {
      const trimmed = val.trim();
      lastParsedTextRef.current = val;
      if (!trimmed) {
        setParsed(null);
        setMultiItems([]);
        setIsEditing(false);
        return;
      }
      setIsProcessing(true);
      setClipboardHint(null);
      try {
        const bulk = await parseBulkSMSMessages(val, accounts);
        if (bulk.length > 1) {
          setParsed(null);
          setIsEditing(false);
          setMultiItems(
            bulk.map((item, idx) => {
              const needsDest = item.direction === 'CREDIT_CARD_PAYMENT' || item.direction === 'TRANSFER';
              const defaultDest = needsDest
                ? item.direction === 'CREDIT_CARD_PAYMENT'
                  ? accounts.find(a => a.type === 'CREDIT_CARD' && a.id !== item.inferredAccountId)?.id
                  : accounts.find(a => a.id !== item.inferredAccountId)?.id
                : undefined;
              return {
                ...item,
                _id: `multi-${idx}-${Date.now()}`,
                _selected: !item.isOTPBlocked && item.amount > 0,
                destinationAccountId: defaultDest
              };
            })
          );
        } else {
          const res = bulk[0] || (await parseSMSMessage(val, accounts));
          setMultiItems([]);
          setParsed(res);
          if (res.direction === 'CREDIT_CARD_PAYMENT') {
            const bankAcc = accounts.find(a => a.type === 'BANK' && a.id !== res.inferredAccountId && a.currency === res.currency) || accounts.find(a => a.type === 'BANK' && a.id !== res.inferredAccountId);
            setQuickCounterpartyAccountId(bankAcc?.id || '');
          } else if (res.direction === 'TRANSFER') {
            const destAcc = accounts.find(a => a.id !== res.inferredAccountId && a.currency === res.currency) || accounts.find(a => a.id !== res.inferredAccountId);
            setQuickCounterpartyAccountId(destAcc?.id || '');
          } else {
            setQuickCounterpartyAccountId('');
          }
          setRememberCardLast4(Boolean(res.cardLast4 && !res.cardLast4Matched));
          setCustomCardName('');
          setSaveEntryType(res.detectedSuffixKind || 'CARD');
          setIsEditing(!res.isOTPBlocked && (res.amount <= 0 || Boolean(res.cardLast4 && !res.cardLast4Matched)));
        }
      } catch (err) {
        console.warn('[QuickPaste] Parse failed, opening manual draft:', err);
        setMultiItems([]);
        setParsed({
          rawText: trimmed,
          isOTPBlocked: false,
          date: getLocalISODate(),
          amount: 0,
          currency: 'AED',
          direction: 'EXPENSE',
          inferredAccountId: (accounts.find(a => ['BANK', 'DIGITAL_WALLET', 'CASH', 'CREDIT_CARD'].includes(a.type)) || accounts[0])?.id,
          merchantOrRecipient: trimmed.slice(0, 45),
          category: 'Misc',
          confidence: 'LOW',
          ruleApplied: 'Manual Entry'
        });
        setIsEditing(true);
      } finally {
        setIsProcessing(false);
      }
    },
    [accounts]
  );

  // Sync DOM textarea even when Android/Samsung IME or clipboard mutates .value without firing onChange
  useEffect(() => {
    if (!isOpen) return;
    if (textareaRef.current) {
      textareaRef.current.value = initialPastedText || '';
    }
    if (initialPastedText && initialPastedText.trim()) {
      void handleParse(initialPastedText);
    } else {
      lastParsedTextRef.current = '';
      setParsed(null);
      setMultiItems([]);
      setIsEditing(false);
      setClipboardHint(null);
    }

    const timer = setInterval(() => {
      const domVal = textareaRef.current?.value ?? '';
      if (domVal !== lastParsedTextRef.current) {
        void handleParse(domVal);
      }
    }, 250);

    return () => clearInterval(timer);
  }, [isOpen, initialPastedText, handleParse]);

  const handlePasteClipboard = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          if (textareaRef.current) textareaRef.current.value = clip;
          await handleParse(clip);
          return;
        }
        setClipboardHint('Clipboard is empty. Copy your SMS first.');
        return;
      }
    } catch {
      // Clipboard read may be blocked by WebView permissions
    }
    setClipboardHint('Long-press inside the box below, tap Paste, then tap Parse SMS.');
  };

  const handleManualParseClick = () => {
    const domVal = textareaRef.current?.value ?? '';
    if (!domVal.trim()) {
      setClipboardHint('Paste or type an SMS message above first.');
      return;
    }
    void handleParse(domVal);
  };

  const handleCommit = async () => {
    if (!parsed || parsed.isOTPBlocked) return;
    if (parsed.amount <= 0 && parsed.availableLimit === undefined) return;

    try {
      if (parsed.cardLast4 && parsed.inferredAccountId && rememberCardLast4) {
        await saveAccountCardLast4(parsed.inferredAccountId, parsed.cardLast4, customCardName, saveEntryType);
      }
      if (parsed.availableLimit !== undefined) {
        await recordCardAvailableLimit({
          accountId: parsed.inferredAccountId,
          cardLast4: parsed.cardLast4,
          availableLimit: parsed.availableLimit,
          availableLimitCurrency: parsed.availableLimitCurrency || parsed.currency
        });
      }

      if (parsed.amount <= 0) {
        onSuccess(
          `Updated available limit: ${formatCurrency(parsed.availableLimit || 0, parsed.availableLimitCurrency || parsed.currency)}`
        );
        onClose();
        return;
      }

      const converted = await convertToPKR(parsed.amount, parsed.currency);
      const isTransfer = parsed.direction === 'TRANSFER';
      const isCCPay = parsed.direction === 'CREDIT_CARD_PAYMENT';
      const isIncome = parsed.direction === 'INCOME';
      const countsAsKhums =
        Boolean(parsed.isKhumsPayment) || parsed.category.toLowerCase() === 'khums';

      const sourceAccountId = isIncome
        ? undefined
        : isCCPay
        ? quickCounterpartyAccountId || undefined
        : parsed.inferredAccountId;
      const destinationAccountId = isIncome || isCCPay
        ? parsed.inferredAccountId
        : isTransfer
        ? quickCounterpartyAccountId || undefined
        : undefined;
      const parsedQuickDest = parseFloat(quickDestAmount);
      const destinationAmount =
        (isTransfer || isCCPay) && destinationAccountId && !isNaN(parsedQuickDest) && parsedQuickDest > 0
          ? Math.round(parsedQuickDest * 100) / 100
          : undefined;

      const tx: Transaction = {
        id: `quick-sms-${Date.now()}`,
        date: parsed.date,
        transactionTime: parsed.transactionTime || getLocalTimeHHMM(),
        type: parsed.direction,
        amount: parsed.amount,
        currency: parsed.currency,
        convertedAmountPKR: converted.amountPKR,
        fxRateUsed: converted.fxRate,
        category: countsAsKhums ? 'Khums' : normalizeCategoryName(parsed.category),
        subCategory: parsed.subCategory,
        merchantOrRecipient: parsed.merchantOrRecipient,
        sourceAccountId,
        destinationAccountId,
        destinationAmount,
        beneficiaryPhone: parsed.beneficiaryPhone,
        paymentChannel: parsed.paymentChannel,
        cardLast4: parsed.cardLast4,
        fuelDetails: parsed.fuelDetails,
        description: `Quick paste from SMS: ${parsed.merchantOrRecipient}`,
        rawSms: parsed.rawText,
        itemizedList: parsed.itemizedList?.trim() || undefined,
        attachments: parsed.attachments && parsed.attachments.length > 0 ? parsed.attachments : undefined,
        receiptBlobId: parsed.attachments?.[0]?.id,
        status: 'CONFIRMED',
        sourceChannel: 'SMS',
        isKhumsPayment: countsAsKhums || undefined
      };

      await db.transactions.add(tx);
      await recalculateAllAccountBalances();
      pushTransactionToGoogleSheet(tx, 'ADD').catch(() => {});
      if (countsAsKhums) {
        await applyKhumsPaymentToSnapshot(converted.amountPKR);
      }
      onSuccess(`Posted ${formatCurrency(parsed.amount, parsed.currency)} to Ledger!`);
      onClose();
    } catch (err: any) {
      setClipboardHint(err?.message || 'Could not save transaction. Check fields and retry.');
    }
  };

  const handleSaveToReviewQueue = () => {
    if (!parsed || parsed.isOTPBlocked) return;
    stageParsedResults([parsed], 'MANUAL_PASTE');
    onSuccess('Saved SMS to Auto-SMS Review Queue (awaiting confirmation).');
    onClose();
  };

  const handleLearn = async () => {
    if (!parsed) return;
    await learnMerchantRule(
      parsed.merchantOrRecipient,
      parsed.category,
      parsed.subCategory,
      parsed.inferredAccountId
    );
    setClipboardHint(`Saved rule: "${parsed.merchantOrRecipient}" -> ${parsed.category}`);
  };

  if (!isOpen) return null;

  return (
    <div className="sada-sheet-overlay">
      <div className="sada-sheet-card bg-slate-900 border border-slate-800 max-w-lg p-5 sm:p-6 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center space-x-2">
            <ClipboardPaste className="h-5 w-5 text-emerald-400" />
            <h3 className="text-base font-bold text-white tracking-tight">
              Quick Paste SMS / Receipt
            </h3>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Input box */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <label className="text-xs text-slate-400">Paste bank SMS text:</label>
            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => void handlePasteClipboard()}
                className="flex items-center space-x-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 rounded-lg text-[11px] font-semibold"
              >
                <ClipboardPaste className="h-3 w-3" />
                <span>Paste Clipboard</span>
              </button>
              <button
                type="button"
                onClick={handleManualParseClick}
                className="flex items-center space-x-1 px-2.5 py-1 bg-emerald-700/80 hover:bg-emerald-600 text-white border border-emerald-600 rounded-lg text-[11px] font-semibold"
              >
                <Sparkles className="h-3 w-3" />
                <span>Parse SMS</span>
              </button>
            </div>
          </div>
          <textarea
            ref={textareaRef}
            rows={3}
            placeholder="Paste 1 or more lines/SMS (e.g. 'Switch Cashback 110 AED groceries' on line 1, 'Amazon 76.83 AED' on line 2)..."
            defaultValue={initialPastedText}
            onInput={e => void handleParse((e.target as HTMLTextAreaElement).value)}
            onChange={e => void handleParse(e.target.value)}
            onPaste={() => setTimeout(() => void handleParse(textareaRef.current?.value ?? ''), 40)}
            onCompositionEnd={() => void handleParse(textareaRef.current?.value ?? '')}
            className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
          />
          {clipboardHint && <p className="text-[11px] text-amber-300">{clipboardHint}</p>}
          {isProcessing && <p className="text-[11px] text-emerald-400">Parsing text...</p>}
        </div>

        {/* Multi-Item Suggestions List (when 2+ entries are recognized) */}
        {multiItems.length > 1 && (
          <div className="bg-slate-950/90 border border-emerald-700/50 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-300">
                Recognized {multiItems.length} Entries — Review &amp; Save
              </span>
              <span className="text-[11px] text-slate-400">
                {multiItems.filter(i => i._selected && !i.isOTPBlocked && i.amount > 0).length} selected
              </span>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {multiItems.map((item, idx) => (
                <div
                  key={item._id}
                  className={`p-2.5 rounded-lg border text-xs space-y-2 ${
                    item.isOTPBlocked
                      ? 'bg-rose-950/30 border-rose-800/50 opacity-60'
                      : item._selected
                      ? 'bg-slate-900 border-emerald-700/40'
                      : 'bg-slate-900/50 border-slate-800 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center space-x-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={item.isOTPBlocked}
                        checked={item._selected}
                        onChange={e =>
                          setMultiItems(prev =>
                            prev.map((m, i) => (i === idx ? { ...m, _selected: e.target.checked } : m))
                          )
                        }
                        className="rounded border-slate-700 bg-slate-950 text-emerald-500"
                      />
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        #{idx + 1} {item.isOTPBlocked ? 'OTP BLOCKED' : item.direction.replace(/_/g, ' ')}
                      </span>
                    </label>
                    <input
                      type="date"
                      value={item.date}
                      onChange={e =>
                        setMultiItems(prev =>
                          prev.map((m, i) => (i === idx ? { ...m, date: e.target.value } : m))
                        )
                      }
                      className="px-1.5 py-0.5 bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-300 font-mono"
                    />
                  </div>
                  {!item.isOTPBlocked && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      <input
                        type="text"
                        value={item.merchantOrRecipient || ''}
                        onChange={e =>
                          setMultiItems(prev =>
                            prev.map((m, i) => (i === idx ? { ...m, merchantOrRecipient: e.target.value } : m))
                          )
                        }
                        placeholder="Merchant / Note"
                        className="col-span-2 px-2 py-1 bg-slate-950 border border-slate-800 rounded text-[11px] text-white"
                      />
                      <div className="flex space-x-1">
                        <input
                          type="number"
                          step="0.01"
                          value={item.amount || ''}
                          onChange={e =>
                            setMultiItems(prev =>
                              prev.map((m, i) => (i === idx ? { ...m, amount: parseFloat(e.target.value) || 0 } : m))
                            )
                          }
                          className="w-full px-2 py-1 bg-slate-950 border border-slate-800 rounded text-[11px] text-white font-mono"
                        />
                        <select
                          value={item.currency}
                          onChange={e =>
                            setMultiItems(prev =>
                              prev.map((m, i) => (i === idx ? { ...m, currency: e.target.value as any } : m))
                            )
                          }
                          className="px-1 py-1 bg-slate-950 border border-slate-800 rounded text-[11px] text-white font-mono"
                        >
                          {supportedCurrencies.map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                      <ModernPicker
                        title={
                          item.direction === 'CREDIT_CARD_PAYMENT'
                            ? 'Credit Card Paid (To)'
                            : item.direction === 'TRANSFER'
                            ? 'From Source Account'
                            : 'Select Account / Card'
                        }
                        ariaLabel={`Batch Item ${idx + 1} Account`}
                        value={item.inferredAccountId || paymentAccounts[0]?.id || ''}
                        options={paymentAccounts.map(a => ({
                          value: a.id,
                          label: `${formatAccountDisplayName(a)} (${a.currency})`
                        }))}
                        onChange={val =>
                          setMultiItems(prev =>
                            prev.map((m, i) => (i === idx ? { ...m, inferredAccountId: val } : m))
                          )
                        }
                        className="!px-2 !py-1 !bg-slate-950 !border-slate-800 !rounded !text-[11px]"
                      />
                      {(item.direction === 'CREDIT_CARD_PAYMENT' || item.direction === 'TRANSFER') && (
                        <div className="col-span-2 sm:col-span-4">
                          <ModernPicker
                            title={item.direction === 'CREDIT_CARD_PAYMENT' ? 'To Credit Card' : 'To Destination Account'}
                            ariaLabel={`Batch Item ${idx + 1} Destination`}
                            value={item.destinationAccountId || ''}
                            placeholder={item.direction === 'CREDIT_CARD_PAYMENT' ? 'To Credit Card...' : 'To Destination Account...'}
                            options={paymentAccounts
                              .filter(a => a.id !== item.inferredAccountId)
                              .map(a => ({
                                value: a.id,
                                label: `${formatAccountDisplayName(a)} (${a.currency})`
                              }))}
                            onChange={val =>
                              setMultiItems(prev =>
                                prev.map((m, i) => (i === idx ? { ...m, destinationAccountId: val } : m))
                              )
                            }
                            className="!px-2 !py-1 !bg-slate-950 !border-emerald-700/50 !rounded !text-[11px] !text-emerald-200"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const valid = multiItems.filter(i => !i.isOTPBlocked);
                  const { added } = stageParsedResults(valid, 'MANUAL_PASTE');
                  onSuccess(`Staged ${added.length} item(s) in Magic Inbox.`);
                  onClose();
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold"
              >
                Stage to Magic Inbox
              </button>
              <button
                type="button"
                onClick={async () => {
                  const toSave = multiItems.filter(i => i._selected && !i.isOTPBlocked && i.amount > 0);
                  if (toSave.length === 0) return;
                  for (let i = 0; i < toSave.length; i++) {
                    const item = toSave[i];
                    const conv = await convertToPKR(item.amount, item.currency);
                    const accId = item.inferredAccountId || accounts[0]?.id;
                    const isTwoSided = item.direction === 'CREDIT_CARD_PAYMENT' || item.direction === 'TRANSFER';
                    const destId = isTwoSided
                      ? item.destinationAccountId || accounts.find(a => a.id !== accId)?.id
                      : item.direction === 'INCOME'
                      ? accId
                      : undefined;
                    const tx: Transaction = {
                      id: `quick-multi-${Date.now()}-${i}`,
                      date: item.date || getLocalISODate(),
                      transactionTime: item.transactionTime || getLocalTimeHHMM(),
                      type: item.direction,
                      amount: item.amount,
                      currency: item.currency,
                      convertedAmountPKR: conv.amountPKR,
                      fxRateUsed: conv.fxRate,
                      category:
                        item.direction === 'CREDIT_CARD_PAYMENT'
                          ? 'Credit Card Payment'
                          : item.direction === 'TRANSFER'
                          ? 'Transfer'
                          : normalizeCategoryName(item.category),
                      subCategory: item.subCategory,
                      merchantOrRecipient: item.merchantOrRecipient || 'Quick Entry',
                      sourceAccountId: item.direction === 'INCOME' ? undefined : accId,
                      destinationAccountId: destId,
                      cardLast4: item.cardLast4,
                      description: `Smart Text Entry: ${item.rawText}`,
                      rawSms: item.rawText,
                      status: 'CONFIRMED',
                      sourceChannel: 'SMS'
                    };
                    await db.transactions.add(tx);
                    pushTransactionToGoogleSheet(tx, 'ADD').catch(() => {});
                  }
                  await recalculateAllAccountBalances();
                  onSuccess(`Saved ${toSave.length} transaction(s) to Ledger!`);
                  onClose();
                }}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold shadow-md"
              >
                Save Selected ({multiItems.filter(i => i._selected && !i.isOTPBlocked && i.amount > 0).length})
              </button>
            </div>
          </div>
        )}

        {/* OTP Blocked Warning */}
        {parsed?.isOTPBlocked && (
          <div className="p-4 bg-rose-950/40 border border-rose-800 rounded-xl space-y-2">
            <div className="flex items-center space-x-2 text-rose-300 font-bold text-xs">
              <ShieldAlert className="h-4 w-4 text-rose-400" />
              <span>OTP SECURITY FIREWALL INTERCEPTED</span>
            </div>
            <p className="text-xs text-rose-200/90 font-mono">{parsed.blockedReason}</p>
          </div>
        )}

        {/* Parsed Result Preview & Inline Editor */}
        {parsed && !parsed.isOTPBlocked && (
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                    {parsed.direction.replace(/_/g, ' ')}
                  </span>
                  {parsed.cardLast4 && (
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                        parsed.cardLast4Matched
                          ? 'bg-cyan-950 text-cyan-300 border-cyan-800'
                          : 'bg-amber-950 text-amber-300 border-amber-700'
                      }`}
                    >
                      *{parsed.cardLast4}{' '}
                      {parsed.cardLast4Matched ? '(Matched)' : '(Select Card)'}
                    </span>
                  )}
                  {parsed.amount <= 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700">
                      Enter Amount
                    </span>
                  )}
                  {parsed.cardLast4 && (
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                        parsed.cardLast4Matched
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                          : 'bg-amber-950 text-amber-300 border-amber-700'
                      }`}
                    >
                      {parsed.cardLast4Matched
                        ? `Card *${parsed.cardLast4} Linked`
                        : `Card *${parsed.cardLast4} (Pick Card)`}
                    </span>
                  )}
                </div>
                <h4 className="text-base font-bold text-white mt-1 truncate">
                  {parsed.merchantOrRecipient}
                </h4>
              </div>

              <div className="text-right shrink-0">
                <div className="text-xl font-black text-white font-mono">
                  {formatCurrency(parsed.amount, parsed.currency)}
                </div>
                <span className="text-[10px] text-slate-400 font-mono">{parsed.currency}</span>
              </div>
            </div>

            {isEditing ? (
              <div className="space-y-2 pt-2 border-t border-slate-800 text-xs">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">1. Income or Expense?</label>
                  <div className="grid grid-cols-5 gap-1 bg-slate-900 p-1 rounded-lg border border-slate-700">
                    {(
                      [
                        { id: 'INCOME', label: '+ Income' },
                        { id: 'EXPENSE', label: '− Expense' },
                        { id: 'CREDIT_CARD_SWIPE', label: 'CC Swipe' },
                        { id: 'CREDIT_CARD_PAYMENT', label: 'CC Pay' },
                        { id: 'TRANSFER', label: 'Transfer' }
                      ] as const
                    ).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setParsed({ ...parsed, direction: opt.id })}
                        className={`py-1 rounded text-[10px] font-semibold transition ${
                          parsed.direction === opt.id
                            ? opt.id === 'INCOME' || opt.id === 'CREDIT_CARD_PAYMENT'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-rose-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Amount</label>
                    <input
                      type="number"
                      step="any"
                      value={parsed.amount || ''}
                      placeholder="0.00"
                      onChange={e =>
                        setParsed({ ...parsed, amount: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Currency</label>
                    <select
                      value={parsed.currency}
                      onChange={e => setParsed({ ...parsed, currency: e.target.value })}
                      className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white"
                    >
                      {supportedCurrencies.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Date</label>
                    <input
                      type="date"
                      value={parsed.date}
                      onChange={e => setParsed({ ...parsed, date: e.target.value })}
                      className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">
                      {parsed.direction === 'TRANSFER'
                        ? 'From Source Account'
                        : parsed.direction === 'CREDIT_CARD_PAYMENT'
                        ? 'Credit Card Paid (To)'
                        : parsed.direction === 'INCOME'
                        ? 'Deposited Into Account'
                        : 'Account / Card'}
                    </label>
                    <ModernPicker
                      title={
                        parsed.direction === 'TRANSFER'
                          ? 'From Source Account'
                          : parsed.direction === 'CREDIT_CARD_PAYMENT'
                          ? 'Credit Card Paid (To)'
                          : parsed.direction === 'INCOME'
                          ? 'Deposited Into Account'
                          : 'Select Account / Card'
                      }
                      ariaLabel="Account or Card Picker"
                      value={parsed.inferredAccountId || ''}
                      options={(parsed.direction === 'CREDIT_CARD_SWIPE' || parsed.direction === 'CREDIT_CARD_PAYMENT'
                        ? [
                            ...paymentAccounts.filter(a => a.type === 'CREDIT_CARD'),
                            ...paymentAccounts.filter(a => a.type !== 'CREDIT_CARD')
                          ]
                        : paymentAccounts
                      ).map(a => ({
                        value: a.id,
                        label: `${formatAccountDisplayName(a)}${a.cardLast4 ? ` (*${a.cardLast4})` : ''} (${a.currency})`
                      }))}
                      onChange={val => {
                        setParsed({ ...parsed, inferredAccountId: val });
                        if (parsed.cardLast4) setRememberCardLast4(true);
                      }}
                      className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg"
                    />
                  </div>
                  {(parsed.direction === 'TRANSFER' || parsed.direction === 'CREDIT_CARD_PAYMENT') ? (
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-1">
                        {parsed.direction === 'TRANSFER' ? 'To Destination Account' : 'Paid From Bank (Optional)'}
                      </label>
                      <ModernPicker
                        title={parsed.direction === 'TRANSFER' ? 'To Destination Account' : 'Paid From Bank'}
                        ariaLabel="Counterparty Account Picker"
                        value={quickCounterpartyAccountId}
                        placeholder="Select Account..."
                        options={[
                          { value: '', label: 'Select Account...' },
                          ...paymentAccounts.map(a => ({
                            value: a.id,
                            label: `${formatAccountDisplayName(a)} (${a.currency})`
                          }))
                        ]}
                        onChange={val => setQuickCounterpartyAccountId(val)}
                        className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="text-[10px] text-slate-400 block mb-1">Category</label>
                      <ModernPicker
                        title="Select Category"
                        ariaLabel="Category Picker"
                        value={normalizeCategoryName(parsed.category)}
                        options={Array.from(
                          new Set([
                            ...(parsed.direction === 'INCOME'
                              ? categorySettings.incomeCategories
                              : categorySettings.expenseCategories),
                            ...(parsed.category ? [normalizeCategoryName(parsed.category)] : [])
                          ])
                        ).map(cat => ({ value: cat, label: cat }))}
                        onChange={val => setParsed({ ...parsed, category: val })}
                        allowAddNew
                        addNewLabel="Add new category"
                        onAddNew={async val => {
                          const trimmed = normalizeCategoryName(val);
                          if (!trimmed) return;
                          const isInc = parsed.direction === 'INCOME';
                          const next: CategorySettings = {
                            ...categorySettings,
                            expenseCategories: isInc
                              ? categorySettings.expenseCategories
                              : Array.from(new Set([...categorySettings.expenseCategories, trimmed])),
                            incomeCategories: isInc
                              ? Array.from(new Set([...categorySettings.incomeCategories, trimmed]))
                              : categorySettings.incomeCategories
                          };
                          setCategorySettings(next);
                          await saveCategorySettings(next);
                        }}
                        className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg"
                      />
                    </div>
                  )}
                </div>

                {(() => {
                  const isTransfer = parsed.direction === 'TRANSFER';
                  const isCCPay = parsed.direction === 'CREDIT_CARD_PAYMENT';
                  if (!isTransfer && !isCCPay) return null;
                  const srcAcc = accounts.find(a => a.id === (isCCPay ? quickCounterpartyAccountId : parsed.inferredAccountId));
                  const dstAcc = accounts.find(a => a.id === (isCCPay ? parsed.inferredAccountId : quickCounterpartyAccountId));
                  if (!dstAcc || ((srcAcc?.currency || parsed.currency) === dstAcc.currency && parsed.currency === dstAcc.currency)) {
                    return null;
                  }
                  return (
                    <div className="bg-cyan-950/30 border border-cyan-800/50 rounded-lg p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-cyan-200 font-semibold">
                          Credited in {dstAcc.name} ({dstAcc.currency})
                        </span>
                        {isQuickDestManual && (
                          <button
                            type="button"
                            onClick={() => setIsQuickDestManual(false)}
                            className="text-[10px] text-cyan-300 hover:text-white underline"
                          >
                            Reset Auto FX
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        value={quickDestAmount}
                        onChange={e => {
                          setQuickDestAmount(e.target.value);
                          setIsQuickDestManual(true);
                        }}
                        placeholder={`Amount in ${dstAcc.currency}`}
                        className="w-full px-2.5 py-1 bg-slate-900 border border-cyan-700/60 rounded-lg text-xs font-mono text-white"
                      />
                    </div>
                  );
                })()}

                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Merchant / Payee</label>
                  <input
                    type="text"
                    value={parsed.merchantOrRecipient}
                    onChange={e => setParsed({ ...parsed, merchantOrRecipient: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  />
                </div>

                {parsed.cardLast4 && parsed.inferredAccountId && (
                  <div className="space-y-2 bg-slate-900/90 border border-slate-700/80 rounded-lg p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      {parsed.cardLast4Matched ? (
                        <span className="text-emerald-300 font-semibold">
                          Matched: {parsed.matchedCardName || `Card *${parsed.cardLast4}`} (*{parsed.cardLast4})
                        </span>
                      ) : (
                        <span className="text-amber-300 font-semibold">
                          New {parsed.detectedSuffixKind === 'BANK' ? 'bank account' : 'card/account'} *{parsed.cardLast4} detected — not in Registry yet
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsCardRegistryOpen(true)}
                        className="text-cyan-400 hover:text-cyan-300 font-semibold flex items-center space-x-1"
                      >
                        <CreditCard className="h-3 w-3" />
                        <span>Registry</span>
                      </button>
                    </div>
                    <label className="flex items-center space-x-2 text-[11px] text-cyan-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberCardLast4}
                        onChange={e => setRememberCardLast4(e.target.checked)}
                        className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                      />
                      <span>
                        Remember <strong>*{parsed.cardLast4}</strong> for{' '}
                        <strong>
                          {accounts.find(a => a.id === parsed.inferredAccountId)?.name ||
                            parsed.inferredAccountId}
                        </strong>
                      </span>
                    </label>
                    {rememberCardLast4 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[10px]">
                          <span className="text-slate-400">Save as:</span>
                          {(
                            [
                              { id: 'CARD', label: 'Card' },
                              { id: 'BANK', label: 'Bank Account' },
                              { id: 'OTHER', label: 'Others' }
                            ] as const
                          ).map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setSaveEntryType(opt.id)}
                              className={`px-2 py-0.5 rounded font-semibold transition ${
                                saveEntryType === opt.id
                                  ? 'bg-cyan-600 text-white'
                                  : 'bg-slate-950 text-slate-400 border border-slate-700 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {parsed.isNewCardDetected && (
                          <input
                            type="text"
                            value={customCardName}
                            onChange={e => setCustomCardName(e.target.value)}
                            placeholder={
                              saveEntryType === 'BANK'
                                ? 'Bank account name (e.g. Al Habib Savings PKR)'
                                : saveEntryType === 'OTHER'
                                ? 'Custom label / wallet name'
                                : 'Card name (e.g. ENBD Noon One Visa)'
                            }
                            className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-[11px] text-white"
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-slate-900/80 border border-slate-700/80 rounded-lg p-2 space-y-1.5">
                  <textarea
                    rows={2}
                    value={parsed.itemizedList || ''}
                    onChange={e => setParsed({ ...parsed, itemizedList: e.target.value })}
                    placeholder="Grocery list / invoice items (optional)..."
                    className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded text-[11px] text-white"
                  />
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400 flex items-center space-x-1">
                      <Paperclip className="h-3 w-3 text-cyan-400" />
                      <span>Attachments ({parsed.attachments?.length || 0})</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <label className="cursor-pointer px-2 py-0.5 bg-emerald-950 hover:bg-emerald-900 text-emerald-200 border border-emerald-800/60 rounded text-[10px] font-semibold inline-flex items-center gap-1">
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
                            setParsed(prev =>
                              prev ? { ...prev, attachments: [...(prev.attachments || []), ...added] } : prev
                            );
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <label className="cursor-pointer px-2 py-0.5 bg-cyan-950 hover:bg-cyan-900 text-cyan-200 border border-cyan-800/60 rounded text-[10px] font-semibold">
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
                            setParsed(prev =>
                              prev ? { ...prev, attachments: [...(prev.attachments || []), ...added] } : prev
                            );
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  {parsed.attachments && parsed.attachments.length > 0 && (
                    <div className="space-y-1">
                      {parsed.attachments.map(att => (
                        <div key={att.id} className="flex items-center justify-between text-[10px] bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                          <span className="text-slate-200 truncate">{att.name}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteReceiptBlob(att.id);
                              setParsed(prev =>
                                prev
                                  ? {
                                      ...prev,
                                      attachments: (prev.attachments || []).filter(a => a.id !== att.id)
                                    }
                                  : prev
                              );
                            }}
                            className="text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {(parsed.direction === 'EXPENSE' || parsed.direction === 'CREDIT_CARD_SWIPE') && (
                  <label className="flex items-center space-x-2 text-[11px] text-purple-200 bg-purple-950/30 border border-purple-800/50 rounded-lg px-2.5 py-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(parsed.isKhumsPayment) || parsed.category.toLowerCase() === 'khums'}
                      onChange={e =>
                        setParsed({
                          ...parsed,
                          isKhumsPayment: e.target.checked,
                          category: e.target.checked ? 'Khums' : parsed.category
                        })
                      }
                      className="rounded border-purple-700 bg-slate-900 text-purple-500"
                    />
                    <Scale className="h-3.5 w-3.5 text-purple-400" />
                    <span>Count as Khums Payment (updates Remaining Due)</span>
                  </label>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-1 border-t border-slate-800/60">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500">Account:</span>
                    <div className="text-slate-300 truncate">
                      {accounts.find(a => a.id === parsed.inferredAccountId)?.name ||
                        parsed.inferredAccountId}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">Category:</span>
                    <div className="text-emerald-400 truncate">{parsed.category}</div>
                  </div>
                </div>
                {(() => {
                  const acc = accounts.find(a => a.id === parsed.inferredAccountId);
                  if (!acc || acc.currency !== parsed.currency || parsed.amount <= 0) return null;
                  const prev = acc.currentBalance || 0;
                  const delta =
                    parsed.direction === 'INCOME' || parsed.direction === 'CREDIT_CARD_PAYMENT'
                      ? parsed.amount
                      : -parsed.amount;
                  const next = Math.round((prev + delta) * 100) / 100;
                  return (
                    <div className="flex items-center justify-between text-[11px] font-mono bg-slate-900/70 px-2.5 py-1 rounded border border-slate-800">
                      <span className="text-slate-400">Prev: {formatCurrency(prev, acc.currency)}</span>
                      <span className={delta >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        New: {formatCurrency(next, acc.currency)}
                      </span>
                    </div>
                  );
                })()}
                {parsed.cardLast4 && (
                  <div
                    className={`flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg border ${
                      parsed.cardLast4Matched
                        ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-300'
                        : 'bg-amber-950/40 border-amber-700/60 text-amber-300'
                    }`}
                  >
                    <span>
                      {parsed.cardLast4Matched
                        ? `${parsed.detectedSuffixKind === 'BANK' ? 'Account' : parsed.detectedSuffixKind === 'OTHER' ? 'Ref' : 'Card'} *${parsed.cardLast4} → ${parsed.matchedCardName || 'Matched'}`
                        : `New ${parsed.detectedSuffixKind === 'BANK' ? 'bank account' : 'card/account'} *${parsed.cardLast4} detected — tap Edit to assign or open Registry`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsCardRegistryOpen(true)}
                      className="text-cyan-300 hover:text-cyan-200 font-semibold ml-2 shrink-0"
                    >
                      Cards
                    </button>
                  </div>
                )}
                <div className="bg-slate-900/80 border border-slate-700/80 rounded-lg p-2 space-y-1.5">
                  <textarea
                    rows={2}
                    value={parsed.itemizedList || ''}
                    onChange={e => setParsed({ ...parsed, itemizedList: e.target.value })}
                    placeholder="Grocery list / invoice items (optional)..."
                    className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded text-[11px] text-white"
                  />
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400 flex items-center space-x-1">
                      <Paperclip className="h-3 w-3 text-cyan-400" />
                      <span>Attachments ({parsed.attachments?.length || 0})</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <label className="cursor-pointer px-2 py-0.5 bg-emerald-950 hover:bg-emerald-900 text-emerald-200 border border-emerald-800/60 rounded text-[10px] font-semibold inline-flex items-center gap-1">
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
                            setParsed(prev =>
                              prev ? { ...prev, attachments: [...(prev.attachments || []), ...added] } : prev
                            );
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <label className="cursor-pointer px-2 py-0.5 bg-cyan-950 hover:bg-cyan-900 text-cyan-200 border border-cyan-800/60 rounded text-[10px] font-semibold">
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
                            setParsed(prev =>
                              prev ? { ...prev, attachments: [...(prev.attachments || []), ...added] } : prev
                            );
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  {parsed.attachments && parsed.attachments.length > 0 && (
                    <div className="space-y-1">
                      {parsed.attachments.map(att => (
                        <div key={att.id} className="flex items-center justify-between text-[10px] bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                          <span className="text-slate-200 truncate">{att.name}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteReceiptBlob(att.id);
                              setParsed(prev =>
                                prev
                                  ? {
                                      ...prev,
                                      attachments: (prev.attachments || []).filter(a => a.id !== att.id)
                                    }
                                  : prev
                              );
                            }}
                            className="text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {(parsed.direction === 'EXPENSE' || parsed.direction === 'CREDIT_CARD_SWIPE') && (
                  <label className="flex items-center space-x-2 text-[11px] text-purple-200 bg-purple-950/30 border border-purple-800/50 rounded-lg px-2.5 py-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(parsed.isKhumsPayment) || parsed.category.toLowerCase() === 'khums'}
                      onChange={e =>
                        setParsed({
                          ...parsed,
                          isKhumsPayment: e.target.checked,
                          category: e.target.checked ? 'Khums' : parsed.category
                        })
                      }
                      className="rounded border-purple-700 bg-slate-900 text-purple-500"
                    />
                    <Scale className="h-3.5 w-3.5 text-purple-400" />
                    <span>Count as Khums Payment (updates Remaining Due)</span>
                  </label>
                )}
              </div>
            )}

            {(parsed.beneficiaryPhone || parsed.fuelDetails || parsed.availableLimit !== undefined) && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {parsed.availableLimit !== undefined && (
                  <span className="text-[10px] text-cyan-300 font-mono flex items-center bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-800">
                    <CreditCard className="h-3 w-3 mr-1" />
                    Avail Limit: {formatCurrency(parsed.availableLimit, parsed.availableLimitCurrency || parsed.currency)}
                  </span>
                )}
                {parsed.beneficiaryPhone && (
                  <span className="text-[10px] text-emerald-400 font-mono flex items-center bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-800">
                    <Phone className="h-3 w-3 mr-1" />
                    {parsed.beneficiaryPhone}
                  </span>
                )}
                {parsed.fuelDetails && (
                  <span className="text-[10px] text-amber-300 font-mono flex items-center bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-800">
                    <Fuel className="h-3 w-3 mr-1 text-amber-400" />
                    {parsed.fuelDetails.liters ? `${parsed.fuelDetails.liters}L` : 'Fuel'}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          {parsed && !parsed.isOTPBlocked && (
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => setIsEditing(e => !e)}
                className="flex items-center space-x-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded-lg text-xs font-semibold"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{isEditing ? 'Hide Edit' : 'Edit'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleLearn()}
                className="flex items-center space-x-1 text-xs text-slate-400 hover:text-emerald-400 transition"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Always map</span>
              </button>
            </div>
          )}

          <div className="flex items-center space-x-2 ml-auto">
            {parsed && !parsed.isOTPBlocked && (
              <button
                type="button"
                onClick={handleSaveToReviewQueue}
                className="flex items-center space-x-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold"
                title="Save in Magic Inbox temporary queue to review later"
              >
                <Inbox className="h-3.5 w-3.5 text-emerald-400" />
                <span>Stage</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCommit}
              disabled={!parsed || parsed.isOTPBlocked || (parsed.amount <= 0 && parsed.availableLimit === undefined)}
              className="flex items-center space-x-1 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold transition"
            >
              <Check className="h-3.5 w-3.5" />
              <span>
                {parsed && parsed.amount <= 0 && parsed.availableLimit !== undefined
                  ? 'Save Card Limit'
                  : 'Record to Ledger'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <CardRegistryModal
        isOpen={isCardRegistryOpen}
        onClose={() => {
          setIsCardRegistryOpen(false);
          if (lastParsedTextRef.current) {
            void handleParse(lastParsedTextRef.current);
          }
        }}
        accounts={accounts}
        initialFilterLast4={parsed?.cardLast4}
      />
    </div>
  );
};
