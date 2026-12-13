import React, { useState, useEffect, useMemo } from 'react';
import { db, recalculateAllAccountBalances } from '../db/db';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { RosterItem, Account, Transaction, FXRate } from '../types';
import { DEFAULT_FX_RATES } from '../db/defaultData';
import { generateRosterICS, downloadICS } from '../services/calendarExport';
import {
  buildMonthlyRosterReport,
  doesTransactionMatchRosterItem,
  findMatchingRosterItemsForTransaction,
  resolveRosterMonthState,
  RosterMonthStatus
} from '../services/rosterMatcher';
import { loadStagedInbox, StagedInboxItem } from '../services/magicQueue';
import { convertToPKR, convertCurrencySync, getAllFXRates } from '../services/fxService';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import {
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Plus,
  Download,
  Bell,
  BellRing,
  DollarSign,
  Heart,
  Home,
  GraduationCap,
  X,
  Pencil,
  Link2,
  SkipForward,
  BarChart3,
  Trash2,
  Search
} from 'lucide-react';
import { requestAppConfirm, showAppToast } from '../services/uiFeedback';
import { getLocalISODate, getLocalYearMonth, formatDatePretty } from '../utils/formatters';

export const PlannedRemindersView: React.FC = () => {
  const [items, setItems] = useState<RosterItem[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [stagedSms, setStagedSms] = useState<StagedInboxItem[]>([]);
  const [fxRates, setFxRates] = useState<FXRate[]>(DEFAULT_FX_RATES);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [activeSubTab, setActiveSubTab] = useState<'SCHEDULES' | 'REPORT'>('SCHEDULES');
  const [selectedMonth, setSelectedMonth] = useState<string>(getLocalYearMonth());

  const [notificationPermission, setNotificationPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  // Add / Edit Schedule modal state
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [keywordsText, setKeywordsText] = useState<string>('');
  const [scheduleForm, setScheduleForm] = useState<Partial<RosterItem>>({
    name: '',
    category: 'Fixed Bills',
    subCategory: '',
    defaultAmount: 1000,
    currency: 'PKR',
    reminderType: 'FIXED_BILL',
    defaultDay: 1,
    isActive: true,
    isVariableAmount: false,
    notes: ''
  });

  // Quick Pay modal state
  const [payingItem, setPayingItem] = useState<RosterItem | null>(null);
  const [payAccountId, setPayAccountId] = useState<string>('');
  const [payDate, setPayDate] = useState<string>(getLocalISODate());
  const [payAmount, setPayAmount] = useState<number>(0);

  // Link Existing Transaction modal state
  const [linkingItem, setLinkingItem] = useState<RosterItem | null>(null);
  const [linkSearch, setLinkSearch] = useState<string>('');
  const [selectedLinkTxIds, setSelectedLinkTxIds] = useState<Set<string>>(new Set());

  const today = new Date();
  const currentDay = today.getDate();
  const currentMonthStr = getLocalYearMonth();

  const loadData = async () => {
    const [allRoster, allAccounts, allTxs, rates] = await Promise.all([
      db.roster_items.toArray(),
      db.accounts.toArray(),
      db.transactions.toArray(),
      getAllFXRates()
    ]);

    setItems(allRoster.sort((a, b) => a.defaultDay - b.defaultDay));
    setAccounts(sortAccountsAlphabetically(allAccounts));
    setAllTransactions(allTxs);
    setStagedSms(loadStagedInbox());
    setFxRates(rates.length > 0 ? rates : DEFAULT_FX_RATES);

    if (allAccounts.length > 0 && !payAccountId) {
      setPayAccountId(allAccounts[0].id);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const accountMap = useMemo(() => new Map(accounts.map(a => [a.id, a])), [accounts]);

  const monthTransactions = useMemo(
    () =>
      allTransactions
        .filter(
          t =>
            t.type !== 'INCOME' &&
            (t.date?.startsWith(selectedMonth) || t.billingMonth === selectedMonth)
        )
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [allTransactions, selectedMonth]
  );

  const report = useMemo(
    () => buildMonthlyRosterReport(items, allTransactions, selectedMonth),
    [items, allTransactions, selectedMonth]
  );

  const resolutionById = useMemo(
    () => new Map(report.rows.map(r => [r.item.id, r])),
    [report]
  );

  const requestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') {
      showAppToast('Browser notifications are not supported in this environment.', 'info');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      new Notification('Sada Hisab Reminder System Active', {
        body: 'You will receive on-device bill & donation due date reminders.',
        icon: '/icon.svg'
      });
    }
  };

  const handleExportCalendar = () => {
    const icsContent = generateRosterICS(items, { calendarName: 'Sada Hisab Monthly Roster' });
    downloadICS(icsContent, `sada_hisab_roster_${selectedMonth}.ics`);
  };

  const getItemBadge = (item: RosterItem) => {
    const res = resolutionById.get(item.id) || resolveRosterMonthState(item, selectedMonth, allTransactions);
    if (res.status === 'COMPLETED') {
      return {
        label: 'Completed',
        color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        icon: CheckCircle2,
        type: 'COMPLETED' as const
      };
    }
    if (res.status === 'PASSED') {
      return {
        label: 'Passed for Month',
        color: 'bg-slate-100 text-slate-600 border-slate-300',
        icon: SkipForward,
        type: 'PASSED' as const
      };
    }

    if (selectedMonth === currentMonthStr) {
      const dueDay = item.defaultDay;
      if (dueDay === currentDay) {
        return {
          label: 'Due Today',
          color: 'bg-amber-50 text-amber-700 border-amber-300 animate-pulse',
          icon: AlertCircle,
          type: 'DUE_TODAY' as const
        };
      }
      if (dueDay < currentDay) {
        return {
          label: `${currentDay - dueDay}d Overdue`,
          color: 'bg-rose-50 text-rose-700 border-rose-300',
          icon: AlertCircle,
          type: 'OVERDUE' as const
        };
      }
      return {
        label: `Due in ${dueDay - currentDay}d (Day ${dueDay})`,
        color: 'bg-blue-50 text-blue-700 border-blue-200',
        icon: Clock,
        type: 'UPCOMING' as const
      };
    }

    return {
      label: `Pending (Day ${item.defaultDay})`,
      color: 'bg-blue-50 text-blue-700 border-blue-200',
      icon: Clock,
      type: 'UPCOMING' as const
    };
  };

  const handleSetMonthStatus = async (item: RosterItem, status: RosterMonthStatus) => {
    const existingOverrides = item.monthlyOverrides || {};
    const prev = existingOverrides[selectedMonth];
    const nextOverrides = {
      ...existingOverrides,
      [selectedMonth]: {
        status,
        linkedTxIds: status === 'PENDING' ? [] : prev?.linkedTxIds || [],
        note: prev?.note,
        updatedAt: new Date().toISOString()
      }
    };
    await db.roster_items.update(item.id, { monthlyOverrides: nextOverrides });
    showAppToast(`${item.name} marked ${status.toLowerCase()} for ${selectedMonth}.`, 'success');
    await loadData();
  };

  const getPendingSmsMatchesForItem = (item: RosterItem): StagedInboxItem[] => {
    return stagedSms.filter(s => {
      if (s.isOTPBlocked || s.direction === 'INCOME') return false;
      const matched = findMatchingRosterItemsForTransaction([item], {
        type: s.direction,
        merchantOrRecipient: s.merchantOrRecipient,
        description: s.rawText,
        itemizedList: s.itemizedList
      });
      if (matched.length > 0) return true;
      return s.currency === item.currency && Math.abs(Number(s.amount || 0) - Number(item.defaultAmount || 0)) < 1;
    });
  };

  const handleQuickPay = async (item: RosterItem) => {
    const smsMatches = getPendingSmsMatchesForItem(item);
    if (smsMatches.length > 0) {
      const firstSms = smsMatches[0];
      const proceed = await requestAppConfirm(
        `A matching SMS (${firstSms.amount} ${firstSms.currency} • ${firstSms.merchantOrRecipient}) is already in your SMS Inbox. Cancel and approve/link it in SMS Inbox to avoid duplicates, or OK to log a separate manual payment anyway?`
      );
      if (!proceed) return;
    }

    const existingMatches = monthTransactions.filter(
      t =>
        doesTransactionMatchRosterItem(item, t) ||
        (t.currency === item.currency && Math.abs(Number(t.amount || 0) - Number(item.defaultAmount || 0)) < 1)
    );
    if (existingMatches.length > 0) {
      const firstTx = existingMatches[0];
      const proceed = await requestAppConfirm(
        `A matching transaction (${firstTx.amount} ${firstTx.currency} on ${firstTx.date}) already exists this month. Cancel and use "Link Tx" instead, or OK to log an additional payment?`
      );
      if (!proceed) return;
    }

    setPayingItem(item);
    setPayAmount(item.defaultAmount);
    setPayAccountId(item.sourceAccountId || (accounts[0] ? accounts[0].id : ''));
    setPayDate(selectedMonth === currentMonthStr ? getLocalISODate() : `${selectedMonth}-${String(Math.min(28, item.defaultDay)).padStart(2, '0')}`);
  };

  const confirmPayment = async () => {
    if (!payingItem || !payAccountId) return;
    const { amountPKR, fxRate } = await convertToPKR(payAmount, payingItem.currency);

    const txId = `roster-${payingItem.id}-${Date.now()}`;
    const newTx: Transaction = {
      id: txId,
      date: payDate,
      billingMonth: selectedMonth,
      type: 'EXPENSE',
      amount: payAmount,
      currency: payingItem.currency,
      convertedAmountPKR: amountPKR,
      fxRateUsed: fxRate,
      category: payingItem.category,
      subCategory: payingItem.subCategory,
      merchantOrRecipient: payingItem.name,
      sourceAccountId: payAccountId,
      rosterItemId: payingItem.id,
      description: `Planned Schedule (${selectedMonth}): ${payingItem.notes || payingItem.name}`,
      status: 'CONFIRMED',
      sourceChannel: 'MANUAL',
      isSampleData: false,
      createdAt: new Date().toISOString()
    };

    await db.transactions.add(newTx);
    await recalculateAllAccountBalances();
    pushTransactionToGoogleSheet(newTx, 'ADD').catch(() => {});

    const existingOverrides = payingItem.monthlyOverrides || {};
    const prevLinks = existingOverrides[selectedMonth]?.linkedTxIds || [];
    await db.roster_items.update(payingItem.id, {
      monthlyOverrides: {
        ...existingOverrides,
        [selectedMonth]: {
          status: 'COMPLETED',
          linkedTxIds: Array.from(new Set([...prevLinks, txId])),
          updatedAt: new Date().toISOString()
        }
      }
    });

    setPayingItem(null);
    showAppToast(`Logged & linked ${payAmount.toLocaleString()} ${payingItem.currency} for ${payingItem.name}.`, 'success');
    await loadData();
  };

  const openAddScheduleModal = () => {
    setEditingScheduleId(null);
    setKeywordsText('');
    setScheduleForm({
      name: '',
      category: 'Fixed Bills',
      subCategory: '',
      defaultAmount: 1000,
      currency: 'PKR',
      reminderType: 'FIXED_BILL',
      defaultDay: 1,
      sourceAccountId: accounts[0]?.id || '',
      isActive: true,
      isVariableAmount: false,
      notes: ''
    });
    setIsScheduleModalOpen(true);
  };

  const openEditScheduleModal = (item: RosterItem) => {
    setEditingScheduleId(item.id);
    setKeywordsText((item.merchantKeywords || []).join(', '));
    setScheduleForm({ ...item });
    setIsScheduleModalOpen(true);
  };

  const handleSaveSchedule = async () => {
    if (!scheduleForm.name || scheduleForm.defaultAmount === undefined || scheduleForm.defaultAmount < 0) {
      showAppToast('Please fill recipient name and valid amount.', 'warning');
      return;
    }

    const parsedKeywords = keywordsText
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    if (editingScheduleId) {
      await db.roster_items.update(editingScheduleId, {
        name: scheduleForm.name.trim(),
        category: scheduleForm.category || 'Fixed Bills',
        subCategory: scheduleForm.subCategory || '',
        defaultAmount: Number(scheduleForm.defaultAmount),
        currency: scheduleForm.currency || 'PKR',
        reminderType: scheduleForm.reminderType || 'FIXED_BILL',
        defaultDay: Math.min(31, Math.max(1, Number(scheduleForm.defaultDay) || 1)),
        sourceAccountId: scheduleForm.sourceAccountId || accounts[0]?.id || '',
        beneficiaryPhone: scheduleForm.beneficiaryPhone || '',
        notes: scheduleForm.notes || '',
        isVariableAmount: Boolean(scheduleForm.isVariableAmount),
        merchantKeywords: parsedKeywords
      });
      showAppToast(`Updated schedule "${scheduleForm.name.trim()}".`, 'success');
    } else {
      const item: RosterItem = {
        id: crypto.randomUUID(),
        name: scheduleForm.name.trim(),
        category: scheduleForm.category || 'Fixed Bills',
        subCategory: scheduleForm.subCategory || '',
        defaultAmount: Number(scheduleForm.defaultAmount),
        currency: scheduleForm.currency || 'PKR',
        reminderType: scheduleForm.reminderType || 'FIXED_BILL',
        defaultDay: Math.min(31, Math.max(1, Number(scheduleForm.defaultDay) || 1)),
        sourceAccountId: scheduleForm.sourceAccountId || accounts[0]?.id || '',
        beneficiaryPhone: scheduleForm.beneficiaryPhone || '',
        notes: scheduleForm.notes || '',
        isActive: true,
        isBillReminder: true,
        isVariableAmount: Boolean(scheduleForm.isVariableAmount),
        merchantKeywords: parsedKeywords
      };
      await db.roster_items.add(item);
      showAppToast(`Added schedule "${item.name}".`, 'success');
    }

    setIsScheduleModalOpen(false);
    setEditingScheduleId(null);
    await loadData();
  };

  const handleDeleteSchedule = async (item: RosterItem) => {
    if (!(await requestAppConfirm(`Delete planned schedule "${item.name}"? Existing transactions will not be deleted.`))) {
      return;
    }
    await db.roster_items.delete(item.id);
    showAppToast(`Deleted schedule "${item.name}".`, 'info');
    await loadData();
  };

  const toggleItemActive = async (id: string, current: boolean) => {
    await db.roster_items.update(id, { isActive: !current });
    await loadData();
  };

  const openLinkTxModal = (item: RosterItem) => {
    const res = resolutionById.get(item.id);
    const initial = new Set<string>(res?.matchedTransactions.map(t => t.id) || []);
    setSelectedLinkTxIds(initial);
    setLinkSearch('');
    setLinkingItem(item);
  };

  const handleSaveLinkedTxs = async () => {
    if (!linkingItem) return;
    const ids = Array.from(selectedLinkTxIds);

    // Update explicit rosterItemId on newly linked transactions
    for (const txId of ids) {
      await db.transactions.update(txId, { rosterItemId: linkingItem.id });
    }

    const existingOverrides = linkingItem.monthlyOverrides || {};
    await db.roster_items.update(linkingItem.id, {
      monthlyOverrides: {
        ...existingOverrides,
        [selectedMonth]: {
          status: ids.length > 0 ? 'COMPLETED' : 'PENDING',
          linkedTxIds: ids,
          updatedAt: new Date().toISOString()
        }
      }
    });

    setLinkingItem(null);
    showAppToast(
      ids.length > 0
        ? `Linked ${ids.length} transaction(s) & marked "${linkingItem.name}" done for ${selectedMonth}.`
        : `Cleared linked transactions for "${linkingItem.name}".`,
      'success'
    );
    await loadData();
  };

  const handleExportReportCSV = () => {
    const headers = [
      'Month',
      'Schedule',
      'Category',
      'Status',
      'PlannedAmount',
      'Currency',
      'ActualSent',
      'ActualSentPKR',
      'Variance',
      'LinkedTransactions'
    ];
    const escape = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = report.rows.map(r => {
      const linkedDesc = r.matchedTransactions
        .map(t => `${t.date} ${t.merchantOrRecipient || t.category} (${t.amount} ${t.currency})`)
        .join(' | ');
      return [
        selectedMonth,
        r.item.name,
        r.item.category,
        r.status,
        r.item.defaultAmount,
        r.item.currency,
        r.actualSentAmount,
        r.actualSentPKR,
        r.variance,
        linkedDesc
      ]
        .map(escape)
        .join(',');
    });
    const csv = [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sada_hisab_planned_report_${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredItems = items.filter(item => {
    if (selectedCategory === 'ALL') return true;
    if (selectedCategory === 'FAMILY') return item.reminderType === 'FAMILY_ALLOWANCE';
    if (selectedCategory === 'BILL') return item.reminderType === 'FIXED_BILL';
    if (selectedCategory === 'EDUCATION') return item.reminderType === 'EDUCATION';
    if (selectedCategory === 'SADAQAH') return item.reminderType === 'SADAQAH_ROSTER';
    return true;
  });

  const totalMonthlyCommitmentPKR = items
    .filter(i => i.isActive)
    .reduce((acc, curr) => acc + convertCurrencySync(curr.defaultAmount, curr.currency, 'PKR', fxRates), 0);

  const overdueCount = items.filter(i => i.isActive && getItemBadge(i).type === 'OVERDUE').length;
  const dueTodayCount = items.filter(i => i.isActive && getItemBadge(i).type === 'DUE_TODAY').length;

  const candidateLinkTxs = useMemo(() => {
    if (!linkingItem) return [];
    const q = linkSearch.trim().toLowerCase();
    const list = monthTransactions.filter(t => {
      if (!q) return true;
      const hay = `${t.merchantOrRecipient || ''} ${t.category || ''} ${t.description || ''} ${t.amount}`.toLowerCase();
      return hay.includes(q);
    });
    return [...list].sort((a, b) => {
      const aMatch = doesTransactionMatchRosterItem(linkingItem, a) ? 1 : 0;
      const bMatch = doesTransactionMatchRosterItem(linkingItem, b) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return (b.date || '').localeCompare(a.date || '');
    });
  }, [linkingItem, monthTransactions, linkSearch]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-800 to-teal-900 text-white rounded-2xl p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Calendar className="w-6 h-6 text-emerald-300" />
            <h1 className="text-2xl font-bold tracking-tight">Planned Schedules &amp; Monthly Reporting</h1>
          </div>
          <p className="text-emerald-100 text-xs max-w-2xl">
            Manage fixed or variable recurring bills, link actual bank/SMS transactions, mark monthly status
            (Pending / Completed / Pass), and review per-schedule monthly payout reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={selectedMonth}
            onChange={e => setSelectedMonth(e.target.value || currentMonthStr)}
            className="px-3 py-2 bg-emerald-950/70 border border-emerald-500/40 rounded-xl text-xs font-bold text-white"
            title="Select Month"
          />

          {notificationPermission !== 'granted' ? (
            <button
              onClick={requestNotificationPermission}
              className="px-3.5 py-2 bg-emerald-700/80 hover:bg-emerald-600 rounded-xl text-xs font-medium flex items-center gap-1.5 border border-emerald-500/30 transition-all shadow-sm"
            >
              <Bell className="w-4 h-4 text-emerald-200" />
              Enable Alerts
            </button>
          ) : (
            <span className="px-3 py-1.5 bg-emerald-950/60 rounded-xl text-xs font-medium text-emerald-300 border border-emerald-500/20 flex items-center gap-1.5">
              <BellRing className="w-3.5 h-3.5 text-emerald-400" />
              Alerts Active
            </span>
          )}

          <button
            onClick={handleExportCalendar}
            className="px-3.5 py-2 bg-white/10 hover:bg-white/20 rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-white/20 transition-all backdrop-blur-sm"
          >
            <Download className="w-4 h-4 text-white" />
            Export .ics
          </button>

          <button
            onClick={openAddScheduleModal}
            className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-900 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md transition-all"
          >
            <Plus className="w-4 h-4" />
            Add Schedule
          </button>
        </div>
      </div>

      {/* Sub-Tabs: Schedules vs Monthly Report */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('SCHEDULES')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeSubTab === 'SCHEDULES'
              ? 'bg-emerald-600 text-white shadow'
              : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>Schedules ({items.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('REPORT')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeSubTab === 'REPORT'
              ? 'bg-emerald-600 text-white shadow'
              : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Monthly Report ({selectedMonth})</span>
        </button>
      </div>

      {/* KPI Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900/90 p-4 rounded-xl border border-slate-800 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold uppercase tracking-wider">Planned Commitment</span>
            <DollarSign className="w-4 h-4 text-teal-400" />
          </div>
          <div className="text-2xl font-black text-white">
            ₨ {Math.round(totalMonthlyCommitmentPKR).toLocaleString()}
          </div>
          <p className="text-xs text-slate-400 mt-1">{items.filter(i => i.isActive).length} active scheduled items</p>
        </div>

        <div className="bg-slate-900/90 p-4 rounded-xl border border-slate-800 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold uppercase tracking-wider">Sent ({selectedMonth})</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400">
            ₨ {Math.round(report.totalSentPKR).toLocaleString()}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {report.completedCount} completed • {report.pendingCount} pending • {report.passedCount} passed
          </p>
        </div>

        <div className="bg-slate-900/90 p-4 rounded-xl border border-slate-800 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold uppercase tracking-wider">Due Today</span>
            <AlertCircle className="w-4 h-4 text-amber-400" />
          </div>
          <div className={`text-2xl font-black ${dueTodayCount > 0 ? 'text-amber-400' : 'text-white'}`}>
            {dueTodayCount}
          </div>
          <p className="text-xs text-slate-400 mt-1">Day {currentDay} of current month</p>
        </div>

        <div className="bg-slate-900/90 p-4 rounded-xl border border-slate-800 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold uppercase tracking-wider">Overdue Alerts</span>
            <AlertCircle className="w-4 h-4 text-rose-400" />
          </div>
          <div className={`text-2xl font-black ${overdueCount > 0 ? 'text-rose-400' : 'text-white'}`}>
            {overdueCount}
          </div>
          <p className="text-xs text-slate-400 mt-1">Requires attention in {selectedMonth}</p>
        </div>
      </div>

      {activeSubTab === 'SCHEDULES' ? (
        <>
          {/* Filter Tabs */}
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-1 overflow-x-auto">
              {[
                { id: 'ALL', label: 'All Scheduled', icon: Calendar },
                { id: 'FAMILY', label: 'Family Allowances', icon: Heart },
                { id: 'BILL', label: 'Utilities & Bills', icon: Home },
                { id: 'EDUCATION', label: 'Education & Van', icon: GraduationCap },
                { id: 'SADAQAH', label: 'Sadaqah & Welfare', icon: Heart }
              ].map(tab => {
                const Icon = tab.icon;
                const active = selectedCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setSelectedCategory(tab.id)}
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                      active
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-slate-400 font-medium hidden sm:inline">
              Showing {filteredItems.length} items
            </span>
          </div>

          {/* Roster Calendar List */}
          <div className="space-y-3">
            {filteredItems.length === 0 ? (
              <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                <Calendar className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="text-sm font-semibold text-slate-700">No scheduled reminders in this category</h3>
                <p className="text-xs text-slate-400 mt-1">Add your recurring bills, family allowances, or Sadaqah roster.</p>
              </div>
            ) : (
              filteredItems.map(item => {
                const badge = getItemBadge(item);
                const StatusIcon = badge.icon;
                const res = resolutionById.get(item.id) || resolveRosterMonthState(item, selectedMonth, allTransactions);
                const pendingSmsCount = getPendingSmsMatchesForItem(item).length;

                return (
                  <div
                    key={item.id}
                    className={`bg-slate-900/90 rounded-xl border p-4 transition-all hover:border-slate-700 ${
                      !item.isActive ? 'opacity-60 border-slate-800 bg-slate-950/60' : 'border-slate-800 shadow-lg'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      {/* Left: Day & Info */}
                      <div className="flex items-start gap-3.5">
                        <div
                          className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center flex-shrink-0 font-bold border ${
                            res.status === 'COMPLETED'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : res.status === 'PASSED'
                                ? 'bg-slate-100 border-slate-300 text-slate-500'
                                : 'bg-teal-50 border-teal-200 text-teal-800'
                          }`}
                        >
                          <span className="text-[10px] uppercase font-semibold text-slate-500 leading-none">Day</span>
                          <span className="text-lg leading-tight">{item.defaultDay}</span>
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-bold text-white text-base">{item.name}</h3>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border flex items-center gap-1 ${badge.color}`}
                            >
                              <StatusIcon className="w-3 h-3" />
                              {badge.label}
                            </span>
                            {pendingSmsCount > 0 && res.status !== 'COMPLETED' && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-950/80 text-amber-300 border border-amber-700/60">
                                {pendingSmsCount} Pending SMS in Inbox
                              </span>
                            )}
                            {item.isVariableAmount && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                                Variable Price
                              </span>
                            )}
                            {!item.isActive && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                Paused
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-xs text-slate-500 mt-1 flex-wrap">
                            <span className="font-medium text-slate-700">{item.category}</span>
                            {item.subCategory && <span>• {item.subCategory}</span>}
                            {item.merchantKeywords && item.merchantKeywords.length > 0 && (
                              <span className="text-indigo-600 font-mono text-[11px]">
                                Keywords: {item.merchantKeywords.join(', ')}
                              </span>
                            )}
                            {item.notes && <span className="text-slate-400 italic">“{item.notes}”</span>}
                          </div>
                        </div>
                      </div>

                      {/* Right: Amount & Actions */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between md:justify-end gap-3 flex-shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                        <div className="text-left md:text-right">
                          <div className="text-base font-extrabold text-white font-mono">
                            {item.defaultAmount.toLocaleString()} {item.currency}
                          </div>
                          {res.actualSentPKR > 0 && (
                            <div className="text-[11px] font-semibold text-emerald-400">
                              Sent: {res.actualSentAmount > 0 ? `${res.actualSentAmount.toLocaleString()} ${item.currency}` : `₨ ${res.actualSentPKR.toLocaleString()}`}
                            </div>
                          )}
                          {item.sourceAccountId && (
                            <span className="text-[11px] text-slate-400">
                              via {accountMap.get(item.sourceAccountId)?.name || 'Default Account'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {/* Month Status Switcher */}
                          <select
                            value={res.status}
                            onChange={e => void handleSetMonthStatus(item, e.target.value as RosterMonthStatus)}
                            className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-200"
                            title={`Status for ${selectedMonth}`}
                          >
                            <option value="PENDING">Pending</option>
                            <option value="COMPLETED">Completed</option>
                            <option value="PASSED">Pass Month</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => openLinkTxModal(item)}
                            className="px-2.5 py-1.5 bg-indigo-950/70 hover:bg-indigo-900/80 text-indigo-300 border border-indigo-800/60 rounded-lg text-xs font-semibold flex items-center gap-1"
                            title="Match & link an ongoing or logged transaction"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Link Tx{res.matchedTransactions.length > 0 ? ` (${res.matchedTransactions.length})` : ''}</span>
                          </button>

                          {res.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickPay(item)}
                              disabled={!item.isActive}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition-all shadow-sm"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Log Paid
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditScheduleModal(item)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                            title="Edit schedule"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleItemActive(item.id, item.isActive)}
                            className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                          >
                            {item.isActive ? 'Pause' : 'Resume'}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDeleteSchedule(item)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                            title="Delete schedule"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Linked / Matched Transactions Preview */}
                    {res.matchedTransactions.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1">
                        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Linked Transactions ({selectedMonth})
                        </div>
                        {res.matchedTransactions.map(tx => {
                          const acc = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId) : undefined;
                          return (
                            <div
                              key={tx.id}
                              className="flex items-center justify-between text-xs bg-emerald-950/40 border border-emerald-800/50 rounded-lg px-2.5 py-1.5"
                            >
                              <div className="text-slate-300 truncate">
                                <span className="font-mono text-[11px] text-slate-400">{formatDatePretty(tx.date)}</span>
                                {' • '}
                                <span className="font-semibold text-white">{tx.merchantOrRecipient || tx.category}</span>
                                {acc && <span className="text-slate-400"> ({formatAccountDisplayName(acc)})</span>}
                              </div>
                              <div className="font-mono font-bold text-emerald-400 shrink-0 ml-2">
                                {Number(tx.amount).toLocaleString()} {tx.currency}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        /* Monthly Report Tab */
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800 shadow-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-800 bg-slate-950/60">
            <div>
              <h3 className="text-sm font-bold text-white">
                Monthly Schedule &amp; Sent Payout Report — {selectedMonth}
              </h3>
              <p className="text-xs text-slate-400">
                Shows planned vs actual sent amounts, variance, and linked transaction details for every rostered item.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportReportCSV}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Schedule</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Planned</th>
                  <th className="py-2.5 px-3 text-right">Actual Sent</th>
                  <th className="py-2.5 px-3 text-right">Sent (PKR)</th>
                  <th className="py-2.5 px-4">Linked Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {report.rows.map(row => (
                  <tr key={row.item.id} className="hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-bold text-white">{row.item.name}</div>
                      <div className="text-[11px] text-slate-400">
                        Day {row.item.defaultDay} • {row.item.category}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          row.status === 'COMPLETED'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : row.status === 'PASSED'
                              ? 'bg-slate-800 text-slate-300 border border-slate-700'
                              : 'bg-amber-950 text-amber-300 border border-amber-800'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-300">
                      {row.item.defaultAmount.toLocaleString()} {row.item.currency}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-400">
                      {row.actualSentAmount > 0
                        ? `${row.actualSentAmount.toLocaleString()} ${row.item.currency}`
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-200">
                      {row.actualSentPKR > 0 ? `₨ ${Math.round(row.actualSentPKR).toLocaleString()}` : '—'}
                    </td>
                    <td className="py-3 px-4">
                      {row.matchedTransactions.length === 0 ? (
                        <span className="text-slate-500 italic">No linked transaction</span>
                      ) : (
                        <div className="space-y-1">
                          {row.matchedTransactions.map(tx => {
                            const acc = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId) : undefined;
                            return (
                              <div key={tx.id} className="text-[11px] text-slate-300">
                                <span className="font-mono text-slate-400">{tx.date}</span> •{' '}
                                <span className="font-semibold text-white">{tx.merchantOrRecipient || tx.category}</span>{' '}
                                ({Number(tx.amount).toLocaleString()} {tx.currency}
                                {acc ? ` • ${acc.name}` : ''})
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quick Pay Modal */}
      {payingItem && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-slate-900 rounded-2xl max-w-md p-6 shadow-2xl border border-slate-700 text-slate-100">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                Log Scheduled Payment ({selectedMonth})
              </h3>
              <button onClick={() => setPayingItem(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-400 mb-4">
              Logging payment for <strong className="text-white">{payingItem.name}</strong>. Adjust the amount if this month&apos;s bill differs.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Amount</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="any"
                    value={payAmount}
                    onChange={e => setPayAmount(Number(e.target.value))}
                    className="flex-1 px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm font-bold text-white"
                  />
                  <span className="font-bold text-sm text-slate-300">{payingItem.currency}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Payment Date</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={e => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Deduct from Account</label>
                <select
                  value={payAccountId}
                  onChange={e => setPayAccountId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                >
                  {accounts.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {formatAccountDisplayName(acc)} ({acc.currency}) - Bal: {acc.currentBalance?.toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                onClick={() => setPayingItem(null)}
                className="px-4 py-2 border border-slate-700 text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmPayment()}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Confirm &amp; Mark Completed
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Link Ongoing / Existing Transactions Modal */}
      {linkingItem && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-slate-900 rounded-2xl max-w-xl p-6 shadow-2xl border border-slate-700 max-h-[85vh] flex flex-col text-slate-100">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Link2 className="w-5 h-5 text-indigo-400" />
                  Link Transactions to {linkingItem.name}
                </h3>
                <p className="text-xs text-slate-400">
                  Select one or more transactions in {selectedMonth} to connect &amp; mark this schedule Completed.
                </p>
              </div>
              <button onClick={() => setLinkingItem(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative mb-3">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search merchant, category, or amount..."
                value={linkSearch}
                onChange={e => setLinkSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {candidateLinkTxs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No transactions found for {selectedMonth}.
                </div>
              ) : (
                candidateLinkTxs.map(tx => {
                  const checked = selectedLinkTxIds.has(tx.id);
                  const isSuggested = doesTransactionMatchRosterItem(linkingItem, tx);
                  const acc = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId) : undefined;
                  return (
                    <label
                      key={tx.id}
                      className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border cursor-pointer transition ${
                        checked
                          ? 'bg-indigo-950/60 border-indigo-600/60'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedLinkTxIds(prev => {
                              const next = new Set(prev);
                              if (next.has(tx.id)) next.delete(tx.id);
                              else next.add(tx.id);
                              return next;
                            });
                          }}
                          className="rounded border-slate-600 text-indigo-500"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate">
                              {tx.merchantOrRecipient || tx.category}
                            </span>
                            {isSuggested && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                                Match
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {formatDatePretty(tx.date)} • {tx.category}
                            {acc ? ` • ${acc.name}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs font-bold text-white shrink-0">
                        {Number(tx.amount).toLocaleString()} {tx.currency}
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                onClick={() => setLinkingItem(null)}
                className="px-4 py-2 border border-slate-700 text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleSaveLinkedTxs()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Save Links ({selectedLinkTxIds.size})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Schedule Modal */}
      {isScheduleModalOpen && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-slate-900 rounded-2xl max-w-lg p-6 shadow-2xl border border-slate-700 max-h-[90vh] overflow-y-auto text-slate-100">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                {editingScheduleId ? <Pencil className="w-5 h-5 text-teal-400" /> : <Plus className="w-5 h-5 text-teal-400" />}
                {editingScheduleId ? 'Edit Planned Schedule' : 'Add New Planned Schedule'}
              </h3>
              <button onClick={() => setIsScheduleModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Recipient or Merchant Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. DEWA, Etisalat, Green Island School, Rohia Allowance"
                  value={scheduleForm.name || ''}
                  onChange={e => setScheduleForm({ ...scheduleForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Default Amount *</label>
                  <input
                    type="number"
                    step="any"
                    value={scheduleForm.defaultAmount ?? ''}
                    onChange={e => setScheduleForm({ ...scheduleForm, defaultAmount: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Currency</label>
                  <select
                    value={scheduleForm.currency || 'PKR'}
                    onChange={e => setScheduleForm({ ...scheduleForm, currency: e.target.value as any })}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                  >
                    <option value="PKR">PKR (₨)</option>
                    <option value="AED">AED (Dh)</option>
                    <option value="USD">USD ($)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="SAR">SAR (﷼)</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-indigo-200 bg-indigo-950/60 border border-indigo-800/60 rounded-lg p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(scheduleForm.isVariableAmount)}
                  onChange={e => setScheduleForm({ ...scheduleForm, isVariableAmount: e.target.checked })}
                  className="rounded border-slate-600 text-indigo-500"
                />
                <span>Variable monthly price (match by name/keywords even if amount changes &gt;15%)</span>
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Merchant / SMS Keywords (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="e.g. DEWA, DUBAI ELECTRICITY, WATER"
                  value={keywordsText}
                  onChange={e => setKeywordsText(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Day of Month (1–31)</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={scheduleForm.defaultDay || 1}
                    onChange={e => setScheduleForm({ ...scheduleForm, defaultDay: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Item Type</label>
                  <select
                    value={scheduleForm.reminderType || 'FIXED_BILL'}
                    onChange={e => setScheduleForm({ ...scheduleForm, reminderType: e.target.value as any })}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                  >
                    <option value="FIXED_BILL">Fixed Bill / Utility</option>
                    <option value="FAMILY_ALLOWANCE">Family Allowance (Wife/Children)</option>
                    <option value="EDUCATION">Education / School / Van</option>
                    <option value="SADAQAH_ROSTER">Sadaqah / Student Roster</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Category</label>
                <input
                  type="text"
                  placeholder="e.g. Bills & Utilities, Education, Donation & Welfare"
                  value={scheduleForm.category || ''}
                  onChange={e => setScheduleForm({ ...scheduleForm, category: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Default Account</label>
                <select
                  value={scheduleForm.sourceAccountId || (accounts[0] ? accounts[0].id : '')}
                  onChange={e => setScheduleForm({ ...scheduleForm, sourceAccountId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                >
                  {accounts.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {formatAccountDisplayName(acc)} ({acc.currency})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Due before 5th to avoid late fee"
                  value={scheduleForm.notes || ''}
                  onChange={e => setScheduleForm({ ...scheduleForm, notes: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                onClick={() => setIsScheduleModalOpen(false)}
                className="px-4 py-2 border border-slate-700 text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleSaveSchedule()}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                {editingScheduleId ? 'Update Schedule' : 'Save Schedule'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
