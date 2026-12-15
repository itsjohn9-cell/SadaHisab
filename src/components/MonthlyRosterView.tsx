import React, { useState, useEffect, useMemo } from 'react';
import {
  CalendarCheck2,
  Layers,
  Send,
  PlusCircle,
  Trash2,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  Users,
  Repeat,
  ShieldCheck,
  Sparkles,
  ArrowRightLeft,
  Pencil,
  Link2,
  BarChart3,
  Download,
  Search,
  X
} from 'lucide-react';
import { RosterBatchDraftItem, Account, Currency, FXRate, Transaction, RosterItem } from '../types';
import { db } from '../db/db';
import { DEFAULT_FX_RATES } from '../db/defaultData';
import { convertCurrencySync, getAllFXRates } from '../services/fxService';
import {
  generateMonthlyRosterDraft,
  executeRosterCommit,
  addNewRosterItem,
  deleteRosterItem
} from '../services/rosterEngine';
import {
  buildMonthlyRosterReport,
  doesTransactionMatchRosterItem,
  findMatchingRosterItemsForTransaction,
  resolveRosterMonthState,
  RosterMonthStatus
} from '../services/rosterMatcher';
import { loadStagedInbox, StagedInboxItem } from '../services/magicQueue';
import { requestAppConfirm, showAppToast } from '../services/uiFeedback';
import { filterPaymentAccounts, formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import { CategorySettings, DEFAULT_CATEGORY_SETTINGS, loadCategorySettings, saveCategorySettings } from '../services/categoryService';
import { formatDatePretty } from '../utils/formatters';
import { ModernPicker } from './ModernPicker';
import { BreakdownSubmissionsPanel } from './BreakdownSubmissionsPanel';

interface MonthlyRosterViewProps {
  accounts: Account[];
  onRefreshData: () => void;
  onNavigateToCoordinators?: () => void;
}

export const MonthlyRosterView: React.FC<MonthlyRosterViewProps> = ({
  accounts,
  onRefreshData,
  onNavigateToCoordinators
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const cur = new Date().toISOString().slice(0, 7);
    return cur < '2026-12' ? '2026-12' : cur;
  });

  const [focusedGroupId, setFocusedGroupId] = useState<string | null>(null);
  const [showBreakdownsSection, setShowBreakdownsSection] = useState<boolean>(false);
  const [showReportSection, setShowReportSection] = useState<boolean>(false);
  const [rosterHeading, setRosterHeading] = useState<string>('Monthly Recurring Bills, Sponsorships & Roster');
  const [isEditingHeading, setIsEditingHeading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'BILLS' | 'DONATION' | 'DONATION_FEES' | 'FAMILY'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'COMPLETED' | 'PASSED'>('ALL');
  const [rosterSortBy, setRosterSortBy] = useState<'DAY_ASC' | 'NAME_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC' | 'STATUS'>('DAY_ASC');
  const [checklistSearch, setChecklistSearch] = useState('');
  const [draftItems, setDraftItems] = useState<RosterBatchDraftItem[]>([]);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [stagedSms, setStagedSms] = useState<StagedInboxItem[]>([]);
  const [fxRates, setFxRates] = useState<FXRate[]>(DEFAULT_FX_RATES);
  const [isLoading, setIsLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitSuccessMsg, setCommitSuccessMsg] = useState<string | null>(null);

  // Add / Edit Template Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState('Donation & Welfare');
  const [categorySettings, setCategorySettings] = useState<CategorySettings>(DEFAULT_CATEGORY_SETTINGS);
  const [newItemAmount, setNewItemAmount] = useState('5000');
  const [newItemCurrency, setNewItemCurrency] = useState<Currency>('PKR');
  const [newItemAccountId, setNewItemAccountId] = useState('al-habib-pkr');
  const [newItemDay, setNewItemDay] = useState('1');
  const [newItemPhone, setNewItemPhone] = useState('');
  const [newItemWhatsapp, setNewItemWhatsapp] = useState('');
  const [newItemCreateBreakdown, setNewItemCreateBreakdown] = useState(false);
  const [newItemVariable, setNewItemVariable] = useState(false);
  const [newItemKeywords, setNewItemKeywords] = useState('');

  // Link Existing / Ongoing Transaction modal state
  const [linkingItem, setLinkingItem] = useState<RosterItem | null>(null);
  const [linkSearch, setLinkSearch] = useState('');
  const [selectedLinkTxIds, setSelectedLinkTxIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    getAllFXRates()
      .then(rates => {
        if (rates.length > 0) setFxRates(rates);
      })
      .catch(() => {});
  }, []);

  const loadRosterDraft = async (monthStr: string) => {
    setIsLoading(true);
    const [draft, txs] = await Promise.all([
      generateMonthlyRosterDraft(monthStr),
      db.transactions.toArray()
    ]);
    setDraftItems(draft);
    setAllTransactions(txs);
    setStagedSms(loadStagedInbox());
    setIsLoading(false);
  };

  useEffect(() => {
    void loadRosterDraft(selectedMonth);
    loadCategorySettings().then(setCategorySettings).catch(() => {});
  }, [selectedMonth]);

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

  const prevMonthStr = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    return new Date(y, m - 2, 1).toISOString().slice(0, 7);
  }, [selectedMonth]);

  const report = useMemo(
    () => buildMonthlyRosterReport(draftItems, allTransactions, selectedMonth),
    [draftItems, allTransactions, selectedMonth]
  );

  const prevReport = useMemo(
    () => buildMonthlyRosterReport(draftItems, allTransactions, prevMonthStr),
    [draftItems, allTransactions, prevMonthStr]
  );

  const prevResolutionById = useMemo(
    () => new Map(prevReport.rows.map(r => [r.item.id, r])),
    [prevReport]
  );

  const resolutionById = useMemo(
    () => new Map(report.rows.map(r => [r.item.id, r])),
    [report]
  );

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

  const handlePrevMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const prevDate = new Date(y, m - 2, 1);
    setSelectedMonth(prevDate.toISOString().slice(0, 7));
  };

  const handleNextMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const nextDate = new Date(y, m, 1);
    setSelectedMonth(nextDate.toISOString().slice(0, 7));
  };

  const handleToggleSelect = (index: number) => {
    const updated = [...draftItems];
    updated[index].selected = !updated[index].selected;
    setDraftItems(updated);
  };

  const handleToggleAll = (selectState: boolean) => {
    const updated = draftItems.map(item => ({
      ...item,
      selected: item.isPrepaidSkipped ? false : selectState
    }));
    setDraftItems(updated);
  };

  const handleMonthsCoveredChange = (index: number, months: number) => {
    const updated = [...draftItems];
    updated[index].monthsCovered = months;
    setDraftItems(updated);
  };

  const handleAmountChange = (index: number, val: number) => {
    const updated = [...draftItems];
    updated[index].adjustedAmount = val;
    setDraftItems(updated);
  };

  const handleNoteChange = (index: number, note: string) => {
    const updated = [...draftItems];
    updated[index].adjustmentNote = note;
    setDraftItems(updated);
  };

  const handleToggleWifeCurrency = (index: number) => {
    const updated = [...draftItems];
    const item = updated[index];
    if (item.currency === 'AED') {
      item.currency = 'PKR';
      item.adjustedAmount = 18000;
      item.sourceAccountId = 'al-habib-pkr';
      item.adjustmentNote = 'Pakistan Mode: 18,000 PKR';
    } else {
      item.currency = 'AED';
      item.adjustedAmount = 350;
      item.sourceAccountId = 'adcb-aed';
      item.adjustmentNote = 'UAE Living Mode: 350 AED';
    }
    setDraftItems(updated);
  };

  const handleSetMonthStatus = async (item: RosterItem, status: RosterMonthStatus) => {
    const existingOverrides = item.monthlyOverrides || {};
    const prev = existingOverrides[selectedMonth];
    await db.roster_items.update(item.id, {
      monthlyOverrides: {
        ...existingOverrides,
        [selectedMonth]: {
          status,
          linkedTxIds: status === 'PENDING' ? [] : prev?.linkedTxIds || [],
          note: prev?.note,
          updatedAt: new Date().toISOString()
        }
      }
    });
    if (status === 'PASSED') {
      setDraftItems(prevItems => prevItems.map(d => (d.id === item.id ? { ...d, selected: false } : d)));
    }
    showAppToast(`${item.name} marked ${status === 'PASSED' ? 'SKIP' : status.toLowerCase()} for ${selectedMonth}.`, 'success');
    await loadRosterDraft(selectedMonth);
    onRefreshData();
  };

  const handleCommitBatch = async () => {
    const selectedItems = draftItems.filter(i => i.selected);
    if (selectedItems.length === 0) return;

    // Duplicate & Pending-SMS guard
    const conflicts: string[] = [];
    for (const item of selectedItems) {
      const smsHits = getPendingSmsMatchesForItem(item);
      const txHits = monthTransactions.filter(t => doesTransactionMatchRosterItem(item, t));
      if (smsHits.length > 0) {
        conflicts.push(`• ${item.name}: matching SMS in Inbox`);
      } else if (txHits.length > 0) {
        conflicts.push(`• ${item.name}: already has matching transaction in ${selectedMonth}`);
      }
    }
    if (conflicts.length > 0) {
      const proceed = await requestAppConfirm(
        `Possible duplicate(s) detected:\n${conflicts.join('\n')}\n\nCancel to link existing SMS/transactions instead, or OK to commit anyway?`
      );
      if (!proceed) return;
    }

    setIsCommitting(true);
    const res = await executeRosterCommit(selectedMonth, draftItems);
    setIsCommitting(false);

    setCommitSuccessMsg(`Committed ${res.count} recurring transactions for ${selectedMonth} to Ledger!`);
    setTimeout(() => setCommitSuccessMsg(null), 5000);

    await loadRosterDraft(selectedMonth);
    onRefreshData();
  };

  const openAddModal = () => {
    setEditingTemplateId(null);
    setNewItemName('');
    setNewItemCategory('Donation & Welfare');
    setNewItemAmount('5000');
    setNewItemCurrency('PKR');
    setNewItemAccountId('al-habib-pkr');
    setNewItemDay('1');
    setNewItemPhone('');
    setNewItemWhatsapp('');
    setNewItemCreateBreakdown(false);
    setNewItemVariable(false);
    setNewItemKeywords('');
    setShowAddModal(true);
  };

  const openEditModal = (item: RosterItem) => {
    setEditingTemplateId(item.id);
    setNewItemName(item.name);
    setNewItemCategory(item.category);
    setNewItemAmount(String(item.defaultAmount));
    setNewItemCurrency(item.currency);
    setNewItemAccountId(item.sourceAccountId || 'al-habib-pkr');
    setNewItemDay(String(item.defaultDay || 1));
    setNewItemPhone(item.beneficiaryPhone || '');
    setNewItemWhatsapp(item.whatsappNumber || '');
    setNewItemCreateBreakdown(Boolean(item.coordinatorGroupId));
    setNewItemVariable(Boolean(item.isVariableAmount));
    setNewItemKeywords((item.merchantKeywords || []).join(', '));
    setShowAddModal(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;

    const parsedKeywords = newItemKeywords
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    if (editingTemplateId) {
      const existing = await db.roster_items.get(editingTemplateId);
      let coordGroupId = existing?.coordinatorGroupId;
      if (newItemCreateBreakdown && !coordGroupId) {
        coordGroupId = `coord-${Date.now()}`;
        await db.coordinator_groups.put({
          id: coordGroupId,
          coordinatorName: newItemName.trim(),
          phone: newItemPhone.trim(),
          whatsappNumber: newItemWhatsapp.trim() || undefined,
          defaultAccountId: newItemAccountId,
          paymentChannel: newItemAccountId,
          rosterItemId: editingTemplateId,
          totalMonthlyCommitment: Number(newItemAmount) || 0,
          subItems: []
        });
      }
      await db.roster_items.update(editingTemplateId, {
        name: newItemName.trim(),
        category: newItemCategory,
        defaultAmount: Number(newItemAmount),
        currency: newItemCurrency,
        sourceAccountId: newItemAccountId,
        defaultDay: Math.min(31, Math.max(1, Number(newItemDay) || 1)),
        beneficiaryPhone: newItemPhone.trim() || undefined,
        whatsappNumber: newItemWhatsapp.trim() || undefined,
        coordinatorGroupId: coordGroupId,
        isVariableAmount: newItemVariable,
        merchantKeywords: parsedKeywords
      });
      showAppToast(`Updated "${newItemName.trim()}".`, 'success');
    } else {
      const created = await addNewRosterItem({
        name: newItemName.trim(),
        category: newItemCategory,
        defaultAmount: Number(newItemAmount),
        currency: newItemCurrency,
        sourceAccountId: newItemAccountId,
        defaultDay: Math.min(31, Math.max(1, Number(newItemDay) || 1)),
        beneficiaryPhone: newItemPhone.trim() || undefined,
        whatsappNumber: newItemWhatsapp.trim() || undefined,
        isActive: true,
        isBillReminder: true,
        isVariableAmount: newItemVariable,
        merchantKeywords: parsedKeywords
      });
      if (newItemCreateBreakdown) {
        const coordGroupId = `coord-${Date.now()}`;
        await db.coordinator_groups.put({
          id: coordGroupId,
          coordinatorName: newItemName.trim(),
          phone: newItemPhone.trim(),
          whatsappNumber: newItemWhatsapp.trim() || undefined,
          defaultAccountId: newItemAccountId,
          paymentChannel: newItemAccountId,
          rosterItemId: created.id,
          totalMonthlyCommitment: Number(newItemAmount) || 0,
          subItems: []
        });
        await db.roster_items.update(created.id, { coordinatorGroupId: coordGroupId });
      }
      showAppToast(`Added "${newItemName.trim()}" to Monthly Roster.`, 'success');
    }

    setShowAddModal(false);
    setEditingTemplateId(null);
    await loadRosterDraft(selectedMonth);
    onRefreshData();
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!(await requestAppConfirm('Are you sure you want to delete this recurring roster template?'))) return;
    await deleteRosterItem(id);
    await loadRosterDraft(selectedMonth);
    onRefreshData();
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
        ? `Linked ${ids.length} transaction(s) & marked "${linkingItem.name}" Completed for ${selectedMonth}.`
        : `Cleared linked transactions for "${linkingItem.name}".`,
      'success'
    );
    await loadRosterDraft(selectedMonth);
    onRefreshData();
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
    a.download = `sada_hisab_monthly_roster_report_${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatCurrency = (val: number, cur: string) => {
    return `${cur === 'PKR' ? '₨' : cur === 'AED' ? 'AED' : cur} ${val.toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    })}`;
  };

  useEffect(() => {
    void db.app_settings.get('monthly_roster_heading').then(row => {
      if (row?.value && typeof row.value === 'string') setRosterHeading(row.value);
    });
  }, []);

  const availableMonthOptions = useMemo(() => {
    const cur = new Date().toISOString().slice(0, 7);
    const baseEnd = cur < '2026-12' ? '2026-12' : cur;
    const [endY, endM] = baseEnd.split('-').map(Number);
    const endDt = new Date(endY, endM - 1 + 3, 1); // through current + 3 months
    const options: { value: string; label: string }[] = [];
    let y = 2026;
    let m = 12;
    while (new Date(y, m - 1, 1) <= endDt) {
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      const label = new Date(y, m - 1, 1).toLocaleDateString(undefined, {
        month: 'short',
        year: 'numeric'
      });
      options.push({ value: ym, label: `${label} (${ym})` });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return options;
  }, []);

  const filteredDraftEntries = useMemo(() => {
    const q = checklistSearch.trim().toLowerCase();
    const list = draftItems
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        const cat = (item.category || '').toLowerCase();
        if (categoryFilter === 'DONATION_FEES' && cat !== 'donation fees') return false;
        if (categoryFilter === 'DONATION' && cat !== 'donation & welfare') return false;
        if (categoryFilter === 'FAMILY' && cat !== 'family') return false;
        if (categoryFilter === 'BILLS' && (cat === 'donation fees' || cat === 'donation & welfare' || cat === 'family')) return false;
        if (statusFilter !== 'ALL') {
          const itemStatus = resolutionById.get(item.id)?.status || resolveRosterMonthState(item, selectedMonth, allTransactions).status;
          if (itemStatus !== statusFilter) return false;
        }
        if (!q) return true;
        return `${item.name} ${item.category} ${item.subCategory || ''} ${item.beneficiaryPhone || ''} ${item.whatsappNumber || ''} ${(item.merchantKeywords || []).join(' ')}`
          .toLowerCase()
          .includes(q);
      });
    const statusOrder: Record<string, number> = { PENDING: 0, COMPLETED: 1, PASSED: 2 };
    return [...list].sort((a, b) => {
      if (rosterSortBy === 'NAME_ASC') return a.item.name.localeCompare(b.item.name);
      if (rosterSortBy === 'AMOUNT_DESC') return Number(b.item.adjustedAmount || b.item.defaultAmount) - Number(a.item.adjustedAmount || a.item.defaultAmount);
      if (rosterSortBy === 'AMOUNT_ASC') return Number(a.item.adjustedAmount || a.item.defaultAmount) - Number(b.item.adjustedAmount || b.item.defaultAmount);
      if (rosterSortBy === 'STATUS') {
        const sa = resolutionById.get(a.item.id)?.status || 'PENDING';
        const sb = resolutionById.get(b.item.id)?.status || 'PENDING';
        return (statusOrder[sa] ?? 9) - (statusOrder[sb] ?? 9);
      }
      return (a.item.defaultDay || 1) - (b.item.defaultDay || 1);
    });
  }, [draftItems, categoryFilter, statusFilter, rosterSortBy, checklistSearch, resolutionById, selectedMonth, allTransactions]);

  const pendingSummary = useMemo(() => {
    let pendingPKR = 0;
    let pendingCount = 0;
    for (const row of report.rows) {
      if (row.status === 'PENDING') {
        pendingCount += 1;
        pendingPKR += convertCurrencySync(Number(row.item.defaultAmount || 0), row.item.currency, 'PKR', fxRates);
      }
    }
    return { pendingCount, pendingPKR: Math.round(pendingPKR) };
  }, [report.rows, fxRates]);

  const totals = draftItems.reduce(
    (acc, curr) => {
      if (curr.selected) {
        acc.selectedCount++;
        const months = curr.monthsCovered || 1;
        const effectiveAmount = curr.adjustedAmount * months;
        acc.totalPKR += convertCurrencySync(effectiveAmount, curr.currency, 'PKR', fxRates);
        acc.totalAED += convertCurrencySync(effectiveAmount, curr.currency, 'AED', fxRates);
      }
      acc.totalCount++;
      return acc;
    },
    { selectedCount: 0, totalCount: 0, totalPKR: 0, totalAED: 0 }
  );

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
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Top Banner & Month Selector */}
      <div className="bg-gradient-to-r from-cyan-950 via-slate-900 to-slate-950 border border-cyan-800/40 rounded-2xl p-6 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <span className="p-2 rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                <CalendarCheck2 className="h-5 w-5" />
              </span>
              {isEditingHeading ? (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    setIsEditingHeading(false);
                    void db.app_settings.put({ key: 'monthly_roster_heading', value: rosterHeading.trim() || 'Monthly Recurring Bills, Sponsorships & Roster' });
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    value={rosterHeading}
                    onChange={e => setRosterHeading(e.target.value)}
                    className="px-3 py-1 bg-slate-950 border border-cyan-600 rounded-xl text-white font-bold text-lg"
                    autoFocus
                  />
                  <button type="submit" className="px-2.5 py-1 bg-cyan-600 text-white rounded-lg text-xs font-bold">
                    Save
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    {rosterHeading}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsEditingHeading(true)}
                    className="p-1 text-slate-400 hover:text-cyan-300 rounded-lg"
                    title="Edit section heading"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Track, link, and manage monthly bills, donations, fees, and family commitments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[190px]">
              <ModernPicker
                title="Select Roster Month"
                ariaLabel="Roster Month Picker"
                value={selectedMonth}
                options={availableMonthOptions}
                onChange={val => setSelectedMonth(val)}
                className="!py-1.5 !bg-slate-950 !border-cyan-700/60 !text-white !font-mono !text-xs"
              />
            </div>
          </div>
        </div>

        {commitSuccessMsg && (
          <div className="mt-4 p-3 bg-emerald-950/80 border border-emerald-800 text-emerald-300 rounded-xl text-xs font-semibold flex items-center space-x-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{commitSuccessMsg}</span>
          </div>
        )}
      </div>

      {/* Action Summary Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 uppercase font-semibold">Month Status ({selectedMonth})</span>
            <div className="text-base sm:text-lg font-bold text-white mt-0.5 font-mono">
              {report.completedCount} Done • {report.pendingCount} Pending • {report.passedCount} Skip
            </div>
            <div className="text-xs font-mono font-semibold text-amber-400 mt-0.5">
              Pending ({selectedMonth}): {formatCurrency(pendingSummary.pendingPKR, 'PKR')}
            </div>
          </div>
          <div className="flex items-center space-x-1.5">
            <button
              onClick={() => handleToggleAll(true)}
              className="px-2.5 py-1 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 transition"
            >
              All
            </button>
            <button
              onClick={() => handleToggleAll(false)}
              className="px-2.5 py-1 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-lg border border-slate-700 transition"
            >
              None
            </button>
          </div>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 uppercase font-semibold">
              Actual Sent ({selectedMonth})
            </span>
            <div className="text-lg font-bold text-cyan-400 font-mono">
              {formatCurrency(report.totalSentPKR, 'PKR')}
            </div>
            <span className="text-[10px] text-slate-500 font-mono">
              &asymp; {formatCurrency(convertCurrencySync(report.totalSentPKR, 'PKR', 'AED', fxRates), 'AED')}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
            <DollarSign className="h-5 w-5" />
          </div>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-400 uppercase font-semibold">Target Ledger</span>
            <div className="text-xs text-slate-300 font-medium mt-0.5">
              Month of {selectedMonth}
            </div>
          </div>
          <button
            onClick={() => void handleCommitBatch()}
            disabled={isCommitting || totals.selectedCount === 0}
            className="flex items-center space-x-2 px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl text-xs sm:text-sm font-bold shadow-lg shadow-cyan-950/50 transition"
          >
            <Send className="h-4 w-4" />
            <span>Commit Selected ({totals.selectedCount})</span>
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-xs text-slate-400">Loading monthly roster...</div>
      ) : (
        <div className="space-y-6">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Layers className="h-4 w-4 text-cyan-400" />
              <h4 className="text-sm font-bold text-white uppercase tracking-wider">
                Checklist ({filteredDraftEntries.length})
              </h4>
            </div>
            <button
              onClick={openAddModal}
              className="flex items-center space-x-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold transition"
            >
              <PlusCircle className="h-3.5 w-3.5 text-cyan-400" />
              <span>+ Add Template</span>
            </button>
          </div>

          <div className="px-4 py-2.5 bg-slate-950/60 border-b border-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'BILLS', label: 'Bills' },
                  { id: 'DONATION', label: 'Donation' },
                  { id: 'DONATION_FEES', label: 'Donation Fees' },
                  { id: 'FAMILY', label: 'Family' }
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    categoryFilter === tab.id
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'ALL', label: 'All Status' },
                    { id: 'PENDING', label: 'Pending' },
                    { id: 'COMPLETED', label: 'Done' },
                    { id: 'PASSED', label: 'Skip' }
                  ] as const
                ).map(st => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStatusFilter(st.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      statusFilter === st.id
                        ? st.id === 'PENDING'
                          ? 'bg-amber-600 text-white'
                          : st.id === 'COMPLETED'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-700 text-white'
                        : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              <div className="min-w-[155px]">
                <ModernPicker
                  title="Sort Checklist"
                  ariaLabel="Sort Roster Checklist"
                  value={rosterSortBy}
                  options={[
                    { value: 'DAY_ASC', label: 'Sort: Due Day' },
                    { value: 'STATUS', label: 'Sort: Pending First' },
                    { value: 'NAME_ASC', label: 'Sort: Name (A → Z)' },
                    { value: 'AMOUNT_DESC', label: 'Sort: Amount (High)' },
                    { value: 'AMOUNT_ASC', label: 'Sort: Amount (Low)' }
                  ]}
                  onChange={val => setRosterSortBy(val as any)}
                  className="!px-2.5 !py-1 !bg-slate-900 !border-slate-800 !rounded-lg !text-[11px]"
                />
              </div>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={checklistSearch}
                  onChange={e => setChecklistSearch(e.target.value)}
                  placeholder="Search roster items..."
                  className="pl-8 pr-3 py-1 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white placeholder-slate-500 w-52"
                />
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-800/60">
            {filteredDraftEntries.map(({ item, idx }) => {
              const isCommittedThisMonth = item.lastCommittedMonth === selectedMonth;
              const monthsCovered = item.monthsCovered || 1;
              const isKemati = item.subCategory?.toLowerCase() === 'kemati' || item.name.toLowerCase().includes('kemati');
              const isWife = item.isWifeDualCurrency || item.name.toLowerCase().includes('wife');
              const res = resolutionById.get(item.id) || resolveRosterMonthState(item, selectedMonth, allTransactions);
              const pendingSmsCount = getPendingSmsMatchesForItem(item).length;

              return (
                <div
                  key={item.id}
                  className={`p-4 space-y-2.5 transition hover:bg-slate-800/30 ${
                    item.isPrepaidSkipped
                      ? 'bg-emerald-950/20 border-l-4 border-l-emerald-500'
                      : res.status === 'COMPLETED'
                        ? 'bg-emerald-950/10 border-l-4 border-l-emerald-600/70'
                        : item.selected
                          ? 'bg-slate-900/40'
                          : 'opacity-75 bg-slate-950/40'
                  }`}
                >
                  <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
                    {/* Left: Checkbox & Name */}
                    <div className="flex items-start space-x-3 max-w-xl">
                      <button
                        type="button"
                        onClick={() => handleToggleSelect(idx)}
                        className="mt-1 text-cyan-400 hover:text-cyan-300 transition"
                      >
                        {item.selected ? (
                          <CheckSquare className="h-5 w-5" />
                        ) : (
                          <Square className="h-5 w-5 text-slate-600" />
                        )}
                      </button>

                      <div>
                        <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                          <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800">
                            {item.category}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              res.status === 'COMPLETED'
                                ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                                : res.status === 'PASSED'
                                  ? 'bg-slate-800 text-slate-300 border-slate-700'
                                  : 'bg-amber-950 text-amber-300 border-amber-800'
                            }`}
                          >
                            {res.status === 'PASSED' ? 'SKIP' : res.status}
                          </span>
                          {(res.status === 'PASSED' || item.isPrepaidSkipped) && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-950/90 text-amber-300 border border-amber-700/70">
                              SKIP
                            </span>
                          )}
                          {pendingSmsCount > 0 && res.status !== 'COMPLETED' && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-950/90 text-amber-300 border border-amber-700/70">
                              {pendingSmsCount} Pending SMS
                            </span>
                          )}
                          {item.isVariableAmount && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                              Variable
                            </span>
                          )}
                          {item.isPrepaidSkipped && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 flex items-center space-x-1">
                              <Sparkles className="h-3 w-3" />
                              <span>Prepaid</span>
                            </span>
                          )}
                          {isKemati && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800 flex items-center space-x-1">
                              <ShieldCheck className="h-3 w-3" />
                              <span>Kemati</span>
                            </span>
                          )}
                          {isCommittedThisMonth && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800 flex items-center space-x-1">
                              <Repeat className="h-3 w-3" />
                              <span>Batch Logged</span>
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-bold text-white mt-1">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Due Day {item.defaultDay} &bull; {accountMap.get(item.sourceAccountId)?.name || item.sourceAccountId}
                          {item.beneficiaryPhone && (
                            <span className="text-slate-300 font-mono"> &bull; Tel: {item.beneficiaryPhone}</span>
                          )}
                          {item.whatsappNumber && (
                            <span className="text-emerald-300 font-mono"> &bull; WA: {item.whatsappNumber}</span>
                          )}
                          {item.merchantKeywords && item.merchantKeywords.length > 0 && (
                            <span className="text-indigo-300 font-mono"> &bull; Keywords: {item.merchantKeywords.join(', ')}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Controls */}
                    <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-end">
                      {isWife && (
                        <button
                          type="button"
                          onClick={() => handleToggleWifeCurrency(idx)}
                          className="flex items-center space-x-1 px-2.5 py-1 bg-purple-950/60 hover:bg-purple-900/70 text-purple-300 border border-purple-800/60 rounded-lg text-xs font-semibold transition"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          <span>{item.currency === 'AED' ? 'Switch PKR' : 'Switch AED'}</span>
                        </button>
                      )}

                      <select
                        value={res.status}
                        onChange={e => void handleSetMonthStatus(item, e.target.value as RosterMonthStatus)}
                        className="px-2 py-1 bg-slate-950 border border-slate-700 rounded-lg text-xs font-semibold text-slate-200"
                        title={`Status for ${selectedMonth}`}
                      >
                        <option value="PENDING">Pending</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="PASSED">Pass Month</option>
                      </select>

                      {item.coordinatorGroupId && (
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedGroupId(item.coordinatorGroupId || null);
                            setShowBreakdownsSection(true);
                          }}
                          className="flex items-center space-x-1 px-2.5 py-1 bg-purple-950/70 hover:bg-purple-900/80 text-purple-200 border border-purple-700/60 rounded-lg text-xs font-semibold transition"
                          title="View & edit recipient account breakdown below"
                        >
                          <Users className="h-3.5 w-3.5" />
                          <span>Breakdown</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => openLinkTxModal(item)}
                        className="flex items-center space-x-1 px-2.5 py-1 bg-indigo-950/70 hover:bg-indigo-900/80 text-indigo-300 border border-indigo-800/60 rounded-lg text-xs font-semibold transition"
                        title="Link SMS / bank transaction"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Link Tx{res.matchedTransactions.length > 0 ? ` (${res.matchedTransactions.length})` : ''}</span>
                      </button>

                      <select
                        value={monthsCovered}
                        onChange={(e) => handleMonthsCoveredChange(idx, Number(e.target.value))}
                        className="px-2 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 font-semibold"
                        title="Months covered"
                      >
                        <option value={1}>1 Mo</option>
                        <option value={2}>2 Mos</option>
                        <option value={3}>3 Mos</option>
                      </select>

                      <input
                        type="text"
                        placeholder="Note"
                        value={item.adjustmentNote || ''}
                        onChange={(e) => handleNoteChange(idx, e.target.value)}
                        className="w-28 sm:w-36 px-2 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 placeholder-slate-600"
                      />

                      <div className="flex items-center space-x-1">
                        <input
                          type="number"
                          value={item.adjustedAmount * monthsCovered}
                          onChange={(e) => handleAmountChange(idx, (parseFloat(e.target.value) || 0) / monthsCovered)}
                          className="w-20 px-2 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono font-bold text-white text-right"
                        />
                        <span className="text-xs text-slate-400 font-mono">{item.currency}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="p-1.5 text-slate-400 hover:text-cyan-300 hover:bg-slate-800 rounded-lg transition"
                        title="Edit template"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(item.id)}
                        className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition"
                        title="Delete template"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Linked / Matched Transactions Preview */}
                  {res.matchedTransactions.length > 0 && (
                    <div className="pl-8 space-y-1">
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
            })}
          </div>
        </div>

        {/* Recipient Account Breakdowns Section (Unified on same page for selectedMonth) */}
        <div className="bg-slate-900/90 rounded-2xl border border-purple-800/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBreakdownsSection(v => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between bg-purple-950/20 hover:bg-purple-950/35 transition text-left"
          >
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-purple-400" />
              <span className="text-sm font-bold text-white">
                Recipient Account Breakdowns ({selectedMonth})
              </span>
            </div>
            <span className="text-xs font-semibold text-purple-300">
              {showBreakdownsSection ? 'Hide ▲' : 'Expand ▼'}
            </span>
          </button>
          {showBreakdownsSection && (
            <div className="p-4 border-t border-slate-800">
              <BreakdownSubmissionsPanel
                selectedMonth={selectedMonth}
                accounts={accounts}
                transactions={allTransactions}
                focusedGroupId={focusedGroupId}
                onClearFocusedGroup={() => setFocusedGroupId(null)}
                onDataChanged={() => {
                  void loadRosterDraft(selectedMonth);
                  onRefreshData();
                }}
              />
            </div>
          )}
        </div>

        {/* Monthly Payout Report Section (Unified on same page for selectedMonth) */}
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800 shadow-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800 bg-slate-950/60">
            <button
              type="button"
              onClick={() => setShowReportSection(v => !v)}
              className="flex items-center gap-2 text-left"
            >
              <BarChart3 className="h-4 w-4 text-cyan-400" />
              <div>
                <h3 className="text-sm font-bold text-white">
                  Monthly Payout Report — {selectedMonth} {showReportSection ? '▲' : '▼'}
                </h3>
                <p className="text-xs text-slate-400">
                  Planned vs actual sent amounts, MoM variance, and linked transactions.
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={handleExportReportCSV}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          {showReportSection && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Item</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Planned</th>
                  <th className="py-2.5 px-3 text-right">Prev ({prevMonthStr})</th>
                  <th className="py-2.5 px-3 text-right">Actual Sent</th>
                  <th className="py-2.5 px-3 text-right">MoM Diff</th>
                  <th className="py-2.5 px-3 text-right">Sent (PKR)</th>
                  <th className="py-2.5 px-4">Linked Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {report.rows.map(row => {
                  const prevRow = prevResolutionById.get(row.item.id);
                  const prevAmt = prevRow?.actualSentAmount || 0;
                  const diff = row.actualSentAmount > 0 && prevAmt > 0 ? Math.round((row.actualSentAmount - prevAmt) * 100) / 100 : null;
                  return (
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
                    <td className="py-3 px-3 text-right font-mono text-slate-400">
                      {prevAmt > 0 ? `${prevAmt.toLocaleString()} ${row.item.currency}` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-400">
                      {row.actualSentAmount > 0
                        ? `${row.actualSentAmount.toLocaleString()} ${row.item.currency}`
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[11px]">
                      {diff === null ? (
                        <span className="text-slate-500">—</span>
                      ) : diff === 0 ? (
                        <span className="text-slate-400">0</span>
                      ) : (
                        <span className={diff > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                          {diff > 0 ? '+' : ''}{diff.toLocaleString()} {row.item.currency}
                        </span>
                      )}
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
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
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
                  <span>Link Transactions to {linkingItem.name}</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Select one or more transactions in {selectedMonth} to link &amp; mark this item Completed.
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
                type="button"
                onClick={() => setLinkingItem(null)}
                className="px-4 py-2 border border-slate-700 text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveLinkedTxs()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Save Links ({selectedLinkTxIds.size})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Roster Item Modal */}
      {showAddModal && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-md p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-white mb-4 flex items-center space-x-2">
              {editingTemplateId ? <Pencil className="h-5 w-5 text-cyan-400" /> : <PlusCircle className="h-5 w-5 text-cyan-400" />}
              <span>{editingTemplateId ? 'Edit Recurring Roster Template' : 'Create Recurring Roster Template'}</span>
            </h3>

            <form onSubmit={handleSaveTemplate} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1 font-semibold">Beneficiary or Bill Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Maulana Qalbe Ali (Students)"
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">Category</label>
                  <ModernPicker
                    title="Select Category"
                    ariaLabel="Roster Category Picker"
                    value={newItemCategory}
                    options={categorySettings.expenseCategories.map(c => ({ value: c, label: c }))}
                    onChange={val => setNewItemCategory(val)}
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
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">Expected Day of Month</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={newItemDay}
                    onChange={(e) => setNewItemDay(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">Default Amount *</label>
                  <input
                    type="number"
                    required
                    step="any"
                    value={newItemAmount}
                    onChange={(e) => setNewItemAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">Currency</label>
                  <select
                    value={newItemCurrency}
                    onChange={(e) => setNewItemCurrency(e.target.value as Currency)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white"
                  >
                    <option value="PKR">PKR (Rs)</option>
                    <option value="AED">AED (Dh)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center space-x-2 p-2.5 rounded-xl bg-indigo-950/50 border border-indigo-800/60 text-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newItemVariable}
                  onChange={e => setNewItemVariable(e.target.checked)}
                  className="rounded border-slate-600 text-indigo-500"
                />
                <span>Variable monthly price (match by name/keywords without ±15% cap)</span>
              </label>

              <div>
                <label className="block text-slate-400 mb-1 font-semibold">Merchant / SMS Keywords (comma-separated)</label>
                <input
                  type="text"
                  placeholder="e.g. DEWA, DUBAI ELECTRICITY"
                  value={newItemKeywords}
                  onChange={e => setNewItemKeywords(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-semibold">Default Deduction Account</label>
                <ModernPicker
                  title="Default Deduction Account"
                  ariaLabel="Roster Account Picker"
                  value={newItemAccountId}
                  options={sortAccountsAlphabetically(filterPaymentAccounts(accounts)).map(a => ({
                    value: a.id,
                    label: `${formatAccountDisplayName(a)} (${a.currency})`,
                    subtitle: a.type === 'CREDIT_CARD' ? 'Credit Card [CC]' : a.type.replace(/_/g, ' ')
                  }))}
                  onChange={val => setNewItemAccountId(val)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">Beneficiary Phone / Account</label>
                  <input
                    type="text"
                    placeholder="e.g. 03120976573"
                    value={newItemPhone}
                    onChange={(e) => setNewItemPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1 font-semibold">WhatsApp Number</label>
                  <input
                    type="text"
                    placeholder="e.g. +92 312 0976573"
                    value={newItemWhatsapp}
                    onChange={(e) => setNewItemWhatsapp(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono"
                  />
                </div>
              </div>

              <label className="flex items-center space-x-2 p-2.5 rounded-xl bg-purple-950/40 border border-purple-800/60 text-purple-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newItemCreateBreakdown}
                  onChange={e => setNewItemCreateBreakdown(e.target.checked)}
                  className="rounded border-slate-600 text-purple-500"
                />
                <span>Enable Recipient Breakdown (split transfer across multiple students/fees)</span>
              </label>

              <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold shadow-md shadow-cyan-950/50"
                >
                  {editingTemplateId ? 'Update Template' : 'Save Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
