import React, { useEffect, useMemo, useState } from 'react';
import {
  Account,
  Transaction,
  FXRate,
  KhumsSnapshot,
  RosterItem,
  DisplayCurrency,
  Currency,
  CardMapping,
  AccountType
} from '../types';
import { db, recalculateAllAccountBalances } from '../db/db';
import {
  ACCOUNT_CATEGORY_OPTIONS,
  DEFAULT_LIQUID_CASH_CONFIG,
  LiquidCashConfig,
  loadLiquidCashConfig,
  saveLiquidCashConfig,
  loadCategoryBudgets,
  saveCategoryBudgets
} from '../services/categoryService';
import { CardRegistryModal } from './CardRegistryModal';
import { ManagementCenterModal } from './ManagementCenterModal';
import { MerchantAvatar } from './MerchantAvatar';
import { TransferModal } from './TransferModal';
import { flushSheetOutbox, getGoogleSheetConfig, getSheetOutboxCount } from '../services/googleSheetSync';
import { formatCurrency, formatCurrencyMasked } from '../utils/formatters';
import {
  convertCurrencySync,
  getSupportedEntryCurrencies,
  getSyncFXRate
} from '../services/fxService';
import { getKhumsPayablePKR, getKhumsRemainingPKR } from '../services/khumsEngine';
import {
  HOLDING_CATEGORIES,
  getHoldingCategory,
  computePortfolioBalanceBreakdown,
  computeHoldingCategoryTotals,
  computeCurrencyTotals
} from '../services/portfolioMath';
import {
  Wallet,
  TrendingUp,
  Scale,
  Building2,
  Landmark,
  Smartphone,
  Banknote,
  CreditCard,
  PiggyBank,
  Eye,
  EyeOff,
  Plus,
  ArrowLeftRight,
  CalendarCheck2,
  HandCoins,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Download,
  FileSpreadsheet,
  SlidersHorizontal,
  X,
  FolderTree,
  ExternalLink,
  Sparkles
} from 'lucide-react';
import { NavTabType } from './Navbar';

interface DashboardViewProps {
  accounts: Account[];
  transactions: Transaction[];
  fxRates: FXRate[];
  khumsSnapshots: KhumsSnapshot[];
  rosterItems: RosterItem[];
  primaryCurrency: DisplayCurrency;
  onNavigateTab: (tab: NavTabType) => void;
  onQuickAccountEdit: (accountId: string) => void;
  onOpenPayKhums: () => void;
  onOpenPlusMenu: () => void;
  onOpenNewAccount?: () => void;
  onViewAllTransactions?: () => void;
  isPrivacyMasked: boolean;
  onTogglePrivacyMask: () => void;
  onRefreshData?: () => void;
  onOpenSmartCapture?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  accounts,
  transactions,
  fxRates,
  khumsSnapshots,
  rosterItems,
  primaryCurrency,
  onNavigateTab,
  onQuickAccountEdit,
  onOpenPayKhums,
  onOpenPlusMenu,
  onOpenNewAccount,
  onViewAllTransactions,
  isPrivacyMasked,
  onTogglePrivacyMask,
  onRefreshData,
  onOpenSmartCapture
}) => {
  const [heroMode, setHeroMode] = useState<'LIQUID' | 'TOTAL'>('LIQUID');
  const [accountGroupFilter, setAccountGroupFilter] = useState<
    'ALL' | 'PK' | 'AE' | 'INTL' | 'CREDIT_CARD' | 'STORE_WALLET' | 'TRANSIT' | 'POINTS' | 'LOAN' | 'INVESTMENT' | 'CUSTODIAL' | 'OTHER'
  >('ALL');
  const [holdingCategoryFilter, setHoldingCategoryFilter] = useState<string>('ALL');
  const [auditAccountId, setAuditAccountId] = useState<string | null>(null);
  const [shareDraft, setShareDraft] = useState<{ companyName: string; shareQuantity: string; shareTicker: string }>({
    companyName: '',
    shareQuantity: '',
    shareTicker: ''
  });
  useEffect(() => {
    if (!auditAccountId) return;
    const acc = accounts.find(a => a.id === auditAccountId);
    if (acc) {
      setShareDraft({
        companyName: acc.companyName || '',
        shareQuantity: acc.shareQuantity !== undefined ? String(acc.shareQuantity) : '',
        shareTicker: acc.shareTicker || ''
      });
    }
  }, [auditAccountId, accounts]);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    LIQUID_CASH: false,
    CREDIT_CARDS: false,
    STORE_WALLETS: false,
    TRANSIT_CARDS: false,
    POINTS_REWARDS: false,
    INVEST_LOAN_CUSTODIAL: false
  });
  const [showZeroAccounts, setShowZeroAccounts] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showConverter, setShowConverter] = useState(false);
  const [cardMappings, setCardMappings] = useState<CardMapping[]>([]);
  const [isCardRegistryOpen, setIsCardRegistryOpen] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [liquidConfig, setLiquidConfig] = useState<LiquidCashConfig>(DEFAULT_LIQUID_CASH_CONFIG);
  const [isLiquidModalOpen, setIsLiquidModalOpen] = useState(false);
  const [isManagementCenterOpen, setIsManagementCenterOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferInit, setTransferInit] = useState<{ fromId?: string; toId?: string; mode?: 'TRANSFER' | 'CREDIT_CARD_PAYMENT' }>({});
  const [showDetailedPortfolio, setShowDetailedPortfolio] = useState(false);
  const [overviewTab, setOverviewTab] = useState<'OVERVIEW' | 'ACCOUNTS' | 'SOURCES'>('OVERVIEW');
  const [sourcesPeriod, setSourcesPeriod] = useState<'MONTH' | 'ALL'>('MONTH');
  const [categoryBudgets, setCategoryBudgets] = useState<Record<string, number>>({});
  const [editingBudgetCat, setEditingBudgetCat] = useState<string | null>(null);
  const [budgetInputVal, setBudgetInputVal] = useState<string>('');
  const [sheetOutboxCount, setSheetOutboxCount] = useState<number>(0);

  useEffect(() => {
    loadCategoryBudgets().then(setCategoryBudgets);
    setSheetOutboxCount(getSheetOutboxCount());
  }, [transactions]);

  useEffect(() => {
    db.card_mappings.toArray().then(setCardMappings);
  }, [accounts, isCardRegistryOpen]);

  useEffect(() => {
    loadLiquidCashConfig().then(setLiquidConfig);
  }, []);

  // Quick Currency Converter state
  const supportedCurrencies = useMemo(() => getSupportedEntryCurrencies(), []);
  const [convAmount, setConvAmount] = useState<string>('100');
  const [convFrom, setConvFrom] = useState<Currency>('USD');
  const [convTo, setConvTo] = useState<Currency>(primaryCurrency);

  const convResult = useMemo(() => {
    const num = parseFloat(convAmount);
    if (isNaN(num)) return 0;
    return convertCurrencySync(num, convFrom, convTo, fxRates);
  }, [convAmount, convFrom, convTo, fxRates]);

  const toDisplay = (amountPKR: number) =>
    convertCurrencySync(amountPKR, 'PKR', primaryCurrency, fxRates);

  const metrics = useMemo(() => {
    const {
      totalNetWorthPKR,
      spendableCashPKR,
      liquidAccountCount,
      custodialCashPKR,
      totalLiabilitiesPKR,
      ccCreditFavorPKR,
      pointsTotalPKR,
      storeWalletsTotalPKR,
      transitTotalPKR
    } = computePortfolioBalanceBreakdown(accounts, fxRates, liquidConfig);

    const currentYearMonth = new Date().toISOString().slice(0, 7);
    let monthlySpentPKR = 0;
    let monthlyIncomePKR = 0;
    transactions.forEach(t => {
      if (!t.date?.startsWith(currentYearMonth)) return;
      if (t.type === 'EXPENSE' || t.type === 'CREDIT_CARD_SWIPE') {
        monthlySpentPKR += t.convertedAmountPKR || 0;
      } else if (t.type === 'INCOME') {
        monthlyIncomePKR += t.convertedAmountPKR || 0;
      }
    });
    const monthlyNetSavedPKR = monthlyIncomePKR - monthlySpentPKR;
    const monthlySavingsRatePct =
      monthlyIncomePKR > 0 ? Math.round((monthlyNetSavedPKR / monthlyIncomePKR) * 100) : null;

    const monthlyBillsPKR = rosterItems
      .filter(r => r.isActive)
      .reduce((sum, r) => sum + r.defaultAmount * getSyncFXRate(r.currency, fxRates), 0);

    const pendingKhumsSnapshot =
      [...khumsSnapshots].sort((a, b) => b.year - a.year).find(s => s.year >= 2026 && getKhumsRemainingPKR(s) > 0) ||
      [...khumsSnapshots].sort((a, b) => b.year - a.year)[0] ||
      null;

    const khumsPayablePKR = pendingKhumsSnapshot ? getKhumsPayablePKR(pendingKhumsSnapshot) : 0;
    const khumsPaidPKR = pendingKhumsSnapshot ? pendingKhumsSnapshot.khumsPaidPKR || 0 : 0;
    const khumsRemainingPKR = pendingKhumsSnapshot ? getKhumsRemainingPKR(pendingKhumsSnapshot) : 0;

    return {
      totalNetWorthPKR,
      spendableCashPKR,
      liquidAccountCount,
      custodialCashPKR,
      totalLiabilitiesPKR,
      ccCreditFavorPKR,
      pointsTotalPKR,
      storeWalletsTotalPKR,
      transitTotalPKR,
      monthlySpentPKR,
      monthlyIncomePKR,
      monthlyNetSavedPKR,
      monthlySavingsRatePct,
      monthlyBillsPKR,
      pendingKhumsSnapshot,
      khumsPayablePKR,
      khumsPaidPKR,
      khumsRemainingPKR
    };
  }, [accounts, transactions, fxRates, khumsSnapshots, rosterItems, liquidConfig]);

  const holdingCategoryTotals = useMemo(
    () => computeHoldingCategoryTotals(accounts, fxRates),
    [accounts, fxRates]
  );

  const handleChangeHoldingCategory = async (acc: Account, nextCat: string) => {
    const typePatch: Partial<Account> = {
      customCategoryLabel: nextCat,
      updatedAt: new Date().toISOString()
    };
    if (nextCat === 'Custodial') typePatch.isCustodial = true;
    else if (acc.isCustodial) typePatch.isCustodial = false;
    if (nextCat === 'Bank') typePatch.type = 'BANK';
    else if (nextCat === 'Loan') typePatch.type = 'LOAN_RECEIVABLE';
    else if (nextCat === 'Cash in Wallet') typePatch.type = 'CASH';
    else if (nextCat === 'Cash at Home') typePatch.type = 'FOREIGN_CASH';
    else if (nextCat === 'Digital Wallets') typePatch.type = 'DIGITAL_WALLET';
    else if (nextCat === 'Store Wallets') typePatch.type = 'STORE_WALLET';
    else if (nextCat === 'Transit') typePatch.type = 'TRANSIT';
    else if (nextCat === 'Points') typePatch.type = 'POINTS';
    else if (nextCat === 'Credit Card') typePatch.type = 'CREDIT_CARD';
    else if (nextCat === 'Investment') typePatch.type = 'INVESTMENT';

    await db.accounts.update(acc.id, typePatch);
    onRefreshData?.();
  };

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter(acc => {
      if (holdingCategoryFilter !== 'ALL' && getHoldingCategory(acc) !== holdingCategoryFilter) {
        return false;
      }
      if (accountGroupFilter === 'CREDIT_CARD') {
        if (acc.type !== 'CREDIT_CARD') return false;
      } else if (!showZeroAccounts && Math.abs(acc.currentBalance || 0) < 0.005) {
        return false;
      }
      if (q && !acc.name.toLowerCase().includes(q) && !acc.currency.toLowerCase().includes(q) && !(acc.subAccountName || '').toLowerCase().includes(q)) {
        return false;
      }
      if (accountGroupFilter === 'ALL') return true;
      if (accountGroupFilter === 'CREDIT_CARD') return acc.type === 'CREDIT_CARD';
      if (accountGroupFilter === 'STORE_WALLET') return acc.type === 'STORE_WALLET';
      if (accountGroupFilter === 'TRANSIT') return acc.type === 'TRANSIT';
      if (accountGroupFilter === 'POINTS') return acc.type === 'POINTS';
      if (accountGroupFilter === 'CUSTODIAL') return acc.isCustodial;
      if (accountGroupFilter === 'LOAN') return acc.type === 'LOAN_RECEIVABLE';
      if (accountGroupFilter === 'INVESTMENT') return acc.type === 'INVESTMENT' || acc.type === 'PRIZE_BOND';
      if (accountGroupFilter === 'OTHER') return acc.type === 'OTHER';
      return acc.country === accountGroupFilter && !acc.isCustodial;
    });
  }, [accounts, showZeroAccounts, searchQuery, accountGroupFilter, holdingCategoryFilter]);

  const creditCardSummary = useMemo(() => {
    const ccAccounts = accounts.filter(a => a.type === 'CREDIT_CARD');
    const totalPendingPKR = ccAccounts.reduce((sum, acc) => {
      const pending = acc.currentBalance > 0 ? acc.currentBalance : 0;
      return sum + pending * getSyncFXRate(acc.currency, fxRates);
    }, 0);
    const creditCards = cardMappings.filter(c => c.cardKind === 'CREDIT');
    return { ccAccounts, totalPendingPKR, creditCards };
  }, [accounts, cardMappings, fxRates]);

  const currencyTotals = useMemo(() => computeCurrencyTotals(accounts, fxRates), [accounts, fxRates]);

  const incomeAndExpenseTables = useMemo(() => {
    const currentYM = new Date().toISOString().slice(0, 7);
    const incMap = new Map<string, { category: string; count: number; totalPKR: number }>();
    const expMap = new Map<string, { category: string; count: number; totalPKR: number }>();
    let totalIncomePKR = 0;
    let totalExpensePKR = 0;

    for (const tx of transactions) {
      if (sourcesPeriod === 'MONTH' && !tx.date?.startsWith(currentYM)) continue;
      if (tx.type === 'TRANSFER' || tx.type === 'CREDIT_CARD_PAYMENT') continue;
      const cat = (tx.category || 'Uncategorized').trim();
      const pkr = Number(tx.convertedAmountPKR || 0);
      if (tx.type === 'INCOME') {
        totalIncomePKR += pkr;
        const cur = incMap.get(cat) || { category: cat, count: 0, totalPKR: 0 };
        cur.count += 1;
        cur.totalPKR += pkr;
        incMap.set(cat, cur);
      } else if (tx.type === 'EXPENSE' || tx.type === 'CREDIT_CARD_SWIPE') {
        totalExpensePKR += pkr;
        const cur = expMap.get(cat) || { category: cat, count: 0, totalPKR: 0 };
        cur.count += 1;
        cur.totalPKR += pkr;
        expMap.set(cat, cur);
      }
    }

    return {
      incomeRows: Array.from(incMap.values()).sort((a, b) => b.totalPKR - a.totalPKR),
      expenseRows: Array.from(expMap.values()).sort((a, b) => b.totalPKR - a.totalPKR),
      totalIncomePKR,
      totalExpensePKR
    };
  }, [transactions, sourcesPeriod]);

  const budgetAlerts = useMemo(() => {
    const currentYM = new Date().toISOString().slice(0, 7);
    const spentByCat = new Map<string, number>();
    for (const tx of transactions) {
      if (!tx.date?.startsWith(currentYM)) continue;
      if (tx.type !== 'EXPENSE' && tx.type !== 'CREDIT_CARD_SWIPE') continue;
      const cat = (tx.category || 'Uncategorized').trim();
      spentByCat.set(cat, (spentByCat.get(cat) || 0) + Number(tx.convertedAmountPKR || 0));
    }
    const alerts: { category: string; spentPKR: number; budgetPKR: number; pct: number }[] = [];
    for (const [category, budgetPKR] of Object.entries(categoryBudgets)) {
      if (!budgetPKR || budgetPKR <= 0) continue;
      const spentPKR = spentByCat.get(category) || 0;
      const pct = Math.round((spentPKR / budgetPKR) * 100);
      if (pct >= 80) alerts.push({ category, spentPKR, budgetPKR, pct });
    }
    return alerts.sort((a, b) => b.pct - a.pct);
  }, [transactions, categoryBudgets]);

  const handleCopyNumbersSummary = async () => {
    const lines = [
      `Sada Hisab Snapshot (${new Date().toISOString().slice(0, 10)})`,
      `Total Net Worth: ${formatCurrency(metrics.totalNetWorthPKR, 'PKR')}`,
      '',
      '=== Available by Original Currency ===',
      ...currencyTotals.map(
        c => `${c.currency}: ${formatCurrency(c.total, c.currency)} (≈ ${formatCurrency(c.pkrEquiv, 'PKR')}, ${c.accountCount} accts)`
      ),
      '',
      '=== Non-Zero Accounts ===',
      ...accounts
        .filter(a => Math.abs(a.currentBalance || 0) >= 0.005)
        .map(a => `${a.name} (${a.currency}): ${formatCurrency(a.currentBalance, a.currency)}`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleExportAccountsCSV = () => {
    const rows = accounts.map(a => ({
      Account: a.name,
      Type: a.type,
      Currency: a.currency,
      OriginalBalance: a.currentBalance || 0,
      PKREquivalent: Math.round((a.currentBalance || 0) * getSyncFXRate(a.currency, fxRates) * 100) / 100,
      Custodial: a.isCustodial ? 'Yes' : 'No',
      Notes: a.notes || ''
    }));
    const headers = Object.keys(rows[0] || {});
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      headers.join(','),
      ...rows.map(r => headers.map(h => esc((r as Record<string, unknown>)[h])).join(','))
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SadaHisab-Balances-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAccountsExcel = async () => {
    const XLSX = await import('xlsx');
    const accountRows = accounts.map(a => ({
      Account: a.name,
      Type: a.type,
      Currency: a.currency,
      OriginalBalance: a.currentBalance || 0,
      PKREquivalent: Math.round((a.currentBalance || 0) * getSyncFXRate(a.currency, fxRates) * 100) / 100,
      Custodial: a.isCustodial ? 'Yes' : 'No',
      Notes: a.notes || ''
    }));
    const currencyRows = currencyTotals.map(c => ({
      Currency: c.currency,
      OriginalTotal: c.total,
      PKREquivalent: c.pkrEquiv,
      ActiveAccounts: c.accountCount
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(currencyRows), 'By Currency');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(accountRows), 'All Accounts');
    XLSX.writeFile(wb, `SadaHisab-Balances-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const nonZeroCount = useMemo(
    () => accounts.filter(a => Math.abs(a.currentBalance || 0) >= 0.005).length,
    [accounts]
  );

  const getAccountIcon = (type: string) => {
    switch (type) {
      case 'BANK':
        return <Landmark className="h-4 w-4 text-emerald-400" />;
      case 'DIGITAL_WALLET':
      case 'STORE_WALLET':
        return <Smartphone className="h-4 w-4 text-cyan-400" />;
      case 'TRANSIT':
        return <CreditCard className="h-4 w-4 text-sky-400" />;
      case 'POINTS':
        return <Sparkles className="h-4 w-4 text-amber-300" />;
      case 'CASH':
      case 'FOREIGN_CASH':
        return <Banknote className="h-4 w-4 text-amber-400" />;
      case 'PRIZE_BOND':
      case 'INVESTMENT':
        return <Building2 className="h-4 w-4 text-purple-400" />;
      case 'LOAN_RECEIVABLE':
        return <HandCoins className="h-4 w-4 text-indigo-400" />;
      case 'CREDIT_CARD':
        return <CreditCard className="h-4 w-4 text-rose-400" />;
      case 'CUSTODIAL':
        return <PiggyBank className="h-4 w-4 text-pink-400" />;
      default:
        return <Wallet className="h-4 w-4 text-slate-400" />;
    }
  };

  const aedRate = getSyncFXRate('AED', fxRates);
  const usdRate = getSyncFXRate('USD', fxRates);

  return (
    <div className="space-y-5">
      {/* Clean Overview Section Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-1.5 shadow-sm dark:shadow-none">
        <div className="flex flex-wrap items-center gap-1 text-xs font-semibold">
          {(
            [
              { id: 'OVERVIEW' as const, label: 'Overview' },
              { id: 'ACCOUNTS' as const, label: `Accounts & Banks (${accounts.length})` },
              { id: 'SOURCES' as const, label: 'Income & Expense Tables' }
            ]
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setOverviewTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl transition ${
                overviewTab === tab.id
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 shadow-sm font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/70'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sheetOutboxCount > 0 && (
            <button
              type="button"
              onClick={async () => {
                const res = await flushSheetOutbox();
                setSheetOutboxCount(res.remaining);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-950/70 hover:bg-amber-900/70 text-amber-200 border border-amber-700/60 rounded-xl text-[11px] font-bold transition"
            >
              <span>{sheetOutboxCount} pending sheet sync</span>
            </button>
          )}
          <a
            href={getGoogleSheetConfig().sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-800 rounded-full text-xs font-semibold shadow-sm dark:shadow-none transition"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Google Sheet</span>
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
          <button
            type="button"
            onClick={() => setIsManagementCenterOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-800 rounded-full text-xs font-semibold shadow-sm dark:shadow-none transition"
          >
            <FolderTree className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>Manage Center</span>
          </button>
          <button
            type="button"
            onClick={onOpenPlusMenu}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-full text-xs font-semibold shadow-sm transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Amount</span>
          </button>
        </div>
      </div>

      {/* Privacy Mask Banner */}
      {isPrivacyMasked && (
        <div
          onClick={onTogglePrivacyMask}
          className="bg-amber-500/10 border border-amber-500/30 hover:border-amber-500/50 rounded-2xl p-3.5 flex items-center justify-between text-xs text-amber-200 cursor-pointer hover:bg-amber-500/20 transition"
        >
          <div className="flex items-center space-x-2.5">
            <EyeOff className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              <strong className="text-amber-300">Balances Hidden</strong> — tap anywhere here (or Ctrl+B) to reveal totals.
            </span>
          </div>
          <span className="inline-flex items-center gap-1 font-bold text-amber-300 bg-amber-500/20 px-3 py-1 rounded-xl border border-amber-500/30 shrink-0">
            <Eye className="h-3.5 w-3.5" />
            <span>Reveal</span>
          </span>
        </div>
      )}

      {overviewTab === 'OVERVIEW' && (
        <>
          {budgetAlerts.length > 0 && (
            <div
              onClick={() => {
                setSourcesPeriod('MONTH');
                setOverviewTab('SOURCES');
              }}
              className="bg-amber-950/40 border border-amber-700/60 hover:border-amber-500/70 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 cursor-pointer transition"
            >
              <div className="flex items-center gap-2 text-xs text-amber-200">
                <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  <strong className="text-amber-300">Monthly Budget Alert:</strong>{' '}
                  {budgetAlerts
                    .slice(0, 3)
                    .map(a => `${a.category} (${a.pct}%)`)
                    .join(', ')}
                  {budgetAlerts.length > 3 ? ` +${budgetAlerts.length - 3} more` : ''}
                </span>
              </div>
              <span className="text-[11px] font-bold text-amber-300 underline shrink-0">
                View Budgets
              </span>
            </div>
          )}

          {/* Pending Khums Reminder Banner (stays until Remaining reaches 0) */}
      {metrics.pendingKhumsSnapshot && metrics.khumsRemainingPKR > 0 && (
        <div className="bg-white dark:bg-slate-900/95 border border-purple-200/90 dark:border-purple-800/50 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="h-9 w-9 rounded-xl bg-purple-50 dark:bg-purple-500/15 text-purple-600 dark:text-purple-300 flex items-center justify-center shrink-0">
              <Scale className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                Khums {metrics.pendingKhumsSnapshot.year} Due
              </div>
              <div className="text-sm text-slate-900 dark:text-white font-semibold mt-0.5 flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono font-extrabold text-purple-700 dark:text-purple-300 tabular-nums">
                  {formatCurrencyMasked(toDisplay(metrics.khumsRemainingPKR), primaryCurrency, isPrivacyMasked)}
                </span>
                {primaryCurrency !== 'PKR' && (
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    ({formatCurrencyMasked(metrics.khumsRemainingPKR, 'PKR', isPrivacyMasked)})
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Paid {formatCurrencyMasked(toDisplay(metrics.khumsPaidPKR), primaryCurrency, isPrivacyMasked)} of{' '}
                {formatCurrencyMasked(toDisplay(metrics.khumsPayablePKR), primaryCurrency, isPrivacyMasked)}
              </div>
            </div>
          </div>
          <div className="flex items-center space-x-2 shrink-0">
            <button
              onClick={onOpenPayKhums}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-full text-xs font-semibold shadow-sm transition"
            >
              Pay Khums
            </button>
            <button
              onClick={() => onNavigateTab('khums')}
              className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-full text-xs font-semibold transition"
            >
              Details
            </button>
          </div>
        </div>
      )}

      {/* Modern Fintech Hero Balance Card + Clean Quick Action Bar */}
      <div className="keep-dark rounded-3xl bg-slate-950 border border-slate-800/90 p-5 sm:p-7 shadow-xl space-y-6 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -left-16 -bottom-16 h-48 w-48 rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="flex flex-wrap items-start justify-between gap-3 relative">
          <div>
            <div className="inline-flex items-center bg-white/10 backdrop-blur-sm p-1 rounded-full border border-white/10 text-[11px] font-semibold mb-3">
              <button
                type="button"
                onClick={() => setHeroMode('LIQUID')}
                className={`px-3.5 py-1 rounded-full transition ${
                  heroMode === 'LIQUID' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-300 hover:text-white'
                }`}
              >
                Liquid Cash
              </button>
              <button
                type="button"
                onClick={() => setHeroMode('TOTAL')}
                className={`px-3.5 py-1 rounded-full transition ${
                  heroMode === 'TOTAL' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-300 hover:text-white'
                }`}
              >
                Net Total
              </button>
            </div>
            <div className="text-3xl sm:text-4xl font-extrabold text-white font-mono tracking-tight tabular-nums">
              {formatCurrencyMasked(
                toDisplay(heroMode === 'LIQUID' ? metrics.spendableCashPKR : metrics.totalNetWorthPKR),
                primaryCurrency,
                isPrivacyMasked
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                +{formatCurrencyMasked(toDisplay(metrics.monthlyIncomePKR), primaryCurrency, isPrivacyMasked)} in
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/25">
                -{formatCurrencyMasked(toDisplay(metrics.monthlySpentPKR), primaryCurrency, isPrivacyMasked)} out
              </span>
              <span className="text-slate-400 font-sans">this month</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onTogglePrivacyMask}
            className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-slate-200 transition backdrop-blur-sm"
          >
            {isPrivacyMasked ? <Eye className="h-3.5 w-3.5 text-amber-300" /> : <EyeOff className="h-3.5 w-3.5 text-slate-300" />}
            <span>{isPrivacyMasked ? 'Reveal' : 'Hide'}</span>
          </button>
        </div>

        {/* Clean 4-Column Quick Action Bar */}
        <div className="grid grid-cols-4 gap-2 pt-4 border-t border-white/10 relative">
          <button
            type="button"
            onClick={onOpenPlusMenu}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl hover:bg-white/5 transition group"
          >
            <div className="h-11 w-11 rounded-2xl bg-emerald-500/20 text-emerald-300 border border-emerald-400/20 flex items-center justify-center group-hover:scale-105 group-hover:bg-emerald-500/30 transition">
              <Plus className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-medium text-slate-200 mt-1.5">Log / Add</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTransferInit({ mode: 'TRANSFER' });
              setIsTransferModalOpen(true);
            }}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl hover:bg-white/5 transition group"
          >
            <div className="h-11 w-11 rounded-2xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/20 flex items-center justify-center group-hover:scale-105 group-hover:bg-indigo-500/30 transition">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-medium text-slate-200 mt-1.5">Transfer</span>
          </button>

          <button
            type="button"
            onClick={() => (onOpenSmartCapture ? onOpenSmartCapture() : onOpenPlusMenu())}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl hover:bg-white/5 transition group"
          >
            <div className="h-11 w-11 rounded-2xl bg-cyan-500/20 text-cyan-300 border border-cyan-400/20 flex items-center justify-center group-hover:scale-105 group-hover:bg-cyan-500/30 transition">
              <Sparkles className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-medium text-slate-200 mt-1.5">Smart Scan</span>
          </button>

          <button
            type="button"
            onClick={onOpenPayKhums}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl hover:bg-white/5 transition group"
          >
            <div className="h-11 w-11 rounded-2xl bg-purple-500/20 text-purple-300 border border-purple-400/20 flex items-center justify-center group-hover:scale-105 group-hover:bg-purple-500/30 transition">
              <Scale className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-medium text-slate-200 mt-1.5">Khums</span>
          </button>
        </div>
      </div>

      {/* v2.3 Monthly Budget Ring & Upcoming Bills Strip */}
      {(() => {
        const totalBudgetPKR = Object.values(categoryBudgets).reduce((s, v) => s + (Number(v) || 0), 0);
        const budgetPct = totalBudgetPKR > 0 ? Math.min(100, Math.round((metrics.monthlySpentPKR / totalBudgetPKR) * 100)) : 0;
        const activeDues = rosterItems.filter(r => r.isActive).sort((a, b) => (a.defaultDay || 1) - (b.defaultDay || 1));
        if (totalBudgetPKR <= 0 && activeDues.length === 0) return null;
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {totalBudgetPKR > 0 && (
              <div
                onClick={() => {
                  setSourcesPeriod('MONTH');
                  setOverviewTab('SOURCES');
                }}
                className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 cursor-pointer hover:border-emerald-500/40 transition shadow-sm dark:shadow-none"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">Monthly Budget Health</span>
                  <span className={`font-mono font-bold ${budgetPct >= 90 ? 'text-rose-600 dark:text-rose-400' : budgetPct >= 75 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {budgetPct}% used
                  </span>
                </div>
                <div className="mt-2 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      budgetPct >= 90 ? 'bg-rose-500' : budgetPct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span>Spent: {formatCurrencyMasked(toDisplay(metrics.monthlySpentPKR), primaryCurrency, isPrivacyMasked)}</span>
                  <span>Limit: {formatCurrencyMasked(toDisplay(totalBudgetPKR), primaryCurrency, isPrivacyMasked)}</span>
                </div>
              </div>
            )}

            {activeDues.length > 0 && (
              <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm dark:shadow-none space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">
                    Upcoming Monthly Bills ({activeDues.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('activity')}
                    className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    Open Bills &rarr;
                  </button>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-0.5">
                  {activeDues.slice(0, 5).map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigateTab('activity')}
                      className="shrink-0 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-left hover:border-emerald-500/40 transition"
                    >
                      <div className="text-[11px] font-bold text-slate-900 dark:text-white truncate max-w-[120px]">
                        {item.name}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        Day {item.defaultDay || 1} &bull; {formatCurrencyMasked(item.defaultAmount, item.currency, isPrivacyMasked)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* v2.1 ADCB-Style Swipeable Metallic Cards & Accounts Carousel */}
      {accounts.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Cards &amp; Accounts
            </span>
            <button
              type="button"
              onClick={() => setOverviewTab('ACCOUNTS')}
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              See All ({accounts.length}) &rarr;
            </button>
          </div>
          <div className="sada-carousel pb-1">
            {accounts
              .filter(a => !a.isCustodial && (Math.abs(a.currentBalance || 0) >= 0.005 || a.type === 'CREDIT_CARD'))
              .slice(0, 12)
              .map(acc => {
                const isCard = acc.type === 'CREDIT_CARD';
                const linked = cardMappings.find(c => c.accountId === acc.id);
                return (
                  <div
                    key={acc.id}
                    onClick={() => setAuditAccountId(acc.id)}
                    className={`keep-dark sada-carousel-item w-64 rounded-2xl p-4 border cursor-pointer transition hover:-translate-y-0.5 shadow-sm ${
                      isCard
                        ? 'bg-gradient-to-br from-slate-900 via-slate-900 to-rose-950/60 border-rose-500/25'
                        : 'bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-slate-200">
                        <span className={`h-1.5 w-1.5 rounded-full ${isCard ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                        <span>{isCard ? 'Card' : acc.type.replace('_', ' ')}</span>
                      </span>
                      <span className="text-[10px] font-mono font-semibold text-slate-400">
                        {linked?.last4 ? `•••• ${linked.last4}` : acc.currency}
                      </span>
                    </div>
                    <div className="mt-3 text-xs font-semibold text-slate-200 truncate">{acc.name}</div>
                    <div className="mt-1 text-lg font-extrabold font-mono text-white tracking-tight tabular-nums">
                      {formatCurrencyMasked(acc.currentBalance || 0, acc.currency, isPrivacyMasked)}
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Audit &rarr;</span>
                      <span
                        onClick={e => {
                          e.stopPropagation();
                          onQuickAccountEdit(acc.id);
                        }}
                        className="text-emerald-300 font-semibold hover:underline"
                      >
                        Edit
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* v2.6 Compact Banking Insights: 6-Month Cashflow & Top Spending */}
      {transactions.length > 0 && (() => {
        const monthBuckets = new Map<string, { label: string; inflow: number; outflow: number }>();
        const now = new Date();
        for (let i = 5; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          const lbl = d.toLocaleDateString(undefined, { month: 'short' });
          monthBuckets.set(ym, { label: lbl, inflow: 0, outflow: 0 });
        }
        const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const curCatTotals = new Map<string, number>();

        for (const tx of transactions) {
          if (!tx.date) continue;
          const ym = tx.date.slice(0, 7);
          const pkr = tx.convertedAmountPKR || 0;
          const bucket = monthBuckets.get(ym);
          if (bucket) {
            if (tx.type === 'INCOME') bucket.inflow += pkr;
            else if (tx.type === 'EXPENSE' || tx.type === 'CREDIT_CARD_SWIPE') bucket.outflow += pkr;
          }
          if (ym === curYm && (tx.type === 'EXPENSE' || tx.type === 'CREDIT_CARD_SWIPE')) {
            const cat = tx.category || 'Other';
            curCatTotals.set(cat, (curCatTotals.get(cat) || 0) + pkr);
          }
        }

        const series = Array.from(monthBuckets.values());
        const maxBarVal = Math.max(1, ...series.map(s => Math.max(s.inflow, s.outflow)));
        const topCats = Array.from(curCatTotals.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const maxCatVal = Math.max(1, topCats[0]?.[1] || 1);

        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* 6-Month Cashflow Bars */}
            <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm dark:shadow-none space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center space-x-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>6-Month Cashflow</span>
                </span>
                <div className="flex items-center space-x-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" />In</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" />Out</span>
                </div>
              </div>
              <div className="grid grid-cols-6 gap-2 items-end h-20 pt-2">
                {series.map(m => (
                  <div key={m.label} className="flex flex-col items-center h-full justify-end gap-1">
                    <div className="flex items-end gap-1 h-14 w-full justify-center">
                      <div
                        className="w-2 rounded-t bg-emerald-500/85 transition-all"
                        style={{ height: `${Math.max(4, Math.round((m.inflow / maxBarVal) * 100))}%` }}
                        title={`In: ${formatCurrencyMasked(toDisplay(m.inflow), primaryCurrency, isPrivacyMasked)}`}
                      />
                      <div
                        className="w-2 rounded-t bg-rose-500/85 transition-all"
                        style={{ height: `${Math.max(4, Math.round((m.outflow / maxBarVal) * 100))}%` }}
                        title={`Out: ${formatCurrencyMasked(toDisplay(m.outflow), primaryCurrency, isPrivacyMasked)}`}
                      />
                    </div>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{m.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Top Categories This Month */}
            <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm dark:shadow-none space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white">Top Spending This Month</span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('reports')}
                  className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Reports &rarr;
                </button>
              </div>
              {topCats.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">No expenses logged this month yet.</p>
              ) : (
                <div className="space-y-2">
                  {topCats.map(([cat, val]) => (
                    <div key={cat} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">{cat}</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {formatCurrencyMasked(toDisplay(val), primaryCurrency, isPrivacyMasked)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500"
                          style={{ width: `${Math.max(6, Math.round((val / maxCatVal) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* v2.1 Grouped Recent Activity Feed */}
      {transactions.length > 0 && (
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm dark:shadow-none">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Recent Activity</h4>
            {onViewAllTransactions && (
              <button
                type="button"
                onClick={onViewAllTransactions}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                View All ({transactions.length}) &rarr;
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {[...transactions]
              .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
              .slice(0, 6)
              .map(tx => {
                const todayStr = new Date().toISOString().split('T')[0];
                const yest = new Date(Date.now() - 86400000).toISOString().split('T')[0];
                const dayLabel = tx.date === todayStr ? 'Today' : tx.date === yest ? 'Yesterday' : tx.date;
                const isIn = tx.type === 'INCOME';
                const isTransfer = tx.type === 'TRANSFER' || tx.type === 'CREDIT_CARD_PAYMENT';
                return (
                  <div
                    key={tx.id}
                    onClick={() => onViewAllTransactions?.()}
                    className="py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/30 rounded-lg px-2 -mx-2 transition"
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <MerchantAvatar
                        title={tx.merchantOrRecipient}
                        category={tx.category}
                        type={tx.type}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {tx.merchantOrRecipient || tx.category}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {dayLabel} &bull; {tx.category}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`text-xs font-extrabold font-mono shrink-0 ${
                        isIn ? 'text-emerald-700 dark:text-emerald-400' : isTransfer ? 'text-cyan-700 dark:text-cyan-300' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {isIn ? '+' : isTransfer ? '' : '-'}
                      {formatCurrencyMasked(tx.amount, tx.currency, isPrivacyMasked)}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Collapsible Full Portfolio Matrix & Calculators (keeps Home clean like ADCB Mobile) */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowDetailedPortfolio(prev => !prev)}
          className="w-full py-2.5 px-4 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-between shadow-sm dark:shadow-none transition"
        >
          <span>
            {showDetailedPortfolio
              ? 'Hide Full Portfolio Breakdown & Calculators'
              : 'Show Full Portfolio Breakdown, FX Converter & Account Matrix'}
          </span>
          {showDetailedPortfolio ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {showDetailedPortfolio && (
      <div className="space-y-4">
      {/* Top 4 Clean KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
            <span>Total Available</span>
            <Wallet className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-white font-mono">
            {formatCurrencyMasked(toDisplay(metrics.totalNetWorthPKR), primaryCurrency, isPrivacyMasked)}
          </div>
          <div className="mt-2 text-xs text-slate-400 font-mono flex flex-wrap gap-x-2">
            {primaryCurrency !== 'PKR' && (
              <span>{formatCurrencyMasked(metrics.totalNetWorthPKR, 'PKR', isPrivacyMasked)}</span>
            )}
            {primaryCurrency !== 'AED' && (
              <span>{formatCurrencyMasked(convertCurrencySync(metrics.totalNetWorthPKR, 'PKR', 'AED', fxRates), 'AED', isPrivacyMasked)}</span>
            )}
            {primaryCurrency !== 'USD' && (
              <span>{formatCurrencyMasked(convertCurrencySync(metrics.totalNetWorthPKR, 'PKR', 'USD', fxRates), 'USD', isPrivacyMasked)}</span>
            )}
          </div>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
            <span>Spendable Liquid</span>
            <button
              type="button"
              onClick={() => setIsLiquidModalOpen(true)}
              title="Configure Liquid Cash categories & accounts"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[10px] font-bold normal-case tracking-normal transition"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Configure</span>
            </button>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-white font-mono">
            {formatCurrencyMasked(toDisplay(metrics.spendableCashPKR), primaryCurrency, isPrivacyMasked)}
          </div>
          <div className="mt-2 text-xs text-slate-400">
            {metrics.liquidAccountCount} included accounts &bull;{' '}
            {liquidConfig.includedTypes.length} categories
            {liquidConfig.deductCreditCardPending ? ' (net of CC)' : ''}
          </div>
        </div>

        <div
          onClick={() => onNavigateTab('activity')}
          className="bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-2xl p-5 shadow-lg cursor-pointer transition"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
            <span>Monthly Bills &amp; Savings</span>
            <CalendarCheck2 className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-white font-mono">
            {formatCurrencyMasked(toDisplay(metrics.monthlyBillsPKR), primaryCurrency, isPrivacyMasked)}
          </div>
          <div className="mt-2 text-xs text-slate-400 space-y-0.5">
            <div>
              Spent:{' '}
              <span className="font-mono text-amber-300">
                {formatCurrencyMasked(toDisplay(metrics.monthlySpentPKR), primaryCurrency, isPrivacyMasked)}
              </span>
              {metrics.monthlyIncomePKR > 0 && (
                <>
                  {' '}&bull; In:{' '}
                  <span className="font-mono text-emerald-300">
                    {formatCurrencyMasked(toDisplay(metrics.monthlyIncomePKR), primaryCurrency, isPrivacyMasked)}
                  </span>
                </>
              )}
            </div>
            {metrics.monthlySavingsRatePct !== null && (
              <div className="font-mono text-[11px]">
                Net Saved:{' '}
                <span className={metrics.monthlyNetSavedPKR >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                  {metrics.monthlyNetSavedPKR >= 0 ? '+' : ''}
                  {formatCurrencyMasked(toDisplay(metrics.monthlyNetSavedPKR), primaryCurrency, isPrivacyMasked)} ({metrics.monthlySavingsRatePct}%)
                </span>
              </div>
            )}
          </div>
        </div>

        <div
          onClick={() => onNavigateTab('khums')}
          className="bg-slate-900/90 border border-purple-800/40 hover:border-purple-600/60 rounded-2xl p-5 shadow-lg cursor-pointer transition"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-purple-300">
            <span>Khums Remaining ({metrics.pendingKhumsSnapshot?.year || 2026})</span>
            <Scale className="h-4 w-4 text-purple-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-purple-300 font-mono">
            {formatCurrencyMasked(toDisplay(metrics.khumsRemainingPKR), primaryCurrency, isPrivacyMasked)}
          </div>
          <div className="mt-2 text-xs text-slate-400">
            {metrics.khumsRemainingPKR === 0 ? 'All paid for this cycle' : 'Tap to pay or adjust calculation'}
          </div>
        </div>
      </div>

      {/* Available by Original Currency + 1-Click Copy / Export */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center space-x-2">
              <Banknote className="h-4 w-4 text-emerald-400" />
              <span>Available by Original Currency ({currencyTotals.length})</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Exact totals in each currency (tap any currency to filter accounts below, or copy/export all numbers)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyNumbersSummary()}
              className="flex items-center space-x-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition"
            >
              {copiedSummary ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-cyan-400" />}
              <span>{copiedSummary ? 'Copied!' : 'Copy Summary'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportAccountsCSV}
              className="flex items-center space-x-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportAccountsExcel}
              className="flex items-center space-x-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
              <span>Excel</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
          {currencyTotals.map(item => (
            <button
              key={item.currency}
              type="button"
              onClick={() => {
                setSearchQuery(item.currency);
                setAccountGroupFilter('ALL');
                setOverviewTab('ACCOUNTS');
              }}
              className={`p-3 rounded-xl border text-left transition ${
                searchQuery === item.currency
                  ? 'bg-emerald-950/50 border-emerald-500/70'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-emerald-400">{item.currency}</span>
                <span className="text-slate-500 font-normal">{item.accountCount} accts</span>
              </div>
              <div className="mt-1 text-sm font-extrabold text-white font-mono truncate">
                {formatCurrencyMasked(item.total, item.currency, isPrivacyMasked)}
              </div>
              {item.currency !== 'PKR' && (
                <div className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                  ≈ {formatCurrencyMasked(item.pkrEquiv, 'PKR', isPrivacyMasked)}
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Live Currency Converter Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 text-xs">
            <ArrowLeftRight className="h-4 w-4 text-cyan-400" />
            <span className="font-bold text-white">Currency Converter</span>
            <span className="hidden sm:inline font-mono text-slate-400">
              (1 USD ≈ {usdRate.toFixed(2)} PKR &bull; 1 AED ≈ {aedRate.toFixed(2)} PKR)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowConverter(!showConverter)}
            className="flex items-center space-x-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
          >
            <span>{showConverter ? 'Hide' : 'Convert Any Currency'}</span>
            {showConverter ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>

        {showConverter && (
          <div className="mt-3 pt-3 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="text-[11px] text-slate-400">Amount</label>
              <input
                type="number"
                step="any"
                value={convAmount}
                onChange={e => setConvAmount(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-mono font-bold text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">From</label>
              <select
                value={convFrom}
                onChange={e => setConvFrom(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-semibold"
              >
                {supportedCurrencies.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-slate-400">To</label>
              <select
                value={convTo}
                onChange={e => setConvTo(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-semibold"
              >
                {supportedCurrencies.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="bg-slate-950 border border-emerald-800/40 rounded-xl px-3 py-2">
              <div className="text-[10px] text-slate-400">Converted Total</div>
              <div className="text-base font-extrabold font-mono text-emerald-400">
                {formatCurrency(convResult, convTo)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pending Credit Cards & Available Limits */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center space-x-2">
              <CreditCard className="h-4 w-4 text-rose-400" />
              <span>Pending Credit Cards &amp; Available Limits</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Total Pending:{' '}
              <span className="font-mono font-bold text-rose-300">
                {formatCurrencyMasked(toDisplay(creditCardSummary.totalPendingPKR), primaryCurrency, isPrivacyMasked)}
              </span>{' '}
              &bull; Available limits auto-update when captured from bank SMS
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsCardRegistryOpen(true)}
            className="px-3 py-1.5 bg-cyan-950/70 hover:bg-cyan-900/70 text-cyan-200 border border-cyan-700/60 rounded-xl text-xs font-semibold transition flex items-center space-x-1.5"
          >
            <CreditCard className="h-3.5 w-3.5 text-cyan-400" />
            <span>Manage Cards ({cardMappings.length})</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {creditCardSummary.ccAccounts.map(acc => {
            const linkedCards = cardMappings.filter(c => c.accountId === acc.id);
            const pendingAmt = acc.currentBalance > 0 ? acc.currentBalance : 0;
            const favorAmt = acc.currentBalance < 0 ? Math.abs(acc.currentBalance) : 0;
            const latestLimitCard = linkedCards.find(c => typeof c.availableLimit === 'number');
            const availLimit =
              typeof acc.availableLimit === 'number'
                ? acc.availableLimit
                : latestLimitCard?.availableLimit;
            const availCur = acc.availableLimitCurrency || latestLimitCard?.availableLimitCurrency || acc.currency;

            return (
              <div
                key={acc.id}
                className="p-3.5 rounded-xl bg-rose-950/15 border border-rose-900/40 flex flex-col justify-between space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{acc.name}</div>
                    {linkedCards.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {linkedCards.map(c => (
                          <span
                            key={c.id}
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-slate-700"
                          >
                            *{c.last4}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700 shrink-0">
                    {acc.currency}
                  </span>
                </div>

                <div className="space-y-1 text-xs font-mono">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">{favorAmt > 0 ? 'Credit in Favor:' : 'Pending to Pay:'}</span>
                    <span className={pendingAmt > 0 ? 'text-rose-300 font-bold' : 'text-emerald-400 font-bold'}>
                      {favorAmt > 0
                        ? `+${formatCurrencyMasked(favorAmt, acc.currency, isPrivacyMasked)}`
                        : formatCurrencyMasked(pendingAmt, acc.currency, isPrivacyMasked)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Avail Limit:</span>
                    <span className="text-cyan-300 font-semibold">
                      {typeof availLimit === 'number'
                        ? formatCurrencyMasked(availLimit, availCur, isPrivacyMasked)
                        : '— (from SMS)'}
                    </span>
                  </div>
                </div>

                <div className="pt-1.5 border-t border-slate-800/60 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onQuickAccountEdit(acc.id)}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300"
                  >
                    + Pay / Edit
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {creditCardSummary.creditCards.filter(c => !creditCardSummary.ccAccounts.some(a => a.id === c.accountId)).length > 0 && (
          <div className="pt-2 border-t border-slate-800/60">
            <div className="text-[11px] text-slate-400 mb-2 font-semibold">
              Additional Credit Cards Linked to Bank Accounts (SMS Tracked):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {creditCardSummary.creditCards
                .filter(c => !creditCardSummary.ccAccounts.some(a => a.id === c.accountId))
                .map(card => (
                  <div
                    key={card.id}
                    className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs flex flex-col justify-between gap-1"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-slate-200 truncate">
                        {card.cardName}
                        {card.holderLabel && card.holderLabel !== 'Primary' ? ` (${card.holderLabel})` : ''}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 shrink-0">
                        *{card.last4}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-slate-400">Avail Limit:</span>
                      <span className="text-cyan-300">
                        {typeof card.availableLimit === 'number'
                          ? formatCurrencyMasked(card.availableLimit, card.availableLimitCurrency || card.currency, isPrivacyMasked)
                          : '— (from SMS)'}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}
        <div className="pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              Expandable Sections (Cash, Cards, Wallets, Transit, Points)
            </h4>
            <button
              type="button"
              onClick={() => setIsManagementCenterOpen(true)}
              className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300"
            >
              Add / Delete Accounts &rarr;
            </button>
          </div>
          <div className="space-y-2">
            {(
              [
                {
                  key: 'LIQUID_CASH',
                  title: 'Cash & Banks (Liquid)',
                  subtitle: 'Available spendable cash & bank accounts',
                  accent: 'text-emerald-400',
                  totalPKR: metrics.spendableCashPKR,
                  items: accounts.filter(
                    a =>
                      !a.isCustodial &&
                      ['BANK', 'CASH', 'FOREIGN_CASH', 'DIGITAL_WALLET'].includes(a.type) &&
                      (showZeroAccounts || Math.abs(a.currentBalance || 0) >= 0.005)
                  )
                },
                {
                  key: 'CREDIT_CARDS',
                  title: 'Credit Cards',
                  subtitle: 'Minus = credit in favor (in Total) • Plus = pending bill (subtracts)',
                  accent: 'text-rose-300',
                  totalPKR: metrics.ccCreditFavorPKR - creditCardSummary.totalPendingPKR,
                  items: accounts.filter(a => a.type === 'CREDIT_CARD')
                },
                {
                  key: 'STORE_WALLETS',
                  title: 'Wallets (Excluded from Cash/Liquid)',
                  subtitle: 'Amazon Wallet, Noon Wallet, Carrefour, Careem, Daraz',
                  accent: 'text-cyan-300',
                  totalPKR: metrics.storeWalletsTotalPKR,
                  items: accounts.filter(a => a.type === 'STORE_WALLET')
                },
                {
                  key: 'TRANSIT_CARDS',
                  title: 'Transit & Prepaid Cards (Excluded from Cash/Liquid)',
                  subtitle: 'Nol Cards, Sayer Sharjah Bus, Salik, Parking Balance',
                  accent: 'text-sky-300',
                  totalPKR: metrics.transitTotalPKR,
                  items: accounts.filter(a => a.type === 'TRANSIT')
                },
                {
                  key: 'POINTS_REWARDS',
                  title: 'Points & Cashback (Khums Only, Excluded from Cash)',
                  subtitle: 'ADCB TouchPoints, E Islamic Cashback, ENDB Share Cashback',
                  accent: 'text-amber-300',
                  totalPKR: metrics.pointsTotalPKR,
                  items: accounts.filter(a => a.type === 'POINTS')
                },
                {
                  key: 'INVEST_LOAN_CUSTODIAL',
                  title: 'Investments, Loans & Custodial',
                  subtitle: 'Prize Bonds, Loans Receivable, Custodial (Wife/Children)',
                  accent: 'text-purple-300',
                  totalPKR: accounts
                    .filter(
                      a =>
                        a.isCustodial ||
                        ['INVESTMENT', 'PRIZE_BOND', 'LOAN_RECEIVABLE', 'OTHER'].includes(a.type)
                    )
                    .reduce((s, a) => s + (a.currentBalance || 0) * getSyncFXRate(a.currency, fxRates), 0),
                  items: accounts.filter(
                    a =>
                      a.isCustodial ||
                      ['INVESTMENT', 'PRIZE_BOND', 'LOAN_RECEIVABLE', 'OTHER'].includes(a.type)
                  )
                }
              ] as const
            ).map(sec => {
              const isOpenSec = Boolean(expandedSections[sec.key]);
              return (
                <div key={sec.key} className="rounded-xl border border-slate-800 bg-slate-950/70 overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSections(prev => ({ ...prev, [sec.key]: !prev[sec.key] }))
                    }
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-900/70 transition text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white flex items-center space-x-2">
                        <span>{isOpenSec ? '▼' : '▶'}</span>
                        <span>{sec.title}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {sec.items.length}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">{sec.subtitle}</div>
                    </div>
                    <div className={`text-xs font-extrabold font-mono shrink-0 ${sec.accent}`}>
                      {formatCurrencyMasked(toDisplay(sec.totalPKR), primaryCurrency, isPrivacyMasked)}
                    </div>
                  </button>
                  {isOpenSec && (
                    <div className="p-3 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {sec.items.map(acc => (
                        <div
                          key={acc.id}
                          className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">{acc.name}</div>
                            <div className="text-xs font-mono text-slate-300 mt-0.5">
                              {formatCurrencyMasked(acc.currentBalance || 0, acc.currency, isPrivacyMasked)}
                            </div>
                          </div>
                          <div className="flex items-center space-x-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onQuickAccountEdit(acc.id)}
                              className="px-2 py-1 rounded bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/60 text-[10px] font-semibold"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsManagementCenterOpen(true)}
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-rose-950/70 text-slate-300 hover:text-rose-300 border border-slate-700 text-[10px] font-semibold"
                              title="Delete or reassign in Management Center"
                            >
                              Manage
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      </div>
      )}
        </>
      )}

      {/* INCOME & EXPENSE TABLES TAB */}
      {overviewTab === 'SOURCES' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
            <div>
              <h4 className="text-sm font-bold text-white">Income &amp; Expense Sources Breakdown</h4>
              <p className="text-xs text-slate-400">
                Separate tables for Income Sources and Expense Categories (excludes Transfers &amp; CC Payments).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setSourcesPeriod('MONTH')}
                  className={`px-3 py-1 rounded-lg ${sourcesPeriod === 'MONTH' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
                >
                  This Month
                </button>
                <button
                  type="button"
                  onClick={() => setSourcesPeriod('ALL')}
                  className={`px-3 py-1 rounded-lg ${sourcesPeriod === 'ALL' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
                >
                  All Time
                </button>
              </div>
              {onViewAllTransactions && (
                <button
                  type="button"
                  onClick={onViewAllTransactions}
                  className="px-3 py-1.5 bg-cyan-950/70 hover:bg-cyan-900/70 text-cyan-200 border border-cyan-700/60 rounded-xl text-xs font-bold"
                >
                  Full Ledger
                </button>
              )}
            </div>
          </div>

          {/* Master Categories Table: Cash (Liquid Only vs Total), Wallets, Transit, Points */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div>
              <h5 className="text-sm font-bold text-white">Master Categories (Balance, Income &amp; Expense)</h5>
              <p className="text-xs text-slate-400">
                Cash (Liquid Only vs Total), Wallets, Transit, and Points — kept separate from Liquid Cash.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-2">Master Category</th>
                    <th className="py-2 px-2 text-right">Current Balance</th>
                    <th className="py-2 px-2 text-right">Income</th>
                    <th className="py-2 pl-2 text-right">Expense</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(() => {
                    const currentYM = new Date().toISOString().slice(0, 7);
                    const accById = new Map(accounts.map(a => [a.id, a]));
                    const periodTxs = transactions.filter(
                      t => sourcesPeriod === 'ALL' || (t.date && t.date.startsWith(currentYM))
                    );
                    const sumFlowFor = (pred: (a: Account) => boolean) => {
                      let inc = 0;
                      let exp = 0;
                      for (const t of periodTxs) {
                        if (t.type === 'INCOME' && t.destinationAccountId) {
                          const acc = accById.get(t.destinationAccountId);
                          if (acc && pred(acc)) inc += t.convertedAmountPKR || 0;
                        } else if ((t.type === 'EXPENSE' || t.type === 'CREDIT_CARD_SWIPE') && t.sourceAccountId) {
                          const acc = accById.get(t.sourceAccountId);
                          if (acc && pred(acc)) exp += t.convertedAmountPKR || 0;
                        }
                      }
                      return { inc, exp };
                    };
                    const isLiquidAcc = (a: Account) =>
                      !a.isCustodial && ['BANK', 'CASH', 'FOREIGN_CASH', 'DIGITAL_WALLET'].includes(a.type);
                    const isTotalCashAcc = (a: Account) =>
                      !['POINTS', 'TRANSIT', 'STORE_WALLET'].includes(a.type);

                    const rows = [
                      {
                        label: 'Cash (Liquid Only)',
                        balPKR: metrics.spendableCashPKR,
                        ...sumFlowFor(isLiquidAcc),
                        cls: 'text-emerald-300'
                      },
                      {
                        label: 'Cash (Total incl. Cards & Investments)',
                        balPKR: metrics.totalNetWorthPKR,
                        ...sumFlowFor(isTotalCashAcc),
                        cls: 'text-white'
                      },
                      {
                        label: 'Wallets (Amazon, Noon, Carrefour, Careem, Daraz)',
                        balPKR: metrics.storeWalletsTotalPKR,
                        ...sumFlowFor(a => a.type === 'STORE_WALLET'),
                        cls: 'text-cyan-300'
                      },
                      {
                        label: 'Transit (Nol, Sayer Bus, Salik, Parking)',
                        balPKR: metrics.transitTotalPKR,
                        ...sumFlowFor(a => a.type === 'TRANSIT'),
                        cls: 'text-sky-300'
                      },
                      {
                        label: 'Points (TouchPoints, Share & EI Cashback)',
                        balPKR: metrics.pointsTotalPKR,
                        ...sumFlowFor(a => a.type === 'POINTS'),
                        cls: 'text-amber-300'
                      }
                    ];
                    return rows.map(r => (
                      <tr key={r.label} className="hover:bg-slate-800/30">
                        <td className={`py-2 pr-2 font-semibold ${r.cls}`}>{r.label}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-white">
                          {formatCurrencyMasked(toDisplay(r.balPKR), primaryCurrency, isPrivacyMasked)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-400">
                          {formatCurrencyMasked(toDisplay(r.inc), primaryCurrency, isPrivacyMasked)}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono text-rose-300">
                          {formatCurrencyMasked(toDisplay(r.exp), primaryCurrency, isPrivacyMasked)}
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Income Table */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h5 className="text-sm font-bold text-emerald-300">Income Sources</h5>
                <span className="text-xs font-mono font-bold text-emerald-400">
                  {formatCurrencyMasked(toDisplay(incomeAndExpenseTables.totalIncomePKR), primaryCurrency, isPrivacyMasked)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 pr-2">Source</th>
                      <th className="py-2 px-2 text-right">Count</th>
                      <th className="py-2 px-2 text-right">Amount</th>
                      <th className="py-2 pl-2 text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {incomeAndExpenseTables.incomeRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-500">
                          No income recorded in this period.
                        </td>
                      </tr>
                    ) : (
                      incomeAndExpenseTables.incomeRows.map(r => {
                        const pct =
                          incomeAndExpenseTables.totalIncomePKR > 0
                            ? Math.round((r.totalPKR / incomeAndExpenseTables.totalIncomePKR) * 100)
                            : 0;
                        return (
                          <tr key={r.category} className="hover:bg-slate-950/60">
                            <td className="py-2 pr-2 font-semibold text-white">{r.category}</td>
                            <td className="py-2 px-2 text-right font-mono text-slate-400">{r.count}</td>
                            <td className="py-2 px-2 text-right font-mono text-emerald-300 font-bold">
                              {formatCurrencyMasked(toDisplay(r.totalPKR), primaryCurrency, isPrivacyMasked)}
                            </td>
                            <td className="py-2 pl-2 text-right font-mono text-slate-400">{pct}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Expense Table */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h5 className="text-sm font-bold text-rose-300">Expense Categories</h5>
                <span className="text-xs font-mono font-bold text-rose-400">
                  {formatCurrencyMasked(toDisplay(incomeAndExpenseTables.totalExpensePKR), primaryCurrency, isPrivacyMasked)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 pr-2">Category</th>
                      <th className="py-2 px-2 text-right">Count</th>
                      <th className="py-2 px-2 text-right">Amount</th>
                      <th className="py-2 px-2 text-right">Budget</th>
                      <th className="py-2 pl-2 text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {incomeAndExpenseTables.expenseRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          No expenses recorded in this period.
                        </td>
                      </tr>
                    ) : (
                      incomeAndExpenseTables.expenseRows.map(r => {
                        const pct =
                          incomeAndExpenseTables.totalExpensePKR > 0
                            ? Math.round((r.totalPKR / incomeAndExpenseTables.totalExpensePKR) * 100)
                            : 0;
                        const budgetPKR = categoryBudgets[r.category] || 0;
                        const budgetUsedPct = budgetPKR > 0 ? Math.round((r.totalPKR / budgetPKR) * 100) : 0;
                        return (
                          <tr key={r.category} className="hover:bg-slate-950/60">
                            <td className="py-2 pr-2 font-semibold text-white">
                              <div>{r.category}</div>
                              {budgetPKR > 0 && sourcesPeriod === 'MONTH' && (
                                <div className="mt-1 w-28 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      budgetUsedPct > 100
                                        ? 'bg-rose-500'
                                        : budgetUsedPct > 80
                                        ? 'bg-amber-400'
                                        : 'bg-emerald-500'
                                    }`}
                                    style={{ width: `${Math.min(100, budgetUsedPct)}%` }}
                                  />
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-slate-400">{r.count}</td>
                            <td className="py-2 px-2 text-right font-mono text-rose-300 font-bold">
                              {formatCurrencyMasked(toDisplay(r.totalPKR), primaryCurrency, isPrivacyMasked)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono">
                              {editingBudgetCat === r.category ? (
                                <div className="inline-flex items-center gap-1">
                                  <input
                                    type="number"
                                    value={budgetInputVal}
                                    onChange={e => setBudgetInputVal(e.target.value)}
                                    placeholder="PKR"
                                    className="w-20 px-1.5 py-0.5 bg-slate-950 border border-cyan-600 rounded text-[11px] text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const val = parseFloat(budgetInputVal) || 0;
                                      const next = { ...categoryBudgets };
                                      if (val > 0) next[r.category] = val;
                                      else delete next[r.category];
                                      setCategoryBudgets(next);
                                      await saveCategoryBudgets(next);
                                      setEditingBudgetCat(null);
                                    }}
                                    className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600 text-white font-bold"
                                  >
                                    OK
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBudgetCat(r.category);
                                    setBudgetInputVal(budgetPKR > 0 ? String(budgetPKR) : '');
                                  }}
                                  className={`text-[11px] underline ${
                                    budgetUsedPct > 100
                                      ? 'text-rose-400 font-bold'
                                      : budgetPKR > 0
                                      ? 'text-cyan-300'
                                      : 'text-slate-500 hover:text-slate-300'
                                  }`}
                                >
                                  {budgetPKR > 0
                                    ? `${formatCurrencyMasked(toDisplay(budgetPKR), primaryCurrency, isPrivacyMasked)} (${budgetUsedPct}%)`
                                    : 'Set'}
                                </button>
                              )}
                            </td>
                            <td className="py-2 pl-2 text-right font-mono text-slate-400">{pct}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Accounts & Totals Grid */}
      {overviewTab === 'ACCOUNTS' && (
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center space-x-2">
              <Landmark className="h-4 w-4 text-emerald-400" />
              <span>Accounts &amp; Totals ({filteredAccounts.length})</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Tap <strong className="text-emerald-400">+ Add / Edit</strong> on any card to update its balance in any currency.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input
              type="text"
              placeholder="Search account, loanee, currency..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full sm:w-auto min-w-0 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={() => setShowZeroAccounts(!showZeroAccounts)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                showZeroAccounts
                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              {showZeroAccounts ? 'Hiding $0 Off (Showing All)' : `Show 0-Balance (${accounts.length - nonZeroCount})`}
            </button>
            <button
              type="button"
              onClick={() => setIsManagementCenterOpen(true)}
              className="flex items-center space-x-1 px-3 py-1.5 bg-purple-950/70 hover:bg-purple-900/70 text-purple-200 border border-purple-700/60 rounded-xl text-xs font-bold transition"
            >
              <FolderTree className="h-3.5 w-3.5" />
              <span>Manage Center</span>
            </button>
            {onViewAllTransactions && (
              <button
                type="button"
                onClick={onViewAllTransactions}
                className="flex items-center space-x-1 px-3 py-1.5 bg-cyan-950/70 hover:bg-cyan-900/70 text-cyan-200 border border-cyan-700/60 rounded-xl text-xs font-bold transition"
              >
                <span>All Transactions ({transactions.length})</span>
              </button>
            )}
            {onOpenNewAccount && (
              <button
                type="button"
                onClick={onOpenNewAccount}
                className="flex items-center space-x-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Account</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenPlusMenu}
              className="flex items-center space-x-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Amount</span>
            </button>
          </div>
        </div>

        {/* Totals by Category (Swipeable strip on mobile, clean grid on desktop) */}
        <div className="bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-2 shadow-sm dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
              Categories (Tap to Filter)
            </span>
            <div className="flex items-center space-x-2">
              {transactions.some(
                t => t.merchantOrRecipient === 'DEWA Edited E2E' || t.id === 'bill-1796171357770'
              ) && (
                <button
                  type="button"
                  onClick={async () => {
                    const testTxs = transactions.filter(
                      t => t.merchantOrRecipient === 'DEWA Edited E2E' || t.id === 'bill-1796171357770'
                    );
                    if (testTxs.length === 0) return;
                    await db.transactions.bulkDelete(testTxs.map(t => t.id));
                    await recalculateAllAccountBalances();
                    onRefreshData?.();
                  }}
                  className="text-[10px] px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-700/60 font-bold"
                >
                  Clean Test Rows
                </button>
              )}
              {holdingCategoryFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setHoldingCategoryFilter('ALL')}
                  className="text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline font-semibold"
                >
                  Clear Filter
                </button>
              )}
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 lg:grid-cols-6 sm:overflow-visible">
            {holdingCategoryTotals.map(cat => {
              const isCreditCard = cat.category === 'Credit Card';
              const subtitle = isCreditCard ? (cat.totalPKR < 0 ? 'In Favor' : cat.totalPKR > 0 ? 'Pending' : '') : '';
              return (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() =>
                    setHoldingCategoryFilter(prev => (prev === cat.category ? 'ALL' : cat.category))
                  }
                  className={`shrink-0 min-w-[140px] sm:min-w-0 p-2.5 rounded-xl border text-left transition ${
                    holdingCategoryFilter === cat.category
                      ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-500/70 shadow-sm'
                      : 'bg-slate-50/70 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-emerald-400/50'
                  }`}
                >
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
                    <span className="truncate font-bold text-slate-700 dark:text-slate-200">{cat.category}</span>
                    <span className="font-mono text-slate-400">({cat.count})</span>
                  </div>
                  <div className="text-xs font-extrabold font-mono text-slate-900 dark:text-white mt-0.5 truncate">
                    {formatCurrencyMasked(toDisplay(isCreditCard ? Math.abs(cat.totalPKR) : cat.totalPKR), primaryCurrency, isPrivacyMasked)}
                  </div>
                  {subtitle && (
                    <div className={`text-[9px] font-bold mt-0.5 ${cat.totalPKR < 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {subtitle}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Category Filter Chips */}
        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'PK', label: 'Pakistan' },
              { id: 'AE', label: 'UAE' },
              { id: 'INTL', label: 'Global (USD/GBP)' },
              { id: 'CREDIT_CARD', label: 'Credit Cards' },
              { id: 'STORE_WALLET', label: 'Wallets' },
              { id: 'TRANSIT', label: 'Transit' },
              { id: 'POINTS', label: 'Points' },
              { id: 'LOAN', label: 'Loans Given' },
              { id: 'INVESTMENT', label: 'Shares / Bonds' },
              { id: 'CUSTODIAL', label: 'Custodial (Wife)' },
              { id: 'OTHER', label: 'Others' }
            ] as const
          ).map(f => (
            <button
              key={f.id}
              onClick={() => setAccountGroupFilter(f.id)}
              className={`px-3 py-1 rounded-xl font-semibold transition ${
                accountGroupFilter === f.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredAccounts.map(account => {
            const convertedVal = convertCurrencySync(
              account.currentBalance || 0,
              account.currency,
              primaryCurrency,
              fxRates
            );
            return (
              <div
                key={account.id}
                className={`p-3.5 rounded-xl border transition flex flex-col justify-between ${
                  account.isCustodial
                    ? 'bg-pink-950/20 border-pink-900/40'
                    : account.type === 'LOAN_RECEIVABLE'
                    ? 'bg-indigo-950/20 border-indigo-900/40'
                    : account.type === 'CREDIT_CARD'
                    ? 'bg-rose-950/20 border-rose-900/40'
                    : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center space-x-2 truncate">
                      {getAccountIcon(account.type)}
                      <span className="text-xs font-semibold text-slate-200 truncate">
                        {account.name}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/60 text-slate-300 shrink-0">
                      {account.currency}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-baseline justify-between gap-2">
                    <div className="text-base font-bold text-white font-mono">
                      {formatCurrencyMasked(account.currentBalance || 0, account.currency, isPrivacyMasked)}
                    </div>
                    {account.currency !== primaryCurrency && (
                      <span className="text-[11px] text-slate-400 font-mono">
                        ≈ {formatCurrencyMasked(convertedVal, primaryCurrency, isPrivacyMasked)}
                      </span>
                    )}
                  </div>
                  {(account.companyName || account.shareQuantity) && (
                    <div className="mt-1.5 text-[10px] text-emerald-400 font-medium truncate">
                      {account.companyName || 'Company Shares'}
                      {account.shareQuantity ? ` • ${Number(account.shareQuantity).toLocaleString()} shares` : ''}
                      {account.shareTicker ? ` (${account.shareTicker})` : ''}
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-2 border-t border-slate-200 dark:border-slate-800/70 flex items-center justify-between gap-2 min-w-0">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                    {getHoldingCategory(account)}
                  </span>
                  <div className="flex items-center space-x-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setAuditAccountId(account.id)}
                      className="text-[11px] font-bold text-cyan-700 dark:text-cyan-400 hover:underline"
                      title="Inspect account details, category & statement"
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickAccountEdit(account.id)}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      + Edit
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      <CardRegistryModal
        isOpen={isCardRegistryOpen}
        onClose={() => setIsCardRegistryOpen(false)}
        accounts={accounts}
      />

      {/* v2.3 ADCB-Style Rich Account & Card Detail Modal */}
      {auditAccountId && (() => {
        const auditAcc = accounts.find(a => a.id === auditAccountId);
        if (!auditAcc) return null;
        const linkedCard = cardMappings.find(c => c.accountId === auditAcc.id);
        const isCard = auditAcc.type === 'CREDIT_CARD';
        const pendingDue = isCard ? Math.max(0, auditAcc.currentBalance || 0) : 0;
        const availLimit = linkedCard?.availableLimit;
        const totalLimit = typeof availLimit === 'number' ? availLimit + pendingDue : 0;
        const utilizationPct = totalLimit > 0 ? Math.min(100, Math.round((pendingDue / totalLimit) * 100)) : 0;
        const relatedTxs = transactions
          .filter(t => t.sourceAccountId === auditAcc.id || t.destinationAccountId === auditAcc.id)
          .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

        const handleDownloadAccountCsv = () => {
          const headers = ['Date', 'Type', 'Merchant / Recipient', 'Category', 'Amount', 'Currency', 'PKR Equivalent', 'Notes'];
          const esc = (v: unknown) => {
            const s = String(v ?? '');
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          };
          const rows = relatedTxs.map(t => [
            t.date,
            t.type,
            t.merchantOrRecipient || '',
            t.category,
            t.amount,
            t.currency,
            t.convertedAmountPKR || t.amount,
            t.description || ''
          ]);
          const csv = [headers, ...rows].map(r => r.map(esc).join(',')).join('\n');
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${auditAcc.name.replace(/[^a-z0-9]+/gi, '_')}_Statement.csv`;
          a.click();
          URL.revokeObjectURL(url);
        };

        return (
          <div className="sada-sheet-overlay" onClick={() => setAuditAccountId(null)}>
            <div className="sada-sheet-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-w-xl p-5 shadow-2xl space-y-4" onClick={e => e.stopPropagation()}>
              {/* Metallic Header Card */}
              <div
                className={`keep-dark rounded-2xl p-4 sm:p-5 border text-white relative overflow-hidden ${
                  isCard
                    ? 'bg-gradient-to-br from-[#7F1D1D] via-[#450A0A] to-[#0F172A] border-rose-500/40'
                    : 'bg-gradient-to-br from-[#065F46] via-[#064E3B] to-[#0F172A] border-emerald-500/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/30 border border-white/15 uppercase">
                        {isCard ? 'Credit Card' : auditAcc.type.replace('_', ' ')}
                      </span>
                      {linkedCard?.last4 && (
                        <span className="text-[11px] font-mono text-white/80">•••• {linkedCard.last4}</span>
                      )}
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold text-white mt-2">{auditAcc.name}</h3>
                  </div>
                  <button type="button" onClick={() => setAuditAccountId(null)} className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-white/70">
                      {isCard ? (auditAcc.currentBalance > 0 ? 'Pending Statement / Unbilled' : 'Credit in Your Favor') : 'Current Balance'}
                    </div>
                    <div className="text-2xl font-extrabold font-mono text-white">
                      {formatCurrencyMasked(auditAcc.currentBalance || 0, auditAcc.currency, isPrivacyMasked)}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-white/75">
                    Baseline: {formatCurrencyMasked(auditAcc.initialBalance || 0, auditAcc.currency, isPrivacyMasked)}
                  </div>
                </div>

                {isCard && totalLimit > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-white/15 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono text-white/80">
                      <span>Credit Utilization: {utilizationPct}%</span>
                      <span>Avail: {formatCurrencyMasked(availLimit || 0, linkedCard?.availableLimitCurrency || auditAcc.currency, isPrivacyMasked)}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-black/35 overflow-hidden">
                      <div className="h-full bg-rose-400 rounded-full" style={{ width: `${utilizationPct}%` }} />
                    </div>
                  </div>
                )}
              </div>

              {/* 1-Tap Account Action Bar */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = auditAcc.id;
                    setAuditAccountId(null);
                    setTransferInit(isCard ? { toId: id, mode: 'CREDIT_CARD_PAYMENT' } : { fromId: id, mode: 'TRANSFER' });
                    setIsTransferModalOpen(true);
                  }}
                  className="py-2 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center space-x-1.5 transition"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>{isCard ? 'Pay Card' : 'Transfer'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadAccountCsv}
                  className="py-2 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center justify-center space-x-1.5 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Statement</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = auditAcc.id;
                    setAuditAccountId(null);
                    onQuickAccountEdit(id);
                  }}
                  className="py-2 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center justify-center space-x-1.5 transition"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Edit Balance</span>
                </button>
              </div>

              {/* Account Category Assignment */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Holding Category</span>
                <select
                  value={getHoldingCategory(auditAcc)}
                  onChange={e => void handleChangeHoldingCategory(auditAcc, e.target.value)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  {HOLDING_CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {(auditAcc.type === 'INVESTMENT' || auditAcc.companyName || auditAcc.shareQuantity) && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-2 text-xs">
                  <div className="font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider text-[10px]">
                    Company Shares / Investment Details
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Company Name (e.g. Alec Holdings)"
                      value={shareDraft.companyName}
                      onChange={e => setShareDraft(prev => ({ ...prev, companyName: e.target.value }))}
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="Shares (e.g. 2017)"
                      value={shareDraft.shareQuantity}
                      onChange={e => setShareDraft(prev => ({ ...prev, shareQuantity: e.target.value }))}
                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Ticker (Optional)"
                      value={shareDraft.shareTicker}
                      onChange={e => setShareDraft(prev => ({ ...prev, shareTicker: e.target.value.toUpperCase() }))}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const qty = parseFloat(shareDraft.shareQuantity);
                        await db.accounts.update(auditAcc.id, {
                          companyName: shareDraft.companyName.trim() || undefined,
                          shareQuantity: !Number.isNaN(qty) && qty > 0 ? qty : undefined,
                          shareTicker: shareDraft.shareTicker.trim() || undefined,
                          updatedAt: new Date().toISOString()
                        });
                        onRefreshData?.();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                    >
                      Save Share Info
                    </button>
                  </div>
                </div>
              )}

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {relatedTxs.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">No ledger transactions linked to this account.</p>
                ) : (
                  relatedTxs.map(tx => {
                    const isOut = tx.sourceAccountId === auditAcc.id && ['EXPENSE', 'CREDIT_CARD_PAYMENT', 'RECONCILIATION_ADJUSTMENT', 'TRANSFER', 'CREDIT_CARD_SWIPE'].includes(tx.type);
                    const amt = isOut ? -Number(tx.amount || 0) : Number(tx.destinationAmount ?? tx.amount ?? 0);
                    return (
                      <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <MerchantAvatar
                            title={tx.merchantOrRecipient}
                            category={tx.category}
                            type={tx.type}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {tx.merchantOrRecipient || tx.category}
                              {tx.isSampleData && (
                                <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700">
                                  SAMPLE
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                              {tx.date} • {tx.type} • {tx.status}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center space-x-2 shrink-0">
                          <span className={`font-mono font-bold ${amt >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-300'}`}>
                            {amt >= 0 ? '+' : ''}{formatCurrencyMasked(amt, auditAcc.currency, isPrivacyMasked)}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await db.transactions.delete(tx.id);
                              await recalculateAllAccountBalances();
                              onRefreshData?.();
                            }}
                            className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/70 hover:bg-rose-100 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-[10px] font-semibold"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <TransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        accounts={accounts}
        fxRates={fxRates}
        isPrivacyMasked={isPrivacyMasked}
        initialFromAccountId={transferInit.fromId}
        initialToAccountId={transferInit.toId}
        initialMode={transferInit.mode}
        onCompleted={() => onRefreshData?.()}
      />

      <ManagementCenterModal
        isOpen={isManagementCenterOpen}
        onClose={() => setIsManagementCenterOpen(false)}
        accounts={accounts}
        transactions={transactions}
        onDataChanged={() => {
          db.card_mappings.toArray().then(setCardMappings);
        }}
      />

      {isLiquidModalOpen && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-lg p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-cyan-400" />
                  <span>Liquid Cash Calculation</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Add or remove account categories and specific accounts included in Spendable Liquid.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsLiquidModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-xs text-slate-400">Calculated Spendable Liquid:</span>
              <span className="text-base font-extrabold font-mono text-cyan-300">
                {formatCurrencyMasked(toDisplay(metrics.spendableCashPKR), primaryCurrency, isPrivacyMasked)}
              </span>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Included Account Categories
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ACCOUNT_CATEGORY_OPTIONS.map(opt => {
                  const checked = liquidConfig.includedTypes.includes(opt.type);
                  return (
                    <label
                      key={opt.type}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                        checked
                          ? 'bg-cyan-950/30 border-cyan-700/60 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const nextTypes: AccountType[] = checked
                            ? liquidConfig.includedTypes.filter(t => t !== opt.type)
                            : [...liquidConfig.includedTypes, opt.type];
                          const next = { ...liquidConfig, includedTypes: nextTypes };
                          setLiquidConfig(next);
                          saveLiquidCashConfig(next);
                        }}
                        className="mt-0.5 rounded border-slate-600 text-cyan-500"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[10px] text-slate-400 leading-tight">{opt.hint}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-1 border-t border-slate-800">
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>Include Custodial / Amanat accounts</span>
                <input
                  type="checkbox"
                  checked={liquidConfig.includeCustodial}
                  onChange={e => {
                    const next = { ...liquidConfig, includeCustodial: e.target.checked };
                    setLiquidConfig(next);
                    saveLiquidCashConfig(next);
                  }}
                  className="rounded border-slate-600 text-cyan-500"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>Deduct pending Credit Card balances</span>
                <input
                  type="checkbox"
                  checked={liquidConfig.deductCreditCardPending}
                  onChange={e => {
                    const next = { ...liquidConfig, deductCreditCardPending: e.target.checked };
                    setLiquidConfig(next);
                    saveLiquidCashConfig(next);
                  }}
                  className="rounded border-slate-600 text-cyan-500"
                />
              </label>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Per-Account Add / Remove Overrides
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                {accounts
                  .filter(a => Math.abs(a.currentBalance || 0) >= 0.005)
                  .map(acc => {
                    const isExcluded = liquidConfig.excludedAccountIds.includes(acc.id);
                    const isForceIncluded = liquidConfig.includedAccountIds.includes(acc.id);
                    const defaultIncluded =
                      (!acc.isCustodial || liquidConfig.includeCustodial) &&
                      acc.type !== 'CREDIT_CARD' &&
                      (acc.currentBalance || 0) >= 0 &&
                      liquidConfig.includedTypes.includes(acc.type);
                    const effectiveIncluded = !isExcluded && (isForceIncluded || defaultIncluded);

                    return (
                      <label
                        key={acc.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800/80 text-xs cursor-pointer hover:border-slate-700"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={effectiveIncluded}
                            onChange={() => {
                              let nextExcluded = liquidConfig.excludedAccountIds.filter(id => id !== acc.id);
                              let nextIncluded = liquidConfig.includedAccountIds.filter(id => id !== acc.id);
                              if (effectiveIncluded) {
                                nextExcluded = [...nextExcluded, acc.id];
                              } else {
                                nextIncluded = [...nextIncluded, acc.id];
                              }
                              const next = {
                                ...liquidConfig,
                                excludedAccountIds: nextExcluded,
                                includedAccountIds: nextIncluded
                              };
                              setLiquidConfig(next);
                              saveLiquidCashConfig(next);
                            }}
                            className="rounded border-slate-600 text-cyan-500"
                          />
                          <span className="truncate text-slate-200">{acc.name}</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 shrink-0">
                          {formatCurrencyMasked(acc.currentBalance || 0, acc.currency, isPrivacyMasked)}
                        </span>
                      </label>
                    );
                  })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setLiquidConfig(DEFAULT_LIQUID_CASH_CONFIG);
                  saveLiquidCashConfig(DEFAULT_LIQUID_CASH_CONFIG);
                }}
                className="text-xs text-slate-400 hover:text-white underline"
              >
                Reset to Defaults
              </button>
              <button
                type="button"
                onClick={() => setIsLiquidModalOpen(false)}
                className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
