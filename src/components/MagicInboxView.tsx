import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  parseBulkSMSMessages
} from '../services/smsParser';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { validateTransactionSafeguard, pushAppNotification } from '../services/syncGuard';
import {
  StagedInboxItem,
  DismissReason,
  STAGED_QUEUE_EVENT,
  loadStagedInbox,
  stageParsedResults,
  updateStagedInboxItem,
  removeStagedInboxItem,
  clearStagedInbox,
  drainNativeNotificationsToQueue,
  getSMSInboxPreferences
} from '../services/magicQueue';
import {
  ParsedSMSResult,
  Account,
  Transaction,
  TransactionType,
  CoordinatorGroup,
  TransactionAttachment,
  FXRate,
  RosterItem
} from '../types';
import { findMatchingRosterItemsForTransaction } from '../services/rosterMatcher';
import { promoteTransactionToMonthlyRoster, syncActiveSponsorshipsToRoster } from '../services/rosterEngine';
import {
  db,
  deleteReceiptBlob,
  getBlockedOTPCounter,
  learnMerchantRule,
  recalculateAllAccountBalances,
  recordCardAvailableLimit,
  saveAccountCardLast4,
  saveReceiptAttachment
} from '../db/db';
import { applyKhumsPaymentToSnapshot, getDefaultKhumsPaymentYear } from '../services/khumsEngine';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { requestAppConfirm } from '../services/uiFeedback';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_FX_RATES } from '../db/defaultData';
import {
  convertBetweenCurrencies,
  convertCurrencySync,
  convertToPKR,
  getAllFXRates,
  getSupportedEntryCurrencies
} from '../services/fxService';
import { formatCurrency, formatDatePretty, getLocalISODate, getLocalTimeHHMM, compareTransactionsDateTimeDesc } from '../utils/formatters';
import {
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  CheckCheck,
  Phone,
  Fuel,
  BookmarkPlus,
  Trash2,
  Smartphone,
  Check,
  Info,
  Edit3,
  ClipboardPaste,
  AlertTriangle,
  CreditCard,
  Scale,
  Paperclip,
  Camera,
  X
} from 'lucide-react';
import { AndroidBridgeModal } from './AndroidBridgeModal';
import { CardRegistryModal } from './CardRegistryModal';
import { ModernPicker } from './ModernPicker';
import {
  CategorySettings,
  DEFAULT_CATEGORY_SETTINGS,
  loadCategorySettings,
  saveCategorySettings,
  normalizeCategoryName
} from '../services/categoryService';
import {
  filterPaymentAccounts
} from '../services/accountDisplay';
import { platformBridge } from '../services/platformBridge';

interface MagicInboxViewProps {
  accounts: Account[];
  onRefreshData: () => void;
  initialPastedText?: string;
  showKhumsOption?: boolean;
}

const INBOX_CATEGORIES = Array.from(
  new Set([
    ...DEFAULT_EXPENSE_CATEGORIES,
    'Credit Card Expense',
    'Transport',
    'Salary',
    'Refund',
    'Income'
  ])
);

export const MagicInboxView: React.FC<MagicInboxViewProps> = ({
  accounts,
  onRefreshData,
  initialPastedText = '',
  showKhumsOption = true
}) => {
  const [inputText, setInputText] = useState(initialPastedText);
  const [stagedItems, setStagedItems] = useState<StagedInboxItem[]>(() => loadStagedInbox());
  const [transientOTPCards, setTransientOTPCards] = useState<ParsedSMSResult[]>([]);
  const [editingIds, setEditingIds] = useState<Record<string, boolean>>({});
  const [rememberCardIds, setRememberCardIds] = useState<Record<string, boolean>>({});
  const [rememberEntryTypeIds, setRememberEntryTypeIds] = useState<Record<string, 'CARD' | 'BANK' | 'OTHER'>>({});
  const [blockedCount, setBlockedCount] = useState<number>(0);
  const [isParsing, setIsParsing] = useState(false);
  const [showAndroidModal, setShowAndroidModal] = useState(false);
  const [isCardRegistryOpen, setIsCardRegistryOpen] = useState(false);
  const [cardFilterLast4, setCardFilterLast4] = useState<string | undefined>(undefined);
  const [hasNotifPermission, setHasNotifPermission] = useState<boolean>(() =>
    platformBridge.hasNotificationAccess()
  );
  const isNativeAndroid = platformBridge.isNative() && platformBridge.getPlatformName() === 'android';
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);
  const [coordinatorGroups, setCoordinatorGroups] = useState<CoordinatorGroup[]>([]);
  const [rosterItems, setRosterItems] = useState<RosterItem[]>([]);
  const [selectedRosterIdsByItem, setSelectedRosterIdsByItem] = useState<Record<string, string[]>>({});
  const [expandedRosterPickerIds, setExpandedRosterPickerIds] = useState<Record<string, boolean>>({});
  const [recurringItemIds, setRecurringItemIds] = useState<Record<string, boolean>>({});
  const [pendingScheduleLink, setPendingScheduleLink] = useState<{
    tx: Transaction;
    matchedIds: Set<string>;
    selectedIds: Set<string>;
    monthYM: string;
  } | null>(null);
  const [fxRates, setFxRates] = useState<FXRate[]>(DEFAULT_FX_RATES);
  const [smsSortBy, setSmsSortBy] = useState<'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC'>('DATE_DESC');
  const [dismissPromptId, setDismissPromptId] = useState<string | null>(null);
  const [categorySettings, setCategorySettings] = useState<CategorySettings>(DEFAULT_CATEGORY_SETTINGS);
  const stagedSectionRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const supportedCurrencies = getSupportedEntryCurrencies();

  const notifyStatus = useCallback((text: string, type: 'success' | 'warning' = 'success') => {
    setStatusBanner({ text, type });
    setTimeout(() => setStatusBanner(null), 5000);
  }, []);

  const loadBlockedCount = async () => {
    const count = await getBlockedOTPCounter();
    setBlockedCount(count);
  };

  const syncQueueFromStorage = useCallback(() => {
    setStagedItems(loadStagedInbox());
  }, []);

  const handleSyncNativeQueue = useCallback(async (showEmptyHint = false) => {
    setHasNotifPermission(platformBridge.hasNotificationAccess());
    const { addedCount, blockedCount: newlyBlocked } = await drainNativeNotificationsToQueue(accounts);
    syncQueueFromStorage();
    await loadBlockedCount();

    if (addedCount > 0) {
      notifyStatus(
        `Captured ${addedCount} notification(s) into Review Queue — review & edit below before posting.`
      );
    } else if (newlyBlocked > 0) {
      notifyStatus(`Blocked ${newlyBlocked} OTP alert(s) via Security Firewall.`, 'warning');
    } else if (showEmptyHint) {
      notifyStatus('No new captured banking notifications waiting.', 'warning');
    }
  }, [accounts, notifyStatus, syncQueueFromStorage]);

  useEffect(() => {
    loadBlockedCount();
    db.coordinator_groups.toArray().then(groups => setCoordinatorGroups(groups));
    syncActiveSponsorshipsToRoster()
      .then(() => db.roster_items.toArray())
      .then(r => setRosterItems(r.filter(x => x.isActive)))
      .catch(() => {});
    getAllFXRates().then(setFxRates).catch(() => {});
    loadCategorySettings().then(setCategorySettings).catch(() => {});
    void handleSyncNativeQueue(false);

    const onCatUpdate = () => {
      loadCategorySettings().then(setCategorySettings).catch(() => {});
    };
    const onQueueChanged = () => syncQueueFromStorage();
    const onFocus = () => {
      setHasNotifPermission(platformBridge.hasNotificationAccess());
      loadCategorySettings().then(setCategorySettings).catch(() => {});
      void handleSyncNativeQueue(false);
    };

    window.addEventListener('sada-categories-updated', onCatUpdate);
    window.addEventListener(STAGED_QUEUE_EVENT, onQueueChanged);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('sada-categories-updated', onCatUpdate);
      window.removeEventListener(STAGED_QUEUE_EVENT, onQueueChanged);
      window.removeEventListener('focus', onFocus);
    };
  }, [handleSyncNativeQueue, syncQueueFromStorage]);

  const dynamicInboxCategories = React.useMemo(() => {
    return Array.from(
      new Set([
        ...categorySettings.expenseCategories,
        ...categorySettings.incomeCategories,
        ...INBOX_CATEGORIES
      ])
    );
  }, [categorySettings]);

  const handleAddInboxCategory = async (newCat: string, direction: StagedInboxItem['direction']) => {
    const trimmed = newCat.trim();
    if (!trimmed) return;
    const isInc = direction === 'INCOME';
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
  };

  // Parse SMS text into the persistent temporary review queue
  const handleParseText = async (
    textToParse: string,
    source: 'MANUAL_PASTE' | 'AUTO_NOTIFICATION' = 'MANUAL_PASTE'
  ) => {
    const trimmed = textToParse.trim();
    if (!trimmed) {
      notifyStatus('Paste or type an SMS message first, then tap Parse Text.', 'warning');
      return;
    }

    setIsParsing(true);
    try {
      const results = await parseBulkSMSMessages(trimmed, accounts);
      const { added, blocked, allStaged } = stageParsedResults(results, source);
      setStagedItems(allStaged);

      if (blocked.length > 0) {
        setTransientOTPCards(prev => [...blocked, ...prev].slice(0, 5));
      }

      // Auto-open inline edit for items needing amount OR unlinked card last-4
      if (added.length > 0) {
        const autoOpenIds: Record<string, boolean> = {};
        const autoRememberIds: Record<string, boolean> = {};
        added.forEach(item => {
          if (!item.amount || item.amount <= 0 || (Boolean(item.cardLast4) && !item.cardLast4Matched)) {
            autoOpenIds[item.id] = true;
          }
          if (item.cardLast4 && !item.cardLast4Matched) {
            autoRememberIds[item.id] = true;
          }
        });
        if (Object.keys(autoOpenIds).length > 0) {
          setEditingIds(prev => ({ ...prev, ...autoOpenIds }));
        }
        if (Object.keys(autoRememberIds).length > 0) {
          setRememberCardIds(prev => ({ ...prev, ...autoRememberIds }));
        }
      }

      await loadBlockedCount();

      if (added.length > 0) {
        const zeroCount = added.filter(i => i.amount <= 0).length;
        setInputText('');
        if (textareaRef.current) textareaRef.current.value = '';
        if (zeroCount > 0) {
          notifyStatus(
            `Staged ${added.length} item(s). ${zeroCount} need manual amount entry — edit below & tap Approve & Post.`,
            'warning'
          );
        } else {
          notifyStatus(
            `Staged ${added.length} transaction(s) in Review Queue — review/edit below & tap Approve & Post.`
          );
        }
        setTimeout(() => {
          stagedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      } else if (blocked.length > 0) {
        setInputText('');
        if (textareaRef.current) textareaRef.current.value = '';
        notifyStatus('Blocked OTP / verification code — nothing saved to ledger.', 'warning');
        setTimeout(() => {
          stagedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      } else {
        notifyStatus('Already in Review Queue (duplicate SMS ignored). Scroll down to review.', 'warning');
        setTimeout(() => {
          stagedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    } finally {
      setIsParsing(false);
    }
  };

  useEffect(() => {
    const syncDomInput = () => {
      const domVal = textareaRef.current?.value ?? '';
      setInputText(prev => (prev === domVal ? prev : domVal));
    };
    const timer = setInterval(syncDomInput, 250);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (initialPastedText && initialPastedText.trim()) {
      setInputText(initialPastedText);
      if (textareaRef.current) textareaRef.current.value = initialPastedText;
      void handleParseText(initialPastedText, 'MANUAL_PASTE');
    }
  }, [initialPastedText]);

  const handlePasteFromClipboard = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          setInputText(clip);
          if (textareaRef.current) textareaRef.current.value = clip;
          await handleParseText(clip, 'MANUAL_PASTE');
          return;
        }
        notifyStatus('Clipboard is empty. Copy your SMS first.', 'warning');
        return;
      }
    } catch {
      // Clipboard API requires user gesture/permission on some WebViews
    }
    notifyStatus('Tap & hold inside the box below, choose Paste, then tap Parse Text.', 'warning');
  };

  // Sample Presets for Testing
  const handleLoadSampleText = (type: 'ADCB' | 'AL_HABIB' | 'PSO' | 'EASYPAISA' | 'OTP_ATTEMPT') => {
    let sample = '';
    switch (type) {
      case 'ADCB':
        sample = `Your ADCB Cr.Card ending 4821 was used for AED 365.87 at Lulu Hypermarket Khalidiyah on 04/11/2026. Avail Limit: AED 14,200.00.`;
        break;
      case 'AL_HABIB':
        sample = `Dear Customer, PKR 12,525 has been debited from your A/C 1020-001 to Green Island Foundation on 05-NOV-26. Ref: GI-98214.`;
        break;
      case 'PSO':
        sample = `SCB Alert: Rs. 12,500.00 spent on Card ending 7890 at PSO Petrol Station on 02/11/2026 for 45.20 Litres @ 276.50/L.`;
        break;
      case 'EASYPAISA':
        sample = `Rs. 36,950 sent to 03165777490 (Maulana Qalbe Ali) from Easypaisa account on 04-11-2026. Trans ID 88392102. Fee Rs 0.00.`;
        break;
      case 'OTP_ATTEMPT':
        sample = `Your ADCB OTP verification code is 492018 for transaction of AED 365.87. Valid for 5 mins. Do not share this code with anyone.`;
        break;
    }
    setInputText(sample);
    if (textareaRef.current) textareaRef.current.value = sample;
    void handleParseText(sample, 'MANUAL_PASTE');
  };

  // Check if a staged item matches a known Coordinator Group
  const getMatchingCoordinator = (result: ParsedSMSResult): CoordinatorGroup | undefined => {
    const rawLower = `${result.rawText} ${result.merchantOrRecipient}`.toLowerCase();
    return coordinatorGroups.find(g => {
      const nameMatch = rawLower.includes(g.coordinatorName.toLowerCase());
      const phoneMatch =
        g.phone &&
        (result.beneficiaryPhone === g.phone || rawLower.includes(g.phone.replace(/[^0-9]/g, '')));
      const amountMatch = result.currency === 'PKR' && Math.abs(result.amount - g.totalMonthlyCommitment) < 5;
      return nameMatch || phoneMatch || amountMatch;
    });
  };

  // 1-Click Auto-Split Coordinator Transfer into Student Rows & Copy WhatsApp
  const handleAutoSplitCoordinator = async (item: StagedInboxItem, group: CoordinatorGroup) => {
    if (!group.subItems || group.subItems.length === 0) {
      notifyStatus(`Coordinator "${group.coordinatorName}" has no student split items configured.`);
      return;
    }
    const sourceAccId = item.inferredAccountId || group.defaultAccountId || 'al-habib-pkr';
    const accLabel = accounts.find(a => a.id === sourceAccId)?.name || sourceAccId;
    const confirmed = await requestAppConfirm(
      `Split ${group.coordinatorName} into ${group.subItems.length} student entries (Rs. ${group.totalMonthlyCommitment.toLocaleString()} from ${accLabel}) and remove this SMS from Inbox?`
    );
    if (!confirmed) return;

    const parentTransferId = `coord-split-sms-${Date.now()}`;
    const todayISO = item.date || getLocalISODate();
    const billingMonth = todayISO.substring(0, 7);

    const childTransactions: Transaction[] = group.subItems.map((sub, idx) => ({
      id: `tx-split-${sub.id}-${Date.now()}-${idx}`,
      date: todayISO,
      type: 'EXPENSE',
      amount: sub.defaultAmount,
      currency: 'PKR',
      convertedAmountPKR: sub.defaultAmount,
      fxRateUsed: 1.0,
      category: 'Donation & Welfare',
      subCategory: sub.subCategory || 'School Fees',
      merchantOrRecipient: `${group.coordinatorName} -> ${sub.studentName}`,
      subBeneficiary: sub.studentName,
      sourceAccountId: sourceAccId,
      parentTransferId,
      beneficiaryPhone: group.phone,
      paymentChannel: group.paymentChannel,
      description: `Magic Inbox Coordinator Split: ${group.coordinatorName} for ${sub.studentName} [${billingMonth}]`,
      billingMonth,
      status: 'CONFIRMED',
      sourceChannel: 'SMS'
    }));

    await db.transactions.bulkAdd(childTransactions);
    for (const ctx of childTransactions) {
      pushTransactionToGoogleSheet(ctx, 'ADD').catch(() => {});
    }

    const [year, monthNum] = billingMonth.split('-');
    const dateObj = new Date(parseInt(year), parseInt(monthNum) - 1, 1);
    const monthName = dateObj.toLocaleString('default', { month: 'long', year: 'numeric' });

    const lines = [
      `Salam ${group.coordinatorName},`,
      `Alhamdulillah, transferred Rs. ${group.totalMonthlyCommitment.toLocaleString()} for ${monthName} via ${group.paymentChannel}.`,
      '',
      `📋 *Breakdown:*`,
      ...group.subItems.map(
        sub => `• ${sub.studentName}: Rs. ${sub.defaultAmount.toLocaleString()} (${sub.subCategory})`
      ),
      '',
      `*Total Transferred:* Rs. ${group.totalMonthlyCommitment.toLocaleString()}`,
      `Jazakallah Khair.`,
      `— Sada Hisab`
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
    } catch {
      // Clipboard optional
    }

    await recalculateAllAccountBalances();
    setStagedItems(removeStagedInboxItem(item.id));
    notifyStatus(
      `Auto-split into ${group.subItems.length} students & copied WhatsApp message to clipboard!`
    );
    onRefreshData();
  };

  const pickDefaultDestinationId = (
    direction: TransactionType,
    sourceId: string | undefined,
    rawText: string
  ): string | undefined => {
    if (direction !== 'CREDIT_CARD_PAYMENT' && direction !== 'TRANSFER') return undefined;
    const lower = (rawText || '').toLowerCase();
    if (direction === 'CREDIT_CARD_PAYMENT') {
      const ccAccounts = accounts.filter(a => a.type === 'CREDIT_CARD' && a.id !== sourceId);
      if (lower.includes('amazon')) {
        const amazon = ccAccounts.find(a => a.id.includes('amazon') || a.name.toLowerCase().includes('amazon'));
        if (amazon) return amazon.id;
      }
      if (lower.includes('switch')) {
        const sw = ccAccounts.find(a => a.id === 'e-islamic-aed' || a.name.toLowerCase().includes('switch'));
        if (sw) return sw.id;
      }
      if (lower.includes('mashriq') || lower.includes('mashreq')) {
        const mq = ccAccounts.find(a => a.id.includes('mashriq'));
        if (mq) return mq.id;
      }
      return ccAccounts[0]?.id || accounts.find(a => a.id !== sourceId)?.id;
    }
    return accounts.find(a => a.id !== sourceId && a.type !== 'CREDIT_CARD')?.id || accounts.find(a => a.id !== sourceId)?.id;
  };

  const resolveTransactionAccounts = async (item: StagedInboxItem) => {
    if (item.direction === 'INCOME') {
      return {
        sourceAccountId: undefined,
        destinationAccountId: item.inferredAccountId,
        destinationAmount: undefined,
        category: item.category
      };
    }
    if (item.direction === 'CREDIT_CARD_PAYMENT' || item.direction === 'TRANSFER') {
      const srcId = item.inferredAccountId || accounts[0]?.id;
      const dstId = item.destinationAccountId || pickDefaultDestinationId(item.direction, srcId, item.rawText);
      const srcAcc = accounts.find(a => a.id === srcId);
      const dstAcc = accounts.find(a => a.id === dstId);
      let srcAmt = item.amount;
      let srcCur = srcAcc?.currency || item.currency;
      let destAmt = item.destinationAmount;
      if (dstAcc && srcAcc && dstAcc.currency !== srcAcc.currency) {
        if (item.currency === dstAcc.currency) {
          if (!destAmt || destAmt <= 0) destAmt = item.amount;
          const convSrc = await convertBetweenCurrencies(destAmt, dstAcc.currency, srcAcc.currency);
          srcAmt = convSrc.convertedAmount;
          srcCur = srcAcc.currency;
        } else if (!destAmt || destAmt <= 0) {
          const conv = await convertBetweenCurrencies(item.amount, item.currency || srcAcc.currency, dstAcc.currency);
          destAmt = conv.convertedAmount;
        }
      }
      return {
        sourceAccountId: srcId,
        destinationAccountId: dstId,
        destinationAmount: destAmt,
        sourceAmount: srcAmt,
        sourceCurrency: srcCur,
        category:
          item.direction === 'CREDIT_CARD_PAYMENT'
            ? 'Credit Card Payment'
            : item.category === 'Loan'
            ? 'Loan'
            : 'Transfer'
      };
    }
    return {
      sourceAccountId: item.inferredAccountId,
      destinationAccountId: undefined,
      destinationAmount: undefined,
      category: item.category
    };
  };

  // Post single staged item to Ledger
  const handleCommitSingle = async (item: StagedInboxItem) => {
    if (item.isOTPBlocked) return;
    if ((!item.amount || item.amount <= 0) && item.availableLimit === undefined) {
      setEditingIds(prev => ({ ...prev, [item.id]: true }));
      notifyStatus('Please enter a valid Amount above 0 before posting.', 'warning');
      return;
    }

    const isLoanRepayItem =
      item.direction === 'TRANSFER' &&
      ((item.category === 'Loan' && item.subCategory === 'Loan Repayment') || item.category === 'Loan Repayment');
    const rememberAccId =
      isLoanRepayItem && item.destinationAccountId
        ? item.destinationAccountId
        : item.inferredAccountId;
    if (
      item.cardLast4 &&
      rememberAccId &&
      rememberCardIds[item.id] !== false &&
      (!item.cardLast4Matched || rememberCardIds[item.id] === true)
    ) {
      const entryType = rememberEntryTypeIds[item.id] || item.detectedSuffixKind || 'CARD';
      await saveAccountCardLast4(rememberAccId, item.cardLast4, undefined, entryType);
    }
    if (item.availableLimit !== undefined) {
      await recordCardAvailableLimit({
        accountId: item.inferredAccountId,
        cardLast4: item.cardLast4,
        availableLimit: item.availableLimit,
        availableLimitCurrency: item.availableLimitCurrency || item.currency
      });
    }

    if (!item.amount || item.amount <= 0) {
      setStagedItems(removeStagedInboxItem(item.id));
      notifyStatus(
        `Saved available limit: ${formatCurrency(item.availableLimit || 0, item.availableLimitCurrency || item.currency)}`
      );
      onRefreshData();
      return;
    }

    const resolved = await resolveTransactionAccounts(item);
    const effectiveAmt = 'sourceAmount' in resolved && resolved.sourceAmount !== undefined ? resolved.sourceAmount : item.amount;
    const effectiveCur = 'sourceCurrency' in resolved && resolved.sourceCurrency !== undefined ? resolved.sourceCurrency : item.currency;
    const converted = await convertToPKR(effectiveAmt, effectiveCur);
    const finalPKR =
      item.fxLocked && item.manualPKR !== undefined && item.manualPKR > 0
        ? item.manualPKR
        : converted.amountPKR;
    const finalFxRate =
      item.fxLocked && item.manualPKR !== undefined && item.manualPKR > 0 && effectiveAmt > 0
        ? item.manualPKR / effectiveAmt
        : converted.fxRate;
    const countsAsKhums =
      item.direction !== 'CREDIT_CARD_PAYMENT' &&
      item.direction !== 'TRANSFER' &&
      item.direction !== 'INCOME' &&
      (Boolean(item.isKhumsPayment) || item.category.toLowerCase() === 'khums');
    const targetKhumsYear = countsAsKhums ? await getDefaultKhumsPaymentYear() : undefined;

    const newTx: Transaction = {
      id: `sms-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: item.date,
      transactionTime: item.transactionTime || getLocalTimeHHMM(),
      type: item.direction,
      amount: effectiveAmt,
      currency: effectiveCur,
      convertedAmountPKR: finalPKR,
      fxRateUsed: finalFxRate,
      fxLocked: item.fxLocked || undefined,
      category: countsAsKhums ? 'Khums' : normalizeCategoryName(resolved.category),
      subCategory: item.subCategory,
      merchantOrRecipient: item.merchantOrRecipient,
      sourceAccountId: resolved.sourceAccountId,
      destinationAccountId: resolved.destinationAccountId,
      destinationAmount: resolved.destinationAmount,
      beneficiaryPhone: item.beneficiaryPhone,
      paymentChannel: item.paymentChannel,
      cardLast4: item.cardLast4,
      fuelDetails: item.fuelDetails,
      description: item.itemizedList?.trim()
        ? `${item.itemizedList.trim()} • ${item.rawText.slice(0, 400)}`
        : `Magic Inbox: ${item.rawText.slice(0, 400)}`,
      rawSms: item.rawText,
      itemizedList: item.itemizedList?.trim() || undefined,
      attachments: item.attachments && item.attachments.length > 0 ? item.attachments : undefined,
      receiptBlobId: item.attachments?.[0]?.id,
      status: 'CONFIRMED',
      sourceChannel: 'SMS',
      isKhumsPayment: countsAsKhums || undefined,
      khumsCycleYear: targetKhumsYear
    };

    const existingTxs = await db.transactions.toArray();
    const guard = validateTransactionSafeguard(newTx, existingTxs, accounts, { enforceBaselineCutoff: true });
    if (!guard.allow) {
      pushAppNotification({
        kind: 'SAFEGUARD_FLAG',
        title: 'Magic Inbox Blocked Item',
        detail: guard.blockReason || 'Blocked sample or pre-baseline item',
        severity: 'warning'
      });
      notifyStatus(guard.blockReason || 'Blocked by Safeguard', 'warning');
      return;
    }
    if (guard.warnings.length > 0) {
      pushAppNotification({
        kind: 'SAFEGUARD_FLAG',
        title: `Magic Inbox Flagged: ${newTx.merchantOrRecipient || newTx.category}`,
        detail: guard.warnings.join(' • '),
        severity: 'warning'
      });
    }

    await db.transactions.add(newTx);
    await recalculateAllAccountBalances();
    pushTransactionToGoogleSheet(newTx, 'ADD').catch(() => {});
    if (countsAsKhums) {
      await applyKhumsPaymentToSnapshot(finalPKR, targetKhumsYear);
    }
    if (recurringItemIds[item.id]) {
      await promoteTransactionToMonthlyRoster(newTx);
      syncActiveSponsorshipsToRoster()
        .then(() => db.roster_items.toArray())
        .then(r => setRosterItems(r.filter(x => x.isActive)))
        .catch(() => {});
    }

    setStagedItems(removeStagedInboxItem(item.id));
    notifyStatus(`Posted ${formatCurrency(item.amount, item.currency)} to Ledger!`);
    onRefreshData();

    const matchedSchedules = findMatchingRosterItemsForTransaction(rosterItems, newTx);
    const inlineSelected = selectedRosterIdsByItem[item.id];
    const monthYM = newTx.date.slice(0, 7);

    if (inlineSelected && inlineSelected.length > 0) {
      // User already picked schedules inline on the SMS card — confirm before linking
      const matchedSet = new Set(inlineSelected);
      setPendingScheduleLink({
        tx: newTx,
        matchedIds: matchedSet,
        selectedIds: new Set(matchedSet),
        monthYM
      });
    } else if (matchedSchedules.length > 0) {
      const matchedSet = new Set(matchedSchedules.map(s => s.id));
      setPendingScheduleLink({
        tx: newTx,
        matchedIds: matchedSet,
        selectedIds: new Set(matchedSet),
        monthYM
      });
    }
  };

  // Post all ready staged items (keeps amount <= 0 drafts in queue)
  const handleCommitAllReady = async () => {
    const readyItems = stagedItems.filter(r => !r.isOTPBlocked && r.amount > 0);
    if (readyItems.length === 0) {
      notifyStatus('Enter amounts on your staged items first before confirming all.', 'warning');
      return;
    }

    for (let i = 0; i < readyItems.length; i++) {
      const item = readyItems[i];
      const resolved = await resolveTransactionAccounts(item);
      const effectiveAmt =
        'sourceAmount' in resolved && resolved.sourceAmount !== undefined ? resolved.sourceAmount : item.amount;
      const effectiveCur =
        'sourceCurrency' in resolved && resolved.sourceCurrency !== undefined ? resolved.sourceCurrency : item.currency;
      const converted = await convertToPKR(effectiveAmt, effectiveCur);
      const finalPKR =
        item.fxLocked && item.manualPKR !== undefined && item.manualPKR > 0
          ? item.manualPKR
          : converted.amountPKR;
      const finalFxRate =
        item.fxLocked && item.manualPKR !== undefined && item.manualPKR > 0 && effectiveAmt > 0
          ? item.manualPKR / effectiveAmt
          : converted.fxRate;
      const countsAsKhums =
        item.direction !== 'CREDIT_CARD_PAYMENT' &&
        item.direction !== 'TRANSFER' &&
        item.direction !== 'INCOME' &&
        (Boolean(item.isKhumsPayment) || item.category.toLowerCase() === 'khums');
      const targetKhumsYear = countsAsKhums ? await getDefaultKhumsPaymentYear() : undefined;
      const newTx: Transaction = {
        id: `sms-bulk-${Date.now()}-${i}`,
        date: item.date,
        transactionTime: item.transactionTime || getLocalTimeHHMM(),
        type: item.direction,
        amount: effectiveAmt,
        currency: effectiveCur,
        convertedAmountPKR: finalPKR,
        fxRateUsed: finalFxRate,
        fxLocked: item.fxLocked || undefined,
        category: countsAsKhums ? 'Khums' : normalizeCategoryName(resolved.category),
        subCategory: item.subCategory,
        merchantOrRecipient: item.merchantOrRecipient,
        sourceAccountId: resolved.sourceAccountId,
        destinationAccountId: resolved.destinationAccountId,
        destinationAmount: resolved.destinationAmount,
        beneficiaryPhone: item.beneficiaryPhone,
        paymentChannel: item.paymentChannel,
        cardLast4: item.cardLast4,
        fuelDetails: item.fuelDetails,
        description: item.itemizedList?.trim()
          ? `${item.itemizedList.trim()} • ${item.rawText.slice(0, 400)}`
          : `Magic Inbox batch: ${item.merchantOrRecipient} • ${item.rawText.slice(0, 300)}`,
        rawSms: item.rawText,
        status: 'CONFIRMED',
        sourceChannel: 'SMS',
        isKhumsPayment: countsAsKhums || undefined,
        khumsCycleYear: targetKhumsYear
      };
      const existingTxs = await db.transactions.toArray();
    const guard = validateTransactionSafeguard(newTx, existingTxs, accounts, { enforceBaselineCutoff: true });
    if (!guard.allow) {
      pushAppNotification({
        kind: 'SAFEGUARD_FLAG',
        title: 'Magic Inbox Blocked Item',
        detail: guard.blockReason || 'Blocked sample or pre-baseline item',
        severity: 'warning'
      });
      notifyStatus(guard.blockReason || 'Blocked by Safeguard', 'warning');
      return;
    }
    if (guard.warnings.length > 0) {
      pushAppNotification({
        kind: 'SAFEGUARD_FLAG',
        title: `Magic Inbox Flagged: ${newTx.merchantOrRecipient || newTx.category}`,
        detail: guard.warnings.join(' • '),
        severity: 'warning'
      });
    }

    await db.transactions.add(newTx);
      pushTransactionToGoogleSheet(newTx, 'ADD').catch(() => {});
      const batchRosterIds =
        selectedRosterIdsByItem[item.id] && selectedRosterIdsByItem[item.id].length > 0
          ? selectedRosterIdsByItem[item.id]
          : findMatchingRosterItemsForTransaction(rosterItems, newTx).map(r => r.id);
      if (batchRosterIds.length > 0) {
        const ym = newTx.date.slice(0, 7);
        for (const rId of batchRosterIds) {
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
        if (batchRosterIds.length === 1) {
          await db.transactions.update(newTx.id, { rosterItemId: batchRosterIds[0] });
        }
      } else if (recurringItemIds[item.id]) {
        await promoteTransactionToMonthlyRoster(newTx);
      }
      const isLoanRepayBatchItem =
        item.direction === 'TRANSFER' &&
        ((item.category === 'Loan' && item.subCategory === 'Loan Repayment') || item.category === 'Loan Repayment');
      const rememberAccId =
        isLoanRepayBatchItem && item.destinationAccountId
          ? item.destinationAccountId
          : item.inferredAccountId;
      if (
        item.cardLast4 &&
        rememberAccId &&
        rememberCardIds[item.id] !== false &&
        (!item.cardLast4Matched || rememberCardIds[item.id] === true)
      ) {
        const entryType = rememberEntryTypeIds[item.id] || item.detectedSuffixKind || 'CARD';
        await saveAccountCardLast4(rememberAccId, item.cardLast4, undefined, entryType);
      }
      if (item.availableLimit !== undefined) {
        await recordCardAvailableLimit({
          accountId: item.inferredAccountId,
          cardLast4: item.cardLast4,
          availableLimit: item.availableLimit,
          availableLimitCurrency: item.availableLimitCurrency || item.currency
        });
      }
      if (countsAsKhums) {
        await applyKhumsPaymentToSnapshot(finalPKR, targetKhumsYear);
      }
    }

    await recalculateAllAccountBalances();
    const committedIds = new Set(readyItems.map(r => r.id));
    const remaining = stagedItems.filter(s => !committedIds.has(s.id));
    let updated = remaining;
    for (const item of readyItems) {
      updated = removeStagedInboxItem(item.id);
    }
    setStagedItems(updated);

    notifyStatus(`Posted ${readyItems.length} transaction(s) to Ledger & updated balances!`);
    onRefreshData();
  };

  const handleDiscardItem = (id: string, reason?: DismissReason) => {
    const prefs = getSMSInboxPreferences();
    if (!reason && prefs.smartDismissFeedback) {
      setDismissPromptId(prev => (prev === id ? null : id));
      return;
    }
    const chosenReason: DismissReason = reason || 'OTHER';
    setStagedItems(removeStagedInboxItem(id, chosenReason));
    setDismissPromptId(null);
    if (chosenReason === 'AD_SPAM') {
      notifyStatus('Marked as Ad / Spam — future matches will be auto-blocked.', 'warning');
    } else if (chosenReason === 'DUPLICATE') {
      notifyStatus('Marked as Duplicate — repeat alerts for this entry will be skipped.', 'warning');
    } else {
      notifyStatus('Removed item from Review Queue.', 'warning');
    }
  };

  const handleUpdateField = (id: string, patch: Partial<StagedInboxItem>) => {
    setStagedItems(updateStagedInboxItem(id, patch));
  };

  const handleLearnRule = async (result: ParsedSMSResult) => {
    await learnMerchantRule(
      result.merchantOrRecipient,
      result.category,
      result.subCategory,
      result.inferredAccountId
    );
    notifyStatus(`Learned: "${result.merchantOrRecipient}" will always map to ${result.category}!`);
  };

  const readyCount = stagedItems.filter(r => r.amount > 0).length;

  return (
    <div className="space-y-6">
      {/* Top Banner: Temporary Review Staging Explainer + Auto-Read Status */}
      <div className="bg-gradient-to-r from-emerald-950/50 via-slate-900 to-slate-900 border border-emerald-900/50 rounded-2xl p-5 sm:p-6 shadow-xl relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start space-x-3.5">
            <div className="h-12 w-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Magic Inbox &amp; Auto-SMS Staging
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center space-x-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <span>OTP Firewall Active</span>
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1.5 max-w-2xl leading-relaxed">
                <strong>Safe Review Mode:</strong> Auto-captured bank notifications and pasted SMS wait in this{' '}
                <strong className="text-emerald-300">temporary review queue</strong> first — balances are{' '}
                <strong className="text-white">never changed automatically</strong> until you edit (if needed) and tap{' '}
                <strong>Approve &amp; Post</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
            <div className="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-1.5 text-right">
              <span className="text-[10px] text-slate-400 uppercase font-semibold">Protected OTPs</span>
              <div className="text-sm font-extrabold text-emerald-400 font-mono">{blockedCount} Scrubbed</div>
            </div>

            {isNativeAndroid && (
              <button
                type="button"
                onClick={() =>
                  hasNotifPermission
                    ? void handleSyncNativeQueue(true)
                    : platformBridge.openNotificationAccessSettings()
                }
                className={`flex items-center space-x-1.5 px-3 py-2 border rounded-xl text-xs font-bold transition ${
                  hasNotifPermission
                    ? 'bg-emerald-950/70 border-emerald-700/60 text-emerald-300 hover:bg-emerald-900/70'
                    : 'bg-amber-600 hover:bg-amber-500 border-amber-500 text-white'
                }`}
              >
                <Smartphone className="h-4 w-4" />
                <span>
                  {hasNotifPermission ? 'Auto-Read Active (Sync Queue)' : 'Enable Auto-Read SMS/Alerts'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setCardFilterLast4(undefined);
                setIsCardRegistryOpen(true);
              }}
              className="flex items-center space-x-1.5 px-3 py-2 bg-cyan-950/70 hover:bg-cyan-900/70 text-cyan-200 border border-cyan-700/60 rounded-xl text-xs font-semibold transition"
            >
              <CreditCard className="h-4 w-4 text-cyan-400" />
              <span>Card Registry</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAndroidModal(true)}
              className="flex items-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition"
            >
              <Smartphone className="h-4 w-4 text-emerald-400" />
              <span>Automation Setup</span>
            </button>
          </div>
        </div>

        {statusBanner && (
          <div
            className={`mt-4 p-3 rounded-xl text-xs font-semibold flex items-center space-x-2 border ${
              statusBanner.type === 'warning'
                ? 'bg-amber-950/90 border-amber-700 text-amber-200'
                : 'bg-emerald-950/90 border-emerald-700 text-emerald-200'
            }`}
          >
            {statusBanner.type === 'warning' ? (
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            ) : (
              <Check className="h-4 w-4 text-emerald-400 shrink-0" />
            )}
            <span>{statusBanner.text}</span>
          </div>
        )}
      </div>

      {/* Input Text Box & Quick Presets */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
            Paste Older / Single / Bulk Bank SMS
          </label>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500 mr-1">Samples:</span>
            <button
              type="button"
              onClick={() => handleLoadSampleText('ADCB')}
              className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-medium border border-slate-700"
            >
              ADCB (AED)
            </button>
            <button
              type="button"
              onClick={() => handleLoadSampleText('AL_HABIB')}
              className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-medium border border-slate-700"
            >
              AL Habib (PKR)
            </button>
            <button
              type="button"
              onClick={() => handleLoadSampleText('PSO')}
              className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-medium border border-slate-700"
            >
              PSO Petrol
            </button>
            <button
              type="button"
              onClick={() => handleLoadSampleText('EASYPAISA')}
              className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-medium border border-slate-700"
            >
              Easypaisa
            </button>
            <button
              type="button"
              onClick={() => handleLoadSampleText('OTP_ATTEMPT')}
              className="px-2 py-0.5 bg-rose-950/60 hover:bg-rose-900 text-rose-300 rounded font-medium border border-rose-800"
              title="Test OTP Security Firewall"
            >
              Test OTP Block
            </button>
          </div>
        </div>

        <textarea
          ref={textareaRef}
          rows={4}
          placeholder="Paste one or more bank SMS messages here (blank line between multiple SMS), then tap Parse Text..."
          defaultValue={initialPastedText}
          onInput={e => setInputText((e.target as HTMLTextAreaElement).value)}
          onChange={e => setInputText(e.target.value)}
          onPaste={() => setTimeout(() => setInputText(textareaRef.current?.value ?? ''), 30)}
          onCompositionEnd={() => setInputText(textareaRef.current?.value ?? '')}
          className="w-full p-3.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-slate-200 font-mono placeholder-slate-600 focus:outline-none focus:border-emerald-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="flex items-center space-x-1">
            <Info className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>Supports bulk inputs separated by blank lines. Nothing posts until you confirm below.</span>
          </span>

          <div className="flex items-center space-x-2 ml-auto">
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl font-semibold transition"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-emerald-400" />
              <span>Paste Clipboard</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const raw = textareaRef.current?.value || inputText;
                void handleParseText(raw, 'MANUAL_PASTE');
              }}
              disabled={isParsing}
              className="flex items-center space-x-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl font-semibold transition"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{isParsing ? 'Parsing...' : 'Parse Text'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Transient OTP Intercept Cards */}
      {transientOTPCards.length > 0 && (
        <div className="space-y-2">
          {transientOTPCards.map((otp, idx) => (
            <div
              key={idx}
              className="bg-rose-950/30 border border-rose-800/80 rounded-2xl p-4 flex items-start justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center space-x-2 text-rose-300 font-bold text-xs">
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                  <span>OTP SECURITY FIREWALL INTERCEPTED</span>
                </div>
                <p className="text-xs text-rose-200/90 font-mono">{otp.blockedReason}</p>
              </div>
              <button
                type="button"
                onClick={() => setTransientOTPCards(prev => prev.filter((_, i) => i !== idx))}
                className="text-xs text-rose-300 hover:text-white px-2 py-1"
              >
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Staged Review Queue (Temporary Space Awaiting User Edit & Confirmation) */}
      <div ref={stagedSectionRef} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center space-x-2">
              <span>Staged for Review ({stagedItems.length})</span>
            </h4>
            <p className="text-[11px] text-slate-400">
              Temporary waiting space — edit account, category, or amount if needed before posting.
            </p>
          </div>

          {stagedItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[155px]">
                <ModernPicker
                  title="Sort SMS Alerts"
                  ariaLabel="Sort Staged SMS"
                  value={smsSortBy}
                  options={[
                    { value: 'DATE_DESC', label: 'Sort: Newest First' },
                    { value: 'DATE_ASC', label: 'Sort: Oldest First' },
                    { value: 'AMOUNT_DESC', label: 'Sort: Amount (High)' }
                  ]}
                  onChange={val => setSmsSortBy(val as any)}
                  className="!px-2.5 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-xl !text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setStagedItems(clearStagedInbox());
                  notifyStatus('Cleared staging queue.', 'warning');
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
              >
                Clear All
              </button>
              {readyCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCommitAllReady()}
                  className="flex items-center space-x-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-emerald-950/40 transition"
                >
                  <CheckCheck className="h-4 w-4" />
                  <span>Commit All ({readyCount})</span>
                </button>
              )}
            </div>
          )}
        </div>

        {stagedItems.length === 0 ? (
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-400">
            No SMS or auto-captured alerts waiting for review right now. Paste an SMS above or leave Auto-Read enabled to catch new bank notifications here.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[...stagedItems]
              .sort((a, b) => {
                if (smsSortBy === 'DATE_ASC') return compareTransactionsDateTimeDesc(b, a);
                if (smsSortBy === 'AMOUNT_DESC') return Number(b.amount || 0) - Number(a.amount || 0);
                return compareTransactionsDateTimeDesc(a, b);
              })
              .map(item => {
              const matchedGroup = getMatchingCoordinator(item);
              const isEditing = Boolean(editingIds[item.id]) || item.amount <= 0;
              const accountName =
                accounts.find(a => a.id === item.inferredAccountId)?.name || item.inferredAccountId || 'Select account';

              return (
                <div
                  key={item.id}
                  className={`bg-slate-900/90 border rounded-2xl p-4 sm:p-5 shadow-xl space-y-3.5 transition ${
                    item.amount <= 0
                      ? 'border-amber-600/70'
                      : 'border-slate-800 hover:border-emerald-700/60'
                  }`}
                >
                  {/* Header: Source, Direction & Amount */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                            item.direction === 'INCOME'
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                              : item.direction === 'CREDIT_CARD_SWIPE'
                              ? 'bg-purple-950 text-purple-300 border border-purple-800'
                              : 'bg-rose-950 text-rose-300 border border-rose-800'
                          }`}
                        >
                          {item.direction.replace(/_/g, ' ')}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                          {item.source === 'AUTO_NOTIFICATION' ? 'AUTO-CAPTURED' : 'PASTED SMS'}
                        </span>
                        {item.amount <= 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700">
                            Needs Amount
                          </span>
                        )}
                        {item.cardLast4 && (
                          <span
                            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                              item.cardLast4Matched
                                ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                                : 'bg-amber-950 text-amber-300 border-amber-700'
                            }`}
                          >
                            {item.cardLast4Matched
                              ? `Card *${item.cardLast4} Linked`
                              : `Card *${item.cardLast4} (Pick Card)`}
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-bold text-white mt-1.5 truncate">
                        {item.merchantOrRecipient}
                      </h4>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xl font-extrabold text-white font-mono tracking-tight">
                        {formatCurrency(item.amount, item.currency)}
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono">{item.currency}</span>
                    </div>
                  </div>

                  {/* Coordinator Match Badge */}
                  {matchedGroup && (
                    <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-purple-950/70 border border-purple-700/60 text-purple-200 text-xs font-medium">
                      <Sparkles className="h-3.5 w-3.5 text-yellow-300 shrink-0" />
                      <span>
                        <strong>Coordinator Match:</strong> {matchedGroup.coordinatorName} (
                        {matchedGroup.subItems.length} Students • Rs{' '}
                        {matchedGroup.totalMonthlyCommitment.toLocaleString()})
                      </span>
                    </div>
                  )}

                  {/* Inline 1-to-Many Planned Schedule Linker */}
                  {rosterItems.length > 0 && item.direction !== 'INCOME' && !item.isOTPBlocked && (() => {
                    const autoMatches = findMatchingRosterItemsForTransaction(rosterItems, {
                      type: item.direction,
                      merchantOrRecipient: item.merchantOrRecipient,
                      description: item.rawText,
                      itemizedList: item.itemizedList
                    });
                    const explicitIds = selectedRosterIdsByItem[item.id];
                    const activeIds = explicitIds !== undefined ? explicitIds : autoMatches.map(r => r.id);
                    const isExpanded = Boolean(expandedRosterPickerIds[item.id]);

                    return (
                      <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-slate-400 font-semibold">Planned Schedules:</span>
                            {activeIds.length === 0 ? (
                              <span className="text-slate-500 italic">None linked</span>
                            ) : (
                              activeIds.map(rId => {
                                const r = rosterItems.find(x => x.id === rId);
                                if (!r) return null;
                                return (
                                  <span
                                    key={rId}
                                    className="px-2 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-700/60 text-emerald-300 font-semibold"
                                  >
                                    {r.name}
                                  </span>
                                );
                              })
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <label className="flex items-center gap-1 text-[11px] font-semibold text-amber-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(recurringItemIds[item.id])}
                                onChange={e =>
                                  setRecurringItemIds(prev => ({ ...prev, [item.id]: e.target.checked }))
                                }
                                className="rounded border-slate-600 text-amber-500"
                              />
                              <span>Monthly Recurring</span>
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRosterPickerIds(prev => ({ ...prev, [item.id]: !isExpanded }))
                              }
                              className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 shrink-0"
                            >
                              {isExpanded ? 'Hide Schedules' : '+ Link 1-to-Many'}
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80 max-h-40 overflow-y-auto">
                            {rosterItems.map(r => {
                              const checked = activeIds.includes(r.id);
                              return (
                                <label
                                  key={r.id}
                                  className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${
                                    checked
                                      ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200'
                                      : 'bg-slate-900/70 border-slate-800 text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5 truncate">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        const next = checked
                                          ? activeIds.filter(x => x !== r.id)
                                          : [...activeIds, r.id];
                                        setSelectedRosterIdsByItem(prev => ({ ...prev, [item.id]: next }));
                                      }}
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
                      </div>
                    );
                  })()}

                  {/* Inline Editor (or Read-only Summary) */}
                  {isEditing ? (
                    <div className="bg-slate-950/90 border border-emerald-800/50 rounded-xl p-3 space-y-2.5 text-xs">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">1. Income or Expense?</label>
                        <div className="grid grid-cols-3 sm:grid-cols-7 gap-1 bg-slate-900 p-1 rounded-lg border border-slate-700">
                          {(
                            [
                              { id: 'INCOME', label: '+ Income' },
                              { id: 'EXPENSE', label: '− Expense' },
                              { id: 'CREDIT_CARD_SWIPE', label: 'CC Swipe' },
                              { id: 'CREDIT_CARD_PAYMENT', label: 'CC Pay' },
                              { id: 'TRANSFER', label: 'Transfer' },
                              { id: 'GIVE_LOAN', label: 'Give Loan' },
                              { id: 'LOAN_REPAYMENT', label: 'Loan Repaid' }
                            ] as const
                          ).map(opt => {
                            const isLoanRepaySelected =
                              item.direction === 'TRANSFER' &&
                              ((item.category === 'Loan' && item.subCategory === 'Loan Repayment') || item.category === 'Loan Repayment');
                            const isGiveLoanSelected =
                              item.direction === 'TRANSFER' &&
                              item.category === 'Loan' &&
                              item.subCategory === 'Loan Given';
                            const isActive =
                              opt.id === 'LOAN_REPAYMENT'
                                ? isLoanRepaySelected
                                : opt.id === 'GIVE_LOAN'
                                ? isGiveLoanSelected
                                : opt.id === 'TRANSFER'
                                ? item.direction === 'TRANSFER' && !isLoanRepaySelected && !isGiveLoanSelected
                                : item.direction === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  if (opt.id === 'GIVE_LOAN') {
                                    const currentSrc = accounts.find(a => a.id === item.inferredAccountId);
                                    const bankAcc =
                                      (currentSrc && currentSrc.type !== 'LOAN_RECEIVABLE' ? currentSrc : undefined) ||
                                      accounts.find(a => a.type === 'BANK' && a.currency === (item.currency || 'PKR')) ||
                                      accounts.find(a => a.type === 'BANK');
                                    const loanAcc =
                                      accounts.find(a => a.type === 'LOAN_RECEIVABLE' && a.currency === (item.currency || 'PKR')) ||
                                      accounts.find(a => a.type === 'LOAN_RECEIVABLE');
                                    handleUpdateField(item.id, {
                                      direction: 'TRANSFER',
                                      category: 'Loan',
                                      subCategory: 'Loan Given',
                                      inferredAccountId: bankAcc?.id || item.inferredAccountId,
                                      destinationAccountId: loanAcc?.id || item.destinationAccountId
                                    });
                                    return;
                                  }
                                  if (opt.id === 'LOAN_REPAYMENT') {
                                    const currentSrc = accounts.find(a => a.id === item.inferredAccountId);
                                    const loanAcc =
                                      accounts.find(a => a.type === 'LOAN_RECEIVABLE' && a.currency === (item.currency || 'PKR')) ||
                                      accounts.find(a => a.type === 'LOAN_RECEIVABLE');
                                    const bankAcc =
                                      (currentSrc && currentSrc.type !== 'LOAN_RECEIVABLE' ? currentSrc : undefined) ||
                                      accounts.find(a => a.type === 'BANK' && a.currency === (item.currency || 'PKR')) ||
                                      accounts.find(a => a.type === 'BANK');
                                    handleUpdateField(item.id, {
                                      direction: 'TRANSFER',
                                      category: 'Loan',
                                      subCategory: 'Loan Repayment',
                                      inferredAccountId: loanAcc?.id || item.inferredAccountId,
                                      destinationAccountId: bankAcc?.id || item.destinationAccountId
                                    });
                                    return;
                                  }
                                  const nextDir = opt.id;
                                  const nextDest =
                                    nextDir === 'CREDIT_CARD_PAYMENT' || nextDir === 'TRANSFER'
                                      ? item.destinationAccountId ||
                                        pickDefaultDestinationId(nextDir, item.inferredAccountId, item.rawText)
                                      : undefined;
                                  handleUpdateField(item.id, {
                                    direction: nextDir,
                                    destinationAccountId: nextDest,
                                    category:
                                      nextDir === 'CREDIT_CARD_PAYMENT'
                                        ? 'Credit Card Payment'
                                        : nextDir === 'TRANSFER'
                                        ? 'Transfer'
                                        : (item.category === 'Loan Repayment' || item.category === 'Loan')
                                        ? 'Uncategorized'
                                        : item.category,
                                    subCategory:
                                      nextDir === 'TRANSFER' && (item.subCategory === 'Loan Repayment' || item.subCategory === 'Loan Given')
                                        ? undefined
                                        : item.subCategory
                                  });
                                }}
                                className={`py-1 rounded text-[10px] font-semibold transition ${
                                  isActive
                                    ? opt.id === 'INCOME' || opt.id === 'CREDIT_CARD_PAYMENT' || opt.id === 'LOAN_REPAYMENT'
                                      ? 'bg-emerald-600 text-white'
                                      : opt.id === 'GIVE_LOAN'
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-rose-600 text-white'
                                    : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Amount</label>
                          <input
                            type="number"
                            step="any"
                            value={item.amount || ''}
                            placeholder="0.00"
                            onChange={e =>
                              handleUpdateField(item.id, { amount: parseFloat(e.target.value) || 0 })
                            }
                            className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Currency</label>
                          <ModernPicker
                            title="Select Currency"
                            ariaLabel="SMS Item Currency Picker"
                            value={item.currency}
                            options={supportedCurrencies.map(c => ({ value: c, label: c }))}
                            onChange={val => handleUpdateField(item.id, { currency: val })}
                            className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg !text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Date</label>
                          <input
                            type="date"
                            value={item.date}
                            onChange={e => handleUpdateField(item.id, { date: e.target.value })}
                            className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Time</label>
                          <input
                            type="time"
                            value={item.transactionTime || ''}
                            onChange={e => handleUpdateField(item.id, { transactionTime: e.target.value })}
                            className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                          />
                        </div>
                      </div>

                      {item.direction === 'CREDIT_CARD_PAYMENT' || item.direction === 'TRANSFER' ? (
                        (() => {
                          const srcAcc = accounts.find(a => a.id === item.inferredAccountId);
                          const effectiveDestId =
                            item.destinationAccountId ||
                            pickDefaultDestinationId(item.direction, item.inferredAccountId, item.rawText) ||
                            '';
                          const dstAcc = accounts.find(a => a.id === effectiveDestId);
                          const isCCPay = item.direction === 'CREDIT_CARD_PAYMENT';
                          const isLoanRepay =
                            item.direction === 'TRANSFER' &&
                            ((item.category === 'Loan' && item.subCategory === 'Loan Repayment') || item.category === 'Loan Repayment');
                          const isGiveLoan =
                            item.direction === 'TRANSFER' &&
                            item.category === 'Loan' &&
                            item.subCategory === 'Loan Given';
                          const srcOptions = isLoanRepay
                            ? [
                                ...accounts.filter(a => a.type === 'LOAN_RECEIVABLE'),
                                ...accounts.filter(a => a.type !== 'LOAN_RECEIVABLE')
                              ]
                            : isGiveLoan
                            ? [
                                ...accounts.filter(a => a.type !== 'LOAN_RECEIVABLE' && a.type !== 'CREDIT_CARD'),
                                ...accounts.filter(a => a.type === 'LOAN_RECEIVABLE' || a.type === 'CREDIT_CARD')
                              ]
                            : accounts;
                          const destOptions = isCCPay
                            ? [
                                ...accounts.filter(a => a.type === 'CREDIT_CARD' && a.id !== item.inferredAccountId),
                                ...accounts.filter(a => a.type !== 'CREDIT_CARD' && a.id !== item.inferredAccountId)
                              ]
                            : isLoanRepay
                            ? [
                                ...accounts.filter(a => a.type !== 'LOAN_RECEIVABLE' && a.type !== 'CREDIT_CARD' && a.id !== item.inferredAccountId),
                                ...accounts.filter(a => (a.type === 'LOAN_RECEIVABLE' || a.type === 'CREDIT_CARD') && a.id !== item.inferredAccountId)
                              ]
                            : isGiveLoan
                            ? [
                                ...accounts.filter(a => a.type === 'LOAN_RECEIVABLE' && a.id !== item.inferredAccountId),
                                ...accounts.filter(a => a.type !== 'LOAN_RECEIVABLE' && a.id !== item.inferredAccountId)
                              ]
                            : accounts.filter(a => a.id !== item.inferredAccountId);
                          const crossCurrency = Boolean(dstAcc && srcAcc && dstAcc.currency !== srcAcc.currency);
                          return (
                            <div className="space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div className={isLoanRepay ? 'order-2' : 'order-1'}>
                                  <label className="text-[10px] text-slate-400 block mb-1">
                                    {isCCPay
                                      ? 'Paid From (Source Bank/Wallet)'
                                      : isLoanRepay
                                      ? 'From Loan Account (Settled → 0)'
                                      : isGiveLoan
                                      ? 'From Bank / Wallet (Debited)'
                                      : 'From Account'}
                                  </label>
                                  <ModernPicker
                                    title={
                                      isCCPay
                                        ? 'Paid From (Source Bank/Wallet)'
                                        : isLoanRepay
                                        ? 'From Loan Account'
                                        : isGiveLoan
                                        ? 'From Bank / Wallet'
                                        : 'From Account'
                                    }
                                    ariaLabel="SMS Transfer Source Account"
                                    value={item.inferredAccountId || ''}
                                    options={sortAccountsAlphabetically(srcOptions).map(acc => ({
                                      value: acc.id,
                                      label: `${formatAccountDisplayName(acc)}${acc.cardLast4 ? ` (*${acc.cardLast4})` : ''} (${acc.currency})`
                                    }))}
                                    onChange={val => {
                                      handleUpdateField(item.id, { inferredAccountId: val });
                                      if (item.cardLast4) {
                                        setRememberCardIds(prev => ({ ...prev, [item.id]: true }));
                                      }
                                    }}
                                    className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg !text-xs"
                                  />
                                </div>
                                <div className={isLoanRepay ? 'order-1' : 'order-2'}>
                                  <label className="text-[10px] text-slate-400 block mb-1">
                                    {isCCPay
                                      ? 'To Credit Card (Destination)'
                                      : isLoanRepay
                                      ? 'To Bank / Wallet (Credited)'
                                      : isGiveLoan
                                      ? 'To Loan Receivable (Asset)'
                                      : 'To Account (Destination)'}
                                  </label>
                                  <ModernPicker
                                    title={
                                      isCCPay
                                        ? 'To Credit Card (Destination)'
                                        : isLoanRepay
                                        ? 'To Bank / Wallet (Credited)'
                                        : isGiveLoan
                                        ? 'To Loan Receivable'
                                        : 'To Destination Account'
                                    }
                                    ariaLabel="SMS Transfer Destination Account"
                                    value={effectiveDestId}
                                    options={sortAccountsAlphabetically(destOptions).map(acc => ({
                                      value: acc.id,
                                      label: `${formatAccountDisplayName(acc)} (${acc.currency})`
                                    }))}
                                    onChange={val =>
                                      handleUpdateField(item.id, {
                                        destinationAccountId: val,
                                        destinationAmount: undefined
                                      })
                                    }
                                    className="!px-2 !py-1.5 !bg-slate-900 !border-emerald-700/60 !rounded-lg !text-xs"
                                  />
                                </div>
                              </div>
                              {crossCurrency && dstAcc && srcAcc && (() => {
                                const effectiveDestVal =
                                  item.destinationAmount ??
                                  (item.currency === dstAcc.currency
                                    ? item.amount
                                    : Number(
                                        convertCurrencySync(
                                          item.amount || 0,
                                          item.currency || srcAcc.currency,
                                          dstAcc.currency,
                                          fxRates
                                        ).toFixed(2)
                                      ));
                                const effectiveSourceVal =
                                  item.currency === srcAcc.currency
                                    ? item.amount
                                    : Number(
                                        convertCurrencySync(
                                          effectiveDestVal || 0,
                                          dstAcc.currency,
                                          srcAcc.currency,
                                          fxRates
                                        ).toFixed(2)
                                      );
                                const isManualFX = Boolean(item.fxLocked);
                                return (
                                  <div className="bg-cyan-950/25 border border-cyan-800/40 rounded-lg p-2.5 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[10px] font-semibold text-cyan-200 uppercase tracking-wide">
                                        {isManualFX ? '🔒 Manual FX Locked' : '🔄 Auto Live FX'}
                                      </span>
                                      <label className="flex items-center gap-1.5 text-[11px] text-cyan-200 cursor-pointer select-none">
                                        <input
                                          type="checkbox"
                                          checked={isManualFX}
                                          onChange={e => {
                                            const checked = e.target.checked;
                                            if (checked) {
                                              handleUpdateField(item.id, {
                                                fxLocked: true,
                                                amount: effectiveSourceVal,
                                                currency: srcAcc.currency,
                                                destinationAmount: effectiveDestVal
                                              });
                                            } else {
                                              handleUpdateField(item.id, {
                                                fxLocked: false,
                                                destinationAmount: undefined
                                              });
                                            }
                                          }}
                                          className="w-3.5 h-3.5 rounded border-cyan-500 text-cyan-500 bg-slate-900"
                                        />
                                        <span>Edit &amp; Lock Manually</span>
                                      </label>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <div>
                                        <label className="text-[10px] text-rose-300 block mb-1">
                                          Source Cost ({srcAcc.currency})
                                        </label>
                                        <input
                                          type="number"
                                          step="any"
                                          readOnly={!isManualFX}
                                          value={effectiveSourceVal || ''}
                                          placeholder={`0.00 ${srcAcc.currency}`}
                                          onChange={e => {
                                            if (!isManualFX) return;
                                            const val = parseFloat(e.target.value) || 0;
                                            handleUpdateField(item.id, {
                                              amount: val,
                                              currency: srcAcc.currency,
                                              destinationAmount: effectiveDestVal,
                                              fxLocked: true
                                            });
                                          }}
                                          className={`w-full px-2.5 py-1.5 rounded-lg font-mono border ${
                                            isManualFX
                                              ? 'bg-slate-900 border-rose-500/70 text-white'
                                              : 'bg-slate-900/50 border-slate-700/70 text-slate-300 cursor-not-allowed'
                                          }`}
                                        />
                                      </div>
                                      <div>
                                        <label className="text-[10px] text-cyan-300 block mb-1">
                                          Destination Credit ({dstAcc.currency})
                                        </label>
                                        <input
                                          type="number"
                                          step="any"
                                          readOnly={!isManualFX}
                                          value={effectiveDestVal || ''}
                                          placeholder={`0.00 ${dstAcc.currency}`}
                                          onChange={e => {
                                            if (!isManualFX) return;
                                            const val = e.target.value ? parseFloat(e.target.value) : 0;
                                            handleUpdateField(item.id, {
                                              destinationAmount: val,
                                              fxLocked: true
                                            });
                                          }}
                                          className={`w-full px-2.5 py-1.5 rounded-lg font-mono border ${
                                            isManualFX
                                              ? 'bg-slate-900 border-cyan-500/70 text-white'
                                              : 'bg-slate-900/50 border-slate-700/70 text-slate-300 cursor-not-allowed'
                                          }`}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                );
                              })()}
                              <div className="text-[10px] text-emerald-300 bg-emerald-950/30 border border-emerald-800/40 rounded-lg px-2.5 py-1.5">
                                {isCCPay
                                  ? 'Subtracts from Source & reduces Credit Card pending — Net Total stays identical (no double counting).'
                                  : isLoanRepay
                                  ? 'Loan Repaid — subtracts from Loan (toward 0) & adds to Bank (Net Total unchanged).'
                                  : isGiveLoan
                                  ? 'Give Loan — subtracts from Bank/Liquid Cash & adds to Loan Receivable (Net Total unchanged).'
                                  : 'Internal Transfer — subtracts from Source & adds to Destination (Net Total unchanged).'}
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] text-slate-400 block mb-1">
                              {item.direction === 'INCOME'
                                ? 'Deposit To Account'
                                : item.direction === 'CREDIT_CARD_SWIPE'
                                ? 'Credit Card'
                                : 'Pay From Account'}
                            </label>
                            <ModernPicker
                              title={
                                item.direction === 'CREDIT_CARD_SWIPE'
                                  ? 'Select Credit Card'
                                  : item.direction === 'INCOME'
                                  ? 'Deposited Into Account'
                                  : 'Pay From Account'
                              }
                              ariaLabel="Inbox Account Picker"
                              value={item.inferredAccountId || ''}
                              options={(() => {
                                const sortedPay = sortAccountsAlphabetically(filterPaymentAccounts(accounts));
                                const ordered =
                                  item.direction === 'CREDIT_CARD_SWIPE'
                                    ? [
                                        ...sortedPay.filter(a => a.type === 'CREDIT_CARD'),
                                        ...sortedPay.filter(a => a.type !== 'CREDIT_CARD')
                                      ]
                                    : sortedPay;
                                return ordered.map(acc => ({
                                  value: acc.id,
                                  label: `${formatAccountDisplayName(acc)}${acc.cardLast4 ? ` (*${acc.cardLast4})` : ''} (${acc.currency})`,
                                  subtitle: acc.type === 'CREDIT_CARD' ? 'Credit Card [CC]' : acc.type.replace(/_/g, ' ')
                                }));
                              })()}
                              onChange={val => {
                                handleUpdateField(item.id, { inferredAccountId: val });
                                if (item.cardLast4) {
                                  setRememberCardIds(prev => ({ ...prev, [item.id]: true }));
                                }
                              }}
                              className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block mb-1">Category</label>
                            <ModernPicker
                              title="Select Category"
                              ariaLabel="Category Picker"
                              value={item.category || 'Misc / Others'}
                              options={Array.from(
                                new Set([
                                  ...dynamicInboxCategories,
                                  ...(item.category ? [item.category] : [])
                                ])
                              ).map(cat => ({ value: cat, label: cat }))}
                              onChange={val => handleUpdateField(item.id, { category: val })}
                              allowAddNew
                              addNewLabel="Add new category"
                              onAddNew={val => handleAddInboxCategory(val, item.direction)}
                              className="!px-2 !py-1.5 !bg-slate-900 !border-slate-700 !rounded-lg"
                            />
                          </div>
                        </div>
                      )}

                      {item.direction !== 'TRANSFER' &&
                        item.direction !== 'CREDIT_CARD_PAYMENT' &&
                        item.currency !== 'PKR' &&
                        item.amount > 0 && (() => {
                          const autoPKR = Math.round(
                            convertCurrencySync(item.amount, item.currency, 'PKR', fxRates)
                          );
                          const isManualPKR = Boolean(item.fxLocked);
                          const displayPKR = isManualPKR && item.manualPKR !== undefined ? item.manualPKR : autoPKR;
                          return (
                            <div className="bg-cyan-950/20 border border-cyan-800/40 rounded-lg p-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-semibold text-cyan-200 uppercase tracking-wide">
                                  {isManualPKR ? '🔒 Manual PKR Locked' : '🔄 Auto Live PKR'}
                                </span>
                                <label className="flex items-center gap-1.5 text-[11px] text-cyan-200 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={isManualPKR}
                                    onChange={e => {
                                      const checked = e.target.checked;
                                      handleUpdateField(item.id, {
                                        fxLocked: checked,
                                        manualPKR: checked ? autoPKR : undefined
                                      });
                                    }}
                                    className="w-3.5 h-3.5 rounded border-cyan-500 text-cyan-500 bg-slate-900"
                                  />
                                  <span>Edit &amp; Lock Manually</span>
                                </label>
                              </div>
                              <div>
                                <label className="text-[10px] text-slate-400 block mb-1">
                                  Equivalent in PKR
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  readOnly={!isManualPKR}
                                  value={displayPKR || ''}
                                  onChange={e => {
                                    if (!isManualPKR) return;
                                    handleUpdateField(item.id, {
                                      fxLocked: true,
                                      manualPKR: parseFloat(e.target.value) || 0
                                    });
                                  }}
                                  className={`w-full px-2.5 py-1.5 rounded-lg font-mono border ${
                                    isManualPKR
                                      ? 'bg-slate-900 border-cyan-500/70 text-white'
                                      : 'bg-slate-900/50 border-slate-700/70 text-slate-300 cursor-not-allowed'
                                  }`}
                                />
                              </div>
                            </div>
                          );
                        })()}

                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">
                          {item.direction === 'INCOME'
                            ? 'Received From / Source'
                            : item.direction === 'CREDIT_CARD_PAYMENT' || item.direction === 'TRANSFER'
                            ? 'Reference / Note'
                            : 'Merchant / Payee'}
                        </label>
                        <textarea
                          rows={2}
                          maxLength={1000}
                          placeholder="Paid to / deliverables (e.g. DEWA + Etisalat + School Fees)"
                          value={item.merchantOrRecipient}
                          onChange={e =>
                            handleUpdateField(item.id, { merchantOrRecipient: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white resize-y"
                        />
                      </div>

                      {(item.category === 'Petrol' || item.category === 'Fuel') &&
                        (item.direction === 'EXPENSE' || item.direction === 'CREDIT_CARD_SWIPE') && (
                          <div className="grid grid-cols-2 gap-2 bg-slate-900/70 border border-slate-800 rounded-lg p-2">
                            <div>
                              <label className="text-[10px] text-slate-400 block mb-1">Fuel Liters (optional)</label>
                              <input
                                type="number"
                                step="0.01"
                                value={item.fuelDetails?.liters ?? ''}
                                placeholder="e.g. 42.5"
                                onChange={e =>
                                  handleUpdateField(item.id, {
                                    fuelDetails: {
                                      ...item.fuelDetails,
                                      liters: e.target.value ? parseFloat(e.target.value) : undefined
                                    }
                                  })
                                }
                                className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded text-white font-mono"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-slate-400 block mb-1">Price / Liter (optional)</label>
                              <input
                                type="number"
                                step="0.01"
                                value={item.fuelDetails?.pricePerLiter ?? ''}
                                placeholder="e.g. 2.74"
                                onChange={e =>
                                  handleUpdateField(item.id, {
                                    fuelDetails: {
                                      ...item.fuelDetails,
                                      pricePerLiter: e.target.value ? parseFloat(e.target.value) : undefined
                                    }
                                  })
                                }
                                className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded text-white font-mono"
                              />
                            </div>
                          </div>
                        )}

                      {item.cardLast4 && item.inferredAccountId && (
                        <div className="space-y-1.5">
                          <div
                            className={`flex items-center justify-between text-[11px] px-2.5 py-1 rounded-lg border ${
                              item.cardLast4Matched
                                ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-300'
                                : 'bg-amber-950/40 border-amber-700/60 text-amber-300'
                            }`}
                          >
                            <span>
                              {item.cardLast4Matched
                                ? `Matched: ${item.matchedCardName || `Entry *${item.cardLast4}`} (*${item.cardLast4})`
                                : `New ${item.detectedSuffixKind === 'BANK' ? 'bank account' : 'card/account'} *${item.cardLast4} detected — not in Registry yet`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setCardFilterLast4(item.cardLast4);
                                setIsCardRegistryOpen(true);
                              }}
                              className="text-cyan-300 hover:text-cyan-200 font-semibold ml-2 shrink-0"
                            >
                              Registry
                            </button>
                          </div>
                          <label className="flex items-center space-x-2 text-[11px] text-emerald-300 bg-emerald-950/30 border border-emerald-800/50 rounded-lg px-2.5 py-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={rememberCardIds[item.id] !== false}
                              onChange={e =>
                                setRememberCardIds(prev => ({ ...prev, [item.id]: e.target.checked }))
                              }
                              className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                            />
                            <span>
                              Remember <strong>*{item.cardLast4}</strong> for{' '}
                              <strong>
                                {item.direction === 'TRANSFER' && ((item.category === 'Loan' && item.subCategory === 'Loan Repayment') || item.category === 'Loan Repayment') && item.destinationAccountId
                                  ? accounts.find(a => a.id === item.destinationAccountId)?.name || accountName
                                  : accountName}
                              </strong>
                            </span>
                          </label>
                          {rememberCardIds[item.id] !== false && (
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className="text-slate-400">Save as:</span>
                              {(
                                [
                                  { id: 'CARD', label: 'Card' },
                                  { id: 'BANK', label: 'Bank Account' },
                                  { id: 'OTHER', label: 'Others' }
                                ] as const
                              ).map(opt => {
                                const current = rememberEntryTypeIds[item.id] || item.detectedSuffixKind || 'CARD';
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      setRememberEntryTypeIds(prev => ({ ...prev, [item.id]: opt.id }))
                                    }
                                    className={`px-2 py-0.5 rounded font-semibold transition ${
                                      current === opt.id
                                        ? 'bg-cyan-600 text-white'
                                        : 'bg-slate-900 text-slate-400 border border-slate-700 hover:text-white'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="bg-slate-900/80 border border-slate-700/80 rounded-lg p-2 space-y-1.5">
                        <input
                          type="text"
                          value={item.itemizedList || ''}
                          onChange={e => handleUpdateField(item.id, { itemizedList: e.target.value })}
                          placeholder="Bill details / grocery list / invoice notes (optional)..."
                          className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded text-[11px] text-white"
                        />
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 flex items-center space-x-1">
                            <Paperclip className="h-3 w-3 text-cyan-400" />
                            <span>Bill Snapshot / PDF ({item.attachments?.length || 0})</span>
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
                                  handleUpdateField(item.id, {
                                    attachments: [...(item.attachments || []), ...added]
                                  });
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
                                  handleUpdateField(item.id, {
                                    attachments: [...(item.attachments || []), ...added]
                                  });
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                        </div>
                        {item.attachments && item.attachments.length > 0 && (
                          <div className="space-y-1">
                            {item.attachments.map(att => (
                              <div
                                key={att.id}
                                className="flex items-center justify-between text-[10px] bg-slate-950 px-2 py-0.5 rounded border border-slate-800"
                              >
                                <span className="text-slate-200 truncate">{att.name}</span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteReceiptBlob(att.id);
                                    handleUpdateField(item.id, {
                                      attachments: (item.attachments || []).filter(a => a.id !== att.id)
                                    });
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

                      {showKhumsOption && (item.direction === 'EXPENSE' || item.direction === 'CREDIT_CARD_SWIPE') && (
                        <label className="flex items-center space-x-2 text-[11px] text-purple-200 bg-purple-950/30 border border-purple-800/50 rounded-lg px-2.5 py-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(item.isKhumsPayment) || item.category.toLowerCase() === 'khums'}
                            onChange={e =>
                              handleUpdateField(item.id, {
                                isKhumsPayment: e.target.checked,
                                category: e.target.checked ? 'Khums' : item.category
                              })
                            }
                            className="rounded border-purple-700 bg-slate-900 text-purple-500"
                          />
                          <Scale className="h-3.5 w-3.5 text-purple-400" />
                          <span>Count as Khums Payment (updates Remaining Due)</span>
                        </label>
                      )}

                      <div className="text-[10px] text-slate-500 font-mono bg-slate-900/70 p-2 rounded border border-slate-800 break-words">
                        SMS: {item.rawText}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 space-y-2 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="text-slate-500">Account:</span>
                          <div className="text-slate-200 font-semibold truncate mt-0.5">{accountName}</div>
                        </div>

                      <div>
                        <span className="text-slate-500">Category / Sub:</span>
                        <div className="text-emerald-400 font-semibold truncate mt-0.5">
                          {item.category} {item.subCategory ? `• ${item.subCategory}` : ''}
                        </div>
                      </div>

                      <div>
                        <span className="text-slate-500">Date:</span>
                        <div className="text-slate-300 font-mono mt-0.5">
                          {formatDatePretty(item.date)}
                        </div>
                      </div>

                      <div>
                        <span className="text-slate-500">Parser Rule:</span>
                        <div className="text-cyan-300 font-mono truncate mt-0.5">{item.ruleApplied}</div>
                      </div>
                      </div>
                      {(() => {
                        const acc = accounts.find(a => a.id === item.inferredAccountId);
                        if (!acc || acc.currency !== item.currency || item.amount <= 0) return null;
                        const prev = acc.currentBalance || 0;
                        const delta =
                          item.direction === 'INCOME' || item.direction === 'CREDIT_CARD_PAYMENT'
                            ? item.amount
                            : -item.amount;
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
                      {item.cardLast4 && (
                        <div
                          className={`flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg border ${
                            item.cardLast4Matched
                              ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-300'
                              : 'bg-amber-950/40 border-amber-700/60 text-amber-300'
                          }`}
                        >
                          <span>
                            {item.cardLast4Matched
                              ? `${item.detectedSuffixKind === 'BANK' ? 'Account' : item.detectedSuffixKind === 'OTHER' ? 'Ref' : 'Card'} *${item.cardLast4} → ${item.matchedCardName || 'Matched'}`
                              : `New ${item.detectedSuffixKind === 'BANK' ? 'bank account' : 'card/account'} *${item.cardLast4} detected — tap Edit to assign or open Registry`}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setCardFilterLast4(item.cardLast4);
                              setIsCardRegistryOpen(true);
                            }}
                            className="text-cyan-300 hover:text-cyan-200 font-semibold ml-2 shrink-0"
                          >
                            Cards
                          </button>
                        </div>
                      )}
                      <div className="bg-slate-900/80 border border-slate-700/80 rounded-lg p-2 space-y-1.5">
                        <input
                          type="text"
                          value={item.itemizedList || ''}
                          onChange={e => handleUpdateField(item.id, { itemizedList: e.target.value })}
                          placeholder="Bill details / grocery list / invoice notes (optional)..."
                          className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded text-[11px] text-white"
                        />
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 flex items-center space-x-1">
                            <Paperclip className="h-3 w-3 text-cyan-400" />
                            <span>Bill Snapshot / PDF ({item.attachments?.length || 0})</span>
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
                                  handleUpdateField(item.id, {
                                    attachments: [...(item.attachments || []), ...added]
                                  });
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
                                  handleUpdateField(item.id, {
                                    attachments: [...(item.attachments || []), ...added]
                                  });
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                        </div>
                        {item.attachments && item.attachments.length > 0 && (
                          <div className="space-y-1">
                            {item.attachments.map(att => (
                              <div
                                key={att.id}
                                className="flex items-center justify-between text-[10px] bg-slate-950 px-2 py-0.5 rounded border border-slate-800"
                              >
                                <span className="text-slate-200 truncate">{att.name}</span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteReceiptBlob(att.id);
                                    handleUpdateField(item.id, {
                                      attachments: (item.attachments || []).filter(a => a.id !== att.id)
                                    });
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

                      {showKhumsOption && (item.direction === 'EXPENSE' || item.direction === 'CREDIT_CARD_SWIPE') && (
                        <label className="flex items-center space-x-2 text-[11px] text-purple-200 bg-purple-950/30 border border-purple-800/50 rounded-lg px-2.5 py-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(item.isKhumsPayment) || item.category.toLowerCase() === 'khums'}
                            onChange={e =>
                              handleUpdateField(item.id, {
                                isKhumsPayment: e.target.checked,
                                category: e.target.checked ? 'Khums' : item.category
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

                  {/* Phone / Fuel / Available Limit Indicators */}
                  {(item.beneficiaryPhone || item.fuelDetails || item.availableLimit !== undefined) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {item.availableLimit !== undefined && (
                        <span className="inline-flex items-center text-[10px] font-mono text-cyan-300 bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-800">
                          <CreditCard className="h-3 w-3 mr-1" />
                          Avail Limit: {formatCurrency(item.availableLimit, item.availableLimitCurrency || item.currency)}
                        </span>
                      )}
                      {item.beneficiaryPhone && (
                        <span className="inline-flex items-center text-[10px] font-mono text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800">
                          <Phone className="h-3 w-3 mr-1" />
                          {item.beneficiaryPhone} ({item.paymentChannel || 'Phone'})
                        </span>
                      )}

                      {item.fuelDetails && (
                        <span className="inline-flex items-center text-[10px] font-mono text-amber-300 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-800">
                          <Fuel className="h-3 w-3 mr-1 text-amber-400" />
                          {item.fuelDetails.liters ? `${item.fuelDetails.liters} Liters` : ''}
                          {item.fuelDetails.pricePerLiter
                            ? ` @ Rs ${item.fuelDetails.pricePerLiter}`
                            : ''}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingIds(prev => ({ ...prev, [item.id]: !isEditing }))
                        }
                        className="flex items-center space-x-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold transition"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-cyan-400" />
                        <span>{isEditing ? 'Done Edit' : 'Edit'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDiscardItem(item.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg transition"
                        title="Discard without posting"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>

                      {dismissPromptId === item.id && (
                        <div className="flex flex-wrap items-center gap-1 bg-slate-900 border border-rose-500/40 rounded-lg px-2 py-1">
                          <span className="text-[10px] text-slate-300 font-semibold mr-0.5">Why?</span>
                          <button
                            type="button"
                            onClick={() => handleDiscardItem(item.id, 'AD_SPAM')}
                            className="px-2 py-0.5 rounded bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 text-[10px] font-bold transition"
                          >
                            Ad / Spam
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDiscardItem(item.id, 'DUPLICATE')}
                            className="px-2 py-0.5 rounded bg-amber-600/20 hover:bg-amber-600/40 text-amber-300 text-[10px] font-bold transition"
                          >
                            Duplicate
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDiscardItem(item.id, 'OTHER')}
                            className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 text-[10px] font-bold transition"
                          >
                            Other
                          </button>
                          <button
                            type="button"
                            onClick={() => setDismissPromptId(null)}
                            className="px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleLearnRule(item)}
                        className="flex items-center space-x-1 text-xs text-slate-400 hover:text-emerald-400 transition"
                        title="Always map this merchant"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Always map</span>
                      </button>
                    </div>

                    <div className="flex items-center space-x-2 ml-auto">
                      {matchedGroup && (
                        <button
                          type="button"
                          onClick={() => void handleAutoSplitCoordinator(item, matchedGroup)}
                          className="flex items-center space-x-1.5 px-3 py-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold shadow-md shadow-purple-950/50 transition"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-yellow-300" />
                          <span>Split {matchedGroup.subItems.length}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleCommitSingle(item)}
                        disabled={item.amount <= 0 && item.availableLimit === undefined}
                        className="flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold shadow-sm transition"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>
                          {item.amount <= 0 && item.availableLimit !== undefined
                            ? 'Save Limit'
                            : 'Approve & Post'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Android Bridge Modal */}
      <AndroidBridgeModal isOpen={showAndroidModal} onClose={() => setShowAndroidModal(false)} />

      {/* Card Last-4 Registry Modal */}
      <CardRegistryModal
        isOpen={isCardRegistryOpen}
        onClose={() => setIsCardRegistryOpen(false)}
        accounts={accounts}
        initialFilterLast4={cardFilterLast4}
      />

      {/* 1-to-Many Planned Schedule Auto-Link Confirmation Modal */}
      {pendingScheduleLink && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  <span>Link to Planned Schedules ({pendingScheduleLink.monthYM})</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Matched from Paid To / Description for{' '}
                  <strong className="text-slate-200">
                    {pendingScheduleLink.tx.amount} {pendingScheduleLink.tx.currency}
                  </strong>
                  . Confirm which deliverable(s) to mark Completed:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingScheduleLink(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {rosterItems.map(r => {
                const isSelected = pendingScheduleLink.selectedIds.has(r.id);
                const isSuggested = pendingScheduleLink.matchedIds.has(r.id);
                return (
                  <label
                    key={r.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                      isSelected
                        ? 'bg-emerald-950/60 border-emerald-600/60'
                        : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {
                          setPendingScheduleLink(prev => {
                            if (!prev) return null;
                            const next = new Set(prev.selectedIds);
                            if (next.has(r.id)) next.delete(r.id);
                            else next.add(r.id);
                            return { ...prev, selectedIds: next };
                          });
                        }}
                        className="rounded border-slate-600 text-emerald-500"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">{r.name}</span>
                          {isSuggested && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-900/80 text-[10px] text-emerald-300 font-semibold">
                              Auto-Match
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Day {r.defaultDay} &bull; {r.category}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-bold text-slate-300 shrink-0">
                      {r.defaultAmount.toLocaleString()} {r.currency}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPendingScheduleLink(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                Skip Linking
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ids = Array.from(pendingScheduleLink.selectedIds);
                  const { tx, monthYM } = pendingScheduleLink;
                  for (const id of ids) {
                    const item = await db.roster_items.get(id);
                    if (!item) continue;
                    const prevOverrides = item.monthlyOverrides || {};
                    const prevLinks = prevOverrides[monthYM]?.linkedTxIds || [];
                    await db.roster_items.update(id, {
                      monthlyOverrides: {
                        ...prevOverrides,
                        [monthYM]: {
                          status: 'COMPLETED',
                          linkedTxIds: Array.from(new Set([...prevLinks, tx.id])),
                          updatedAt: new Date().toISOString()
                        }
                      }
                    });
                  }
                  if (ids.length === 1) {
                    await db.transactions.update(tx.id, { rosterItemId: ids[0] });
                  }
                  setPendingScheduleLink(null);
                  notifyStatus(`Linked transaction to ${ids.length} planned schedule(s) for ${monthYM}!`);
                  onRefreshData();
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                Confirm &amp; Link ({pendingScheduleLink.selectedIds.size})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
