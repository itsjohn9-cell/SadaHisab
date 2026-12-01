import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Plus,
  Pencil,
  Trash2,
  X,
  Search,
  Check,
  ShieldCheck
} from 'lucide-react';
import { Account, CardMapping, Currency } from '../types';
import { db, deleteCardMapping, upsertCardMapping } from '../db/db';
import { formatCurrency } from '../utils/formatters';

interface CardRegistryModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  initialFilterLast4?: string;
}

export const CardRegistryModal: React.FC<CardRegistryModalProps> = ({
  isOpen,
  onClose,
  accounts,
  initialFilterLast4
}) => {
  const [cards, setCards] = useState<CardMapping[]>([]);
  const [search, setSearch] = useState(initialFilterLast4 || '');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | 'AED' | 'PKR' | 'GBP' | 'USD'>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CARD' | 'BANK' | 'OTHER'>('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // Form state
  const [entryType, setEntryType] = useState<'CARD' | 'BANK' | 'OTHER'>('CARD');
  const [last4, setLast4] = useState('');
  const [cardName, setCardName] = useState('');
  const [bankName, setBankName] = useState('');
  const [holderLabel, setHolderLabel] = useState('Primary');
  const [cardKind, setCardKind] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [network, setNetwork] = useState<'VISA' | 'MASTERCARD' | 'PAYPAK' | 'OTHER'>('VISA');
  const [currency, setCurrency] = useState<Currency>('AED');
  const [accountId, setAccountId] = useState('');
  const [availableLimitInput, setAvailableLimitInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingDeleteCard, setPendingDeleteCard] = useState<CardMapping | null>(null);
  const [reassignCardId, setReassignCardId] = useState<string>('');

  const loadCards = async () => {
    const list = await db.card_mappings.toArray();
    list.sort((a, b) => {
      if (a.currency !== b.currency) return a.currency.localeCompare(b.currency);
      return a.cardName.localeCompare(b.cardName);
    });
    setCards(list);
  };

  useEffect(() => {
    if (isOpen) {
      loadCards();
      if (initialFilterLast4) setSearch(initialFilterLast4);
    }
  }, [isOpen, initialFilterLast4]);

  const accountMap = useMemo(() => {
    const m = new Map<string, Account>();
    for (const acc of accounts) m.set(acc.id, acc);
    return m;
  }, [accounts]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter(c => {
      if (currencyFilter !== 'ALL' && c.currency !== currencyFilter) return false;
      const resolvedType = c.entryType || 'CARD';
      if (typeFilter !== 'ALL' && resolvedType !== typeFilter) return false;
      if (!q) return true;
      const accName = accountMap.get(c.accountId)?.name.toLowerCase() || '';
      return (
        c.last4.includes(q) ||
        c.cardName.toLowerCase().includes(q) ||
        (c.bankName || '').toLowerCase().includes(q) ||
        (c.holderLabel || '').toLowerCase().includes(q) ||
        accName.includes(q)
      );
    });
  }, [cards, search, currencyFilter, typeFilter, accountMap]);

  const unmappedAccounts = useMemo(() => {
    const mappedAccIds = new Set(cards.map(c => c.accountId));
    const q = search.trim().toLowerCase();
    return accounts.filter(acc => {
      if (mappedAccIds.has(acc.id)) return false;
      if (currencyFilter !== 'ALL' && acc.currency !== currencyFilter) return false;
      const isBankOrCC = acc.type === 'BANK' || acc.type === 'CREDIT_CARD';
      if (typeFilter === 'CARD' && acc.type !== 'CREDIT_CARD') return false;
      if (typeFilter === 'BANK' && acc.type !== 'BANK') return false;
      if (typeFilter === 'OTHER' && isBankOrCC) return false;
      if (!q) return true;
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.currency.toLowerCase().includes(q) ||
        acc.type.toLowerCase().includes(q)
      );
    });
  }, [accounts, cards, search, currencyFilter, typeFilter]);

  const counts = useMemo(() => {
    const mappedAccIds = new Set(cards.map(c => c.accountId));
    const cardCount = cards.filter(c => (c.entryType || 'CARD') === 'CARD').length;
    const bankMappedCount = cards.filter(c => c.entryType === 'BANK').length;
    const bankUnmappedCount = accounts.filter(a => a.type === 'BANK' && !mappedAccIds.has(a.id)).length;
    const otherMappedCount = cards.filter(c => c.entryType === 'OTHER').length;
    const otherUnmappedCount = accounts.filter(a => a.type !== 'BANK' && a.type !== 'CREDIT_CARD' && !mappedAccIds.has(a.id)).length;
    return {
      all: cards.length + bankUnmappedCount + otherUnmappedCount,
      card: cardCount,
      bank: bankMappedCount + bankUnmappedCount,
      other: otherMappedCount + otherUnmappedCount
    };
  }, [cards, accounts]);

  if (!isOpen) return null;

  const startAddForAccount = (acc: Account) => {
    setIsAdding(true);
    setEditingId(null);
    setErrorMsg(null);
    setEntryType(acc.type === 'CREDIT_CARD' ? 'CARD' : acc.type === 'BANK' ? 'BANK' : 'OTHER');
    setLast4(acc.cardLast4 || '');
    setCardName(acc.name);
    setBankName(acc.name.split('-')[0]?.trim() || '');
    setHolderLabel('Primary');
    setCardKind(acc.type === 'CREDIT_CARD' ? 'CREDIT' : 'DEBIT');
    setNetwork('VISA');
    setCurrency(acc.currency);
    setAvailableLimitInput('');
    setAccountId(acc.id);
  };

  const startAdd = () => {
    setIsAdding(true);
    setEditingId(null);
    setErrorMsg(null);
    setEntryType('CARD');
    setLast4(initialFilterLast4 || '');
    setCardName('');
    setBankName('');
    setHolderLabel('Primary');
    setCardKind('CREDIT');
    setNetwork('VISA');
    setCurrency('AED');
    setAvailableLimitInput('');
    const defaultAcc =
      accounts.find(a => a.type === 'CREDIT_CARD' || a.type === 'BANK')?.id || accounts[0]?.id || '';
    setAccountId(defaultAcc);
  };

  const startEdit = (card: CardMapping) => {
    setIsAdding(false);
    setEditingId(card.id);
    setErrorMsg(null);
    setEntryType(card.entryType || 'CARD');
    setLast4(card.last4);
    setCardName(card.cardName);
    setBankName(card.bankName || '');
    setHolderLabel(card.holderLabel || 'Primary');
    setCardKind(card.cardKind || 'CREDIT');
    setNetwork(card.network || 'VISA');
    setCurrency(card.currency);
    setAccountId(card.accountId);
    setAvailableLimitInput(
      typeof card.availableLimit === 'number' ? String(card.availableLimit) : ''
    );
  };

  const cancelForm = () => {
    setIsAdding(false);
    setEditingId(null);
    setErrorMsg(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLast4 = last4.replace(/\D/g, '').slice(-4);
    if (cleanLast4.length !== 4) {
      setErrorMsg('Please enter the exact 4 digits on the card.');
      return;
    }
    if (!cardName.trim()) {
      setErrorMsg('Please enter a card name (e.g. Emirates NBD Noon One Visa).');
      return;
    }
    if (!accountId) {
      setErrorMsg('Please select the linked ledger account.');
      return;
    }

    const parsedLimit = availableLimitInput.trim() !== '' ? parseFloat(availableLimitInput) : undefined;
    await upsertCardMapping({
      id: editingId || undefined,
      last4: cleanLast4,
      entryType,
      cardName: cardName.trim(),
      bankName: bankName.trim() || undefined,
      holderLabel: holderLabel.trim() || 'Primary',
      cardKind: entryType === 'CARD' ? cardKind : undefined,
      network: entryType === 'CARD' ? network : undefined,
      currency,
      accountId,
      availableLimit: typeof parsedLimit === 'number' && Number.isFinite(parsedLimit) && parsedLimit >= 0 ? parsedLimit : undefined,
      availableLimitCurrency: typeof parsedLimit === 'number' && Number.isFinite(parsedLimit) ? currency : undefined,
      limitUpdatedAt: typeof parsedLimit === 'number' && Number.isFinite(parsedLimit) ? new Date().toISOString() : undefined
    });

    await loadCards();
    cancelForm();
  };

  const handleDelete = (id: string) => {
    const target = cards.find(c => c.id === id);
    if (!target) return;
    const other = cards.find(c => c.id !== id);
    setReassignCardId(other?.id || '');
    setPendingDeleteCard(target);
  };

  const confirmDeleteCard = async () => {
    if (!pendingDeleteCard) return;
    if (reassignCardId && typeof pendingDeleteCard.availableLimit === 'number') {
      const destCard = cards.find(c => c.id === reassignCardId);
      if (destCard && typeof destCard.availableLimit !== 'number') {
        await upsertCardMapping({
          ...destCard,
          availableLimit: pendingDeleteCard.availableLimit,
          availableLimitCurrency: pendingDeleteCard.availableLimitCurrency || pendingDeleteCard.currency,
          limitUpdatedAt: pendingDeleteCard.limitUpdatedAt
        });
      }
    }
    await deleteCardMapping(pendingDeleteCard.id);
    setPendingDeleteCard(null);
    await loadCards();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-900/95 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-cyan-950/70 rounded-xl border border-cyan-800/60">
              <CreditCard className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-white flex items-center space-x-2">
                <span>Cards &amp; Accounts Registry</span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 font-semibold">
                  {cards.length}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Auto-matches SMS alerts by last 4 digits (Cards, Bank Accounts, or Others) to your ledger.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-800/80 bg-slate-950/60 flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between shrink-0">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by last 4 digits, card name, holder, or bank..."
              className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `All Types (${counts.all})` },
                  { id: 'CARD', label: `Cards (${counts.card})` },
                  { id: 'BANK', label: `Banks (${counts.bank})` },
                  { id: 'OTHER', label: `Others (${counts.other})` }
                ] as const
              ).map(tf => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTypeFilter(tf.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    typeFilter === tf.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: 'All Currencies' },
                    { id: 'AED', label: 'AED' },
                    { id: 'PKR', label: 'PKR' },
                    { id: 'GBP', label: 'GBP' },
                    { id: 'USD', label: 'USD' }
                  ] as const
                ).map(cur => (
                  <button
                    key={cur.id}
                    type="button"
                    onClick={() => setCurrencyFilter(cur.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                      currencyFilter === cur.id
                        ? 'bg-cyan-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {cur.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={startAdd}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center space-x-1 transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Entry</span>
              </button>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3">
          {(isAdding || editingId) && (
            <form
              onSubmit={handleSave}
              className="bg-slate-950 border border-cyan-800/60 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  {editingId ? 'Edit Card Mapping' : 'Add New Card'}
                </h4>
                <button
                  type="button"
                  onClick={cancelForm}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>

              {errorMsg && (
                <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800/60 rounded-lg px-3 py-2">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-700 text-xs font-semibold">
                {(
                  [
                    { id: 'CARD', label: 'Card (Credit/Debit)' },
                    { id: 'BANK', label: 'Bank Account' },
                    { id: 'OTHER', label: 'Others / Wallet' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEntryType(opt.id)}
                    className={`py-1.5 rounded-lg transition ${
                      entryType === opt.id
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Last 4 Digits *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={last4}
                    onChange={e => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder={entryType === 'BANK' ? '2488' : '4805'}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-slate-400 block mb-1">
                    {entryType === 'BANK' ? 'Bank Account Name *' : entryType === 'OTHER' ? 'Label / Name *' : 'Proper Card Name *'}
                  </label>
                  <input
                    type="text"
                    value={cardName}
                    onChange={e => setCardName(e.target.value)}
                    placeholder={entryType === 'BANK' ? 'Al Habib Savings PKR' : 'Emirates NBD Noon One Visa'}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Holder / Label</label>
                  <input
                    type="text"
                    value={holderLabel}
                    onChange={e => setHolderLabel(e.target.value)}
                    placeholder="Primary / Wife / Dad"
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Card Type</label>
                  <select
                    value={cardKind}
                    onChange={e => setCardKind(e.target.value as 'CREDIT' | 'DEBIT')}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  >
                    <option value="CREDIT">Credit Card</option>
                    <option value="DEBIT">Debit Card</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Network</label>
                  <select
                    value={network}
                    onChange={e =>
                      setNetwork(e.target.value as 'VISA' | 'MASTERCARD' | 'PAYPAK' | 'OTHER')
                    }
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  >
                    <option value="VISA">Visa</option>
                    <option value="MASTERCARD">Mastercard</option>
                    <option value="PAYPAK">PayPak</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Currency</label>
                  <select
                    value={currency}
                    onChange={e => setCurrency(e.target.value as Currency)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  >
                    <option value="AED">AED</option>
                    <option value="PKR">PKR</option>
                    <option value="USD">USD</option>
                    <option value="GBP">GBP</option>
                    <option value="SAR">SAR</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Bank Name (optional)</label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={e => setBankName(e.target.value)}
                    placeholder="Emirates NBD / ADCB / Mashreq"
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Linked Ledger Account *</label>
                  <select
                    value={accountId}
                    onChange={e => setAccountId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                  >
                    {accounts.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.currency})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Available Limit (optional)</label>
                  <input
                    type="number"
                    step="any"
                    value={availableLimitInput}
                    onChange={e => setAvailableLimitInput(e.target.value)}
                    placeholder="Auto-filled from SMS"
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition"
                >
                  <Check className="h-4 w-4" />
                  <span>{editingId ? 'Save Changes' : 'Add Card to Registry'}</span>
                </button>
              </div>
            </form>
          )}

          {filteredCards.length === 0 && unmappedAccounts.length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-xs">
              No matching entries found. Click <strong>Add Entry</strong> to register a new card, bank, or other suffix.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredCards.map(card => {
                const linkedAcc = accountMap.get(card.accountId);
                return (
                  <div
                    key={card.id}
                    className="bg-slate-950/75 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60">
                          *{card.last4}
                        </span>
                        <span className="text-sm font-semibold text-white truncate">
                          {card.cardName}
                        </span>
                        {card.holderLabel && card.holderLabel !== 'Primary' && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-950/80 text-amber-300 border border-amber-800/50 font-medium">
                            {card.holderLabel}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-400">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-semibold">
                          {card.entryType === 'BANK' ? 'BANK' : card.entryType === 'OTHER' ? 'OTHER' : 'CARD'}
                        </span>
                        <span className="text-emerald-400 font-semibold">{card.currency}</span>
                        {(!card.entryType || card.entryType === 'CARD') && (
                          <span>{card.cardKind === 'DEBIT' ? 'Debit' : 'Credit'}</span>
                        )}
                        {card.network && <span>{card.network}</span>}
                        <span className="flex items-center space-x-1 text-slate-300">
                          <ShieldCheck className="h-3 w-3 text-emerald-400" />
                          <span>
                            Account: <strong>{linkedAcc?.name || card.accountId}</strong>
                          </span>
                        </span>
                        {typeof card.availableLimit === 'number' && (
                          <span className="font-mono text-cyan-300 bg-cyan-950/60 px-1.5 py-0.5 rounded border border-cyan-800/50">
                            Avail Limit: {formatCurrency(card.availableLimit, card.availableLimitCurrency || card.currency)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center space-x-1.5 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => startEdit(card)}
                        className="p-1.5 text-slate-400 hover:text-cyan-300 hover:bg-slate-800 rounded-lg transition"
                        title="Edit card"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(card.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition"
                        title="Delete card"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {unmappedAccounts.length > 0 && (
                <div className="pt-2 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                    Accounts Without Last-4 SMS Suffix ({unmappedAccounts.length})
                  </div>
                  {unmappedAccounts.map(acc => (
                    <div
                      key={acc.id}
                      className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                            {acc.type.replace('_', ' ')}
                          </span>
                          <span className="text-sm font-semibold text-white truncate">
                            {acc.name}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">
                            {acc.currency}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 font-mono">
                          Balance: {formatCurrency(acc.currentBalance || 0, acc.currency)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => startAddForAccount(acc)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-700/60 text-xs font-bold shrink-0 transition"
                      >
                        + Link Last-4
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {pendingDeleteCard && (
          <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-sm w-full p-4 space-y-3 shadow-2xl">
              <h4 className="text-sm font-bold text-white">
                Remove *{pendingDeleteCard.last4} ({pendingDeleteCard.cardName})?
              </h4>
              <p className="text-xs text-slate-400">
                Optionally transfer any captured limit or select a replacement card before removing this suffix:
              </p>
              <select
                value={reassignCardId}
                onChange={e => setReassignCardId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
              >
                <option value="">No replacement (remove only)</option>
                {cards
                  .filter(c => c.id !== pendingDeleteCard.id)
                  .map(c => (
                    <option key={c.id} value={c.id}>
                      *{c.last4} — {c.cardName} ({c.currency})
                    </option>
                  ))}
              </select>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDeleteCard(null)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteCard}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs text-white font-bold"
                >
                  Confirm Remove
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
