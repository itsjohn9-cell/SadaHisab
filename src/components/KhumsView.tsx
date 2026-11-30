import React, { useState, useEffect, useMemo } from 'react';
import { KhumsSnapshot, Account, Transaction, FXRate, DisplayCurrency, Currency } from '../types';
import { formatCurrency, formatCurrencyMasked, formatDatePretty } from '../utils/formatters';
import {
  computeKhums,
  generateKhumsDraftFromAccounts,
  getKhumsPayablePKR,
  getKhumsRemainingPKR,
  recordKhumsPayment,
  saveKhumsSnapshot
} from '../services/khumsEngine';
import {
  convertBetweenCurrencies,
  convertCurrencySync,
  getSupportedEntryCurrencies
} from '../services/fxService';
import {
  Scale,
  Lock,
  Unlock,
  Sparkles,
  History,
  CheckCircle2,
  AlertCircle,
  Save,
  HandCoins
} from 'lucide-react';

interface KhumsViewProps {
  khumsSnapshots: KhumsSnapshot[];
  accounts: Account[];
  transactions: Transaction[];
  fxRates: FXRate[];
  primaryCurrency: DisplayCurrency;
  onRefreshData: () => void;
  isPrivacyMasked?: boolean;
  focusPaySection?: boolean;
}

export const KhumsView: React.FC<KhumsViewProps> = ({
  khumsSnapshots,
  accounts,
  transactions,
  fxRates,
  primaryCurrency,
  onRefreshData,
  isPrivacyMasked = false,
  focusPaySection = false
}) => {
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [totalSavingsPKR, setTotalSavingsPKR] = useState<number>(0);
  const [unusedConsumables20PctPKR, setUnusedConsumables20PctPKR] = useState<number>(0);
  const [newUnusedItems25PctPKR, setNewUnusedItems25PctPKR] = useState<number>(0);
  const [householdLeftPKR, setHouseholdLeftPKR] = useState<number>(0);
  const [loansGivenReceivablesPKR, setLoansGivenReceivablesPKR] = useState<number>(0);
  const [wifeAndCustodialSubtractPKR, setWifeAndCustodialSubtractPKR] = useState<number>(0);
  const [pendingLiabilitiesCCSubtractPKR, setPendingLiabilitiesCCSubtractPKR] = useState<number>(0);
  const [priorYearKhumsedCapitalPKR, setPriorYearKhumsedCapitalPKR] = useState<number>(0);
  const [extraVoluntaryPKR, setExtraVoluntaryPKR] = useState<number>(0);
  const [khumsPaidPKR, setKhumsPaidPKR] = useState<number>(0);
  const [notes, setNotes] = useState<string>('');
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  // Payment form state
  const [payAmount, setPayAmount] = useState<string>('');
  const [payCurrency, setPayCurrency] = useState<Currency>('PKR');
  const [payAccountId, setPayAccountId] = useState<string>('al-habib-pkr');
  const [payRecipient, setPayRecipient] = useState<string>('Al Qaim');
  const [payDate, setPayDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [payNotes, setPayNotes] = useState<string>('');
  const [payAccountPreview, setPayAccountPreview] = useState<number>(0);
  const [isPaying, setIsPaying] = useState<boolean>(false);

  const supportedCurrencies = useMemo(() => getSupportedEntryCurrencies(), []);

  useEffect(() => {
    const preferred =
      accounts.find(a => a.id === 'al-habib-pkr') ||
      accounts.find(a => a.currentBalance > 0) ||
      accounts[0];
    if (preferred && !accounts.some(a => a.id === payAccountId)) {
      setPayAccountId(preferred.id);
    }
  }, [accounts, payAccountId]);

  const selectedPayAccount = accounts.find(a => a.id === payAccountId);

  useEffect(() => {
    let cancelled = false;
    async function calc() {
      const val = parseFloat(payAmount);
      if (!selectedPayAccount || isNaN(val) || val <= 0) {
        if (!cancelled) setPayAccountPreview(0);
        return;
      }
      const res = await convertBetweenCurrencies(val, payCurrency, selectedPayAccount.currency);
      if (!cancelled) setPayAccountPreview(res.convertedAmount);
    }
    calc();
    return () => {
      cancelled = true;
    };
  }, [payAmount, payCurrency, selectedPayAccount]);

  const toDisplay = (amountPKR: number) =>
    convertCurrencySync(amountPKR, 'PKR', primaryCurrency, fxRates);

  const availableYears = useMemo(() => {
    const yrs = new Set(khumsSnapshots.map(s => s.year));
    yrs.add(2026);
    return Array.from(yrs).sort((a, b) => a - b);
  }, [khumsSnapshots]);

  useEffect(() => {
    const existing = khumsSnapshots.find(s => s.year === selectedYear);
    if (existing) {
      setTotalSavingsPKR(existing.totalSavingsPKR || 0);
      setUnusedConsumables20PctPKR(existing.unusedConsumables20PctPKR || 0);
      setNewUnusedItems25PctPKR(existing.newUnusedItems25PctPKR || 0);
      setHouseholdLeftPKR(existing.householdLeftPKR || 0);
      setLoansGivenReceivablesPKR(existing.loansGivenReceivablesPKR || 0);
      setWifeAndCustodialSubtractPKR(existing.wifeAndCustodialSubtractPKR || 0);
      setPendingLiabilitiesCCSubtractPKR(existing.pendingLiabilitiesCCSubtractPKR || 0);
      setPriorYearKhumsedCapitalPKR(existing.priorYearKhumsedCapitalPKR || 0);
      setExtraVoluntaryPKR(existing.extraVoluntaryPKR || 0);
      setKhumsPaidPKR(existing.khumsPaidPKR || 0);
      setNotes(existing.notes || '');
      setIsLocked(Boolean(existing.isLocked));
    } else {
      handleAutoDraftFromAccounts(selectedYear, false);
    }
  }, [selectedYear, khumsSnapshots]);

  const handleAutoDraftFromAccounts = async (year: number, forceRefresh = true) => {
    const draft = await generateKhumsDraftFromAccounts(year, forceRefresh);
    setTotalSavingsPKR(draft.totalSavingsPKR);
    setUnusedConsumables20PctPKR(draft.unusedConsumables20PctPKR);
    setNewUnusedItems25PctPKR(draft.newUnusedItems25PctPKR);
    setHouseholdLeftPKR(draft.householdLeftPKR || 0);
    setLoansGivenReceivablesPKR(draft.loansGivenReceivablesPKR);
    setWifeAndCustodialSubtractPKR(draft.wifeAndCustodialSubtractPKR);
    setPendingLiabilitiesCCSubtractPKR(draft.pendingLiabilitiesCCSubtractPKR);
    setPriorYearKhumsedCapitalPKR(draft.priorYearKhumsedCapitalPKR);
    setExtraVoluntaryPKR(draft.extraVoluntaryPKR);
    setKhumsPaidPKR(draft.khumsPaidPKR || 0);
    setNotes(draft.notes || `Calculated Nov 30 ${year} snapshot`);
    setIsLocked(Boolean(draft.isLocked));
  };

  const currentCalculation = useMemo(() => {
    return computeKhums({
      year: selectedYear,
      cutoffDate: `${selectedYear}-11-30`,
      totalSavingsPKR,
      unusedConsumables20PctPKR,
      newUnusedItems25PctPKR,
      householdLeftPKR,
      loansGivenReceivablesPKR,
      wifeAndCustodialSubtractPKR,
      pendingLiabilitiesCCSubtractPKR,
      priorYearKhumsedCapitalPKR,
      extraVoluntaryPKR,
      khumsPaidPKR,
      isLocked,
      notes
    });
  }, [
    selectedYear,
    totalSavingsPKR,
    unusedConsumables20PctPKR,
    newUnusedItems25PctPKR,
    householdLeftPKR,
    loansGivenReceivablesPKR,
    wifeAndCustodialSubtractPKR,
    pendingLiabilitiesCCSubtractPKR,
    priorYearKhumsedCapitalPKR,
    extraVoluntaryPKR,
    khumsPaidPKR,
    isLocked,
    notes
  ]);

  const totalPayablePKR = getKhumsPayablePKR(currentCalculation);
  const remainingPKR = getKhumsRemainingPKR(currentCalculation);
  const paidPct = totalPayablePKR > 0 ? Math.min(100, (khumsPaidPKR / totalPayablePKR) * 100) : 100;

  const totalAssetsSum =
    totalSavingsPKR +
    unusedConsumables20PctPKR +
    newUnusedItems25PctPKR +
    householdLeftPKR +
    loansGivenReceivablesPKR;
  const totalDeductionsSum =
    wifeAndCustodialSubtractPKR + pendingLiabilitiesCCSubtractPKR + priorYearKhumsedCapitalPKR;

  const khumsPaymentLogs = useMemo(() => {
    return transactions
      .filter(
        t =>
          t.type === 'EXPENSE' &&
          (t.category || '').toLowerCase() === 'khums' &&
          (t.billingMonth?.startsWith(String(selectedYear)) || t.date?.startsWith(String(selectedYear)))
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, selectedYear]);

  const handleLockSnapshot = async (lockState: boolean) => {
    const snapshotToSave: KhumsSnapshot = {
      ...currentCalculation,
      isLocked: lockState
    };
    await saveKhumsSnapshot(snapshotToSave);
    setIsLocked(lockState);
    setSaveSuccessMessage(
      lockState
        ? `Snapshot for Nov 30, ${selectedYear} locked.`
        : `Saved Nov 30, ${selectedYear} Khums snapshot.`
    );
    setTimeout(() => setSaveSuccessMessage(null), 4000);
    onRefreshData();
  };

  const handleRecordKhumsPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(payAmount);
    if (isNaN(amt) || amt <= 0 || !payAccountId) return;

    setIsPaying(true);
    try {
      // Save current draft inputs first so payable matches what user sees
      await saveKhumsSnapshot(currentCalculation);
      const res = await recordKhumsPayment({
        year: selectedYear,
        amount: amt,
        inputCurrency: payCurrency,
        accountId: payAccountId,
        recipient: payRecipient.trim() || 'Khums',
        date: payDate,
        notes: payNotes
      });
      setPayAmount('');
      setPayNotes('');
      setSaveSuccessMessage(
        `Paid ${formatCurrency(res.accountAmount, res.accountCurrency)} (${formatCurrency(
          res.amountPKR,
          'PKR'
        )}) from ${selectedPayAccount?.name}. Remaining ${selectedYear} Khums: ${formatCurrency(
          res.remainingPKR,
          'PKR'
        )}`
      );
      setTimeout(() => setSaveSuccessMessage(null), 6000);
      onRefreshData();
    } finally {
      setIsPaying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Year Picker */}
      <div className="bg-gradient-to-r from-purple-950/50 via-slate-900 to-slate-900 border border-purple-800/40 rounded-2xl p-5 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start space-x-3">
            <div className="h-11 w-11 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400 shrink-0">
              <Scale className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">Khums {selectedYear} &amp; Payment Tracker</h3>
              <p className="text-xs text-purple-200/80 mt-1">
                Synced with your Khums sheet (2016–2026). Pay in installments from any account and track remaining due until zero.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
            {availableYears.map(y => (
              <button
                key={y}
                onClick={() => setSelectedYear(y)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  selectedYear === y
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {y}
              </button>
            ))}
          </div>
        </div>

        {saveSuccessMessage && (
          <div className="mt-4 p-3 bg-emerald-950/80 border border-emerald-800 text-emerald-300 rounded-xl text-xs font-semibold flex items-center space-x-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{saveSuccessMessage}</span>
          </div>
        )}
      </div>

      {/* Pending / Remaining Khums Status + Pay Khums Form */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-3 gap-6 ${
          focusPaySection ? 'ring-2 ring-purple-500/50 rounded-2xl p-1' : ''
        }`}
      >
        {/* Remaining Progress & Summary */}
        <div className="bg-slate-900/90 border border-purple-800/40 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-purple-300">
              {selectedYear} Payment Status
            </span>
            {remainingPKR > 0 ? (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1">
                <AlertCircle className="h-3 w-3" />
                <span>Pending</span>
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
                Cleared
              </span>
            )}
          </div>

          <div>
            <div className="text-xs text-slate-400">Remaining Khums Due</div>
            <div className="text-3xl font-black font-mono text-purple-300 mt-1">
              {formatCurrencyMasked(toDisplay(remainingPKR), primaryCurrency, isPrivacyMasked)}
            </div>
            {primaryCurrency !== 'PKR' && (
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                {formatCurrencyMasked(remainingPKR, 'PKR', isPrivacyMasked)}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono text-slate-400">
              <span>Paid: {formatCurrencyMasked(toDisplay(khumsPaidPKR), primaryCurrency, isPrivacyMasked)}</span>
              <span>{Math.round(paidPct)}%</span>
            </div>
            <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-500 to-emerald-400 transition-all duration-500"
                style={{ width: `${paidPct}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] font-mono text-slate-500">
              <span>Total Payable (20% + Extra):</span>
              <span className="text-slate-300">
                {formatCurrencyMasked(toDisplay(totalPayablePKR), primaryCurrency, isPrivacyMasked)}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800 grid grid-cols-2 gap-2 text-xs font-mono">
            <div>
              <div className="text-[10px] text-slate-400">Sahm-e-Imam (10%)</div>
              <div className="text-white font-bold">
                {formatCurrencyMasked(toDisplay(currentCalculation.khumsCalculated20PctPKR / 2), primaryCurrency, isPrivacyMasked)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Sahm-e-Sadat (10%)</div>
              <div className="text-white font-bold">
                {formatCurrencyMasked(toDisplay(currentCalculation.khumsCalculated20PctPKR / 2), primaryCurrency, isPrivacyMasked)}
              </div>
            </div>
          </div>
        </div>

        {/* Record Khums Payment & Subtract from Chosen Account */}
        <form
          onSubmit={handleRecordKhumsPayment}
          className="lg:col-span-2 bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2">
              <HandCoins className="h-5 w-5 text-emerald-400" />
              <div>
                <h4 className="text-sm font-bold text-white">Pay Khums &amp; Subtract from Account</h4>
                <p className="text-[11px] text-slate-400">
                  Example: Pay 200 PKR from Al Habib - Rs to Al Qaim — deducts from Al Habib and reduces Remaining Khums.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="text-xs text-slate-400">Amount Paid</label>
              <input
                type="number"
                step="any"
                required
                placeholder="e.g. 200 or 50000"
                value={payAmount}
                onChange={e => setPayAmount(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-base font-mono font-bold text-white focus:outline-none focus:border-purple-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">Currency</label>
              <select
                value={payCurrency}
                onChange={e => setPayCurrency(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white"
              >
                {supportedCurrencies.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400">Subtract From Account</label>
              <select
                value={payAccountId}
                onChange={e => setPayAccountId(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              >
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400">Paid To / Recipient</label>
              <input
                type="text"
                value={payRecipient}
                onChange={e => setPayRecipient(e.target.value)}
                placeholder="Al Qaim, Al Hujjat, Najafyia.org..."
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {['Al Qaim', 'Al Hujjat', 'Najafyia.org', 'Ijazah / Local'].map(org => (
                <button
                  key={org}
                  type="button"
                  onClick={() => setPayRecipient(org)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                    payRecipient === org
                      ? 'bg-purple-600 text-white'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {org}
                </button>
              ))}
            </div>
            <input
              type="date"
              value={payDate}
              onChange={e => setPayDate(e.target.value)}
              className="px-2.5 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="text-xs text-slate-400 font-mono">
              {selectedPayAccount && parseFloat(payAmount) > 0 ? (
                <span>
                  Will subtract{' '}
                  <strong className="text-rose-400">
                    {formatCurrency(payAccountPreview, selectedPayAccount.currency)}
                  </strong>{' '}
                  from <strong className="text-white">{selectedPayAccount.name}</strong>
                </span>
              ) : (
                <span>Enter amount to preview deduction</span>
              )}
            </div>
            <button
              type="submit"
              disabled={isPaying}
              className="px-5 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold shadow-md transition"
            >
              {isPaying ? 'Recording...' : `Record ${selectedYear} Khums Payment`}
            </button>
          </div>
        </form>
      </div>

      {/* Logged Payments for Selected Year */}
      {khumsPaymentLogs.length > 0 && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-3">
          <h4 className="text-sm font-bold text-white">
            {selectedYear} Khums Payments Logged ({khumsPaymentLogs.length})
          </h4>
          <div className="divide-y divide-slate-800/60 text-xs">
            {khumsPaymentLogs.map(tx => {
              const acc = accounts.find(a => a.id === tx.sourceAccountId);
              return (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-white">
                      {tx.merchantOrRecipient || 'Khums Payment'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatDatePretty(tx.date)} &bull; Subtracted from{' '}
                      <span className="text-slate-300">{acc?.name || tx.sourceAccountId}</span>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="font-bold text-rose-400">
                      -{formatCurrencyMasked(tx.amount, tx.currency, isPrivacyMasked)}
                    </div>
                    {tx.currency !== 'PKR' && (
                      <div className="text-[10px] text-slate-400">
                        ≈ {formatCurrencyMasked(tx.convertedAmountPKR, 'PKR', isPrivacyMasked)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Calculation Breakdown Inputs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider">
              1. Wealth &amp; Additions (PKR)
            </h4>
            <button
              onClick={() => handleAutoDraftFromAccounts(selectedYear, true)}
              className="flex items-center space-x-1 text-xs text-emerald-400 hover:text-emerald-300 font-semibold"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Sync from Live Accounts</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-300">Total Savings in Hand</label>
              <input
                type="number"
                step="any"
                value={totalSavingsPKR}
                onChange={e => setTotalSavingsPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">20% Items (Consumables)</label>
              <input
                type="number"
                step="any"
                value={unusedConsumables20PctPKR}
                onChange={e => setUnusedConsumables20PctPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">25% Items (Unused)</label>
              <input
                type="number"
                step="any"
                value={newUnusedItems25PctPKR}
                onChange={e => setNewUnusedItems25PctPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Household Left</label>
              <input
                type="number"
                step="any"
                value={householdLeftPKR}
                onChange={e => setHouseholdLeftPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-slate-300">Extra Loans Given (not already in Totals)</label>
              <input
                type="number"
                step="any"
                value={loansGivenReceivablesPKR}
                onChange={e => setLoansGivenReceivablesPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
          </div>

          <div className="text-right text-xs font-mono text-slate-400">
            Total Assets: <span className="text-emerald-400 font-bold">{formatCurrencyMasked(totalAssetsSum, 'PKR', isPrivacyMasked)}</span>
          </div>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider">
              2. Deductions &amp; Paid Adjustment (PKR)
            </h4>
            <button
              onClick={() => handleLockSnapshot(!isLocked)}
              className="flex items-center space-x-1 text-xs font-semibold text-purple-300 hover:text-purple-200"
            >
              {isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              <span>{isLocked ? 'Locked' : 'Unlocked'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-300">Prior Year After-Khums Capital</label>
              <input
                type="number"
                step="any"
                value={priorYearKhumsedCapitalPKR}
                onChange={e => setPriorYearKhumsedCapitalPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Wife / Custodial Deduct</label>
              <input
                type="number"
                step="any"
                value={wifeAndCustodialSubtractPKR}
                onChange={e => setWifeAndCustodialSubtractPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Pending CC / Loans Taken</label>
              <input
                type="number"
                step="any"
                value={pendingLiabilitiesCCSubtractPKR}
                onChange={e => setPendingLiabilitiesCCSubtractPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Extra Voluntary / Rounding</label>
              <input
                type="number"
                step="any"
                value={extraVoluntaryPKR}
                onChange={e => setExtraVoluntaryPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Total Paid So Far (PKR)</label>
              <input
                type="number"
                step="any"
                value={khumsPaidPKR}
                onChange={e => setKhumsPaidPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-emerald-300 font-mono"
              />
            </div>
            <div className="flex items-end">
              <button
                onClick={() => handleLockSnapshot(isLocked)}
                className="w-full flex items-center justify-center space-x-1.5 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save {selectedYear} Changes</span>
              </button>
            </div>
          </div>

          <div className="text-right text-xs font-mono text-slate-400">
            Net Khumsable:{' '}
            <span className="text-white font-bold">
              {formatCurrencyMasked(currentCalculation.netKhumsableAmountPKR, 'PKR', isPrivacyMasked)}
            </span>{' '}
            (Deductions: -{formatCurrencyMasked(totalDeductionsSum, 'PKR', isPrivacyMasked)})
          </div>
        </div>
      </div>

      {/* Historical Table (2016 - 2026) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-2">
            <History className="h-4 w-4 text-purple-400" />
            <h4 className="text-base font-bold text-white">Khums History (2016–2026)</h4>
          </div>
          <span className="text-xs text-slate-400">Tap any year to inspect or pay</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2.5 px-3">Year</th>
                <th className="py-2.5 px-3 text-right">Savings</th>
                <th className="py-2.5 px-3 text-right">Prior Capital</th>
                <th className="py-2.5 px-3 text-right">Net Khumsable</th>
                <th className="py-2.5 px-3 text-right">Payable</th>
                <th className="py-2.5 px-3 text-right text-emerald-400">Paid</th>
                <th className="py-2.5 px-3 text-right text-amber-300">Remaining</th>
                <th className="py-2.5 px-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {[...khumsSnapshots]
                .sort((a, b) => b.year - a.year)
                .map(k => {
                  const payable = getKhumsPayablePKR(k);
                  const rem = getKhumsRemainingPKR(k);
                  return (
                    <tr
                      key={k.year}
                      onClick={() => setSelectedYear(k.year)}
                      className={`hover:bg-slate-800/40 transition cursor-pointer ${
                        k.year === selectedYear ? 'bg-purple-950/30 text-white font-semibold' : 'text-slate-300'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-bold text-purple-300">{k.year}</td>
                      <td className="py-2.5 px-3 text-right">
                        {formatCurrencyMasked(toDisplay(k.totalSavingsPKR), primaryCurrency, isPrivacyMasked)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-rose-400">
                        -{formatCurrencyMasked(toDisplay(k.priorYearKhumsedCapitalPKR), primaryCurrency, isPrivacyMasked)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-white">
                        {formatCurrencyMasked(toDisplay(k.netKhumsableAmountPKR), primaryCurrency, isPrivacyMasked)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-purple-300">
                        {formatCurrencyMasked(toDisplay(payable), primaryCurrency, isPrivacyMasked)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-400">
                        {formatCurrencyMasked(toDisplay(k.khumsPaidPKR || 0), primaryCurrency, isPrivacyMasked)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-amber-300">
                        {formatCurrencyMasked(toDisplay(rem), primaryCurrency, isPrivacyMasked)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {rem > 0 && !k.isLocked ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-amber-950 text-amber-300 border border-amber-800">
                            Pending
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                            {k.isLocked ? 'Locked' : 'Paid'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
