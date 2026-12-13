import React, { useState, useMemo, useEffect } from 'react';
import {
  Transaction,
  Account,
  CardMapping,
  Currency,
  FXRate,
  TransactionType,
  TransactionStatus
} from '../types';
import { DEFAULT_FX_RATES } from '../db/defaultData';
import { getEffectiveTransactionPKR } from '../services/fxService';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { normalizeCategoryName } from '../services/categoryService';
import {
  formatCurrency,
  formatDatePretty,
  formatCurrencyMasked,
  compareTransactionsDateTimeDesc,
  compareTransactionsDateTimeAsc,
  getLocalISODate,
  getLocalYearMonth
} from '../utils/formatters';
import {
  Search,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  ArrowDownRight,
  ArrowLeftRight,
  Trash2,
  Phone,
  CreditCard,
  PlusCircle,
  Check,
  Pencil,
  Copy,
  Download,
  FileSpreadsheet,
  Paperclip,
  ListChecks,
  X,
  Scale,
  MessageSquareText
} from 'lucide-react';
import { db, deleteReceiptBlob, getReceiptBlob, ReceiptBlobRecord, recalculateAllAccountBalances } from '../db/db';
import { MerchantAvatar } from './MerchantAvatar';
import { adjustKhumsPaymentDelta } from '../services/khumsEngine';
import { getGoogleSheetConfig, pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { TransactionModal } from './TransactionModal';
import { DeletedHistoryModal } from './DeletedHistoryModal';
import { requestAppConfirm } from '../services/uiFeedback';
import { deleteTransactionWithHistory } from '../services/transactionLifecycle';

interface LedgerViewProps {
  transactions: Transaction[];
  accounts: Account[];
  fxRates?: FXRate[];
  initialFilterTab?: 'ALL' | 'NEEDS_REVIEW' | 'KHUMS';
  initialAccountFilter?: 'ALL' | string;
  initialCardLast4Filter?: 'ALL' | string;
  onOpenAddModal: () => void;
  onRefreshData: () => void;
  isPrivacyMasked?: boolean;
  isOriginalCurrencyMode?: boolean;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  transactions,
  accounts,
  fxRates = DEFAULT_FX_RATES,
  initialFilterTab = 'ALL',
  initialAccountFilter = 'ALL',
  initialCardLast4Filter = 'ALL',
  onOpenAddModal,
  onRefreshData,
  isPrivacyMasked = false,
  isOriginalCurrencyMode = true
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CREDIT_CARD' | TransactionType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TransactionStatus>(
    initialFilterTab === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'ALL'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>(
    initialFilterTab === 'KHUMS' ? 'Khums' : 'ALL'
  );
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | Currency>('ALL');
  const [accountFilter, setAccountFilter] = useState<'ALL' | string>(initialAccountFilter);
  const [cardLast4Filter, setCardLast4Filter] = useState<'ALL' | string>(initialCardLast4Filter);
  const [cardMappings, setCardMappings] = useState<CardMapping[]>([]);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [onlyWithReceipt, setOnlyWithReceipt] = useState<boolean>(false);
  const [minAmountPKR, setMinAmountPKR] = useState<number>(0);
  const [sortBy, setSortBy] = useState<
    'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC' | 'CATEGORY_ASC' | 'MERCHANT_ASC'
  >('DATE_DESC');

  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [duplicatingTx, setDuplicatingTx] = useState<Transaction | null>(null);
  const [previewTx, setPreviewTx] = useState<Transaction | null>(null);
  const [previewBlobs, setPreviewBlobs] = useState<Record<string, ReceiptBlobRecord>>({});
  const [showDeletedHistory, setShowDeletedHistory] = useState(false);

  useEffect(() => {
    if (initialFilterTab === 'KHUMS') {
      setCategoryFilter('Khums');
      setStatusFilter('ALL');
      setTypeFilter('ALL');
    } else if (initialFilterTab === 'NEEDS_REVIEW') {
      setStatusFilter('NEEDS_REVIEW');
    }
  }, [initialFilterTab]);

  useEffect(() => {
    setAccountFilter(initialAccountFilter || 'ALL');
  }, [initialAccountFilter]);

  useEffect(() => {
    setCardLast4Filter(initialCardLast4Filter || 'ALL');
  }, [initialCardLast4Filter]);

  useEffect(() => {
    db.card_mappings.toArray().then(setCardMappings).catch(() => {});
  }, [transactions.length]);

  const cardHolderByLast4 = useMemo(() => {
    const map = new Map<string, string>();
    cardMappings.forEach(c => {
      if (c.last4) map.set(c.last4, c.holderLabel || 'Card');
    });
    return map;
  }, [cardMappings]);

  useEffect(() => {
    let cancelled = false;
    async function loadPreviewBlobs() {
      if (!previewTx) {
        setPreviewBlobs({});
        return;
      }
      const ids = new Set<string>();
      if (previewTx.receiptBlobId) ids.add(previewTx.receiptBlobId);
      for (const att of previewTx.attachments || []) {
        if (att.id) ids.add(att.id);
      }
      const loaded: Record<string, ReceiptBlobRecord> = {};
      for (const id of ids) {
        const rec = await getReceiptBlob(id);
        if (rec) loaded[id] = rec;
      }
      if (!cancelled) setPreviewBlobs(loaded);
    }
    loadPreviewBlobs();
    return () => {
      cancelled = true;
    };
  }, [previewTx]);

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>();
    accounts.forEach(a => map.set(a.id, a));
    return map;
  }, [accounts]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(['Khums', 'Grocery', 'Household & Family', 'Donation & Welfare', 'Bills & Utilities']);
    transactions.forEach(t => {
      if (t.category) set.add(normalizeCategoryName(t.category));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  // Filter transactions
  const filteredTransactions = useMemo(() => {
    return transactions
      .filter(t => {
        if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
        if (typeFilter === 'CREDIT_CARD') {
          if (t.type !== 'CREDIT_CARD_SWIPE' && t.type !== 'CREDIT_CARD_PAYMENT') return false;
        } else if (typeFilter !== 'ALL' && t.type !== typeFilter) {
          return false;
        }
        if (categoryFilter !== 'ALL') {
          const isKhumsTx =
            Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums';
          if (categoryFilter === 'Khums') {
            if (!isKhumsTx) return false;
          } else if (
            normalizeCategoryName(t.category).toLowerCase() !== categoryFilter.toLowerCase() &&
            (t.category || '').toLowerCase() !== categoryFilter.toLowerCase()
          ) {
            return false;
          }
        }
        if (currencyFilter !== 'ALL' && t.currency !== currencyFilter) return false;
        if (accountFilter !== 'ALL') {
          if (t.sourceAccountId !== accountFilter && t.destinationAccountId !== accountFilter) {
            return false;
          }
        }
        if (cardLast4Filter !== 'ALL') {
          if (t.cardLast4 !== cardLast4Filter) {
            return false;
          }
        }
        if (dateFrom && t.date < dateFrom) return false;
        if (dateTo && t.date > dateTo) return false;
        if (onlyWithReceipt && !t.receiptBlobId && (!t.attachments || t.attachments.length === 0)) {
          return false;
        }
        if (minAmountPKR > 0 && Number(t.convertedAmountPKR || 0) < minAmountPKR) {
          return false;
        }

        if (searchTerm.trim() !== '') {
          const query = searchTerm.toLowerCase();
          const merchantMatch = (t.merchantOrRecipient || '').toLowerCase().includes(query);
          const catMatch = (t.category || '').toLowerCase().includes(query);
          const subCatMatch = (t.subCategory || '').toLowerCase().includes(query);
          const descMatch = (t.description || '').toLowerCase().includes(query);
          const itemMatch = (t.itemizedList || '').toLowerCase().includes(query);
          const attMatch = (t.attachments || []).some(a => a.name.toLowerCase().includes(query));
          const phoneMatch = (t.beneficiaryPhone || '').includes(query);
          const channelMatch = (t.paymentChannel || '').toLowerCase().includes(query);
          const amtMatch = String(t.amount).includes(query);

          if (
            !merchantMatch &&
            !catMatch &&
            !subCatMatch &&
            !descMatch &&
            !itemMatch &&
            !attMatch &&
            !phoneMatch &&
            !channelMatch &&
            !amtMatch
          ) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'DATE_ASC':
            return compareTransactionsDateTimeAsc(a, b);
          case 'AMOUNT_DESC':
            return (b.convertedAmountPKR || b.amount || 0) - (a.convertedAmountPKR || a.amount || 0) || compareTransactionsDateTimeDesc(a, b);
          case 'AMOUNT_ASC':
            return (a.convertedAmountPKR || a.amount || 0) - (b.convertedAmountPKR || b.amount || 0) || compareTransactionsDateTimeDesc(a, b);
          case 'CATEGORY_ASC':
            return (a.category || '').localeCompare(b.category || '') || compareTransactionsDateTimeDesc(a, b);
          case 'MERCHANT_ASC':
            return (a.merchantOrRecipient || a.category || '').localeCompare(b.merchantOrRecipient || b.category || '') || compareTransactionsDateTimeDesc(a, b);
          case 'DATE_DESC':
          default:
            return compareTransactionsDateTimeDesc(a, b);
        }
      });
  }, [
    transactions,
    searchTerm,
    typeFilter,
    statusFilter,
    categoryFilter,
    currencyFilter,
    accountFilter,
    cardLast4Filter,
    dateFrom,
    dateTo,
    onlyWithReceipt,
    minAmountPKR,
    sortBy
  ]);

  const summaryPKR = useMemo(() => {
    let income = 0;
    let expense = 0;
    const catTotals = new Map<string, number>();
    const cardTotals = new Map<string, number>();
    for (const t of filteredTransactions) {
      const pkr = getEffectiveTransactionPKR(t, fxRates);
      if (t.type === 'INCOME') {
        income += pkr;
      } else if (t.type === 'EXPENSE' || t.type === 'CREDIT_CARD_SWIPE') {
        expense += pkr;
        const cat = normalizeCategoryName(t.category);
        catTotals.set(cat, (catTotals.get(cat) || 0) + pkr);
        if (t.cardLast4) {
          cardTotals.set(t.cardLast4, (cardTotals.get(t.cardLast4) || 0) + pkr);
        }
      }
    }
    const categories = Array.from(catTotals.entries())
      .map(([category, totalPKR]) => ({ category, totalPKR }))
      .sort((a, b) => b.totalPKR - a.totalPKR);
    const cards = Array.from(cardTotals.entries())
      .map(([last4, totalPKR]) => ({
        last4,
        holder: cardHolderByLast4.get(last4) || 'Card',
        totalPKR
      }))
      .sort((a, b) => b.totalPKR - a.totalPKR);
    return { income, expense, net: income - expense, categories, cards };
  }, [filteredTransactions, fxRates, cardHolderByLast4]);

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    typeFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    currencyFilter !== 'ALL' ||
    accountFilter !== 'ALL' ||
    cardLast4Filter !== 'ALL' ||
    dateFrom !== '' ||
    dateTo !== '';

  const clearFilters = () => {
    setSearchTerm('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
    setCategoryFilter('ALL');
    setCurrencyFilter('ALL');
    setAccountFilter('ALL');
    setCardLast4Filter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const handleConfirmRow = async (id: string) => {
    await db.transactions.update(id, { status: 'CONFIRMED' });
    onRefreshData();
  };

  const handleConfirmAllNeedsReview = async () => {
    const ids = transactions.filter(t => t.status === 'NEEDS_REVIEW').map(t => t.id);
    for (const id of ids) {
      await db.transactions.update(id, { status: 'CONFIRMED' });
    }
    onRefreshData();
  };

  const handleDeleteRow = async (tx: Transaction) => {
    if (!(await requestAppConfirm('Move this transaction to Deleted History and recalculate all balances?'))) return;
    await deleteTransactionWithHistory(tx, 'Bills Ledger');
    onRefreshData();
  };

  const buildExportRows = () => {
    return filteredTransactions.map(tx => {
      const src = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId)?.name || tx.sourceAccountId : '';
      const dst = tx.destinationAccountId ? accountMap.get(tx.destinationAccountId)?.name || tx.destinationAccountId : '';
      return {
        Date: tx.date,
        Type: tx.type,
        Category: tx.category,
        SubCategory: tx.subCategory || '',
        MerchantOrRecipient: tx.merchantOrRecipient || '',
        FromAccount: src,
        ToAccount: dst,
        Amount: tx.amount,
        Currency: tx.currency,
        PKREquivalent: Math.round((tx.convertedAmountPKR || 0) * 100) / 100,
        KhumsPayment: Boolean(tx.isKhumsPayment) || (tx.category || '').toLowerCase() === 'khums' ? 'Yes' : 'No',
        KhumsYear: tx.khumsCycleYear || '',
        GroceryOrInvoiceItems: tx.itemizedList || '',
        Attachments: (tx.attachments || []).map(a => a.name).join('; '),
        Notes: tx.description || '',
        Status: tx.status
      };
    });
  };

  const handleExportCSV = () => {
    const rows = buildExportRows();
    if (rows.length === 0) return;
    const headers = Object.keys(rows[0]);
    const escapeCell = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      headers.join(','),
      ...rows.map(r => headers.map(h => escapeCell((r as Record<string, unknown>)[h])).join(','))
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SadaHisab-Transactions-${getLocalISODate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = async () => {
    const XLSX = await import('xlsx');
    const rows = buildExportRows();
    if (rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
    XLSX.writeFile(wb, `SadaHisab-Transactions-${getLocalISODate()}.xlsx`);
  };

  const needsReviewCount = useMemo(
    () => transactions.filter(t => t.status === 'NEEDS_REVIEW').length,
    [transactions]
  );

  const getTypeBadge = (type: TransactionType) => {
    switch (type) {
      case 'EXPENSE':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-xs font-semibold bg-rose-950/80 text-rose-300 border border-rose-800">
            <ArrowUpRight className="h-3 w-3" />
            <span>Expense</span>
          </span>
        );
      case 'CREDIT_CARD_SWIPE':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-xs font-semibold bg-purple-950/80 text-purple-300 border border-purple-800">
            <CreditCard className="h-3 w-3" />
            <span>CC Swipe</span>
          </span>
        );
      case 'CREDIT_CARD_PAYMENT':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-xs font-semibold bg-cyan-950/80 text-cyan-300 border border-cyan-800">
            <CreditCard className="h-3 w-3" />
            <span>CC Pay</span>
          </span>
        );
      case 'INCOME':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-800">
            <ArrowDownRight className="h-3 w-3" />
            <span>Income</span>
          </span>
        );
      case 'TRANSFER':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-xs font-semibold bg-blue-950/80 text-blue-300 border border-blue-800">
            <ArrowLeftRight className="h-3 w-3" />
            <span>Transfer</span>
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded text-xs font-semibold bg-slate-800 text-slate-300">
            {type}
          </span>
        );
    }
  };

  return (
    <div className="space-y-5">
      {/* Header and Quick Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm dark:shadow-none">
        <div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">All Transactions &amp; Invoices</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Search, filter, edit, attach invoices or grocery lists, and export to CSV or Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {needsReviewCount > 0 && (
            <button
              onClick={handleConfirmAllNeedsReview}
              className="flex items-center space-x-1.5 px-3 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-semibold transition"
            >
              <Check className="h-4 w-4 text-amber-400" />
              <span>Approve All ({needsReviewCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredTransactions.length === 0}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredTransactions.length === 0}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            <span>Excel</span>
          </button>

          <button
            onClick={onOpenAddModal}
            className="flex items-center space-x-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs sm:text-sm font-semibold shadow-md shadow-emerald-900/30 transition"
          >
            <PlusCircle className="h-4 w-4" />
            <span>+ Add Transaction</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-sm dark:shadow-none">
        {/* Top Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-medium">
            <button
              onClick={() => { setStatusFilter('ALL'); setTypeFilter('ALL'); setCategoryFilter('ALL'); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'ALL' && typeFilter === 'ALL' && categoryFilter === 'ALL'
                  ? 'bg-slate-800 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({transactions.length})
            </button>

            <button
              onClick={() => setStatusFilter('NEEDS_REVIEW')}
              className={`flex items-center space-x-1 px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'NEEDS_REVIEW'
                  ? 'bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
              <span>Needs Review</span>
              {needsReviewCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 text-[10px] rounded-full bg-amber-500 text-slate-950 font-bold">
                  {needsReviewCount}
                </span>
              )}
            </button>

            <button
              onClick={() => { setStatusFilter('ALL'); setTypeFilter('INCOME'); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                typeFilter === 'INCOME' && statusFilter === 'ALL' ? 'bg-emerald-950 text-emerald-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Income
            </button>

            <button
              onClick={() => { setStatusFilter('ALL'); setTypeFilter('EXPENSE'); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                typeFilter === 'EXPENSE' && statusFilter === 'ALL' ? 'bg-rose-950 text-rose-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Expenses
            </button>

            <button
              onClick={() => { setStatusFilter('ALL'); setTypeFilter('CREDIT_CARD'); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                typeFilter === 'CREDIT_CARD' && statusFilter === 'ALL' ? 'bg-purple-950 text-purple-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Credit Cards
            </button>

            <button
              onClick={() => { setStatusFilter('ALL'); setTypeFilter('TRANSFER'); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                typeFilter === 'TRANSFER' && statusFilter === 'ALL' ? 'bg-blue-950 text-blue-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Transfers
            </button>

            <button
              onClick={() => {
                setStatusFilter('ALL');
                setTypeFilter('ALL');
                setCategoryFilter(prev => (prev === 'Khums' ? 'ALL' : 'Khums'));
              }}
              className={`flex items-center space-x-1 px-3 py-1.5 rounded-lg transition ${
                categoryFilter === 'Khums'
                  ? 'bg-purple-700/40 text-purple-200 border border-purple-500/50 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Scale className="h-3.5 w-3.5 text-purple-400" />
              <span>Khums</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyWithReceipt(prev => !prev)}
              className={`flex items-center space-x-1 px-3 py-1.5 rounded-lg transition ${
                onlyWithReceipt
                  ? 'bg-cyan-700/40 text-cyan-200 border border-cyan-500/50 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Paperclip className="h-3.5 w-3.5 text-cyan-400" />
              <span>
                Receipts ({transactions.filter(t => Boolean(t.receiptBlobId) || (t.attachments && t.attachments.length > 0)).length})
              </span>
            </button>
          </div>

          <div className="flex items-center space-x-3 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => setShowDeletedHistory(true)}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-950/50 hover:bg-amber-900/60 border border-amber-800/50 text-amber-300 font-semibold transition"
            >
              <span>Deleted History</span>
            </button>
            <span>
              Showing <span className="text-white font-mono font-semibold">{filteredTransactions.length}</span> of {transactions.length}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-cyan-400 hover:text-cyan-300 font-semibold"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>

        {/* Detailed Controls Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Search Input */}
          <div className="relative lg:col-span-2">
            <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search merchant, grocery item, file, phone, amount..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Category Filter */}
          <div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full py-1.5 px-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
            >
              <option value="ALL">All Categories</option>
              {availableCategories.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Currency Filter */}
          <div>
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value as 'ALL' | Currency)}
              className="w-full py-1.5 px-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
            >
              <option value="ALL">All Currencies</option>
              <option value="PKR">PKR</option>
              <option value="AED">AED</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="SAR">SAR</option>
              <option value="MYR">MYR</option>
              <option value="IQD">IQD</option>
            </select>
          </div>

          {/* Account Filter */}
          <div className="lg:col-span-2">
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="w-full py-1.5 px-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
            >
              <option value="ALL">All Accounts &amp; Cards</option>
              {sortAccountsAlphabetically(accounts).map(acc => (
                <option key={acc.id} value={acc.id}>
                  {formatAccountDisplayName(acc)} ({acc.currency})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Date Range + Filtered Totals */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">From:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="px-2.5 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
            />
            <span className="text-slate-400">To:</span>
            <input
              type="date"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="px-2.5 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
            />
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const weekAgo = getLocalISODate(new Date(now.getTime() - 7 * 86400000));
                setDateFrom(weekAgo);
                setDateTo(getLocalISODate(now));
              }}
              className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 text-[11px] text-slate-300"
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => {
                const ym = getLocalYearMonth();
                setDateFrom(`${ym}-01`);
                setDateTo(`${ym}-31`);
              }}
              className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 text-[11px] text-slate-300"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => setOnlyWithReceipt(p => !p)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition ${
                onlyWithReceipt
                  ? 'bg-cyan-950 border-cyan-600 text-cyan-200'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              Has Receipt
            </button>
            <button
              type="button"
              onClick={() => setMinAmountPKR(p => (p === 5000 ? 0 : 5000))}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition ${
                minAmountPKR === 5000
                  ? 'bg-amber-950 border-amber-600 text-amber-200'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              &gt; 5,000 PKR
            </button>
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as any)}
              aria-label="Sort transactions"
              className="px-2.5 py-1 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-slate-200 font-semibold"
            >
              <option value="DATE_DESC">Sort: Date &amp; Time (Newest)</option>
              <option value="DATE_ASC">Sort: Date &amp; Time (Oldest)</option>
              <option value="AMOUNT_DESC">Sort: Amount (High → Low)</option>
              <option value="AMOUNT_ASC">Sort: Amount (Low → High)</option>
              <option value="CATEGORY_ASC">Sort: Category (A → Z)</option>
              <option value="MERCHANT_ASC">Sort: Merchant (A → Z)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono">
            {isOriginalCurrencyMode ? (() => {
              const curMap = new Map<Currency, { inc: number; exp: number }>();
              for (const t of filteredTransactions) {
                const entry = curMap.get(t.currency) || { inc: 0, exp: 0 };
                if (t.type === 'INCOME') entry.inc += Number(t.amount || 0);
                else if (t.type === 'EXPENSE' || t.type === 'CREDIT_CARD_SWIPE') entry.exp += Number(t.amount || 0);
                curMap.set(t.currency, entry);
              }
              return Array.from(curMap.entries()).map(([cur, v]) => (
                <span key={cur} className="text-xs text-slate-200">
                  <strong className="text-cyan-300">{cur}</strong>:{' '}
                  <span className="text-emerald-400">+{formatCurrencyMasked(v.inc, cur, isPrivacyMasked)}</span> /{' '}
                  <span className="text-rose-400">-{formatCurrencyMasked(v.exp, cur, isPrivacyMasked)}</span>
                </span>
              ));
            })() : (
              <>
                <span className="text-emerald-400">
                  In: +{formatCurrencyMasked(summaryPKR.income, 'PKR', isPrivacyMasked)}
                </span>
                <span className="text-rose-400">
                  Out: -{formatCurrencyMasked(summaryPKR.expense, 'PKR', isPrivacyMasked)}
                </span>
                <span className="text-slate-200 font-bold">
                  Net: {formatCurrencyMasked(summaryPKR.net, 'PKR', isPrivacyMasked)}
                </span>
              </>
            )}
          </div>
        </div>

        {summaryPKR.categories.length > 0 && (
          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
              Categories:
            </span>
            {summaryPKR.categories.map(item => {
              const isSelected = categoryFilter === item.category;
              return (
                <button
                  key={item.category}
                  type="button"
                  onClick={() =>
                    setCategoryFilter(prev => (prev === item.category ? 'ALL' : item.category))
                  }
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[11px] font-medium border transition ${
                    isSelected
                      ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span>{item.category}</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {formatCurrencyMasked(item.totalPKR, 'PKR', isPrivacyMasked)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {summaryPKR.cards.length > 0 && (
          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
              Cards:
            </span>
            {summaryPKR.cards.map(c => {
              const isSelected = cardLast4Filter === c.last4;
              return (
                <button
                  key={c.last4}
                  type="button"
                  onClick={() =>
                    setCardLast4Filter(prev => (prev === c.last4 ? 'ALL' : c.last4))
                  }
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[11px] font-medium border transition ${
                    isSelected
                      ? 'bg-cyan-600/20 border-cyan-500 text-cyan-300'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span>{c.holder} (*{c.last4})</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {formatCurrencyMasked(c.totalPKR, 'PKR', isPrivacyMasked)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Transactions Feed: ADCB Mobile Card List (< md) + Full Table (md+) */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm dark:shadow-xl">
        {/* Mobile ADCB-Style Transaction List (Zero Horizontal Scroll) */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/70">
          {filteredTransactions.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-500">
              <p className="text-sm font-medium">No transactions found matching your criteria</p>
              <p className="text-xs mt-1">Adjust your filters or add a new transaction above.</p>
            </div>
          ) : (
            filteredTransactions.map(tx => {
              const sourceAcc = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId) : undefined;
              const destAcc = tx.destinationAccountId ? accountMap.get(tx.destinationAccountId) : undefined;
              const attCount =
                (tx.attachments?.length || 0) +
                (tx.receiptBlobId && !(tx.attachments || []).some(a => a.id === tx.receiptBlobId) ? 1 : 0);
              const hasAttachmentOrList = Boolean(attCount > 0 || tx.receiptThumbnail || tx.itemizedList);
              const isIn = tx.type === 'INCOME' || tx.type === 'CREDIT_CARD_PAYMENT';
              const isOut = tx.type === 'EXPENSE' || tx.type === 'CREDIT_CARD_SWIPE';
              return (
                <div
                  key={`mob-${tx.id}`}
                  className={`p-3.5 space-y-2 transition ${
                    tx.status === 'NEEDS_REVIEW' ? 'bg-amber-50/70 dark:bg-amber-950/10' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start space-x-2.5 min-w-0 flex-1">
                      <MerchantAvatar
                        title={tx.merchantOrRecipient}
                        category={tx.category}
                        type={tx.type}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {tx.merchantOrRecipient || tx.category}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {formatDatePretty(tx.date)}
                          {tx.transactionTime ? ` • ${tx.transactionTime}` : ''} &bull; {tx.category}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium truncate max-w-[140px]">
                            {(sourceAcc || destAcc)?.name || 'Direct'}
                          </span>
                          {tx.cardLast4 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800/50 font-mono">
                              *{tx.cardLast4} • {cardHolderByLast4.get(tx.cardLast4) || 'Card'}
                            </span>
                          )}
                          {tx.status === 'NEEDS_REVIEW' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-bold">
                              Review
                            </span>
                          )}
                          {hasAttachmentOrList && (
                            <button
                              type="button"
                              onClick={() => setPreviewTx(tx)}
                              className="inline-flex items-center space-x-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60 font-semibold"
                            >
                              <Paperclip className="h-2.5 w-2.5" />
                              <span>{attCount > 0 ? `${attCount} File` : 'Receipt'}</span>
                            </button>
                          )}
                          {tx.rawSms && (
                            <button
                              type="button"
                              onClick={() => setPreviewTx(tx)}
                              className="inline-flex items-center space-x-1 text-[10px] px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-700/60 font-semibold"
                              title="View original SMS / notification"
                            >
                              <MessageSquareText className="h-2.5 w-2.5" />
                              <span>SMS</span>
                            </button>
                          )}
                          {tx.receiptAmount !== undefined && Math.abs(tx.amount - tx.receiptAmount) > 0.005 && (
                            <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/70 font-mono font-semibold">
                              Slip {tx.receiptAmount} {tx.amount > tx.receiptAmount ? `+ Tip ${Math.round((tx.amount - tx.receiptAmount) * 100) / 100}` : `(${Math.round((tx.amount - tx.receiptAmount) * 100) / 100})`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-xs font-extrabold font-mono tabular-nums ${
                          isIn ? 'text-emerald-700 dark:text-emerald-400' : isOut ? 'text-rose-700 dark:text-rose-300' : 'text-cyan-700 dark:text-cyan-300'
                        }`}
                      >
                        {isIn ? '+' : isOut ? '-' : ''}
                        {formatCurrencyMasked(tx.amount, tx.currency, isPrivacyMasked)}
                      </div>
                      {!isOriginalCurrencyMode && tx.currency !== 'PKR' && (
                        <div className="text-[10px] text-slate-400 font-mono">
                          ≈ {formatCurrencyMasked(getEffectiveTransactionPKR(tx, fxRates), 'PKR', isPrivacyMasked)}
                          {tx.fxLocked ? ' 🔒' : ''}
                        </div>
                      )}
                      <div className="flex items-center justify-end space-x-1 mt-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingTx(tx)}
                          className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          title="Edit"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDuplicatingTx(tx)}
                          className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          title="Duplicate as new entry"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        {tx.status === 'NEEDS_REVIEW' && (
                          <button
                            type="button"
                            onClick={() => void handleConfirmRow(tx.id)}
                            className="p-1 rounded-lg bg-emerald-100 dark:bg-emerald-600/20 text-emerald-700 dark:text-emerald-400"
                            title="Verify"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteRow(tx)}
                          className="p-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400"
                          title="Delete"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table View (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-semibold">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Category, Recipient &amp; Files</th>
                <th className="py-3 px-4">Account</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4 text-right">PKR Equiv.</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <p className="text-sm font-medium">No transactions found matching your criteria</p>
                    <p className="text-xs mt-1">Adjust your filters or add a new transaction above.</p>
                  </td>
                </tr>
              ) : (
                filteredTransactions.map(tx => {
                  const sourceAcc = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId) : undefined;
                  const destAcc = tx.destinationAccountId ? accountMap.get(tx.destinationAccountId) : undefined;
                  const attCount =
                    (tx.attachments?.length || 0) +
                    (tx.receiptBlobId && !(tx.attachments || []).some(a => a.id === tx.receiptBlobId) ? 1 : 0);
                  const hasAttachmentOrList = Boolean(attCount > 0 || tx.receiptThumbnail || tx.itemizedList);
                  const isKhumsTx =
                    Boolean(tx.isKhumsPayment) || (tx.category || '').toLowerCase() === 'khums';

                  return (
                    <tr
                      key={tx.id}
                      className={`hover:bg-slate-800/40 transition group ${
                        tx.status === 'NEEDS_REVIEW' ? 'bg-amber-950/10' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                        <div>{formatDatePretty(tx.date)}</div>
                        {tx.transactionTime && (
                          <div className="text-[10px] text-slate-500">{tx.transactionTime}</div>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">{getTypeBadge(tx.type)}</td>

                      <td className="py-3 px-4 max-w-xs">
                        <div className="flex items-start space-x-2.5">
                          <MerchantAvatar
                            title={tx.merchantOrRecipient}
                            category={tx.category}
                            type={tx.type}
                            size="sm"
                          />
                          <div className="min-w-0">
                        <div className="flex items-center space-x-1.5">
                          <span className="font-semibold text-white truncate">
                            {tx.merchantOrRecipient || tx.category}
                          </span>
                          {isKhumsTx && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-700/60 font-semibold shrink-0">
                              Khums{tx.khumsCycleYear ? ` ${tx.khumsCycleYear}` : ''}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center space-x-2 mt-0.5">
                          <span>{tx.category}</span>
                          {tx.subCategory && (
                            <>
                              <span>&bull;</span>
                              <span className="text-slate-300">{tx.subCategory}</span>
                            </>
                          )}
                        </div>
                          </div>
                        </div>

                        {(tx.beneficiaryPhone || tx.paymentChannel || hasAttachmentOrList) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {tx.beneficiaryPhone && (
                              <span className="inline-flex items-center text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-1.5 py-0.2 rounded border border-emerald-800/50">
                                <Phone className="h-2.5 w-2.5 mr-1" />
                                {tx.beneficiaryPhone}
                              </span>
                            )}
                            {tx.paymentChannel && (
                              <span className="inline-flex items-center text-[10px] text-cyan-300 bg-cyan-950/60 px-1.5 py-0.2 rounded border border-cyan-800/50">
                                {tx.paymentChannel}
                              </span>
                            )}
                            {hasAttachmentOrList && (
                              <button
                                type="button"
                                onClick={() => setPreviewTx(tx)}
                                className="inline-flex items-center space-x-1 text-[10px] text-amber-300 bg-amber-950/60 hover:bg-amber-900/60 px-1.5 py-0.5 rounded border border-amber-700/60 transition"
                              >
                                {attCount > 0 || tx.receiptThumbnail ? (
                                  <Paperclip className="h-2.5 w-2.5" />
                                ) : (
                                  <ListChecks className="h-2.5 w-2.5" />
                                )}
                                <span>
                                  {attCount > 0 ? `${attCount} File${attCount > 1 ? 's' : ''}` : ''}
                                  {attCount > 0 && tx.itemizedList ? ' + ' : ''}
                                  {tx.itemizedList ? 'List' : attCount === 0 ? 'Receipt' : ''}
                                </span>
                              </button>
                            )}
                            {tx.rawSms && (
                              <button
                                type="button"
                                onClick={() => setPreviewTx(tx)}
                                className="inline-flex items-center space-x-1 text-[10px] text-cyan-300 bg-cyan-950/60 hover:bg-cyan-900/60 px-1.5 py-0.5 rounded border border-cyan-700/60 transition"
                                title="View original SMS / notification"
                              >
                                <MessageSquareText className="h-2.5 w-2.5" />
                                <span>SMS</span>
                              </button>
                            )}
                            {tx.receiptAmount !== undefined && Math.abs(tx.amount - tx.receiptAmount) > 0.005 && (
                              <span className="inline-flex items-center text-[10px] text-amber-300 bg-amber-950/80 px-1.5 py-0.5 rounded border border-amber-700/70 font-mono font-semibold">
                                Slip {tx.receiptAmount} {tx.amount > tx.receiptAmount ? `+ Tip ${Math.round((tx.amount - tx.receiptAmount) * 100) / 100}` : `(${Math.round((tx.amount - tx.receiptAmount) * 100) / 100})`}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {tx.type === 'TRANSFER' || (tx.type === 'CREDIT_CARD_PAYMENT' && sourceAcc && destAcc) ? (
                          <div className="text-[11px]">
                            <div className="text-slate-300">{sourceAcc?.name || 'Source'}</div>
                            <div className="text-cyan-400">&darr; {destAcc?.name || 'Destination'}</div>
                          </div>
                        ) : (
                          <span className="text-slate-300">
                            {(sourceAcc || destAcc)?.name || 'Direct'}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        <span
                          className={
                            tx.type === 'INCOME' || tx.type === 'CREDIT_CARD_PAYMENT'
                              ? 'text-emerald-400'
                              : tx.type === 'TRANSFER'
                              ? 'text-blue-400'
                              : 'text-slate-100'
                          }
                        >
                          {tx.type === 'INCOME' || tx.type === 'CREDIT_CARD_PAYMENT'
                            ? '+'
                            : tx.type === 'EXPENSE' || tx.type === 'CREDIT_CARD_SWIPE'
                            ? '-'
                            : ''}
                          {formatCurrencyMasked(tx.amount, tx.currency, isPrivacyMasked)}
                        </span>
                        {tx.destinationAmount !== undefined &&
                          destAcc &&
                          destAcc.currency !== tx.currency && (
                            <div className="text-[10px] text-cyan-300 font-normal">
                              &rarr; {formatCurrencyMasked(tx.destinationAmount, destAcc.currency, isPrivacyMasked)}
                            </div>
                          )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {tx.currency !== 'PKR' ? (
                          <div>
                            <span className="text-slate-300 font-medium">
                              {formatCurrencyMasked(getEffectiveTransactionPKR(tx, fxRates), 'PKR', isPrivacyMasked)}
                              {tx.fxLocked ? ' 🔒' : ''}
                            </span>
                            <div className="text-[10px] text-slate-500">@{tx.fxRateUsed}</div>
                          </div>
                        ) : (
                          <span>-</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {tx.status === 'NEEDS_REVIEW' ? (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            <AlertCircle className="h-3 w-3" />
                            <span>Needs Review</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-900/40">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Verified</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingTx(tx)}
                            className="p-1 rounded-lg hover:bg-cyan-950/60 text-slate-400 hover:text-cyan-300 transition"
                            title="Edit transaction & attachments"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDuplicatingTx(tx)}
                            className="p-1 rounded-lg hover:bg-emerald-950/60 text-slate-400 hover:text-emerald-300 transition"
                            title="Duplicate as new entry"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          {tx.status === 'NEEDS_REVIEW' && (
                            <button
                              type="button"
                              onClick={() => void handleConfirmRow(tx.id)}
                              className="p-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-600/40 transition"
                              title="Approve / Mark Verified"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteRow(tx)}
                            className="p-1 rounded-lg hover:bg-rose-950/50 text-slate-500 hover:text-rose-400 transition"
                            title="Delete transaction"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit / Duplicate Transaction Modal */}
      <TransactionModal
        isOpen={Boolean(editingTx) || Boolean(duplicatingTx)}
        onClose={() => {
          setEditingTx(null);
          setDuplicatingTx(null);
        }}
        accounts={accounts}
        editingTransaction={editingTx}
        duplicateFrom={duplicatingTx}
        onSuccess={() => {
          setEditingTx(null);
          setDuplicatingTx(null);
          onRefreshData();
        }}
      />

      {/* Attachment & Grocery List Preview Modal */}
      {previewTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">
                  {previewTx.merchantOrRecipient || previewTx.category} — Details &amp; Files
                </h4>
                <p className="text-[11px] text-slate-400 font-mono">
                  {formatDatePretty(previewTx.date)} &bull; {formatCurrency(previewTx.amount, previewTx.currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTx(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              {previewTx.receiptAmount !== undefined && (
                <div className="bg-amber-950/40 border border-amber-700/60 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-slate-400">Slip Subtotal: </span>
                    <span className="font-mono font-bold text-white">{previewTx.receiptAmount} {previewTx.currency}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Tip / Variance: </span>
                    <span className="font-mono font-bold text-amber-300">
                      {Math.round((previewTx.amount - previewTx.receiptAmount) * 100) / 100} {previewTx.currency}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Total Paid: </span>
                    <span className="font-mono font-bold text-emerald-300">{previewTx.amount} {previewTx.currency}</span>
                  </div>
                </div>
              )}
              {previewTx.rawSms && (
                <div className="bg-slate-950 border border-cyan-800/50 rounded-xl p-3 space-y-1">
                  <div className="text-[11px] font-bold text-cyan-400 flex items-center space-x-1.5">
                    <MessageSquareText className="h-3.5 w-3.5" />
                    <span>Original SMS / Notification</span>
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-200 leading-relaxed">
                    {previewTx.rawSms}
                  </pre>
                </div>
              )}
              {previewTx.itemizedList && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1">
                  <div className="text-[11px] font-bold text-emerald-400 flex items-center space-x-1.5">
                    <ListChecks className="h-3.5 w-3.5" />
                    <span>Grocery List / Invoice Items</span>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-slate-200 leading-relaxed">
                    {previewTx.itemizedList}
                  </pre>
                </div>
              )}

              {previewTx.receiptThumbnail && Object.keys(previewBlobs).length === 0 && (
                <img
                  src={previewTx.receiptThumbnail}
                  alt="Receipt"
                  className="max-h-72 rounded-xl border border-slate-800 mx-auto"
                />
              )}

              {Object.values(previewBlobs).map(rec => (
                <div
                  key={rec.id}
                  className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-slate-200 font-semibold truncate">{rec.name || rec.id}</span>
                    <a
                      href={rec.data}
                      download={rec.name || `attachment-${rec.id}`}
                      className="text-cyan-400 hover:text-cyan-300 font-semibold shrink-0 ml-2"
                    >
                      Download
                    </a>
                  </div>
                  {rec.mimeType.startsWith('image/') && (
                    <img
                      src={rec.data}
                      alt={rec.name || 'Attachment'}
                      className="max-h-72 rounded-lg border border-slate-800 mx-auto"
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-slate-800 flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => {
                  const tx = previewTx;
                  setPreviewTx(null);
                  setEditingTx(tx);
                }}
                className="px-3.5 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold"
              >
                Edit / Add Files
              </button>
              <button
                type="button"
                onClick={() => setPreviewTx(null)}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      <DeletedHistoryModal
        isOpen={showDeletedHistory}
        onClose={() => setShowDeletedHistory(false)}
        accounts={accounts}
        onRefreshData={onRefreshData}
        isPrivacyMasked={isPrivacyMasked}
      />
    </div>
  );
};
