import React, { useEffect, useMemo, useState } from 'react';
import {
  Account,
  AccountType,
  CardMapping,
  Currency,
  Transaction
} from '../types';
import { createNewAccount, db, recalculateAllAccountBalances } from '../db/db';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import {
  CategorySettings,
  DEFAULT_CATEGORY_SETTINGS,
  MasterListsSettings,
  ReferenceBreakdown,
  countAccountReferences,
  countBeneficiaryReferences,
  countCategoryReferences,
  countChannelReferences,
  countSubCategoryReferences,
  loadCategorySettings,
  loadMasterLists,
  reassignAccountAndDelete,
  reassignBeneficiary,
  reassignCategory,
  reassignChannel,
  reassignSubCategory,
  saveCategorySettings,
  saveMasterLists
} from '../services/categoryService';
import { formatCurrency } from '../utils/formatters';
import { CardRegistryModal } from './CardRegistryModal';
import {
  X,
  Plus,
  Pencil,
  Trash2,
  AlertTriangle,
  ArrowRight,
  FolderTree,
  Landmark,
  TrendingUp,
  Users,
  CreditCard,
  Search
} from 'lucide-react';

export type ManagementTab = 'CATEGORIES' | 'INCOME_SOURCES' | 'BANKS_CARDS' | 'BENEFICIARIES' | 'CHANNELS';

interface ManagementCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: ManagementTab;
  accounts: Account[];
  transactions: Transaction[];
  onDataChanged: () => void;
}

type EntityKind =
  | 'EXPENSE_CATEGORY'
  | 'INCOME_CATEGORY'
  | 'SUB_CATEGORY'
  | 'ACCOUNT'
  | 'BENEFICIARY'
  | 'CHANNEL';

interface ActionDialogState {
  mode: 'EDIT' | 'DELETE';
  kind: EntityKind;
  name: string;
  id?: string;
  parentCategory?: string;
  refs: ReferenceBreakdown;
  newName: string;
  reassignTarget: string;
  accountType?: AccountType;
  accountCurrency?: Currency;
}

export const ManagementCenterModal: React.FC<ManagementCenterModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'CATEGORIES',
  accounts,
  transactions,
  onDataChanged
}) => {
  const [activeTab, setActiveTab] = useState<ManagementTab>(initialTab);
  const [categorySettings, setCategorySettings] = useState<CategorySettings>(DEFAULT_CATEGORY_SETTINGS);
  const [masterLists, setMasterLists] = useState<MasterListsSettings>({ beneficiaries: [], paymentChannels: [] });
  const [cardMappings, setCardMappings] = useState<CardMapping[]>([]);
  const [search, setSearch] = useState('');
  const [catScope, setCatScope] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [selectedParentCat, setSelectedParentCat] = useState<string>('Grocery');
  const [newItemText, setNewItemText] = useState('');
  const [newSubCatText, setNewSubCatText] = useState('');
  const [dialog, setDialog] = useState<ActionDialogState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [isCardRegistryOpen, setIsCardRegistryOpen] = useState(false);
  const [accountTypeFilter, setAccountTypeFilter] = useState<'ALL' | AccountType>('ALL');
  const [showNewAccForm, setShowNewAccForm] = useState(false);
  const [newAccName, setNewAccName] = useState('');
  const [newAccType, setNewAccType] = useState<AccountType>('BANK');
  const [newAccCurrency, setNewAccCurrency] = useState<Currency>('AED');
  const [newAccBal, setNewAccBal] = useState('0');
  const [newAccLast4, setNewAccLast4] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setStatusBanner(null);
    loadCategorySettings().then(s => {
      setCategorySettings(s);
      if (s.expenseCategories.length > 0 && !s.expenseCategories.includes(selectedParentCat)) {
        setSelectedParentCat(s.expenseCategories[0]);
      }
    });
    loadMasterLists().then(setMasterLists);
    db.card_mappings.toArray().then(setCardMappings);
  }, [isOpen, initialTab]);

  // Aggregate usage counts & totals from transactions for instant display
  const stats = useMemo(() => {
    const expCatCount = new Map<string, number>();
    const incCatCount = new Map<string, number>();
    const incCatTotalPKR = new Map<string, number>();
    const subCatCount = new Map<string, number>();
    const benCount = new Map<string, number>();
    const chCount = new Map<string, number>();
    const accCount = new Map<string, number>();

    for (const tx of transactions) {
      const cat = (tx.category || '').trim();
      if (cat) {
        if (tx.type === 'INCOME') {
          incCatCount.set(cat, (incCatCount.get(cat) || 0) + 1);
          incCatTotalPKR.set(cat, (incCatTotalPKR.get(cat) || 0) + (tx.convertedAmountPKR || 0));
        } else {
          expCatCount.set(cat, (expCatCount.get(cat) || 0) + 1);
        }
      }
      if (tx.subCategory?.trim()) {
        const sc = tx.subCategory.trim();
        subCatCount.set(sc, (subCatCount.get(sc) || 0) + 1);
      }
      if (tx.merchantOrRecipient?.trim() && tx.type !== 'TRANSFER' && tx.type !== 'CREDIT_CARD_PAYMENT') {
        const m = tx.merchantOrRecipient.trim();
        benCount.set(m, (benCount.get(m) || 0) + 1);
      }
      if (tx.subBeneficiary?.trim()) {
        const sb = tx.subBeneficiary.trim();
        benCount.set(sb, (benCount.get(sb) || 0) + 1);
      }
      if (tx.paymentChannel?.trim()) {
        const ch = tx.paymentChannel.trim();
        chCount.set(ch, (chCount.get(ch) || 0) + 1);
      }
      if (tx.sourceAccountId) {
        accCount.set(tx.sourceAccountId, (accCount.get(tx.sourceAccountId) || 0) + 1);
      }
      if (tx.destinationAccountId && tx.destinationAccountId !== tx.sourceAccountId) {
        accCount.set(tx.destinationAccountId, (accCount.get(tx.destinationAccountId) || 0) + 1);
      }
    }
    return { expCatCount, incCatCount, incCatTotalPKR, subCatCount, benCount, chCount, accCount };
  }, [transactions]);

  const allBeneficiaries = useMemo(() => {
    const set = new Set<string>(masterLists.beneficiaries);
    stats.benCount.forEach((_, k) => set.add(k));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [masterLists.beneficiaries, stats.benCount]);

  const allChannels = useMemo(() => {
    const set = new Set<string>(masterLists.paymentChannels);
    stats.chCount.forEach((_, k) => set.add(k));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [masterLists.paymentChannels, stats.chCount]);

  const openEditOrDelete = async (
    mode: 'EDIT' | 'DELETE',
    kind: EntityKind,
    name: string,
    opts?: { id?: string; parentCategory?: string; account?: Account }
  ) => {
    let refs: ReferenceBreakdown = { transactions: 0, rosterItems: 0, merchantRules: 0, sponsorships: 0, total: 0 };
    let candidates: string[] = [];

    if (kind === 'EXPENSE_CATEGORY') {
      refs = await countCategoryReferences(name, 'EXPENSE');
      candidates = categorySettings.expenseCategories.filter(c => c !== name);
    } else if (kind === 'INCOME_CATEGORY') {
      refs = await countCategoryReferences(name, 'INCOME');
      candidates = categorySettings.incomeCategories.filter(c => c !== name);
    } else if (kind === 'SUB_CATEGORY') {
      refs = await countSubCategoryReferences(name, opts?.parentCategory);
      const list = (opts?.parentCategory ? categorySettings.subCategoriesMap[opts.parentCategory] : []) || [];
      candidates = list.filter(s => s !== name);
    } else if (kind === 'BENEFICIARY') {
      refs = await countBeneficiaryReferences(name);
      candidates = allBeneficiaries.filter(b => b !== name);
    } else if (kind === 'CHANNEL') {
      refs = await countChannelReferences(name);
      candidates = allChannels.filter(c => c !== name);
    } else if (kind === 'ACCOUNT' && opts?.id) {
      refs = await countAccountReferences(opts.id);
      candidates = accounts.filter(a => a.id !== opts.id).map(a => a.id);
    }

    setDialog({
      mode,
      kind,
      name,
      id: opts?.id,
      parentCategory: opts?.parentCategory,
      refs,
      newName: name,
      reassignTarget: candidates[0] || '',
      accountType: opts?.account?.type,
      accountCurrency: opts?.account?.currency
    });
  };

  const handleConfirmDialog = async () => {
    if (!dialog) return;
    setIsBusy(true);
    try {
      const trimmedNew = dialog.newName.trim();

      if (dialog.mode === 'EDIT') {
        if (!trimmedNew) return;

        if (dialog.kind === 'EXPENSE_CATEGORY' || dialog.kind === 'INCOME_CATEGORY') {
          const isInc = dialog.kind === 'INCOME_CATEGORY';
          const updatedCount =
            trimmedNew !== dialog.name
              ? await reassignCategory(dialog.name, trimmedNew, isInc ? 'INCOME' : 'EXPENSE')
              : 0;
          const nextList = (isInc ? categorySettings.incomeCategories : categorySettings.expenseCategories)
            .map(c => (c === dialog.name ? trimmedNew : c));
          const uniqueList = Array.from(new Set(nextList));
          const nextMap = { ...categorySettings.subCategoriesMap };
          if (nextMap[dialog.name] && trimmedNew !== dialog.name) {
            nextMap[trimmedNew] = Array.from(new Set([...(nextMap[trimmedNew] || []), ...nextMap[dialog.name]]));
            delete nextMap[dialog.name];
          }
          const nextSettings: CategorySettings = {
            ...categorySettings,
            expenseCategories: isInc ? categorySettings.expenseCategories : uniqueList,
            incomeCategories: isInc ? uniqueList : categorySettings.incomeCategories,
            subCategoriesMap: nextMap
          };
          setCategorySettings(nextSettings);
          await saveCategorySettings(nextSettings);
          if (selectedParentCat === dialog.name) setSelectedParentCat(trimmedNew);
          setStatusBanner(`Renamed "${dialog.name}" to "${trimmedNew}" (${updatedCount} linked records updated).`);
        } else if (dialog.kind === 'SUB_CATEGORY' && dialog.parentCategory) {
          const updatedCount =
            trimmedNew !== dialog.name
              ? await reassignSubCategory(dialog.name, trimmedNew, dialog.parentCategory)
              : 0;
          const existing = categorySettings.subCategoriesMap[dialog.parentCategory] || [];
          const nextSubs = Array.from(new Set(existing.map(s => (s === dialog.name ? trimmedNew : s))));
          const nextSettings: CategorySettings = {
            ...categorySettings,
            subCategoriesMap: { ...categorySettings.subCategoriesMap, [dialog.parentCategory]: nextSubs }
          };
          setCategorySettings(nextSettings);
          await saveCategorySettings(nextSettings);
          setStatusBanner(`Renamed sub-category "${dialog.name}" to "${trimmedNew}" (${updatedCount} records updated).`);
        } else if (dialog.kind === 'BENEFICIARY') {
          const updatedCount = trimmedNew !== dialog.name ? await reassignBeneficiary(dialog.name, trimmedNew) : 0;
          const nextBen = Array.from(new Set(allBeneficiaries.map(b => (b === dialog.name ? trimmedNew : b))));
          const nextLists = { ...masterLists, beneficiaries: nextBen };
          setMasterLists(nextLists);
          await saveMasterLists(nextLists);
          setStatusBanner(`Renamed "${dialog.name}" to "${trimmedNew}" (${updatedCount} transactions updated).`);
        } else if (dialog.kind === 'CHANNEL') {
          const updatedCount = trimmedNew !== dialog.name ? await reassignChannel(dialog.name, trimmedNew) : 0;
          const nextCh = Array.from(new Set(allChannels.map(c => (c === dialog.name ? trimmedNew : c))));
          const nextLists = { ...masterLists, paymentChannels: nextCh };
          setMasterLists(nextLists);
          await saveMasterLists(nextLists);
          setStatusBanner(`Renamed channel "${dialog.name}" to "${trimmedNew}" (${updatedCount} transactions updated).`);
        } else if (dialog.kind === 'ACCOUNT' && dialog.id) {
          await db.accounts.update(dialog.id, {
            name: trimmedNew,
            type: dialog.accountType,
            currency: dialog.accountCurrency,
            updatedAt: new Date().toISOString()
          });
          setStatusBanner(`Updated account "${trimmedNew}".`);
        }
      } else {
        // DELETE mode — must reassign if refs.total > 0
        if (dialog.refs.total > 0 && !dialog.reassignTarget.trim()) {
          return;
        }
        const target = dialog.reassignTarget.trim();

        if (dialog.kind === 'EXPENSE_CATEGORY' || dialog.kind === 'INCOME_CATEGORY') {
          const isInc = dialog.kind === 'INCOME_CATEGORY';
          const moved = dialog.refs.total > 0 ? await reassignCategory(dialog.name, target, isInc ? 'INCOME' : 'EXPENSE') : 0;
          const filtered = (isInc ? categorySettings.incomeCategories : categorySettings.expenseCategories)
            .filter(c => c !== dialog.name);
          const nextSettings: CategorySettings = {
            ...categorySettings,
            expenseCategories: isInc ? categorySettings.expenseCategories : filtered,
            incomeCategories: isInc ? filtered : categorySettings.incomeCategories
          };
          setCategorySettings(nextSettings);
          await saveCategorySettings(nextSettings);
          if (selectedParentCat === dialog.name && filtered[0]) setSelectedParentCat(filtered[0]);
          setStatusBanner(
            moved > 0
              ? `Reassigned ${moved} records to "${target}" and deleted "${dialog.name}".`
              : `Deleted "${dialog.name}".`
          );
        } else if (dialog.kind === 'SUB_CATEGORY' && dialog.parentCategory) {
          const moved = dialog.refs.total > 0 ? await reassignSubCategory(dialog.name, target, dialog.parentCategory) : 0;
          const nextSubs = (categorySettings.subCategoriesMap[dialog.parentCategory] || []).filter(s => s !== dialog.name);
          const nextSettings: CategorySettings = {
            ...categorySettings,
            subCategoriesMap: { ...categorySettings.subCategoriesMap, [dialog.parentCategory]: nextSubs }
          };
          setCategorySettings(nextSettings);
          await saveCategorySettings(nextSettings);
          setStatusBanner(
            moved > 0
              ? `Reassigned ${moved} records to "${target}" and deleted sub-category "${dialog.name}".`
              : `Deleted sub-category "${dialog.name}".`
          );
        } else if (dialog.kind === 'BENEFICIARY') {
          const moved = dialog.refs.total > 0 ? await reassignBeneficiary(dialog.name, target) : 0;
          const nextLists = {
            ...masterLists,
            beneficiaries: masterLists.beneficiaries.filter(b => b !== dialog.name)
          };
          setMasterLists(nextLists);
          await saveMasterLists(nextLists);
          setStatusBanner(
            moved > 0
              ? `Reassigned ${moved} transactions to "${target}" and deleted "${dialog.name}".`
              : `Deleted "${dialog.name}".`
          );
        } else if (dialog.kind === 'CHANNEL') {
          const moved = dialog.refs.total > 0 ? await reassignChannel(dialog.name, target) : 0;
          const nextLists = {
            ...masterLists,
            paymentChannels: masterLists.paymentChannels.filter(c => c !== dialog.name)
          };
          setMasterLists(nextLists);
          await saveMasterLists(nextLists);
          setStatusBanner(
            moved > 0
              ? `Reassigned ${moved} transactions to "${target}" and deleted "${dialog.name}".`
              : `Deleted "${dialog.name}".`
          );
        } else if (dialog.kind === 'ACCOUNT' && dialog.id) {
          const moved = await reassignAccountAndDelete(dialog.id, dialog.refs.total > 0 ? target : null);
          await recalculateAllAccountBalances();
          setStatusBanner(
            moved > 0
              ? `Reassigned ${moved} records and deleted account "${dialog.name}".`
              : `Deleted account "${dialog.name}".`
          );
        }
      }

      setDialog(null);
      onDataChanged();
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddCategoryOrItem = async () => {
    const val = newItemText.trim();
    if (!val) return;
    if (activeTab === 'CATEGORIES' || activeTab === 'INCOME_SOURCES') {
      const isInc = activeTab === 'INCOME_SOURCES' || catScope === 'INCOME';
      const nextSettings: CategorySettings = {
        ...categorySettings,
        expenseCategories: isInc
          ? categorySettings.expenseCategories
          : Array.from(new Set([...categorySettings.expenseCategories, val])),
        incomeCategories: isInc
          ? Array.from(new Set([...categorySettings.incomeCategories, val]))
          : categorySettings.incomeCategories
      };
      setCategorySettings(nextSettings);
      await saveCategorySettings(nextSettings);
      setStatusBanner(`Added ${isInc ? 'income' : 'expense'} category "${val}".`);
    } else if (activeTab === 'BENEFICIARIES') {
      const nextLists = {
        ...masterLists,
        beneficiaries: Array.from(new Set([...masterLists.beneficiaries, val]))
      };
      setMasterLists(nextLists);
      await saveMasterLists(nextLists);
      setStatusBanner(`Added beneficiary "${val}".`);
    } else if (activeTab === 'CHANNELS') {
      const nextLists = {
        ...masterLists,
        paymentChannels: Array.from(new Set([...masterLists.paymentChannels, val]))
      };
      setMasterLists(nextLists);
      await saveMasterLists(nextLists);
      setStatusBanner(`Added payment channel "${val}".`);
    }
    setNewItemText('');
  };

  const handleAddSubCategory = async () => {
    const val = newSubCatText.trim();
    if (!val || !selectedParentCat) return;
    const existing = categorySettings.subCategoriesMap[selectedParentCat] || [];
    const nextSettings: CategorySettings = {
      ...categorySettings,
      subCategoriesMap: {
        ...categorySettings.subCategoriesMap,
        [selectedParentCat]: Array.from(new Set([...existing, val]))
      }
    };
    setCategorySettings(nextSettings);
    await saveCategorySettings(nextSettings);
    setNewSubCatText('');
    setStatusBanner(`Added sub-category "${val}" under "${selectedParentCat}".`);
  };

  if (!isOpen) return null;

  const q = search.trim().toLowerCase();

  const renderRow = (
    label: string,
    count: number,
    onEdit: () => void,
    onDelete: () => void,
    subtitle?: string,
    extraRight?: React.ReactNode
  ) => (
    <div
      key={label}
      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-800 hover:border-slate-700"
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-white truncate">{label}</div>
        <div className="text-[11px] text-slate-400">
          {count} {count === 1 ? 'record' : 'records'}
          {subtitle ? ` • ${subtitle}` : ''}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {extraRight}
        <button
          type="button"
          onClick={onEdit}
          title={`Edit ${label}`}
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-800 transition"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          title={`Delete ${label}`}
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/80 text-rose-400 border border-slate-800 transition"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  const getDialogTargetOptions = (): { value: string; label: string }[] => {
    if (!dialog) return [];
    if (dialog.kind === 'EXPENSE_CATEGORY') {
      return categorySettings.expenseCategories.filter(c => c !== dialog.name).map(c => ({ value: c, label: c }));
    }
    if (dialog.kind === 'INCOME_CATEGORY') {
      return categorySettings.incomeCategories.filter(c => c !== dialog.name).map(c => ({ value: c, label: c }));
    }
    if (dialog.kind === 'SUB_CATEGORY') {
      const subs = (dialog.parentCategory ? categorySettings.subCategoriesMap[dialog.parentCategory] : []) || [];
      return subs.filter(s => s !== dialog.name).map(s => ({ value: s, label: s }));
    }
    if (dialog.kind === 'BENEFICIARY') {
      return allBeneficiaries.filter(b => b !== dialog.name).map(b => ({ value: b, label: b }));
    }
    if (dialog.kind === 'CHANNEL') {
      return allChannels.filter(c => c !== dialog.name).map(c => ({ value: c, label: c }));
    }
    if (dialog.kind === 'ACCOUNT') {
      return accounts
        .filter(a => a.id !== dialog.id)
        .map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }));
    }
    return [];
  };

  return (
    <div className="sada-modal-overlay">
      <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-lg font-bold text-white tracking-tight">Management Center</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Manage categories, sub-categories, income sources, banks &amp; cards, beneficiaries, and channels with safe reassignment before delete.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Status Banner */}
        {statusBanner && (
          <div className="bg-emerald-950/60 border border-emerald-700/60 text-emerald-200 rounded-xl px-3 py-2 text-xs font-semibold flex items-center justify-between">
            <span>{statusBanner}</span>
            <button type="button" onClick={() => setStatusBanner(null)} className="text-emerald-400 hover:text-white">
              ×
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 bg-slate-950 p-1.5 rounded-xl border border-slate-800 text-xs font-semibold">
          {[
            { id: 'CATEGORIES' as const, label: 'Categories & Subs', icon: FolderTree },
            { id: 'INCOME_SOURCES' as const, label: 'Income Sources', icon: TrendingUp },
            { id: 'BANKS_CARDS' as const, label: 'Banks & Cards', icon: Landmark },
            { id: 'BENEFICIARIES' as const, label: 'Beneficiaries', icon: Users },
            { id: 'CHANNELS' as const, label: 'Payment Channels', icon: CreditCard }
          ].map(t => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setSearch('');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                  activeTab === t.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search & Quick Add Bar */}
        {activeTab !== 'BANKS_CARDS' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search items..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder={
                  activeTab === 'CATEGORIES'
                    ? `Add new ${catScope.toLowerCase()} category...`
                    : activeTab === 'INCOME_SOURCES'
                    ? 'Add new income source...'
                    : activeTab === 'BENEFICIARIES'
                    ? 'Add new beneficiary / merchant...'
                    : 'Add new payment channel...'
                }
                value={newItemText}
                onChange={e => setNewItemText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCategoryOrItem();
                  }
                }}
                className="flex-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                onClick={handleAddCategoryOrItem}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: CATEGORIES & SUB-CATEGORIES */}
        {activeTab === 'CATEGORIES' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setCatScope('EXPENSE');
                      setSelectedParentCat(categorySettings.expenseCategories[0] || 'Grocery');
                    }}
                    className={`px-2.5 py-1 rounded ${catScope === 'EXPENSE' ? 'bg-rose-600 text-white' : 'text-slate-400'}`}
                  >
                    Expense ({categorySettings.expenseCategories.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCatScope('INCOME');
                      setSelectedParentCat(categorySettings.incomeCategories[0] || 'Salary / Paycheck');
                    }}
                    className={`px-2.5 py-1 rounded ${catScope === 'INCOME' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
                  >
                    Income ({categorySettings.incomeCategories.length})
                  </button>
                </div>
                <span className="text-[11px] text-slate-400">Click category to manage subs</span>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {(catScope === 'EXPENSE'
                  ? categorySettings.expenseCategories
                  : categorySettings.incomeCategories
                )
                  .filter(c => !q || c.toLowerCase().includes(q))
                  .map(cat => {
                    const cnt =
                      catScope === 'EXPENSE'
                        ? stats.expCatCount.get(cat) || 0
                        : stats.incCatCount.get(cat) || 0;
                    const subs = categorySettings.subCategoriesMap[cat] || [];
                    return (
                      <div
                        key={cat}
                        onClick={() => setSelectedParentCat(cat)}
                        className={`cursor-pointer rounded-xl border transition ${
                          selectedParentCat === cat
                            ? 'border-emerald-500/70 bg-emerald-950/20'
                            : 'border-transparent'
                        }`}
                      >
                        {renderRow(
                          cat,
                          cnt,
                          () => openEditOrDelete('EDIT', catScope === 'EXPENSE' ? 'EXPENSE_CATEGORY' : 'INCOME_CATEGORY', cat),
                          () => openEditOrDelete('DELETE', catScope === 'EXPENSE' ? 'EXPENSE_CATEGORY' : 'INCOME_CATEGORY', cat),
                          `${subs.length} sub-categories`
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Sub-Categories Panel */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-300">
                  Sub-Categories for "{selectedParentCat}"
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder={`Add sub-category under ${selectedParentCat}...`}
                  value={newSubCatText}
                  onChange={e => setNewSubCatText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubCategory();
                    }
                  }}
                  className="flex-1 px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500"
                />
                <button
                  type="button"
                  onClick={handleAddSubCategory}
                  className="px-2.5 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold"
                >
                  + Sub
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {(categorySettings.subCategoriesMap[selectedParentCat] || []).length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center">
                    No sub-categories yet for {selectedParentCat}.
                  </div>
                ) : (
                  (categorySettings.subCategoriesMap[selectedParentCat] || []).map(sc =>
                    renderRow(
                      sc,
                      stats.subCatCount.get(sc) || 0,
                      () => openEditOrDelete('EDIT', 'SUB_CATEGORY', sc, { parentCategory: selectedParentCat }),
                      () => openEditOrDelete('DELETE', 'SUB_CATEGORY', sc, { parentCategory: selectedParentCat })
                    )
                  )
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: INCOME SOURCES */}
        {activeTab === 'INCOME_SOURCES' && (
          <div className="max-h-80 overflow-y-auto space-y-1.5 pr-1">
            {categorySettings.incomeCategories
              .filter(c => !q || c.toLowerCase().includes(q))
              .map(src => {
                const cnt = stats.incCatCount.get(src) || 0;
                const tot = stats.incCatTotalPKR.get(src) || 0;
                return renderRow(
                  src,
                  cnt,
                  () => openEditOrDelete('EDIT', 'INCOME_CATEGORY', src),
                  () => openEditOrDelete('DELETE', 'INCOME_CATEGORY', src),
                  `Total received: ${formatCurrency(tot, 'PKR')}`
                );
              })}
          </div>
        )}

        {/* TAB 3: BANKS & CARDS */}
        {activeTab === 'BANKS_CARDS' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <span className="text-xs text-slate-300">
                Your money accounts, debit/credit cards (`[CC]`), wallets &amp; loans (sorted A–Z).
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewAccForm(v => !v)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition inline-flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Bank / Card / Wallet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsCardRegistryOpen(true)}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold transition"
                >
                  Last-4 SMS Registry ({cardMappings.length})
                </button>
              </div>
            </div>

            {showNewAccForm && (
              <div className="bg-emerald-950/25 border border-emerald-700/50 rounded-xl p-3 space-y-2.5">
                <div className="text-xs font-bold text-emerald-300">
                  + Add New Bank, Debit Card, Credit Card [CC], or Wallet
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newAccName}
                    onChange={e => setNewAccName(e.target.value)}
                    placeholder="e.g. ADCB Current Debit Card / ADCB CC Lulu / Etisalat Wallet"
                    className="px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={newAccType}
                      onChange={e => setNewAccType(e.target.value as AccountType)}
                      className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    >
                      <option value="BANK">Bank / Debit Card</option>
                      <option value="CREDIT_CARD">Credit Card [CC]</option>
                      <option value="DIGITAL_WALLET">Digital Wallet</option>
                      <option value="CASH">Cash</option>
                      <option value="LOAN_RECEIVABLE">Loan Receivable</option>
                      <option value="INVESTMENT">Investment</option>
                    </select>
                    <select
                      value={newAccCurrency}
                      onChange={e => setNewAccCurrency(e.target.value as Currency)}
                      className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    >
                      <option value="AED">AED</option>
                      <option value="PKR">PKR</option>
                      <option value="USD">USD</option>
                      <option value="GBP">GBP</option>
                      <option value="SAR">SAR</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                  <input
                    type="number"
                    step="any"
                    value={newAccBal}
                    onChange={e => setNewAccBal(e.target.value)}
                    placeholder="Opening Balance (0)"
                    className="px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white"
                  />
                  <input
                    type="text"
                    maxLength={4}
                    value={newAccLast4}
                    onChange={e => setNewAccLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="Card Last-4 Digits (optional)"
                    className="px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const clean = newAccName.trim();
                        if (!clean) return;
                        setIsBusy(true);
                        try {
                          const created = await createNewAccount({
                            name: clean,
                            type: newAccType,
                            currency: newAccCurrency,
                            initialBalance: parseFloat(newAccBal) || 0,
                            isCustodial: false,
                            isKhumsExempt: newAccType === 'CREDIT_CARD',
                            country: newAccCurrency === 'AED' ? 'AE' : newAccCurrency === 'PKR' ? 'PK' : undefined
                          });
                          if (newAccLast4.length === 4) {
                            await db.card_mappings.put({
                              id: `map-${newAccLast4}-${Date.now()}`,
                              last4: newAccLast4,
                              cardName: clean,
                              cardKind: newAccType === 'CREDIT_CARD' ? 'CREDIT' : 'DEBIT',
                              entryType: newAccType === 'CREDIT_CARD' ? 'CARD' : 'BANK',
                              accountId: created.id,
                              currency: newAccCurrency,
                              updatedAt: new Date().toISOString()
                            });
                            setCardMappings(await db.card_mappings.toArray());
                          }
                          setNewAccName('');
                          setNewAccBal('0');
                          setNewAccLast4('');
                          setShowNewAccForm(false);
                          setStatusBanner(`Added "${formatAccountDisplayName(created)}" (${created.currency}).`);
                          onDataChanged();
                        } finally {
                          setIsBusy(false);
                        }
                      }}
                      disabled={isBusy || !newAccName.trim()}
                      className="flex-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold"
                    >
                      Save Account
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewAccForm(false)}
                      className="px-2.5 py-1.5 bg-slate-800 text-slate-300 rounded-xl text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Filter & Search on Banks & Cards */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2" />
                <input
                  type="text"
                  placeholder="Search banks, cards, wallets..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'BANK', label: 'Banks / Debit' },
                    { id: 'CREDIT_CARD', label: 'Credit Cards [CC]' },
                    { id: 'DIGITAL_WALLET', label: 'Wallets' },
                    { id: 'LOAN_RECEIVABLE', label: 'Loans' }
                  ] as const
                ).map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setAccountTypeFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                      accountTypeFilter === f.id
                        ? 'bg-cyan-600 text-white border-cyan-500'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {sortAccountsAlphabetically(
                accounts.filter(acc => {
                  if (accountTypeFilter !== 'ALL' && acc.type !== accountTypeFilter) return false;
                  if (q && !acc.name.toLowerCase().includes(q) && !acc.currency.toLowerCase().includes(q)) return false;
                  return true;
                })
              ).map(acc =>
                renderRow(
                  `${formatAccountDisplayName(acc)} (${acc.currency})`,
                  stats.accCount.get(acc.id) || 0,
                  () => openEditOrDelete('EDIT', 'ACCOUNT', acc.name, { id: acc.id, account: acc }),
                  () => openEditOrDelete('DELETE', 'ACCOUNT', acc.name, { id: acc.id, account: acc }),
                  `${acc.type.replace(/_/g, ' ')} • Bal: ${formatCurrency(acc.currentBalance || 0, acc.currency)}`
                )
              )}
            </div>
          </div>
        )}

        {/* TAB 4: BENEFICIARIES */}
        {activeTab === 'BENEFICIARIES' && (
          <div className="space-y-2">
            <div className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <strong className="text-slate-200">Beneficiaries</strong> are the people, family members, or merchants you pay or lend to (e.g. Wife, Ali, Lulu) — separate from your own Bank/Card accounts.
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {allBeneficiaries
                .filter(b => !q || b.toLowerCase().includes(q))
                .map(b =>
                  renderRow(
                    b,
                    stats.benCount.get(b) || 0,
                    () => openEditOrDelete('EDIT', 'BENEFICIARY', b),
                    () => openEditOrDelete('DELETE', 'BENEFICIARY', b)
                  )
                )}
            </div>
          </div>
        )}

        {/* TAB 5: CHANNELS */}
        {activeTab === 'CHANNELS' && (
          <div className="space-y-2">
            <div className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <strong className="text-slate-200">Payment Channels</strong> track <em>how</em> a payment traveled (e.g. Raast, IBFT, Debit Card, Apple Pay) for optional reporting, while <strong className="text-slate-200">Banks &amp; Cards</strong> hold your actual balances.
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {allChannels
                .filter(c => !q || c.toLowerCase().includes(q))
                .map(ch =>
                  renderRow(
                    ch,
                    stats.chCount.get(ch) || 0,
                    () => openEditOrDelete('EDIT', 'CHANNEL', ch),
                    () => openEditOrDelete('DELETE', 'CHANNEL', ch)
                  )
                )}
            </div>
          </div>
        )}

        {/* EDIT / SAFE-DELETE REASSIGNMENT POPUP */}
        {dialog && (
          <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  {dialog.mode === 'DELETE' ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                      <span>Delete "{dialog.name}"</span>
                    </>
                  ) : (
                    <>
                      <Pencil className="h-4 w-4 text-cyan-400" />
                      <span>Edit "{dialog.name}"</span>
                    </>
                  )}
                </h4>
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {dialog.mode === 'EDIT' ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-slate-400">New Name</label>
                    <input
                      type="text"
                      value={dialog.newName}
                      onChange={e => setDialog({ ...dialog, newName: e.target.value })}
                      className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                  </div>
                  {dialog.kind === 'ACCOUNT' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs text-slate-400">Account Type</label>
                        <select
                          value={dialog.accountType}
                          onChange={e => setDialog({ ...dialog, accountType: e.target.value as AccountType })}
                          className="w-full mt-1 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                        >
                          <option value="BANK">Bank</option>
                          <option value="CREDIT_CARD">Credit Card</option>
                          <option value="CASH">Cash</option>
                          <option value="DIGITAL_WALLET">Digital Wallet</option>
                          <option value="FOREIGN_CASH">Foreign Cash</option>
                          <option value="PRIZE_BOND">Prize Bond</option>
                          <option value="LOAN_RECEIVABLE">Loan Receivable</option>
                          <option value="INVESTMENT">Investment</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-slate-400">Currency</label>
                        <input
                          type="text"
                          value={dialog.accountCurrency || ''}
                          onChange={e => setDialog({ ...dialog, accountCurrency: e.target.value.toUpperCase() })}
                          className="w-full mt-1 px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white font-mono"
                        />
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-400">
                    {dialog.refs.total > 0
                      ? `Renaming will automatically update ${dialog.refs.total} linked record(s) (${dialog.refs.transactions} transactions, ${dialog.refs.rosterItems} recurring bills, ${dialog.refs.merchantRules} rules).`
                      : 'No existing transactions reference this item.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {dialog.refs.total > 0 ? (
                    <>
                      <div className="bg-amber-950/50 border border-amber-700/60 rounded-xl p-3 text-xs text-amber-200 space-y-1">
                        <div className="font-bold">Deletion Blocked Until Reassigned</div>
                        <p className="text-[11px]">
                          <strong>{dialog.refs.total}</strong> linked record(s) use "{dialog.name}" (
                          {dialog.refs.transactions} transactions, {dialog.refs.rosterItems} recurring bills,{' '}
                          {dialog.refs.merchantRules} rules). Choose where to move them before deleting:
                        </p>
                      </div>
                      <div>
                        <label className="text-xs text-slate-300 font-semibold flex items-center gap-1.5">
                          <ArrowRight className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Reassign all {dialog.refs.total} records to:</span>
                        </label>
                        {getDialogTargetOptions().length > 0 ? (
                          <select
                            value={dialog.reassignTarget}
                            onChange={e => setDialog({ ...dialog, reassignTarget: e.target.value })}
                            className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white"
                          >
                            {getDialogTargetOptions().map(opt => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            placeholder="Type replacement name..."
                            value={dialog.reassignTarget}
                            onChange={e => setDialog({ ...dialog, reassignTarget: e.target.value })}
                            className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-emerald-700/60 rounded-xl text-xs text-white"
                          />
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-slate-300">
                      0 transactions or rules reference <strong>"{dialog.name}"</strong>. It is safe to delete.
                    </p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    isBusy ||
                    (dialog.mode === 'EDIT' && !dialog.newName.trim()) ||
                    (dialog.mode === 'DELETE' && dialog.refs.total > 0 && !dialog.reassignTarget.trim())
                  }
                  onClick={handleConfirmDialog}
                  className={`px-4 py-1.5 rounded-xl text-xs font-bold text-white transition disabled:opacity-50 ${
                    dialog.mode === 'DELETE'
                      ? 'bg-rose-600 hover:bg-rose-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
                >
                  {isBusy
                    ? 'Saving...'
                    : dialog.mode === 'EDIT'
                    ? 'Save Changes'
                    : dialog.refs.total > 0
                    ? 'Reassign & Delete'
                    : 'Confirm Delete'}
                </button>
              </div>
            </div>
          </div>
        )}

        <CardRegistryModal
          isOpen={isCardRegistryOpen}
          onClose={() => {
            setIsCardRegistryOpen(false);
            db.card_mappings.toArray().then(setCardMappings);
          }}
          accounts={accounts}
        />
      </div>
    </div>
  );
};
