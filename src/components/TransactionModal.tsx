import React, { useState, useEffect } from 'react';
import {
  Account,
  AccountType,
  CardMapping,
  Currency,
  TransactionType,
  Transaction,
  TransactionAttachment,
  FXRate,
  RosterItem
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
import { formatCurrency, getLocalISODate, getLocalTimeHHMM, getLocalYearMonth } from '../utils/formatters';
import { createNewAccount, db, deleteReceiptBlob, recalculateAllAccountBalances, saveReceiptAttachment } from '../db/db';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { ModernPicker } from './ModernPicker';
import {
  adjustKhumsPaymentDelta,
  applyKhumsPaymentToSnapshot,
  getDefaultKhumsPaymentYear
} from '../services/khumsEngine';
import { validateTransactionSafeguard, pushAppNotification } from '../services/syncGuard';
import { deleteTransactionWithHistory, recordTransactionRevision } from '../services/transactionLifecycle';
import { promoteTransactionToMonthlyRoster, syncActiveSponsorshipsToRoster } from '../services/rosterEngine';
import {
  DEFAULT_CATEGORY_SETTINGS,
  CategorySettings,
  loadCategorySettings,
  loadMasterLists,
  saveCategorySettings,
  resetCategorySettings
} from '../services/categoryService';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { X, Phone, CreditCard, Scale, Paperclip, Trash2, ListChecks, Settings2, Plus, RotateCcw, ArrowLeftRight, Split, Camera } from 'lucide-react';
import { requestAppConfirm, showAppToast } from '../services/uiFeedback';

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  fxRates?: FXRate[];
  editingTransaction?: Transaction | null;
  duplicateFrom?: Transaction | null;
  onSuccess: () => void;
  showKhumsOption?: boolean;
}

const ADD_NEW_ACCOUNT_OPTION = '__ADD_NEW_ACCOUNT__';

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  onClose,
  accounts,
  editingTransaction,
  duplicateFrom,
  onSuccess,
  showKhumsOption = true
}) => {
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [amount, setAmount] = useState<number>(0);
  const [currency, setCurrency] = useState<Currency>('PKR');
  const [date, setDate] = useState<string>(getLocalISODate());
  const [transactionTime, setTransactionTime] = useState<string>(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });
  const [category, setCategory] = useState<string>('Grocery');
  const [subCategory, setSubCategory] = useState<string>('');
  const [customCategory, setCustomCategory] = useState<string>('');
  const [merchantOrRecipient, setMerchantOrRecipient] = useState<string>('');
  const [sourceAccountId, setSourceAccountId] = useState<string>('');
  const [destinationAccountId, setDestinationAccountId] = useState<string>('');
  const [beneficiaryPhone, setBeneficiaryPhone] = useState<string>('');
  const [paymentChannel, setPaymentChannel] = useState<string>('');
  const [billingMonth, setBillingMonth] = useState<string>(getLocalYearMonth());
  const [monthsCovered, setMonthsCovered] = useState<number>(1);
  const [subBeneficiary, setSubBeneficiary] = useState<string>('');
  const [showAdditionalInfo, setShowAdditionalInfo] = useState<boolean>(false);
  const [description, setDescription] = useState<string>('');
  const [itemizedList, setItemizedList] = useState<string>('');
  const [receiptAmountStr, setReceiptAmountStr] = useState<string>('');
  const [safeguardWarnings, setSafeguardWarnings] = useState<string[]>([]);
  const [safeguardConfirmed, setSafeguardConfirmed] = useState<boolean>(false);
  const [attachments, setAttachments] = useState<TransactionAttachment[]>([]);
  const [isUploadingFile, setIsUploadingFile] = useState<boolean>(false);
  const [convertedPKR, setConvertedPKR] = useState<number>(0);
  const [convertedInAccountCur, setConvertedInAccountCur] = useState<number>(0);
  const [convertedDestCur, setConvertedDestCur] = useState<number>(0);
  const [customDestAmount, setCustomDestAmount] = useState<string>('');
  const [isDestAmountManuallyEdited, setIsDestAmountManuallyEdited] = useState<boolean>(false);
  const [isManualPKRLocked, setIsManualPKRLocked] = useState<boolean>(false);
  const [fxRateUsed, setFxRateUsed] = useState<number>(1.0);
  const [isKhumsPayment, setIsKhumsPayment] = useState<boolean>(false);
  const [khumsCycleYear, setKhumsCycleYear] = useState<number>(2026);
  const [availableKhumsYears, setAvailableKhumsYears] = useState<number[]>([2026, 2027]);
  const [categorySettings, setCategorySettings] = useState<CategorySettings>(DEFAULT_CATEGORY_SETTINGS);
  const [showCategoryManager, setShowCategoryManager] = useState<boolean>(false);
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [historicalSubCategories, setHistoricalSubCategories] = useState<string[]>([]);
  const [historicalChannels, setHistoricalChannels] = useState<string[]>([]);
  const [beneficiarySuggestions, setBeneficiarySuggestions] = useState<string[]>([]);
  const [isSplitMode, setIsSplitMode] = useState<boolean>(false);
  const [localAddedAccounts, setLocalAddedAccounts] = useState<Account[]>([]);
  const [cardMappings, setCardMappings] = useState<CardMapping[]>([]);
  const [cardLast4, setCardLast4] = useState<string>('');
  const [rosterItems, setRosterItems] = useState<RosterItem[]>([]);
  const [linkedRosterIds, setLinkedRosterIds] = useState<string[]>([]);
  const [showRosterPicker, setShowRosterPicker] = useState<boolean>(false);
  const [markAsMonthlyRecurring, setMarkAsMonthlyRecurring] = useState<boolean>(false);
  const [quickAddTarget, setQuickAddTarget] = useState<'SOURCE' | 'DEST' | null>(null);
  const [quickAccName, setQuickAccName] = useState<string>('');
  const [quickAccType, setQuickAccType] = useState<AccountType>('DIGITAL_WALLET');
  const [quickAccCurrency, setQuickAccCurrency] = useState<Currency>('AED');
  const allModalAccounts = React.useMemo(() => {
    const merged = [...accounts, ...localAddedAccounts.filter(la => !accounts.some(a => a.id === la.id))];
    return sortAccountsAlphabetically(merged);
  }, [accounts, localAddedAccounts]);
  const [splitRows, setSplitRows] = useState<
    { id: string; category: string; subCategory: string; amount: number; note: string }[]
  >([
    { id: 'sp-1', category: 'Grocery', subCategory: '', amount: 0, note: '' },
    { id: 'sp-2', category: 'Household & Family', subCategory: '', amount: 0, note: '' }
  ]);

  const supportedCurrencies = getSupportedEntryCurrencies();

  useEffect(() => {
    const onCatUpdate = () => {
      loadCategorySettings().then(setCategorySettings);
    };
    window.addEventListener('sada-categories-updated', onCatUpdate);
    return () => window.removeEventListener('sada-categories-updated', onCatUpdate);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    syncActiveSponsorshipsToRoster().then(() => db.roster_items.toArray()).then(all => {
      const active = all.filter(r => r.isActive);
      setRosterItems(active);
      if (editingTransaction) {
        const ym = (editingTransaction.date || '').slice(0, 7);
        const pre = active
          .filter(
            r =>
              r.id === editingTransaction.rosterItemId ||
              (r.monthlyOverrides?.[ym]?.linkedTxIds || []).includes(editingTransaction.id)
          )
          .map(r => r.id);
        setLinkedRosterIds(pre);
        setMarkAsMonthlyRecurring(pre.length > 0 || Boolean(editingTransaction.rosterItemId));
      } else {
        setLinkedRosterIds([]);
        setMarkAsMonthlyRecurring(false);
      }
      setShowRosterPicker(false);
    }).catch(() => {});
  }, [isOpen, editingTransaction]);

  useEffect(() => {
    if (!isOpen) return;
    loadCategorySettings().then(setCategorySettings);
    db.card_mappings.toArray().then(setCardMappings).catch(() => {});
    Promise.all([db.transactions.toArray(), loadMasterLists()]).then(([allTx, master]) => {
      const subSet = new Set<string>();
      const chSet = new Set<string>(master.paymentChannels);
      const benSet = new Set<string>(master.beneficiaries);
      for (const tx of allTx) {
        if (tx.subCategory?.trim()) subSet.add(tx.subCategory.trim());
        if (tx.paymentChannel?.trim()) chSet.add(tx.paymentChannel.trim());
        if (tx.merchantOrRecipient?.trim()) benSet.add(tx.merchantOrRecipient.trim());
        if (tx.subBeneficiary?.trim()) benSet.add(tx.subBeneficiary.trim());
      }
      setHistoricalSubCategories(Array.from(subSet).sort((a, b) => a.localeCompare(b)));
      setHistoricalChannels(Array.from(chSet).sort((a, b) => a.localeCompare(b)));
      setBeneficiarySuggestions(Array.from(benSet).sort((a, b) => a.localeCompare(b)));
    });
    getDefaultKhumsPaymentYear().then(y => {
      if (!editingTransaction?.khumsCycleYear) setKhumsCycleYear(y);
    });
    db.khums_snapshots.toArray().then(snaps => {
      const yrs = Array.from(new Set([...snaps.map(s => s.year).filter(y => y >= 2026), 2026, 2027])).sort((a, b) => b - a);
      setAvailableKhumsYears(yrs);
    });

    const seed = editingTransaction || duplicateFrom;
    const isDuplicateMode = Boolean(!editingTransaction && duplicateFrom);
    if (seed) {
      setType(seed.type);
      setAmount(seed.amount);
      setCurrency(seed.currency);
      const todayIso = getLocalISODate();
      const txDate = isDuplicateMode ? todayIso : (seed.date || todayIso);
      setDate(txDate);
      setTransactionTime(isDuplicateMode ? getLocalTimeHHMM() : (seed.transactionTime || ''));
      setCategory(seed.category || (seed.type === 'INCOME' ? 'Salary / Paycheck' : 'Grocery'));
      setSubCategory(seed.subCategory || '');
      setCustomCategory('');
      setMerchantOrRecipient(seed.merchantOrRecipient || '');
      setSourceAccountId(seed.sourceAccountId || '');
      setDestinationAccountId(seed.destinationAccountId || '');
      setBeneficiaryPhone(seed.beneficiaryPhone || '');
      setPaymentChannel(seed.paymentChannel || '');
      setBillingMonth(
        !isDuplicateMode && seed.billingMonth && /^\d{4}-\d{2}$/.test(seed.billingMonth)
          ? seed.billingMonth
          : txDate.slice(0, 7)
      );
      setMonthsCovered(seed.monthsCovered || 1);
      setSubBeneficiary(seed.subBeneficiary || '');
      setShowAdditionalInfo(
        Boolean(seed.paymentChannel || seed.subBeneficiary || (seed.monthsCovered && seed.monthsCovered > 1))
      );
      setDescription(seed.description || '');
      setItemizedList(seed.itemizedList || '');
      setReceiptAmountStr(
        seed.receiptAmount !== undefined ? String(seed.receiptAmount) : ''
      );
      setAttachments(isDuplicateMode ? [] : (seed.attachments || []));
      if (seed.destinationAmount !== undefined) {
        setCustomDestAmount(String(seed.destinationAmount));
        setConvertedDestCur(seed.destinationAmount);
        setIsDestAmountManuallyEdited(true);
      } else {
        setCustomDestAmount('');
        setIsDestAmountManuallyEdited(false);
      }
      const wasKhums =
        Boolean(seed.isKhumsPayment) ||
        (seed.category || '').toLowerCase() === 'khums';
      setIsKhumsPayment(wasKhums);
      if (seed.khumsCycleYear) {
        setKhumsCycleYear(seed.khumsCycleYear);
      } else if (wasKhums && seed.billingMonth && /^\d{4}$/.test(seed.billingMonth)) {
        setKhumsCycleYear(Number(seed.billingMonth));
      }
      setIsSplitMode(false);
      const seedLocked = Boolean(seed.fxLocked);
      setIsManualPKRLocked(seedLocked);
      if (seedLocked && seed.convertedAmountPKR > 0) {
        setConvertedPKR(seed.convertedAmountPKR);
      }
    } else {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      setType('EXPENSE');
      setAmount(0);
      setCurrency('PKR');
      setDate(today);
      setTransactionTime(nowTime);
      setCategory('Grocery');
      setSubCategory('');
      setCustomCategory('');
      setMerchantOrRecipient('');
      setBeneficiaryPhone('');
      setPaymentChannel('');
      setBillingMonth(today.slice(0, 7));
      setMonthsCovered(1);
      setSubBeneficiary('');
      setShowAdditionalInfo(false);
      setDescription('');
      setItemizedList('');
      setAttachments([]);
      setCustomDestAmount('');
      setIsDestAmountManuallyEdited(false);
      setIsManualPKRLocked(false);
      setIsKhumsPayment(false);
      setIsSplitMode(false);
    }
  }, [isOpen, editingTransaction, duplicateFrom]);

  useEffect(() => {
    if (!editingTransaction && !duplicateFrom && category.toLowerCase() === 'khums' && type === 'EXPENSE') {
      setIsKhumsPayment(true);
    }
  }, [category, type, editingTransaction, duplicateFrom]);

  useEffect(() => {
    if (!isOpen || editingTransaction || duplicateFrom) return;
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
        if (!isDestAmountManuallyEdited) {
          setConvertedDestCur(0);
          setCustomDestAmount('');
        }
        return;
      }
      const res = await convertToPKR(amount, currency);
      if (!isManualPKRLocked) {
        setConvertedPKR(res.amountPKR);
        setFxRateUsed(res.fxRate);
      }

      const srcId = type === 'INCOME' ? destinationAccountId : sourceAccountId;
      const srcAcc = accounts.find(a => a.id === srcId);
      if (srcAcc && srcAcc.currency !== currency) {
        const conv = await convertBetweenCurrencies(amount, currency, srcAcc.currency);
        setConvertedInAccountCur(conv.convertedAmount);
      } else {
        setConvertedInAccountCur(amount);
      }

      if (!isDestAmountManuallyEdited) {
        const dstAcc = accounts.find(a => a.id === destinationAccountId);
        if (dstAcc && dstAcc.currency !== currency) {
          const convDst = await convertBetweenCurrencies(amount, currency, dstAcc.currency);
          setConvertedDestCur(convDst.convertedAmount);
          setCustomDestAmount(String(convDst.convertedAmount));
        } else {
          setConvertedDestCur(amount);
          setCustomDestAmount(String(amount));
        }
      }
    }
    updateConversion();
  }, [amount, currency, sourceAccountId, destinationAccountId, type, accounts, isDestAmountManuallyEdited, isManualPKRLocked]);

  const handleResetAutoDestAmount = async () => {
    setIsDestAmountManuallyEdited(false);
    const dstAcc = accounts.find(a => a.id === destinationAccountId);
    if (!dstAcc || amount <= 0) return;
    if (dstAcc.currency !== currency) {
      const convDst = await convertBetweenCurrencies(amount, currency, dstAcc.currency);
      setConvertedDestCur(convDst.convertedAmount);
      setCustomDestAmount(String(convDst.convertedAmount));
    } else {
      setConvertedDestCur(amount);
      setCustomDestAmount(String(amount));
    }
  };

  const handleTypeSwitch = (nextType: TransactionType) => {
    setType(nextType);
    setIsDestAmountManuallyEdited(false);
    if (!editingTransaction) {
      if (nextType === 'INCOME' && !categorySettings.incomeCategories.includes(category)) {
        setCategory(categorySettings.incomeCategories[0] || 'Salary / Paycheck');
      } else if (nextType !== 'INCOME' && !categorySettings.expenseCategories.includes(category)) {
        setCategory(categorySettings.expenseCategories[0] || 'Grocery');
      }
    }
  };

  const activeCategoryList = React.useMemo(() => {
    const base =
      type === 'INCOME'
        ? categorySettings.incomeCategories
        : categorySettings.expenseCategories;
    const list = [...base];
    if (category && !list.includes(category)) {
      list.push(category);
    }
    return list;
  }, [type, categorySettings, category]);

  const subCategorySuggestions = React.useMemo(() => {
    const mapped = categorySettings.subCategoriesMap[category] || [];
    return Array.from(new Set([...mapped, ...historicalSubCategories]));
  }, [categorySettings, category, historicalSubCategories]);

  const handleAddCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    const isInc = type === 'INCOME';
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
    setCategory(trimmed);
    setNewCategoryName('');
    await saveCategorySettings(next);
  };

  const handleRemoveCategory = async (catToRemove: string) => {
    const isInc = type === 'INCOME';
    const current = isInc ? categorySettings.incomeCategories : categorySettings.expenseCategories;
    if (current.length <= 1) return;
    const filtered = current.filter(c => c !== catToRemove);
    const next: CategorySettings = {
      ...categorySettings,
      expenseCategories: isInc ? categorySettings.expenseCategories : filtered,
      incomeCategories: isInc ? filtered : categorySettings.incomeCategories
    };
    setCategorySettings(next);
    if (category === catToRemove) {
      setCategory(filtered[0] || 'Misc / Others');
    }
    await saveCategorySettings(next);
  };

  const handleResetCategories = async () => {
    const defaults = await resetCategorySettings();
    setCategorySettings(defaults);
    setCategory(type === 'INCOME' ? defaults.incomeCategories[0] : defaults.expenseCategories[0]);
  };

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
    if (amount <= 0) {
      showAppToast('Please enter a valid amount greater than 0.', 'warning');
      return;
    }

    const srcAcc = allModalAccounts.find(a => a.id === sourceAccountId);
    const dstAcc = allModalAccounts.find(a => a.id === destinationAccountId);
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
      const parsedCustomDest = parseFloat(customDestAmount);
      if (dstAcc && !isNaN(parsedCustomDest) && parsedCustomDest > 0) {
        destinationAmount = Math.round(parsedCustomDest * 100) / 100;
      } else if (dstAcc && dstAcc.currency !== finalCurrency) {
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
        : (category === 'Others' || category === 'Misc / Others') && customCategory.trim()
        ? customCategory.trim()
        : category.trim() || 'Misc / Others';
    const effectiveIsKhums =
      isKhumsPayment || (type !== 'INCOME' && type !== 'TRANSFER' && resolvedCategory.toLowerCase() === 'khums');

    const resolvedSaveType: TransactionType =
      type === 'EXPENSE' && srcAcc?.type === 'CREDIT_CARD'
        ? 'CREDIT_CARD_SWIPE'
        : type === 'CREDIT_CARD_SWIPE' && srcAcc && srcAcc.type !== 'CREDIT_CARD'
        ? 'EXPENSE'
        : type;

    const newTx: Transaction = {
      ...(editingTransaction || {}),
      id: editingTransaction?.id || `tx-${Date.now()}`,
      date,
      billingMonth: effectiveIsKhums ? String(khumsCycleYear) : billingMonth || date.slice(0, 7),
      transactionTime: transactionTime.trim() || undefined,
      monthsCovered: monthsCovered > 1 ? monthsCovered : undefined,
      type: resolvedSaveType,
      amount: finalAmount,
      currency: finalCurrency,
      convertedAmountPKR: convertedPKR,
      fxRateUsed,
      category: resolvedCategory,
      subCategory: subCategory.trim() || undefined,
      subBeneficiary: subBeneficiary.trim() || undefined,
      merchantOrRecipient: merchantOrRecipient.trim() || undefined,
      sourceAccountId: type !== 'INCOME' && sourceAccountId ? sourceAccountId : undefined,
      destinationAccountId:
        type === 'TRANSFER' || type === 'INCOME' || type === 'CREDIT_CARD_PAYMENT'
          ? destinationAccountId || undefined
          : undefined,
      destinationAmount,
      fxLocked: isDestAmountManuallyEdited || isManualPKRLocked || undefined,
      beneficiaryPhone: beneficiaryPhone.trim() || undefined,
      paymentChannel: paymentChannel.trim() || undefined,
      cardLast4: cardLast4.trim() || editingTransaction?.cardLast4 || undefined,
      description: `${description.trim()}${noteSuffix}`.trim() || undefined,
      rawSms: editingTransaction?.rawSms,
      itemizedList: itemizedList.trim() || undefined,
      receiptAmount:
        receiptAmountStr.trim() && !Number.isNaN(parseFloat(receiptAmountStr))
          ? Math.round(parseFloat(receiptAmountStr) * 100) / 100
          : undefined,
      tipOrExtraAmount:
        receiptAmountStr.trim() && !Number.isNaN(parseFloat(receiptAmountStr))
          ? Math.round((Number(amount || 0) - parseFloat(receiptAmountStr)) * 100) / 100
          : undefined,
      attachments: attachments.length > 0 ? attachments : undefined,
      receiptBlobId: attachments[0]?.id || editingTransaction?.receiptBlobId,
      status: editingTransaction?.status || 'CONFIRMED',
      sourceChannel: editingTransaction?.sourceChannel || 'MANUAL',
      isKhumsPayment: effectiveIsKhums || undefined,
      khumsCycleYear: effectiveIsKhums ? khumsCycleYear : undefined,
      createdAt: editingTransaction?.createdAt || new Date().toISOString()
    };

    const existingTxs = (await db.transactions.toArray()).filter(
      t => !editingTransaction || t.id !== editingTransaction.id
    );
    const guard = validateTransactionSafeguard(newTx, existingTxs, allModalAccounts, {
      enforceBaselineCutoff: true
    });
    const combinedWarnings = [
      ...(guard.blockReason ? [guard.blockReason] : []),
      ...guard.warnings
    ];
    if (combinedWarnings.length > 0 && !safeguardConfirmed) {
      setSafeguardWarnings(combinedWarnings);
      showAppToast(combinedWarnings[0], 'warning');
      return;
    }
    if (combinedWarnings.length > 0) {
      pushAppNotification({
        kind: 'SAFEGUARD_FLAG',
        title: `Manual Entry Flagged: ${newTx.merchantOrRecipient || newTx.category}`,
        detail: combinedWarnings.join(' • '),
        severity: 'warning'
      });
    }

    if (isSplitMode && !editingTransaction && (type === 'EXPENSE' || type === 'CREDIT_CARD_SWIPE' || type === 'INCOME')) {
      const validRows = splitRows.filter(r => Number(r.amount) > 0);
      const allocated = validRows.reduce((s, r) => s + Number(r.amount || 0), 0);
      if (validRows.length < 2 || Math.abs(Number(amount) - allocated) > 0.01) {
        return;
      }
      const splitGroupId = `split-${Date.now()}`;
      const baseTime = Date.now();
      for (let idx = 0; idx < validRows.length; idx++) {
        const sr = validRows[idx];
        const ratio = Number(sr.amount) / Number(finalAmount > 0 ? amount : 1);
        const childAmount = Math.round(finalAmount * ratio * 100) / 100;
        const childPKR = Math.round(convertedPKR * ratio * 100) / 100;
        const childIsKhums = sr.category.toLowerCase() === 'khums' || isKhumsPayment;
        const childTx: Transaction = {
          id: `tx-${baseTime}-${idx}`,
          date,
          billingMonth: childIsKhums ? String(khumsCycleYear) : billingMonth || date.slice(0, 7),
          monthsCovered: monthsCovered > 1 ? monthsCovered : undefined,
          type,
          amount: childAmount,
          currency: finalCurrency,
          convertedAmountPKR: childPKR,
          fxRateUsed,
          category: sr.category,
          subCategory: sr.subCategory.trim() || undefined,
          subBeneficiary: subBeneficiary.trim() || undefined,
          merchantOrRecipient: merchantOrRecipient.trim() || undefined,
          sourceAccountId: type !== 'INCOME' && sourceAccountId ? sourceAccountId : undefined,
          destinationAccountId: type === 'INCOME' ? destinationAccountId || undefined : undefined,
          beneficiaryPhone: beneficiaryPhone.trim() || undefined,
          paymentChannel: paymentChannel.trim() || undefined,
          description: `${sr.note.trim() || description.trim()}${noteSuffix} [Split]`.trim(),
          itemizedList: idx === 0 ? itemizedList.trim() || undefined : undefined,
          attachments: idx === 0 && attachments.length > 0 ? attachments : undefined,
          receiptBlobId: idx === 0 ? attachments[0]?.id : undefined,
          parentTransferId: splitGroupId,
          status: 'CONFIRMED',
          sourceChannel: 'MANUAL',
          isKhumsPayment: childIsKhums || undefined,
          khumsCycleYear: childIsKhums ? khumsCycleYear : undefined,
          createdAt: new Date().toISOString()
        };
        await db.transactions.add(childTx);
        if (childIsKhums) {
          await applyKhumsPaymentToSnapshot(childPKR, khumsCycleYear);
        }
        pushTransactionToGoogleSheet(childTx, 'ADD').catch(() => {});
      }
      await recalculateAllAccountBalances();
      setAmount(0);
      setIsSplitMode(false);
      onSuccess();
      onClose();
      return;
    }

    if (editingTransaction) {
      await db.transactions.put(newTx);
      await recordTransactionRevision({
        txId: newTx.id,
        action: 'EDIT',
        source: 'Edit Modal',
        beforeSnapshot: editingTransaction,
        afterSnapshot: newTx
      });
      const oldWasKhums =
        Boolean(editingTransaction.isKhumsPayment) ||
        (editingTransaction.category || '').toLowerCase() === 'khums';
      const oldYear =
        editingTransaction.khumsCycleYear ||
        (editingTransaction.billingMonth && /^\d{4}$/.test(editingTransaction.billingMonth)
          ? Number(editingTransaction.billingMonth)
          : undefined);
      const oldPKR = oldWasKhums ? Number(editingTransaction.convertedAmountPKR || 0) : 0;
      const newPKR = effectiveIsKhums ? convertedPKR : 0;
      if (oldWasKhums && effectiveIsKhums && oldYear === khumsCycleYear) {
        await adjustKhumsPaymentDelta(newPKR - oldPKR, khumsCycleYear);
      } else {
        if (oldPKR > 0) await adjustKhumsPaymentDelta(-oldPKR, oldYear);
        if (newPKR > 0) await adjustKhumsPaymentDelta(newPKR, khumsCycleYear);
      }
    } else {
      await db.transactions.add(newTx);
      if (effectiveIsKhums) {
        await applyKhumsPaymentToSnapshot(convertedPKR, khumsCycleYear);
      }
    }
    await recalculateAllAccountBalances();
    if (linkedRosterIds.length > 0 && type !== 'INCOME') {
      const ym = newTx.date.slice(0, 7);
      for (const rId of linkedRosterIds) {
        const rItem = await db.roster_items.get(rId);
        if (!rItem) continue;
        const prevOverrides = rItem.monthlyOverrides || {};
        const prevLinks = prevOverrides[ym]?.linkedTxIds || [];
        await db.roster_items.update(rId, {
          monthlyOverrides: {
            ...prevOverrides,
            [ym]: {
              status: 'COMPLETED',
              linkedTxIds: Array.from(new Set([...prevLinks, newTx.id])),
              updatedAt: new Date().toISOString()
            }
          }
        });
      }
      if (linkedRosterIds.length === 1) {
        await db.transactions.update(newTx.id, { rosterItemId: linkedRosterIds[0] });
      }
    }
    if (markAsMonthlyRecurring && type !== 'INCOME' && linkedRosterIds.length === 0) {
      await promoteTransactionToMonthlyRoster(newTx);
    }
    pushTransactionToGoogleSheet(newTx, editingTransaction ? 'UPDATE' : 'ADD').catch(() => {});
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

  const handleQuickCreateAccount = async () => {
    const cleanName = quickAccName.trim();
    if (!cleanName || !quickAddTarget) return;
    const created = await createNewAccount({
      name: cleanName,
      type: quickAccType,
      currency: quickAccCurrency,
      initialBalance: 0,
      isCustodial: false,
      isKhumsExempt: quickAccType === 'CREDIT_CARD',
      country: quickAccCurrency === 'AED' ? 'AE' : quickAccCurrency === 'PKR' ? 'PK' : undefined
    });
    setLocalAddedAccounts(prev => [...prev, created]);
    if (quickAddTarget === 'SOURCE') {
      setSourceAccountId(created.id);
    } else {
      setDestinationAccountId(created.id);
    }
    setQuickAccName('');
    setQuickAddTarget(null);
  };

  if (!isOpen) return null;

  return (
    <div className="sada-modal-overlay">
      <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-lg p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h3 className="text-lg font-bold text-white tracking-tight">
            {editingTransaction
              ? 'Edit Transaction'
              : duplicateFrom
              ? 'Duplicate Transaction (New Entry)'
              : 'Log Expense, Income or Transfer'}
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
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-semibold">
              {(
                [
                  { id: 'INCOME', label: '+ Income', cls: 'bg-emerald-950 text-emerald-300 border border-emerald-800' },
                  { id: 'EXPENSE', label: '− Expense / Card', cls: 'bg-rose-950 text-rose-300 border border-rose-800' },
                  { id: 'TRANSFER', label: 'Transfer', cls: 'bg-blue-950 text-blue-300 border border-blue-800' },
                  { id: 'GIVE_LOAN', label: 'Give Loan', cls: 'bg-amber-950 text-amber-300 border border-amber-800' },
                  { id: 'LOAN_REPAYMENT', label: 'Loan Repaid', cls: 'bg-indigo-950 text-indigo-300 border border-indigo-800' },
                  { id: 'CREDIT_CARD_PAYMENT', label: 'CC Pay', cls: 'bg-cyan-950 text-cyan-300 border border-cyan-800' }
                ] as const
              ).map(t => {
                const isLoanRepaidSelected =
                  type === 'TRANSFER' && ((category === 'Loan' && subCategory === 'Loan Repayment') || category === 'Loan Repayment');
                const isGiveLoanSelected =
                  type === 'TRANSFER' && category === 'Loan' && subCategory === 'Loan Given';
                const isSelected =
                  t.id === 'LOAN_REPAYMENT'
                    ? isLoanRepaidSelected
                    : t.id === 'GIVE_LOAN'
                    ? isGiveLoanSelected
                    : t.id === 'TRANSFER'
                    ? type === 'TRANSFER' && !isLoanRepaidSelected && !isGiveLoanSelected
                    : t.id === 'EXPENSE'
                    ? type === 'EXPENSE' || type === 'CREDIT_CARD_SWIPE'
                    : type === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (t.id === 'GIVE_LOAN') {
                        handleTypeSwitch('TRANSFER');
                        setCategory('Loan');
                        setSubCategory('Loan Given');
                        const bankAcc =
                          accounts.find(a => a.type === 'BANK' && a.currency === currency) ||
                          accounts.find(a => a.type === 'BANK');
                        const loanAcc =
                          accounts.find(a => a.type === 'LOAN_RECEIVABLE' && a.currency === currency) ||
                          accounts.find(a => a.type === 'LOAN_RECEIVABLE');
                        if (bankAcc) setSourceAccountId(bankAcc.id);
                        if (loanAcc) setDestinationAccountId(loanAcc.id);
                      } else if (t.id === 'LOAN_REPAYMENT') {
                        handleTypeSwitch('TRANSFER');
                        setCategory('Loan');
                        setSubCategory('Loan Repayment');
                        const loanAcc =
                          accounts.find(a => a.type === 'LOAN_RECEIVABLE' && a.currency === currency) ||
                          accounts.find(a => a.type === 'LOAN_RECEIVABLE');
                        const bankAcc =
                          accounts.find(a => a.type === 'BANK' && a.currency === currency) ||
                          accounts.find(a => a.type === 'BANK');
                        if (loanAcc) setSourceAccountId(loanAcc.id);
                        if (bankAcc) setDestinationAccountId(bankAcc.id);
                      } else {
                        handleTypeSwitch(t.id);
                        if (t.id === 'TRANSFER') {
                          setSubCategory('');
                        }
                      }
                    }}
                    className={`py-1.5 rounded-lg transition ${
                      isSelected ? t.cls : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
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
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 text-xs space-y-1.5 font-mono">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">
                  Equivalent in PKR ({isManualPKRLocked ? 'Manual Lock' : 'Auto Live FX'}):
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-sans font-semibold text-cyan-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isManualPKRLocked}
                    onChange={e => setIsManualPKRLocked(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span>Edit &amp; Lock Manually</span>
                </label>
              </div>
              <input
                type="number"
                step="any"
                readOnly={!isManualPKRLocked}
                value={convertedPKR || ''}
                onChange={e => {
                  if (!isManualPKRLocked) return;
                  const val = parseFloat(e.target.value) || 0;
                  setConvertedPKR(val);
                  if (amount > 0 && val > 0) {
                    setFxRateUsed(val / amount);
                  }
                }}
                className={`w-full px-2.5 py-1 rounded-lg text-xs font-mono font-bold focus:outline-none ${
                  isManualPKRLocked
                    ? 'bg-slate-900 border border-amber-500/60 text-emerald-400 focus:border-emerald-400'
                    : 'bg-slate-950/80 border border-slate-800 text-slate-300 cursor-not-allowed'
                }`}
              />
            </div>
          )}

          {(() => {
            const isLoanRepaidMode =
              type === 'TRANSFER' && ((category === 'Loan' && subCategory === 'Loan Repayment') || category === 'Loan Repayment');
            const isGiveLoanMode =
              type === 'TRANSFER' && category === 'Loan' && subCategory === 'Loan Given';
            return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {type !== 'INCOME' && (
              <div className={`${type !== 'TRANSFER' && type !== 'CREDIT_CARD_PAYMENT' ? 'sm:col-span-2' : ''} ${isLoanRepaidMode ? 'order-2' : 'order-1'}`}>
                <label className="text-xs text-slate-400">
                  {isLoanRepaidMode
                    ? 'From Loan Account (Settled → 0)'
                    : isGiveLoanMode
                    ? 'From Bank / Wallet (Debited)'
                    : type === 'TRANSFER' || type === 'CREDIT_CARD_PAYMENT'
                    ? 'Paid From (Source Account)'
                    : 'Paid From Account'}
                </label>
                <ModernPicker
                  title={
                    type === 'CREDIT_CARD_SWIPE'
                      ? 'Select Credit Card'
                      : isLoanRepaidMode
                      ? 'Select Borrower Loan'
                      : 'Select Source Account'
                  }
                  ariaLabel="Source Account Picker"
                  value={sourceAccountId}
                  placeholder={type === 'CREDIT_CARD_PAYMENT' ? 'Optional (Card only)' : 'Select Account...'}
                  options={(() => {
                    const toOpt = (a: Account, groupLabel?: string) => ({
                      value: a.id,
                      label: `${formatAccountDisplayName(a)} (${a.currency}: ${formatCurrency(a.currentBalance || 0, a.currency)})`,
                      subtitle: groupLabel || (a.type === 'CREDIT_CARD' ? 'Credit Card [CC]' : a.type === 'POINTS' ? 'Reward Points & Cashback [Points]' : a.type.replace(/_/g, ' '))
                    });
                    const base = type === 'CREDIT_CARD_PAYMENT' ? [{ value: '', label: 'Optional (Card only)', subtitle: 'Record payment without debiting bank' }] : [];
                    if (isLoanRepaidMode) {
                      return [
                        ...base,
                        ...allModalAccounts.filter(a => a.type === 'LOAN_RECEIVABLE').map(a => toOpt(a, 'Loan Receivable')),
                        ...allModalAccounts.filter(a => a.type !== 'LOAN_RECEIVABLE' && a.type !== 'POINTS').map(a => toOpt(a))
                      ];
                    }
                    if (isGiveLoanMode) {
                      return [
                        ...base,
                        ...allModalAccounts.filter(a => a.type !== 'LOAN_RECEIVABLE' && a.type !== 'CREDIT_CARD' && a.type !== 'POINTS').map(a => toOpt(a)),
                        ...allModalAccounts.filter(a => a.type === 'LOAN_RECEIVABLE' || a.type === 'CREDIT_CARD').map(a => toOpt(a))
                      ];
                    }
                    if (type === 'CREDIT_CARD_SWIPE') {
                      return [
                        ...allModalAccounts.filter(a => a.type === 'CREDIT_CARD').map(a => toOpt(a, 'Credit Card [CC]')),
                        ...allModalAccounts.filter(a => a.type !== 'CREDIT_CARD' && a.type !== 'POINTS').map(a => toOpt(a))
                      ];
                    }
                    const banksAndWallets = allModalAccounts.filter(a => a.type !== 'CREDIT_CARD' && a.type !== 'POINTS');
                    const cards = type === 'CREDIT_CARD_PAYMENT' ? [] : allModalAccounts.filter(a => a.type === 'CREDIT_CARD');
                    const points = allModalAccounts.filter(a => a.type === 'POINTS');
                    return [
                      ...base,
                      ...banksAndWallets.map(a => toOpt(a)),
                      ...cards.map(a => toOpt(a, 'Credit Card [CC]')),
                      ...points.map(a => toOpt(a, 'Reward Points & Cashback [Points]'))
                    ];
                  })()}
                  onChange={val => setSourceAccountId(val)}
                  actionLabel="Add New Account / Credit Card"
                  onActionClick={() => {
                    setQuickAddTarget('SOURCE');
                    setQuickAccCurrency(currency);
                    setQuickAccType(type === 'CREDIT_CARD_SWIPE' ? 'CREDIT_CARD' : 'BANK');
                  }}
                  className="mt-1"
                />
                {(() => {
                  const linkedCards = cardMappings.filter(c => c.accountId === sourceAccountId);
                  if (linkedCards.length <= 1) return null;
                  return (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-slate-400 font-semibold mr-0.5">Card:</span>
                      {linkedCards.map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setCardLast4(prev => (prev === c.last4 ? '' : c.last4))}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition ${
                            cardLast4 === c.last4
                              ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          {c.holderLabel || 'Card'} (*{c.last4})
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}

            {(type === 'TRANSFER' || type === 'INCOME' || type === 'CREDIT_CARD_PAYMENT') && (
              <div className={`${type === 'INCOME' ? 'sm:col-span-2' : ''} ${isLoanRepaidMode ? 'order-1' : 'order-2'}`}>
                <label className="text-xs text-slate-400">
                  {type === 'INCOME'
                    ? 'Deposited Into Account'
                    : type === 'CREDIT_CARD_PAYMENT'
                    ? 'Credit Card Paid (To)'
                    : isLoanRepaidMode
                    ? 'To Bank / Wallet (Credited)'
                    : isGiveLoanMode
                    ? 'To Loan Receivable (Asset)'
                    : 'To Destination Account'}
                </label>
                <ModernPicker
                  title={
                    type === 'CREDIT_CARD_PAYMENT'
                      ? 'Select Credit Card to Pay'
                      : type === 'INCOME'
                      ? 'Deposited Into Account'
                      : 'Select Destination Account'
                  }
                  ariaLabel="Destination Account Picker"
                  value={destinationAccountId}
                  placeholder="Select Account..."
                  options={(() => {
                    const toOpt = (a: Account, groupLabel?: string) => ({
                      value: a.id,
                      label: `${formatAccountDisplayName(a)} (${a.currency}: ${formatCurrency(a.currentBalance || 0, a.currency)})`,
                      subtitle: groupLabel || (a.type === 'CREDIT_CARD' ? 'Credit Card [CC]' : a.type === 'POINTS' ? 'Reward Points & Cashback [Points]' : a.type.replace(/_/g, ' '))
                    });
                    if (type === 'CREDIT_CARD_PAYMENT') {
                      return [
                        ...allModalAccounts.filter(a => a.type === 'CREDIT_CARD').map(a => toOpt(a, 'Credit Card [CC]')),
                        ...allModalAccounts.filter(a => a.type !== 'CREDIT_CARD' && a.type !== 'POINTS').map(a => toOpt(a))
                      ];
                    }
                    if (isLoanRepaidMode) {
                      return [
                        ...allModalAccounts.filter(a => a.type !== 'LOAN_RECEIVABLE' && a.type !== 'CREDIT_CARD' && a.type !== 'POINTS').map(a => toOpt(a)),
                        ...allModalAccounts.filter(a => a.type === 'LOAN_RECEIVABLE' || a.type === 'CREDIT_CARD').map(a => toOpt(a))
                      ];
                    }
                    if (isGiveLoanMode) {
                      return [
                        ...allModalAccounts.filter(a => a.type === 'LOAN_RECEIVABLE').map(a => toOpt(a, 'Loan Receivable')),
                        ...allModalAccounts.filter(a => a.type !== 'LOAN_RECEIVABLE' && a.type !== 'POINTS').map(a => toOpt(a))
                      ];
                    }
                    const banksAndWallets = allModalAccounts.filter(a => a.type !== 'CREDIT_CARD' && a.type !== 'POINTS');
                    const cards = allModalAccounts.filter(a => a.type === 'CREDIT_CARD');
                    const points = allModalAccounts.filter(a => a.type === 'POINTS');
                    return [
                      ...banksAndWallets.map(a => toOpt(a)),
                      ...cards.map(a => toOpt(a, 'Credit Card [CC]')),
                      ...points.map(a => toOpt(a, 'Reward Points & Cashback [Points]'))
                    ];
                  })()}
                  onChange={val => setDestinationAccountId(val)}
                  actionLabel={type === 'CREDIT_CARD_PAYMENT' ? 'Add New Credit Card' : 'Add New Account / Credit Card'}
                  onActionClick={() => {
                    setQuickAddTarget('DEST');
                    setQuickAccCurrency(currency);
                    setQuickAccType(type === 'CREDIT_CARD_PAYMENT' ? 'CREDIT_CARD' : isGiveLoanMode ? 'LOAN_RECEIVABLE' : 'DIGITAL_WALLET');
                  }}
                  className="mt-1"
                />
              </div>
            )}
          </div>
            );
          })()}

          {quickAddTarget && (
            <div className="bg-emerald-950/30 border border-emerald-700/50 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-300">
                  + Quick Add {quickAddTarget === 'SOURCE' ? 'Source' : 'Destination'} Account / Card / Wallet
                </span>
                <button
                  type="button"
                  onClick={() => setQuickAddTarget(null)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={quickAccName}
                  onChange={e => setQuickAccName(e.target.value)}
                  placeholder="e.g. Etisalat Wallet / ADCB Debit"
                  className="sm:col-span-1 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white"
                />
                <select
                  value={quickAccType}
                  onChange={e => setQuickAccType(e.target.value as AccountType)}
                  className="px-2 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white"
                >
                  <option value="BANK">Bank / Debit Card</option>
                  <option value="DIGITAL_WALLET">Digital Wallet (e&amp; / SadaPay)</option>
                  <option value="CREDIT_CARD">Credit Card [CC]</option>
                  <option value="CASH">Cash</option>
                  <option value="LOAN_RECEIVABLE">Loan Receivable</option>
                </select>
                <div className="flex gap-1.5">
                  <select
                    value={quickAccCurrency}
                    onChange={e => setQuickAccCurrency(e.target.value as Currency)}
                    className="px-2 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white"
                  >
                    {supportedCurrencies.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleQuickCreateAccount()}
                    className="flex-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold"
                  >
                    Create
                  </button>
                </div>
              </div>
            </div>
          )}

          {(() => {
            const srcAcc = type !== 'INCOME' ? allModalAccounts.find(a => a.id === sourceAccountId) : undefined;
            const dstAcc =
              type === 'INCOME' || type === 'TRANSFER' || type === 'CREDIT_CARD_PAYMENT'
                ? allModalAccounts.find(a => a.id === destinationAccountId)
                : undefined;
            const isTwoSided = type === 'TRANSFER' || type === 'CREDIT_CARD_PAYMENT';
            const parsedDest = parseFloat(customDestAmount);
            const effectiveDestAmount =
              isTwoSided && dstAcc && !isNaN(parsedDest) && parsedDest > 0
                ? parsedDest
                : convertedDestCur;
            const hasCurrencyDiff =
              isTwoSided &&
              dstAcc &&
              ((srcAcc && srcAcc.currency !== dstAcc.currency) || currency !== dstAcc.currency);

            if (!srcAcc && !dstAcc) return null;
            return (
              <div className="space-y-2">
                {hasCurrencyDiff && dstAcc && (
                  <div className="bg-cyan-950/30 border border-cyan-800/50 rounded-xl p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-cyan-200 flex items-center gap-1.5">
                        <ArrowLeftRight className="h-3.5 w-3.5 text-cyan-400" />
                        <span>
                          Credited / Received in {dstAcc.name} ({dstAcc.currency})
                        </span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={isDestAmountManuallyEdited}
                          onChange={e => {
                            if (e.target.checked) {
                              setIsDestAmountManuallyEdited(true);
                            } else {
                              void handleResetAutoDestAmount();
                            }
                          }}
                          className="rounded border-cyan-700 bg-slate-900 text-cyan-500"
                        />
                        <span>Edit &amp; Lock</span>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {srcAcc && (
                        <div>
                          <label className="text-[10px] font-semibold text-rose-300 block mb-0.5">
                            Source Cost ({srcAcc.currency})
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={currency === srcAcc.currency ? (amount || '') : (convertedInAccountCur || '')}
                            onChange={e => {
                              const val = parseFloat(e.target.value) || 0;
                              setCurrency(srcAcc.currency);
                              setAmount(val);
                            }}
                            placeholder={`Amount in ${srcAcc.currency}`}
                            className="w-full px-3 py-1.5 bg-slate-950 border border-rose-700/50 rounded-xl text-sm font-mono font-bold text-white focus:outline-none focus:border-rose-400"
                          />
                        </div>
                      )}
                      <div>
                        <label className="text-[10px] font-semibold text-cyan-300 block mb-0.5">
                          Destination Credit ({dstAcc.currency}) {isDestAmountManuallyEdited ? '• Manual' : '• Auto'}
                        </label>
                        <input
                          type="number"
                          step="any"
                          readOnly={!isDestAmountManuallyEdited}
                          value={customDestAmount}
                          onChange={e => {
                            if (!isDestAmountManuallyEdited) return;
                            setCustomDestAmount(e.target.value);
                            const val = parseFloat(e.target.value);
                            if (!isNaN(val) && val >= 0) {
                              setConvertedDestCur(val);
                              if ((!amount || amount <= 0) && srcAcc) {
                                convertBetweenCurrencies(val, dstAcc.currency, srcAcc.currency).then(r => {
                                  setCurrency(srcAcc.currency);
                                  setAmount(r.convertedAmount);
                                });
                              }
                            }
                          }}
                          placeholder={`Amount in ${dstAcc.currency}`}
                          className={`w-full px-3 py-1.5 rounded-xl text-sm font-mono font-bold focus:outline-none ${
                            isDestAmountManuallyEdited
                              ? 'bg-slate-950 border border-amber-500/60 text-white focus:border-cyan-400'
                              : 'bg-slate-950/60 border border-slate-800 text-slate-300 cursor-not-allowed'
                          }`}
                        />
                      </div>
                    </div>
                    {convertedInAccountCur > 0 && effectiveDestAmount > 0 && srcAcc && (
                      <div className="text-[11px] text-slate-400 font-mono flex items-center justify-between">
                        <span>
                          Effective rate: 1 {srcAcc.currency} ={' '}
                          {(effectiveDestAmount / convertedInAccountCur).toFixed(4)} {dstAcc.currency}
                        </span>
                        <span className={isDestAmountManuallyEdited ? 'text-amber-300' : 'text-cyan-400'}>
                          {isDestAmountManuallyEdited ? 'Manual rate' : 'Auto FX'}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs space-y-1 font-mono">
                  {srcAcc && (() => {
                    const isCardSpend =
                      srcAcc.type === 'CREDIT_CARD' && (type === 'EXPENSE' || type === 'CREDIT_CARD_SWIPE');
                    const nextSrcBal = Math.round(
                      (isCardSpend
                        ? (srcAcc.currentBalance || 0) + convertedInAccountCur
                        : (srcAcc.currentBalance || 0) - convertedInAccountCur) * 100
                    ) / 100;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-400">
                          From ({srcAcc.name}): <strong className="text-slate-200">{formatCurrency(srcAcc.currentBalance || 0, srcAcc.currency)}</strong>
                        </span>
                        <span className="text-rose-400 font-bold">
                          New: {formatCurrency(nextSrcBal, srcAcc.currency)}
                        </span>
                      </div>
                    );
                  })()}
                  {dstAcc && (() => {
                    const isCardRepay =
                      type === 'CREDIT_CARD_PAYMENT' && dstAcc.type === 'CREDIT_CARD';
                    const nextDstBal = Math.round(
                      (isCardRepay
                        ? (dstAcc.currentBalance || 0) - effectiveDestAmount
                        : (dstAcc.currentBalance || 0) + effectiveDestAmount) * 100
                    ) / 100;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-400">
                          To ({dstAcc.name}): <strong className="text-slate-200">{formatCurrency(dstAcc.currentBalance || 0, dstAcc.currency)}</strong>
                        </span>
                        <span className="text-emerald-400 font-bold">
                          New: {formatCurrency(nextDstBal, dstAcc.currency)}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })()}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-slate-400">Date &amp; Time</label>
              <div className="flex gap-1.5 mt-1">
                <input
                  type="date"
                  required
                  value={date}
                  onChange={e => {
                    setDate(e.target.value);
                    if (!editingTransaction && e.target.value) {
                      setBillingMonth(e.target.value.slice(0, 7));
                    }
                  }}
                  className="flex-1 min-w-0 px-2 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
                <input
                  type="time"
                  value={transactionTime}
                  onChange={e => setTransactionTime(e.target.value)}
                  title="Time transaction occurred"
                  className="w-24 shrink-0 px-2 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs text-slate-400">Category</label>
                <button
                  type="button"
                  onClick={() => setShowCategoryManager(prev => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <Settings2 className="h-3 w-3" />
                  <span>{showCategoryManager ? 'Done' : 'Add/Remove'}</span>
                </button>
              </div>
              <ModernPicker
                title="Select Category"
                ariaLabel="Category Picker"
                value={category}
                options={activeCategoryList.map(c => ({ value: c, label: c }))}
                onChange={val => {
                  setCategory(val);
                  if (val.trim().toLowerCase() === 'khums') {
                    setIsKhumsPayment(true);
                  }
                }}
                allowAddNew
                addNewLabel="Add new category"
                onAddNew={async val => {
                  const trimmed = val.trim();
                  if (!trimmed) return;
                  const isInc = type === 'INCOME';
                  const next = {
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
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">Sub-Category</label>
              <input
                type="text"
                list="tx-subcategory-suggestions"
                placeholder="e.g. Supermarket, Fuel..."
                value={subCategory}
                onChange={e => setSubCategory(e.target.value)}
                className="w-full mt-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <datalist id="tx-subcategory-suggestions">
                {subCategorySuggestions.map(sc => (
                  <option key={sc} value={sc} />
                ))}
              </datalist>
            </div>
          </div>

          {showCategoryManager && (
            <div className="bg-slate-950/90 border border-emerald-800/50 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-300">
                  Manage {type === 'INCOME' ? 'Income' : 'Expense'} Categories
                </span>
                <button
                  type="button"
                  onClick={handleResetCategories}
                  className="text-[11px] text-slate-400 hover:text-white underline"
                >
                  Reset Clean Defaults
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder={`New ${type === 'INCOME' ? 'income' : 'expense'} category...`}
                  value={newCategoryName}
                  onChange={e => setNewCategoryName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCategory();
                    }
                  }}
                  className="flex-1 px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {(type === 'INCOME' ? categorySettings.incomeCategories : categorySettings.expenseCategories).map(c => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                  >
                    <span>{c}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCategory(c)}
                      title={`Remove ${c}`}
                      className="text-slate-400 hover:text-rose-400 font-bold"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {(category === 'Others' || category === 'Misc / Others') && (
            <div>
              <label className="text-xs text-slate-400">Custom Category Name (optional)</label>
              <input
                type="text"
                placeholder="Type custom category or leave blank..."
                value={customCategory}
                onChange={e => setCustomCategory(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {subCategorySuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Sub:</span>
              {subCategorySuggestions.slice(0, 8).map(sc => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setSubCategory(sc)}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold transition ${
                    subCategory === sc
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
          )}

          {!editingTransaction && (type === 'EXPENSE' || type === 'CREDIT_CARD_SWIPE' || type === 'INCOME') && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setIsSplitMode(p => !p)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300 hover:text-cyan-200"
                >
                  <Split className="h-3.5 w-3.5" />
                  <span>{isSplitMode ? 'Split Across Categories (Active)' : '+ Split Across Multiple Categories'}</span>
                </button>
                {isSplitMode && (() => {
                  const allocated = splitRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
                  const remaining = Math.round((Number(amount || 0) - allocated) * 100) / 100;
                  return (
                    <span
                      className={`text-[11px] font-mono font-bold ${
                        Math.abs(remaining) <= 0.01 ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      Remaining: {remaining} {currency}
                    </span>
                  );
                })()}
              </div>

              {isSplitMode && (
                <div className="space-y-2">
                  {splitRows.map((row, idx) => (
                    <div key={row.id} className="grid grid-cols-12 gap-1.5 items-center">
                      <select
                        value={row.category}
                        onChange={e =>
                          setSplitRows(prev =>
                            prev.map(r => (r.id === row.id ? { ...r, category: e.target.value } : r))
                          )
                        }
                        className="col-span-5 px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-[11px] text-white"
                      >
                        {activeCategoryList.map(c => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="any"
                        placeholder="Amt"
                        value={row.amount || ''}
                        onChange={e => {
                          const val = parseFloat(e.target.value) || 0;
                          setSplitRows(prev =>
                            prev.map(r => (r.id === row.id ? { ...r, amount: val } : r))
                          );
                        }}
                        className="col-span-3 px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-[11px] font-mono text-white"
                      />
                      <input
                        type="text"
                        placeholder="Sub / Note"
                        value={row.note}
                        onChange={e =>
                          setSplitRows(prev =>
                            prev.map(r => (r.id === row.id ? { ...r, note: e.target.value } : r))
                          )
                        }
                        className="col-span-3 px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-[11px] text-white"
                      />
                      <button
                        type="button"
                        disabled={splitRows.length <= 2}
                        onClick={() =>
                          setSplitRows(prev => prev.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 text-slate-400 hover:text-rose-400 disabled:opacity-30 text-xs font-bold"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setSplitRows(prev => [
                        ...prev,
                        {
                          id: `sp-${Date.now()}`,
                          category: activeCategoryList[0] || 'Misc / Others',
                          subCategory: '',
                          amount: 0,
                          note: ''
                        }
                      ])
                    }
                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                  >
                    + Add Split Line
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5 space-y-2">
            <button
              type="button"
              onClick={() => setShowAdditionalInfo(prev => !prev)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-white"
            >
              <span>Additional Sheet Info (Channel, Billing Month, Sub-Beneficiary)</span>
              <span className="text-[11px] text-cyan-400">{showAdditionalInfo ? 'Hide' : 'Show'}</span>
            </button>
            {showAdditionalInfo && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="text-[11px] text-slate-400">Payment Channel</label>
                  <input
                    type="text"
                    list="tx-channel-suggestions"
                    placeholder="e.g. Raast, IBFT, Cash, Easypaisa..."
                    value={paymentChannel}
                    onChange={e => setPaymentChannel(e.target.value)}
                    className="w-full mt-1 px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white"
                  />
                  <datalist id="tx-channel-suggestions">
                    {historicalChannels.map(ch => (
                      <option key={ch} value={ch} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Sub-Beneficiary (Student / Person)</label>
                  <input
                    type="text"
                    list="tx-beneficiary-suggestions"
                    placeholder="e.g. Bais Ali, Wife, Home..."
                    value={subBeneficiary}
                    onChange={e => setSubBeneficiary(e.target.value)}
                    className="w-full mt-1 px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white"
                  />
                  <datalist id="tx-beneficiary-suggestions">
                    {beneficiarySuggestions.map(b => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Billing Month</label>
                  <input
                    type="month"
                    value={billingMonth}
                    onChange={e => setBillingMonth(e.target.value)}
                    className="w-full mt-1 px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Months Covered</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={monthsCovered}
                    onChange={e => setMonthsCovered(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full mt-1 px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="text-xs text-slate-400">Paid To / Description</label>
            <input
              type="text"
              list="tx-beneficiary-suggestions"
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

          {editingTransaction?.rawSms && (
            <div className="bg-slate-950/80 border border-cyan-800/40 rounded-xl p-2.5 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                Original SMS / Notification
              </div>
              <pre className="text-[11px] text-slate-300 font-mono whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                {editingTransaction.rawSms}
              </pre>
            </div>
          )}

          {/* Grocery List / Itemized Notes & Invoice / Receipt Attachments */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
              <div>
                <label className="text-[11px] text-slate-300 font-semibold block mb-1">
                  Slip / Receipt Amount (Optional)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="e.g. 102.00 (if slip differs from paid)"
                  value={receiptAmountStr}
                  onChange={e => setReceiptAmountStr(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
              {receiptAmountStr.trim() !== '' && !Number.isNaN(parseFloat(receiptAmountStr)) && (() => {
                const slip = parseFloat(receiptAmountStr);
                const paid = Number(amount) || 0;
                const diff = Math.round((paid - slip) * 100) / 100;
                if (Math.abs(diff) < 0.01) {
                  return (
                    <div className="px-2.5 py-1.5 rounded-xl bg-emerald-950/50 border border-emerald-800/50 text-[11px] text-emerald-300 font-semibold">
                      Slip matches paid amount
                    </div>
                  );
                }
                return (
                  <div className="px-2.5 py-1.5 rounded-xl bg-amber-950/60 border border-amber-700/60 text-[11px] text-amber-300 font-semibold">
                    {diff > 0
                      ? `Flagged: Slip ${slip} vs Paid ${paid} (+${diff} ${currency} Tip / Extra)`
                      : `Flagged: Slip ${slip} vs Paid ${paid} (${diff} ${currency} Discount)`}
                  </div>
                );
              })()}
            </div>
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
                <div className="flex items-center gap-1.5">
                  <label className="cursor-pointer px-2.5 py-1 bg-emerald-950/80 hover:bg-emerald-900/80 text-emerald-200 border border-emerald-800/60 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition">
                    <Camera className="h-3 w-3" />
                    <span>Camera</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleAttachFiles}
                      className="hidden"
                    />
                  </label>
                  <label className="cursor-pointer px-2.5 py-1 bg-cyan-950/80 hover:bg-cyan-900/80 text-cyan-200 border border-cyan-800/60 rounded-lg text-[11px] font-semibold transition">
                    <span>{isUploadingFile ? 'Saving...' : '+ File / PDF'}</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,application/pdf,.txt,.csv,.doc,.docx,.xls,.xlsx"
                      onChange={handleAttachFiles}
                      className="hidden"
                    />
                  </label>
                </div>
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
          {showKhumsOption && (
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
          )}

          {type !== 'INCOME' && (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
              <label className="flex items-center space-x-2 text-xs font-semibold text-cyan-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={markAsMonthlyRecurring}
                  onChange={e => setMarkAsMonthlyRecurring(e.target.checked)}
                  className="rounded border-slate-600 text-cyan-500"
                />
                <span>Mark as Monthly / Recurring Expense (track &amp; compare in Monthly Roster)</span>
              </label>
              {rosterItems.length > 0 && (
              <>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold text-slate-300">Planned Schedules:</span>
                  {linkedRosterIds.length === 0 ? (
                    <span className="text-slate-500">None linked</span>
                  ) : (
                    linkedRosterIds.map(id => {
                      const r = rosterItems.find(x => x.id === id);
                      return r ? (
                        <span
                          key={id}
                          className="px-2 py-0.5 rounded-full bg-emerald-950 border border-emerald-700/60 text-[11px] text-emerald-300 font-semibold"
                        >
                          {r.name}
                        </span>
                      ) : null;
                    })
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowRosterPicker(p => !p)}
                  className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 shrink-0"
                >
                  {showRosterPicker ? 'Hide' : '+ Link Schedule(s)'}
                </button>
              </div>
              {showRosterPicker && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-slate-800 max-h-36 overflow-y-auto">
                  {rosterItems.map(r => {
                    const checked = linkedRosterIds.includes(r.id);
                    return (
                      <label
                        key={r.id}
                        className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${
                          checked
                            ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setLinkedRosterIds(prev =>
                                checked ? prev.filter(x => x !== r.id) : [...prev, r.id]
                              )
                            }
                            className="rounded border-slate-600 text-emerald-500"
                          />
                          <span className="truncate">{r.name}</span>
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          {r.defaultAmount.toLocaleString()} {r.currency}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              </>
              )}
            </div>
          )}

          {safeguardWarnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-600/60 text-xs text-amber-200 space-y-2">
              <div className="font-bold text-amber-300">Safeguard Check Flagged:</div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                {safeguardWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <label className="flex items-center gap-2 text-[11px] font-semibold text-white cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={safeguardConfirmed}
                  onChange={e => setSafeguardConfirmed(e.target.checked)}
                  className="rounded accent-amber-500"
                />
                <span>I verified this entry — allow save</span>
              </label>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800">
            {editingTransaction ? (
              <button
                type="button"
                onClick={async () => {
                  if (!(await requestAppConfirm('Move this transaction to Deleted History and recalculate all account & Khums balances?'))) return;
                  await deleteTransactionWithHistory(editingTransaction, 'Edit Modal');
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
