import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  GraduationCap,
  Link2,
  MessageCircle,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Users,
  X
} from 'lucide-react';
import { Account, CoordinatorGroup, CoordinatorSubItem, Transaction } from '../types';
import { db, getReceiptBlob, saveReceiptAttachment } from '../db/db';
import {
  addOrUpdateSubItem,
  buildWhatsAppBreakdownUrl,
  connectTransactionToBreakdown,
  deleteCoordinatorGroup,
  deleteSubItem,
  getGroupMonthSummary,
  getSubItemMonthState,
  setSubItemMonthStatus,
  upsertCoordinatorGroup
} from '../services/monthlySubmissions';
import { requestAppConfirm, showAppToast } from '../services/uiFeedback';
import { formatDatePretty } from '../utils/formatters';
import { ModernPicker } from './ModernPicker';

interface BreakdownSubmissionsPanelProps {
  selectedMonth: string; // YYYY-MM
  accounts: Account[];
  transactions: Transaction[];
  focusedGroupId?: string | null;
  onClearFocusedGroup?: () => void;
  onDataChanged: () => void;
}

export const BreakdownSubmissionsPanel: React.FC<BreakdownSubmissionsPanelProps> = ({
  selectedMonth,
  accounts,
  transactions,
  focusedGroupId,
  onClearFocusedGroup,
  onDataChanged
}) => {
  const [groups, setGroups] = useState<CoordinatorGroup[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [groupSortBy, setGroupSortBy] = useState<'NAME_ASC' | 'PENDING_DESC' | 'COMMITTED_DESC'>('NAME_ASC');
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set());

  // Add/Edit Group Modal
  const [editingGroup, setEditingGroup] = useState<CoordinatorGroup | null>(null);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  // Add/Edit Sub-Item Modal
  const [subModalGroupId, setSubModalGroupId] = useState<string | null>(null);
  const [editingSubItem, setEditingSubItem] = useState<CoordinatorSubItem | null>(null);

  // Connect Existing Paid Transaction Modal
  const [connectGroup, setConnectGroup] = useState<CoordinatorGroup | null>(null);
  const [connectTxSearch, setConnectTxSearch] = useState('');
  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [selectedSubIds, setSelectedSubIds] = useState<Set<string>>(new Set());

  const loadGroups = async () => {
    const all = await db.coordinator_groups.toArray();
    setGroups(all);
  };

  useEffect(() => {
    loadGroups();
  }, [selectedMonth]);

  useEffect(() => {
    if (focusedGroupId) {
      setExpandedGroupIds(prev => new Set([...prev, focusedGroupId]));
    }
  }, [focusedGroupId]);

  const monthTxs = useMemo(
    () =>
      transactions
        .filter(t => (t.date || '').startsWith(selectedMonth))
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [transactions, selectedMonth]
  );

  const txMap = useMemo(() => {
    const m = new Map<string, Transaction>();
    for (const t of transactions) m.set(t.id, t);
    return m;
  }, [transactions]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = groups.filter(g => {
      if (focusedGroupId && g.id === focusedGroupId) return true;
      if (!q) return true;
      const groupHay = `${g.coordinatorName} ${g.phone} ${g.bankOrWalletName || ''} ${g.accountNumberOrIban || ''} ${g.notes || ''}`.toLowerCase();
      if (groupHay.includes(q)) return true;
      return (g.subItems || []).some(s =>
        `${s.studentName} ${s.fatherName || ''} ${s.schoolName || ''} ${s.className || ''} ${s.rollOrGrNo || ''} ${s.invoiceId || ''}`
          .toLowerCase()
          .includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (groupSortBy === 'PENDING_DESC') {
        return getGroupMonthSummary(b, selectedMonth).pendingTotal - getGroupMonthSummary(a, selectedMonth).pendingTotal;
      }
      if (groupSortBy === 'COMMITTED_DESC') {
        return getGroupMonthSummary(b, selectedMonth).totalCommitted - getGroupMonthSummary(a, selectedMonth).totalCommitted;
      }
      return a.coordinatorName.localeCompare(b.coordinatorName);
    });
  }, [groups, searchQuery, focusedGroupId, groupSortBy, selectedMonth]);

  const toggleExpanded = (id: string) => {
    setExpandedGroupIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleOpenNewGroup = () => {
    setEditingGroup({
      id: `coord-${Date.now()}`,
      coordinatorName: '',
      phone: '',
      whatsappNumber: '',
      defaultAccountId: accounts.find(a => a.currency === 'PKR')?.id || accounts[0]?.id || 'al-habib-pkr',
      paymentChannel: 'Al Habib / EasyPaisa',
      bankOrWalletName: 'EasyPaisa',
      accountNumberOrIban: '',
      totalMonthlyCommitment: 0,
      subItems: [],
      notes: ''
    });
    setIsGroupModalOpen(true);
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup || !editingGroup.coordinatorName.trim()) {
      showAppToast('Recipient / Account name is required.', 'warning');
      return;
    }
    await upsertCoordinatorGroup(editingGroup);
    setIsGroupModalOpen(false);
    setEditingGroup(null);
    await loadGroups();
    onDataChanged();
    showAppToast('Recipient account saved.', 'success');
  };

  const handleDeleteGroup = async (group: CoordinatorGroup) => {
    const ok = await requestAppConfirm(
      `Delete recipient account "${group.coordinatorName}" and its ${(group.subItems || []).length} breakdown items? Existing paid transactions in your ledger will NOT be deleted.`,
      { confirmLabel: 'Delete' }
    );
    if (!ok) return;
    await deleteCoordinatorGroup(group.id);
    await loadGroups();
    onDataChanged();
    showAppToast('Recipient account removed.', 'info');
  };

  const handleOpenSubModal = (groupId: string, existing?: CoordinatorSubItem) => {
    setSubModalGroupId(groupId);
    setEditingSubItem(
      existing
        ? { ...existing }
        : {
            id: `sub-${Date.now()}`,
            studentName: '',
            fatherName: '',
            defaultAmount: 2500,
            subCategory: 'School Fees',
            schoolName: '',
            className: '',
            rollOrGrNo: '',
            onlinePayAccount: '',
            invoiceId: '',
            challanNo: '',
            dueDate: '',
            notes: ''
          }
    );
  };

  const handleSaveSubItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subModalGroupId || !editingSubItem || !editingSubItem.studentName.trim()) {
      showAppToast('Student / Beneficiary name is required.', 'warning');
      return;
    }
    await addOrUpdateSubItem(subModalGroupId, {
      ...editingSubItem,
      defaultAmount: Number(editingSubItem.defaultAmount || 0)
    });
    setSubModalGroupId(null);
    setEditingSubItem(null);
    await loadGroups();
    onDataChanged();
    showAppToast('Breakdown entry saved.', 'success');
  };

  const handleDeleteSubItem = async (groupId: string, sub: CoordinatorSubItem) => {
    const ok = await requestAppConfirm(`Remove "${sub.studentName}" from this account breakdown?`, {
      confirmLabel: 'Remove'
    });
    if (!ok) return;
    await deleteSubItem(groupId, sub.id);
    await loadGroups();
    onDataChanged();
    showAppToast('Breakdown entry removed.', 'info');
  };

  const handleCycleSubStatus = async (groupId: string, sub: CoordinatorSubItem) => {
    const cur = getSubItemMonthState(sub, selectedMonth).status;
    const next: 'PAID' | 'PENDING' | 'PASSED' =
      cur === 'PENDING' ? 'PAID' : cur === 'PAID' ? 'PASSED' : 'PENDING';
    await setSubItemMonthStatus(groupId, sub.id, selectedMonth, { status: next });
    await loadGroups();
    onDataChanged();
  };

  const handleOpenConnectModal = (group: CoordinatorGroup) => {
    setConnectGroup(group);
    setConnectTxSearch('');
    const pendingOrAll = (group.subItems || [])
      .filter(s => getSubItemMonthState(s, selectedMonth).status !== 'PASSED')
      .map(s => s.id);
    setSelectedSubIds(new Set(pendingOrAll));
    // Pre-select best matching tx in monthTxs if any
    const kw = group.coordinatorName.toLowerCase().split(' ')[0];
    const autoTx = monthTxs.find(t =>
      `${t.merchantOrRecipient || ''} ${t.description || ''} ${t.rawSms || ''}`.toLowerCase().includes(kw)
    );
    setSelectedTxId(autoTx?.id || monthTxs[0]?.id || '');
  };

  const handleConfirmConnectTx = async () => {
    if (!connectGroup || !selectedTxId) {
      showAppToast('Select an existing paid transaction first.', 'warning');
      return;
    }
    if (selectedSubIds.size === 0) {
      showAppToast('Select at least one breakdown row covered by this transfer.', 'warning');
      return;
    }
    await connectTransactionToBreakdown({
      groupId: connectGroup.id,
      monthYM: selectedMonth,
      txId: selectedTxId,
      subItemIds: Array.from(selectedSubIds)
    });
    setConnectGroup(null);
    await loadGroups();
    onDataChanged();
    showAppToast('Connected existing paid transaction to selected breakdown rows (no duplicate created).', 'success');
  };

  const totalOverview = useMemo(() => {
    let paid = 0;
    let pending = 0;
    for (const g of groups) {
      const s = getGroupMonthSummary(g, selectedMonth);
      paid += s.paidTotal;
      pending += s.pendingTotal;
    }
    return { paid, pending };
  }, [groups, selectedMonth]);

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-purple-400" />
            <h3 className="text-sm font-bold text-white">
              Recipient Accounts &amp; Fee Breakdowns ({selectedMonth})
            </h3>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Paid: <span className="text-emerald-400 font-mono font-bold">PKR {totalOverview.paid.toLocaleString()}</span>
            {' • '}
            Pending: <span className="text-amber-400 font-mono font-bold">PKR {totalOverview.pending.toLocaleString()}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {focusedGroupId && onClearFocusedGroup && (
            <button
              type="button"
              onClick={onClearFocusedGroup}
              className="px-2.5 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl border border-slate-700"
            >
              Show All Accounts
            </button>
          )}
          <div className="min-w-[160px]">
            <ModernPicker
              title="Sort Recipient Accounts"
              ariaLabel="Sort Recipient Accounts"
              value={groupSortBy}
              options={[
                { value: 'NAME_ASC', label: 'Sort: Name (A → Z)' },
                { value: 'PENDING_DESC', label: 'Sort: Pending (High)' },
                { value: 'COMMITTED_DESC', label: 'Sort: Total (High)' }
              ]}
              onChange={val => setGroupSortBy(val as any)}
              className="!px-2.5 !py-1.5 !bg-slate-950 !border-slate-800 !rounded-xl !text-xs"
            />
          </div>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search account, student, school..."
              className="pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 w-56"
            />
          </div>
          <button
            type="button"
            onClick={handleOpenNewGroup}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Recipient Account</span>
          </button>
        </div>
      </div>

      {/* Recipient Account Cards */}
      <div className="space-y-3">
        {filteredGroups.map(group => {
          const summary = getGroupMonthSummary(group, selectedMonth);
          const isExpanded = expandedGroupIds.has(group.id) || focusedGroupId === group.id;

          return (
            <div
              key={group.id}
              className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden"
            >
              <div
                onClick={() => toggleExpanded(group.id)}
                className="p-4 cursor-pointer hover:bg-slate-800/40 transition flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">{group.coordinatorName}</span>
                    {group.bankOrWalletName && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                        {group.bankOrWalletName}
                      </span>
                    )}
                    {group.phone && (
                      <span className="text-[11px] font-mono text-slate-300 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                        Tel: {group.phone}
                      </span>
                    )}
                    {group.whatsappNumber && (
                      <span className="text-[11px] font-mono text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/60">
                        WhatsApp: {group.whatsappNumber}
                      </span>
                    )}
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
                      {summary.paidCount} Paid (PKR {summary.paidTotal.toLocaleString()})
                    </span>
                    {summary.pendingCount > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-800">
                        {summary.pendingCount} Pending (PKR {summary.pendingTotal.toLocaleString()})
                      </span>
                    )}
                  </div>
                  {group.accountNumberOrIban && (
                    <div className="text-[11px] text-slate-400">
                      Account: <span className="text-slate-200 font-mono">{group.accountNumberOrIban}</span>
                      {group.notes ? ` • ${group.notes}` : ''}
                    </div>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center gap-2"
                  onClick={e => e.stopPropagation()}
                >
                  {buildWhatsAppBreakdownUrl(group, selectedMonth) && (
                    <a
                      href={buildWhatsAppBreakdownUrl(group, selectedMonth)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 border border-emerald-700/60 rounded-xl text-xs font-semibold transition"
                      title="Open WhatsApp with this month's breakdown"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenConnectModal(group)}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-cyan-950/70 hover:bg-cyan-900 text-cyan-200 border border-cyan-700/60 rounded-xl text-xs font-semibold transition"
                    title="Link an already-paid bank/wallet transaction to selected student rows"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Connect Paid Tx</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenSubModal(group.id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 border border-emerald-700/60 rounded-xl text-xs font-semibold transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Breakdown</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGroup({ ...group });
                      setIsGroupModalOpen(true);
                    }}
                    className="p-1.5 text-slate-300 hover:text-white bg-slate-800 rounded-lg border border-slate-700"
                    title="Edit Recipient Account"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteGroup(group)}
                    className="p-1.5 text-rose-400 hover:text-rose-300 bg-rose-950/50 rounded-lg border border-rose-800/50"
                    title="Delete Recipient Account"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="border-t border-slate-800 bg-slate-950/60 p-4 space-y-2">
                  {(group.subItems || []).length === 0 ? (
                    <p className="text-xs text-slate-500 italic">
                      No breakdown rows yet. Click &ldquo;Add Breakdown&rdquo; to add students or fee items.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-800/80">
                      {(group.subItems || []).map((sub, idx) => {
                        const state = getSubItemMonthState(sub, selectedMonth);
                        const linkedTx = state.linkedTxId ? txMap.get(state.linkedTxId) : undefined;
                        return (
                          <div
                            key={sub.id}
                            className="py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2"
                          >
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs text-slate-500 font-mono">{idx + 1}.</span>
                                <span className="text-xs font-bold text-white">{sub.studentName}</span>
                                {sub.fatherName && (
                                  <span className="text-[11px] text-slate-400">s/o / d/o {sub.fatherName}</span>
                                )}
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                  {sub.subCategory}
                                </span>
                                {state.periodLabel && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                                    {state.periodLabel}
                                  </span>
                                )}
                              </div>
                              {(sub.schoolName || sub.className || sub.rollOrGrNo) && (
                                <div className="text-[11px] text-cyan-300 flex flex-wrap items-center gap-1.5">
                                  <GraduationCap className="h-3 w-3 shrink-0" />
                                  <span>{sub.schoolName || 'School'}</span>
                                  {sub.className && <span>• Class: {sub.className}</span>}
                                  {sub.rollOrGrNo && <span>• Roll/GR: {sub.rollOrGrNo}</span>}
                                </div>
                              )}
                              {(sub.onlinePayAccount || sub.invoiceId || sub.challanNo || sub.dueDate) && (
                                <div className="text-[10px] text-slate-400 flex flex-wrap gap-x-3">
                                  {sub.onlinePayAccount && <span>Pay via: {sub.onlinePayAccount}</span>}
                                  {sub.challanNo && <span>Challan: {sub.challanNo}</span>}
                                  {sub.invoiceId && <span className="font-mono">1Bill/Blinq: {sub.invoiceId}</span>}
                                  {sub.dueDate && <span>Due: {sub.dueDate}</span>}
                                </div>
                              )}
                              {linkedTx && (
                                <div className="text-[10px] text-emerald-400 flex items-center gap-1">
                                  <Link2 className="h-3 w-3" />
                                  <span>
                                    Linked Tx: {formatDatePretty(linkedTx.date)} • {linkedTx.amount.toLocaleString()} {linkedTx.currency} ({linkedTx.merchantOrRecipient || linkedTx.description})
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <input
                                type="number"
                                value={state.amount ?? sub.defaultAmount}
                                onChange={e => {
                                  const val = parseFloat(e.target.value);
                                  if (!Number.isNaN(val)) {
                                    void setSubItemMonthStatus(group.id, sub.id, selectedMonth, { amount: val }).then(() => {
                                      void loadGroups();
                                      onDataChanged();
                                    });
                                  }
                                }}
                                className="w-20 px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono font-bold text-white text-right"
                                title={`Override ${selectedMonth} amount (PKR)`}
                              />
                              <label
                                className="flex items-center gap-1 px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-lg text-[10px] font-semibold cursor-pointer"
                                title="Attach fee challan / receipt"
                              >
                                <Paperclip className="h-3 w-3" />
                                <span>{(sub.attachments || []).length > 0 ? `Challan (${sub.attachments!.length})` : 'Challan'}</span>
                                <input
                                  type="file"
                                  accept="image/*,application/pdf"
                                  className="hidden"
                                  onChange={async e => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    const att = await saveReceiptAttachment(file);
                                    await addOrUpdateSubItem(group.id, {
                                      ...sub,
                                      attachments: [...(sub.attachments || []), att]
                                    });
                                    await loadGroups();
                                    showAppToast(`Attached "${file.name}" to ${sub.studentName}.`, 'success');
                                  }}
                                />
                              </label>
                              {(sub.attachments || []).length > 0 && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const first = sub.attachments![0];
                                    const rec = await getReceiptBlob(first.id);
                                    if (rec?.data) {
                                      window.open(rec.data, '_blank', 'noopener,noreferrer');
                                    }
                                  }}
                                  className="px-2 py-1 bg-cyan-950/70 text-cyan-300 border border-cyan-800 rounded-lg text-[10px] font-semibold"
                                >
                                  View
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCycleSubStatus(group.id, sub)}
                                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                                  state.status === 'PAID'
                                    ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                                    : state.status === 'PASSED'
                                      ? 'bg-slate-800 text-amber-300 border-amber-700/60'
                                      : 'bg-amber-950 text-amber-300 border-amber-700'
                                }`}
                                title="Click to toggle Paid / Pending / Skip"
                              >
                                {state.status === 'PAID' ? (
                                  <CheckCircle2 className="h-3 w-3" />
                                ) : (
                                  <Clock className="h-3 w-3" />
                                )}
                                <span>{state.status === 'PASSED' ? 'SKIP' : state.status}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenSubModal(group.id, sub)}
                                className="p-1 text-slate-400 hover:text-white rounded"
                                title="Edit Breakdown"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSubItem(group.id, sub)}
                                className="p-1 text-rose-400 hover:text-rose-300 rounded"
                                title="Delete Breakdown"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add/Edit Recipient Group Modal */}
      {isGroupModalOpen && editingGroup && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveGroup}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-lg space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Building2 className="h-4 w-4 text-purple-400" />
                <span>Recipient Account Details</span>
              </div>
              <button type="button" onClick={() => setIsGroupModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Recipient / Account Name *</label>
                <input
                  value={editingGroup.coordinatorName}
                  onChange={e => setEditingGroup({ ...editingGroup, coordinatorName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Phone / Wallet No</label>
                <input
                  value={editingGroup.phone}
                  onChange={e => setEditingGroup({ ...editingGroup, phone: e.target.value })}
                  placeholder="e.g. 03165777490"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">WhatsApp Number (for challans/receipts)</label>
                <input
                  value={editingGroup.whatsappNumber || ''}
                  onChange={e => setEditingGroup({ ...editingGroup, whatsappNumber: e.target.value })}
                  placeholder="e.g. +92 316 5777490"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Bank / Wallet (e.g. EasyPaisa, Al Habib)</label>
                <input
                  value={editingGroup.bankOrWalletName || ''}
                  onChange={e => setEditingGroup({ ...editingGroup, bankOrWalletName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Account No / IBAN / Tag</label>
                <input
                  value={editingGroup.accountNumberOrIban || ''}
                  onChange={e => setEditingGroup({ ...editingGroup, accountNumberOrIban: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Notes</label>
              <input
                value={editingGroup.notes || ''}
                onChange={e => setEditingGroup({ ...editingGroup, notes: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsGroupModalOpen(false)}
                className="px-3 py-1.5 text-xs bg-slate-800 text-slate-300 rounded-xl"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl">
                Save Account
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add/Edit Breakdown Row Modal */}
      {subModalGroupId && editingSubItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveSubItem}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <GraduationCap className="h-4 w-4 text-cyan-400" />
                <span>Breakdown / Student Fee Details</span>
              </div>
              <button type="button" onClick={() => setSubModalGroupId(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Student / Beneficiary Name *</label>
                <input
                  value={editingSubItem.studentName}
                  onChange={e => setEditingSubItem({ ...editingSubItem, studentName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Father Name (s/o or d/o)</label>
                <input
                  value={editingSubItem.fatherName || ''}
                  onChange={e => setEditingSubItem({ ...editingSubItem, fatherName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Monthly Amount (PKR)</label>
                <input
                  type="number"
                  value={editingSubItem.defaultAmount}
                  onChange={e => setEditingSubItem({ ...editingSubItem, defaultAmount: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Sub-Category</label>
                <input
                  value={editingSubItem.subCategory}
                  onChange={e => setEditingSubItem({ ...editingSubItem, subCategory: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] text-slate-400 block mb-1">School / College Full Name</label>
                <input
                  value={editingSubItem.schoolName || ''}
                  onChange={e => setEditingSubItem({ ...editingSubItem, schoolName: e.target.value })}
                  placeholder="e.g. Uswa Public School & College Nagar Khas"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Class</label>
                <input
                  value={editingSubItem.className || ''}
                  onChange={e => setEditingSubItem({ ...editingSubItem, className: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Roll No / GR No</label>
                <input
                  value={editingSubItem.rollOrGrNo || ''}
                  onChange={e => setEditingSubItem({ ...editingSubItem, rollOrGrNo: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Online Pay Account / 1Bill</label>
                <input
                  value={editingSubItem.onlinePayAccount || ''}
                  onChange={e => setEditingSubItem({ ...editingSubItem, onlinePayAccount: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Invoice / Challan No &amp; Due Date</label>
                <input
                  value={editingSubItem.invoiceId || ''}
                  onChange={e => setEditingSubItem({ ...editingSubItem, invoiceId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSubModalGroupId(null)}
                className="px-3 py-1.5 text-xs bg-slate-800 text-slate-300 rounded-xl"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl">
                Save Breakdown
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Connect Existing Paid Transaction Modal */}
      {connectGroup && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Link2 className="h-4 w-4 text-cyan-400" />
                <span>Connect Paid Transaction &rarr; {connectGroup.coordinatorName}</span>
              </div>
              <button type="button" onClick={() => setConnectGroup(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Select an already-paid transfer from your ledger (no duplicate transaction will be created), then choose which breakdown rows it covers for <span className="text-white font-semibold">{selectedMonth}</span>.
            </p>

            <div>
              <input
                value={connectTxSearch}
                onChange={e => setConnectTxSearch(e.target.value)}
                placeholder="Filter transactions by amount, recipient, Raast ID..."
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white mb-2"
              />
              <div className="max-h-44 overflow-y-auto space-y-1 border border-slate-800 rounded-xl p-2 bg-slate-950/60">
                {monthTxs
                  .filter(t => {
                    const q = connectTxSearch.trim().toLowerCase();
                    if (!q) return true;
                    return `${t.merchantOrRecipient || ''} ${t.description || ''} ${t.rawSms || ''} ${t.amount}`
                      .toLowerCase()
                      .includes(q);
                  })
                  .map(tx => (
                    <label
                      key={tx.id}
                      className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs ${
                        selectedTxId === tx.id ? 'bg-cyan-950/70 border border-cyan-700' : 'hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="connectTx"
                          checked={selectedTxId === tx.id}
                          onChange={() => setSelectedTxId(tx.id)}
                        />
                        <div>
                          <div className="text-white font-semibold">
                            {tx.merchantOrRecipient || tx.category}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {formatDatePretty(tx.date)} • {tx.description || tx.rawSms?.slice(0, 60)}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono font-bold text-cyan-300">
                        {tx.amount.toLocaleString()} {tx.currency}
                      </span>
                    </label>
                  ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-slate-300 mb-1.5">Breakdown Rows Covered:</div>
              <div className="max-h-44 overflow-y-auto space-y-1 border border-slate-800 rounded-xl p-2 bg-slate-950/60">
                {(connectGroup.subItems || []).map(sub => {
                  const checked = selectedSubIds.has(sub.id);
                  return (
                    <label
                      key={sub.id}
                      className="flex items-center justify-between p-1.5 rounded hover:bg-slate-800/50 cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedSubIds(prev => {
                              const next = new Set(prev);
                              if (next.has(sub.id)) next.delete(sub.id);
                              else next.add(sub.id);
                              return next;
                            });
                          }}
                        />
                        <span className="text-white">{sub.studentName}</span>
                      </div>
                      <span className="font-mono text-slate-300">PKR {sub.defaultAmount.toLocaleString()}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConnectGroup(null)}
                className="px-3 py-1.5 text-xs bg-slate-800 text-slate-300 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmConnectTx}
                className="px-4 py-1.5 text-xs bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl"
              >
                Connect Transaction
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
