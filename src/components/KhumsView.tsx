import React, { useState, useEffect, useMemo } from 'react';
import { KhumsSnapshot, Account, Transaction, FXRate, DisplayCurrency, Currency } from '../types';
import { formatCurrency, formatCurrencyMasked, formatDatePretty, compareTransactionsDateTimeDesc, getLocalISODate } from '../utils/formatters';
import {
  computeKhums,
  computeLockedPriorCapitalForYear,
  generateKhumsDraftFromAccounts,
  getActiveKhumsYear,
  getKhumsPayablePKR,
  getKhumsRemainingPKR,
  isCutoffCrossed,
  recordKhumsPayment,
  saveKhumsSnapshot
} from '../services/khumsEngine';
import {
  convertBetweenCurrencies,
  convertCurrencySync,
  getSupportedEntryCurrencies
} from '../services/fxService';
import { formatAccountDisplayName, sortAccountsAlphabetically } from '../services/accountDisplay';
import {
  Scale,
  Lock,
  Unlock,
  Sparkles,
  History,
  CheckCircle2,
  AlertCircle,
  Save,
  HandCoins,
  Pencil,
  BookOpen
} from 'lucide-react';
import { TransactionModal } from './TransactionModal';
import { DeletedHistoryModal } from './DeletedHistoryModal';

interface KhumsViewProps {
  khumsSnapshots: KhumsSnapshot[];
  accounts: Account[];
  transactions: Transaction[];
  fxRates: FXRate[];
  primaryCurrency: DisplayCurrency;
  onRefreshData: () => void;
  isPrivacyMasked?: boolean;
  focusPaySection?: boolean;
  onViewKhumsTransactions?: () => void;
}

export const KhumsView: React.FC<KhumsViewProps> = ({
  khumsSnapshots,
  accounts,
  transactions,
  fxRates,
  primaryCurrency,
  onRefreshData,
  isPrivacyMasked = false,
  focusPaySection = false,
  onViewKhumsTransactions
}) => {
  const [editingKhumsTx, setEditingKhumsTx] = useState<Transaction | null>(null);
  const activeCycleYear = useMemo(() => getActiveKhumsYear(), []);
  const pendingLockedYear = useMemo(() => {
    const unpaid = [...khumsSnapshots]
      .filter(s => s.year >= 2026 && getKhumsRemainingPKR(s) > 0)
      .sort((a, b) => b.year - a.year);
    return unpaid[0]?.year;
  }, [khumsSnapshots]);

  const [selectedYear, setSelectedYear] = useState<number>(() => pendingLockedYear || activeCycleYear);
  const [totalSavingsPKR, setTotalSavingsPKR] = useState<number>(0);
  const [unusedConsumables20PctPKR, setUnusedConsumables20PctPKR] = useState<number>(0);
  const [newUnusedItems25PctPKR, setNewUnusedItems25PctPKR] = useState<number>(0);
  const [householdLeftPKR, setHouseholdLeftPKR] = useState<number>(0);
  const [loansGivenReceivablesPKR, setLoansGivenReceivablesPKR] = useState<number>(0);
  const [wifeAndCustodialSubtractPKR, setWifeAndCustodialSubtractPKR] = useState<number>(0);
  const [pendingLiabilitiesCCSubtractPKR, setPendingLiabilitiesCCSubtractPKR] = useState<number>(0);
  const [priorYearKhumsedCapitalPKR, setPriorYearKhumsedCapitalPKR] = useState<number>(0);
  const [extraVoluntaryPKR, setExtraVoluntaryPKR] = useState<number>(0);
  const [roundUpToNearestPKR, setRoundUpToNearestPKR] = useState<number>(10000);
  const [khumsPaidPKR, setKhumsPaidPKR] = useState<number>(0);
  const [notes, setNotes] = useState<string>('');
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [manualUnlock, setManualUnlock] = useState<boolean>(false);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  // Payment form state
  const [payAmount, setPayAmount] = useState<string>('');
  const [payCurrency, setPayCurrency] = useState<Currency>('PKR');
  const [payAccountId, setPayAccountId] = useState<string>('al-habib-pkr');
  const [payRecipient, setPayRecipient] = useState<string>('Al Qaim');
  const [payDate, setPayDate] = useState<string>(getLocalISODate());
  const [payNotes, setPayNotes] = useState<string>('');
  const [payAccountPreview, setPayAccountPreview] = useState<number>(0);
  const [payManualPKR, setPayManualPKR] = useState<string>('');
  const [isPayManualPKRLocked, setIsPayManualPKRLocked] = useState<boolean>(false);
  const [isPaying, setIsPaying] = useState<boolean>(false);
  const [showDeletedHistory, setShowDeletedHistory] = useState<boolean>(false);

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
      if (isNaN(val) || val <= 0) {
        if (!cancelled) {
          setPayAccountPreview(0);
          if (!isPayManualPKRLocked) setPayManualPKR('');
        }
        return;
      }
      if (!isPayManualPKRLocked) {
        const autoPKR = convertCurrencySync(val, payCurrency, 'PKR', fxRates);
        if (!cancelled) setPayManualPKR(autoPKR > 0 ? String(Math.round(autoPKR)) : '');
      }
      if (!selectedPayAccount) {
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
  }, [payAmount, payCurrency, selectedPayAccount, fxRates, isPayManualPKRLocked]);

  const toDisplay = (amountPKR: number) =>
    convertCurrencySync(amountPKR, 'PKR', primaryCurrency, fxRates);

  const availableYears = useMemo(() => {
    const yrs = new Set(khumsSnapshots.map(s => s.year));
    yrs.add(2026);
    yrs.add(activeCycleYear);
    return Array.from(yrs).sort((a, b) => a - b);
  }, [khumsSnapshots, activeCycleYear]);

  const cutoffPassed = useMemo(() => isCutoffCrossed(selectedYear), [selectedYear]);
  const priorCapitalFormula = useMemo(
    () => computeLockedPriorCapitalForYear(selectedYear, khumsSnapshots),
    [selectedYear, khumsSnapshots]
  );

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
      setPriorYearKhumsedCapitalPKR(priorCapitalFormula.priorCapitalPKR || existing.priorYearKhumsedCapitalPKR || 0);
      setExtraVoluntaryPKR(existing.extraVoluntaryPKR || 0);
      setRoundUpToNearestPKR(
        typeof existing.roundUpToNearestPKR === 'number'
          ? existing.roundUpToNearestPKR
          : existing.year >= 2026
          ? 10000
          : 0
      );
      setKhumsPaidPKR(existing.khumsPaidPKR || 0);
      setNotes(existing.notes || '');
      setIsLocked(Boolean(existing.isLocked || cutoffPassed));
      setManualUnlock(false);
    } else {
      setManualUnlock(false);
      handleAutoDraftFromAccounts(selectedYear, false);
    }
  }, [selectedYear, khumsSnapshots, priorCapitalFormula.priorCapitalPKR, cutoffPassed]);

  const handleAutoDraftFromAccounts = async (year: number, forceRefresh = true) => {
    if (isCutoffCrossed(year)) {
      setSaveSuccessMessage(
        `Nov 30, ${year} has passed — ${year} Khums value is permanently locked and unaffected by new deductions.`
      );
      setTimeout(() => setSaveSuccessMessage(null), 4000);
      return;
    }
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
    setRoundUpToNearestPKR(draft.roundUpToNearestPKR ?? (year >= 2026 ? 10000 : 0));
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
      roundUpToNearestPKR,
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
    roundUpToNearestPKR,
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
      .filter(t => {
        if (t.type === 'INCOME') return false;
        const isKhums = Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums';
        if (!isKhums) return false;
        if (typeof t.khumsCycleYear === 'number') return t.khumsCycleYear === selectedYear;
        if (t.billingMonth && /^\d{4}$/.test(t.billingMonth)) {
          return Number(t.billingMonth) === selectedYear;
        }
        return Boolean(
          t.billingMonth?.startsWith(String(selectedYear)) || t.date?.startsWith(String(selectedYear))
        );
      })
      .sort(compareTransactionsDateTimeDesc);
  }, [transactions, selectedYear]);

  const loggedPaidSumPKR = useMemo(
    () =>
      Math.round(
        khumsPaymentLogs.reduce((s, t) => s + Number(t.convertedAmountPKR || t.amount || 0), 0) * 100
      ) / 100,
    [khumsPaymentLogs]
  );

  const handleSetPaidAmountAndSave = async (nextPaidPKR: number, successMsg: string) => {
    const cleanPaid = Math.max(0, Math.round(nextPaidPKR * 100) / 100);
    setKhumsPaidPKR(cleanPaid);
    const updated = computeKhums({
      ...currentCalculation,
      khumsPaidPKR: cleanPaid,
      isLocked: cutoffPassed ? true : isLocked
    });
    await saveKhumsSnapshot(updated);
    if (selectedYear === 2026) {
      const nextSnap = khumsSnapshots.find(s => s.year === 2027);
      if (nextSnap && !nextSnap.isLocked) {
        const refreshed2027 = await generateKhumsDraftFromAccounts(2027, true);
        await saveKhumsSnapshot(refreshed2027);
      }
    }
    setSaveSuccessMessage(successMsg);
    setTimeout(() => setSaveSuccessMessage(null), 5000);
    onRefreshData();
  };

  const handleLockSnapshot = async (lockState: boolean) => {
    const snapshotToSave: KhumsSnapshot = {
      ...currentCalculation,
      isLocked: lockState
    };
    await saveKhumsSnapshot(snapshotToSave);
    if (selectedYear === 2026) {
      const nextSnap = khumsSnapshots.find(s => s.year === 2027);
      if (nextSnap && !nextSnap.isLocked) {
        const synced2027 = computeKhums({
          ...nextSnap,
          unusedConsumables20PctPKR: snapshotToSave.unusedConsumables20PctPKR,
          newUnusedItems25PctPKR: snapshotToSave.newUnusedItems25PctPKR,
          householdLeftPKR: snapshotToSave.householdLeftPKR,
          extraVoluntaryPKR: snapshotToSave.extraVoluntaryPKR,
          roundUpToNearestPKR: snapshotToSave.roundUpToNearestPKR
        });
        await saveKhumsSnapshot(synced2027);
      }
    }
    setIsLocked(lockState);
    setManualUnlock(false);
    setSaveSuccessMessage(
      lockState
        ? `Snapshot for Nov 30, ${selectedYear} saved & locked.`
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
      const parsedManualPKR = parseFloat(payManualPKR);
      const res = await recordKhumsPayment({
        year: selectedYear,
        amount: amt,
        inputCurrency: payCurrency,
        accountId: payAccountId,
        recipient: payRecipient.trim() || 'Khums',
        date: payDate,
        notes: payNotes,
        overrideAmountPKR:
          isPayManualPKRLocked && !isNaN(parsedManualPKR) && parsedManualPKR > 0
            ? parsedManualPKR
            : undefined
      });
      setPayAmount('');
      setPayManualPKR('');
      setIsPayManualPKRLocked(false);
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
    <div className="space-y-6 min-w-0 w-full">
      {/* Header + Year Picker */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start space-x-3">
            <div className="h-11 w-11 rounded-2xl bg-purple-50 dark:bg-purple-500/15 border border-purple-200/70 dark:border-purple-500/20 flex items-center justify-center text-purple-600 dark:text-purple-400 shrink-0">
              <Scale className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">Khums {selectedYear} &amp; Payment Tracker</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Active Cycle: <strong className="text-slate-800 dark:text-slate-200">{activeCycleYear}</strong> &bull; Once Nov 30 passes, prior year&apos;s due amount locks automatically and all payment fields stay active until Paid = 0.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
            {availableYears.map(y => {
              const snap = khumsSnapshots.find(s => s.year === y);
              const remY = snap ? getKhumsRemainingPKR(snap) : 0;
              return (
                <button
                  key={y}
                  onClick={() => setSelectedYear(y)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition flex items-center gap-1 ${
                    selectedYear === y
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{y}</span>
                  {y >= 2026 && remY > 0 && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Pending payment" />
                  )}
                  {y === activeCycleYear && (
                    <span className="text-[9px] uppercase text-emerald-300 font-bold">New</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {(cutoffPassed || isLocked) && (
          <div className="mt-3 p-3 rounded-xl bg-purple-950/60 border border-purple-700/50 text-xs text-purple-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center space-x-2">
              <Lock className="h-4 w-4 text-purple-300 shrink-0" />
              <span>
                <strong>Nov 30, {selectedYear} Crossed — Khums Valuation Locked.</strong> Account withdrawals after Nov 30 do not change {selectedYear}&apos;s payable;{' '}
                {remainingPKR > 0
                  ? 'all payment & breakdown fields remain active until Remaining reaches 0.'
                  : `${activeCycleYear} cycle is active.`}
              </span>
            </div>
            {selectedYear !== activeCycleYear && (
              <button
                type="button"
                onClick={() => setSelectedYear(activeCycleYear)}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold shrink-0"
              >
                Open {activeCycleYear} Cycle
              </button>
            )}
          </div>
        )}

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
            <div className="flex justify-between text-[11px] font-mono text-slate-400">
              <span>20% Khums + Extra:</span>
              <span>
                {formatCurrencyMasked(
                  toDisplay(currentCalculation.khumsCalculated20PctPKR + extraVoluntaryPKR),
                  primaryCurrency,
                  isPrivacyMasked
                )}
              </span>
            </div>
            {(currentCalculation.roundUpAdjustmentPKR || 0) > 0 && (
              <div className="flex justify-between text-[11px] font-mono text-emerald-300/90">
                <span>Round Up ({roundUpToNearestPKR.toLocaleString()}):</span>
                <span>
                  +{formatCurrencyMasked(toDisplay(currentCalculation.roundUpAdjustmentPKR || 0), primaryCurrency, isPrivacyMasked)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[11px] font-mono text-slate-300 font-semibold">
              <span>Total Payable (Final):</span>
              <span className="text-white">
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

          {(remainingPKR > 0 || (selectedYear >= 2026 && Math.abs(loggedPaidSumPKR - khumsPaidPKR) > 1)) && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              {selectedYear >= 2026 && Math.abs(loggedPaidSumPKR - khumsPaidPKR) > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    handleSetPaidAmountAndSave(
                      loggedPaidSumPKR,
                      `Synced ${selectedYear} Khums paid total (${formatCurrency(loggedPaidSumPKR, 'PKR')}) from ledger logs.`
                    )
                  }
                  className="w-full py-2 px-3 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-200 text-xs font-bold transition flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    Sync Paid from Ledger ({formatCurrencyMasked(loggedPaidSumPKR, 'PKR', isPrivacyMasked)})
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  handleSetPaidAmountAndSave(
                    totalPayablePKR,
                    `${selectedYear} Khums marked as Cleared (0 remaining).`
                  )
                }
                className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Mark {selectedYear} Khums Fully Paid (Cleared)</span>
              </button>
            </div>
          )}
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
                onChange={e => {
                  setPayCurrency(e.target.value as Currency);
                  setIsPayManualPKRLocked(false);
                }}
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

          {payCurrency !== 'PKR' && (
            <div className="bg-purple-950/30 border border-purple-700/40 rounded-xl p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-semibold text-purple-200">
                  Base Currency Value (PKR) • {isPayManualPKRLocked ? 'Manual Lock' : 'Auto Live FX'}
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isPayManualPKRLocked}
                    onChange={e => setIsPayManualPKRLocked(e.target.checked)}
                    className="rounded border-purple-600 bg-slate-900 text-purple-500"
                  />
                  <span>Edit &amp; Lock Manually</span>
                </label>
              </div>
              <input
                type="number"
                step="any"
                readOnly={!isPayManualPKRLocked}
                value={payManualPKR}
                onChange={e => {
                  if (!isPayManualPKRLocked) return;
                  setPayManualPKR(e.target.value);
                }}
                placeholder="Auto-calculated PKR value"
                className={`w-full px-3 py-1.5 rounded-xl text-sm font-mono font-bold ${
                  isPayManualPKRLocked
                    ? 'bg-slate-950 border border-amber-500/60 text-white'
                    : 'bg-slate-950/60 border border-slate-800 text-slate-300 cursor-not-allowed'
                }`}
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400">Subtract From Account</label>
              <select
                value={payAccountId}
                onChange={e => setPayAccountId(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
              >
                {sortAccountsAlphabetically(accounts).map(a => (
                  <option key={a.id} value={a.id}>
                    {formatAccountDisplayName(a)} ({a.currency})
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-white">
              {selectedYear} Khums Payments Logged ({khumsPaymentLogs.length})
            </h4>
            <div className="flex items-center space-x-3">
              <button
                type="button"
                onClick={() => setShowDeletedHistory(true)}
                className="flex items-center space-x-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
              >
                <History className="h-3.5 w-3.5" />
                <span>Deleted History</span>
              </button>
              {onViewKhumsTransactions && (
                <button
                  type="button"
                  onClick={onViewKhumsTransactions}
                  className="flex items-center space-x-1 text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>View All in Transactions</span>
                </button>
              )}
            </div>
          </div>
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
                  <div className="flex items-center space-x-3">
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
                    <button
                      type="button"
                      onClick={() => setEditingKhumsTx(tx)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-cyan-950/60 text-slate-300 hover:text-cyan-300 transition"
                      title="Edit Khums payment"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Calculation Breakdown Inputs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider">
              1. Wealth &amp; Additions (PKR)
            </h4>
            {((cutoffPassed || isLocked) && !manualUnlock) ? (
              <button
                type="button"
                onClick={() => setManualUnlock(true)}
                className="flex items-center space-x-1 text-xs text-purple-300 hover:text-amber-300 font-semibold transition"
                title={`Unlock ${selectedYear} fields to edit manually`}
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Unlock to Edit</span>
              </button>
            ) : (
              <div className="flex items-center gap-3">
                {manualUnlock && (
                  <button
                    type="button"
                    onClick={() => setManualUnlock(false)}
                    className="flex items-center space-x-1 text-xs text-amber-300 hover:text-amber-200 font-semibold"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    <span>Editing Unlocked</span>
                  </button>
                )}
                <button
                  onClick={() => handleAutoDraftFromAccounts(selectedYear, true)}
                  className="flex items-center space-x-1 text-xs text-emerald-400 hover:text-emerald-300 font-semibold"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Sync from Live Accounts</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-300">Total Savings in Hand</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={totalSavingsPKR}
                onChange={e => setTotalSavingsPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">20% Items (Consumables)</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={unusedConsumables20PctPKR}
                onChange={e => setUnusedConsumables20PctPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">25% Items (Unused)</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={newUnusedItems25PctPKR}
                onChange={e => setNewUnusedItems25PctPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Household Left</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={householdLeftPKR}
                onChange={e => setHouseholdLeftPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-slate-300">Extra Loans Given (not already in Totals)</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={loansGivenReceivablesPKR}
                onChange={e => setLoansGivenReceivablesPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
            <div className="text-xs font-mono text-slate-400">
              Total Assets: <span className="text-emerald-400 font-bold">{formatCurrencyMasked(totalAssetsSum, 'PKR', isPrivacyMasked)}</span>
            </div>
            <button
              type="button"
              onClick={() => handleLockSnapshot(cutoffPassed ? true : isLocked)}
              className="flex items-center space-x-1.5 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{manualUnlock ? `Save Wealth & Re-Lock ${selectedYear}` : `Save Wealth (${selectedYear})`}</span>
            </button>
          </div>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider">
              2. Deductions &amp; Paid Adjustment (PKR)
            </h4>
            <button
              type="button"
              onClick={() => {
                if (cutoffPassed || isLocked) {
                  setManualUnlock(prev => !prev);
                } else {
                  handleLockSnapshot(true);
                }
              }}
              className="flex items-center space-x-1 text-xs font-semibold text-purple-300 hover:text-amber-300"
              title={(cutoffPassed || isLocked) ? `Click to ${manualUnlock ? 'freeze' : 'unlock'} ${selectedYear} fields` : 'Lock snapshot'}
            >
              {(cutoffPassed || isLocked) && !manualUnlock ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              <span>
                {manualUnlock
                  ? 'Unlocked for Edit'
                  : cutoffPassed
                  ? 'Locked (Tap to Edit)'
                  : isLocked
                  ? 'Locked (Tap to Edit)'
                  : 'Unlocked'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-300 flex items-center gap-1">
                <Lock className="h-3 w-3 text-purple-400" />
                <span>Prior Year After-Khums Capital (Locked)</span>
              </label>
              <input
                type="number"
                step="any"
                readOnly
                disabled
                value={priorYearKhumsedCapitalPKR}
                className="w-full mt-1 px-3 py-2 bg-slate-950/70 border border-purple-800/40 rounded-xl text-sm text-purple-200 font-mono cursor-not-allowed opacity-90"
              />
              <p className="text-[10px] text-purple-300/80 mt-1">{priorCapitalFormula.formulaText}</p>
            </div>
            <div>
              <label className="text-xs text-slate-300">Wife / Custodial Deduct</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={wifeAndCustodialSubtractPKR}
                onChange={e => setWifeAndCustodialSubtractPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Pending CC / Prior Unpaid Khums</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={pendingLiabilitiesCCSubtractPKR}
                onChange={e => setPendingLiabilitiesCCSubtractPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Extra Voluntary (PKR)</label>
              <input
                type="number"
                step="any"
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={extraVoluntaryPKR}
                onChange={e => setExtraVoluntaryPKR(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white font-mono disabled:opacity-70"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300">Round Up (Sheet ROUNDUP)</label>
              <select
                disabled={(cutoffPassed || isLocked) && !manualUnlock}
                value={roundUpToNearestPKR}
                onChange={e => setRoundUpToNearestPKR(Number(e.target.value) || 0)}
                className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-semibold disabled:opacity-70"
              >
                <option value={0}>Exact (No Round-Up)</option>
                <option value={1000}>Nearest 1,000</option>
                <option value={10000}>Nearest 10,000 (ROUNDUP -4)</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-300">Round-Up Added (Auto)</label>
              <input
                type="text"
                readOnly
                disabled
                value={`+${formatCurrencyMasked(currentCalculation.roundUpAdjustmentPKR || 0, 'PKR', isPrivacyMasked)}`}
                className="w-full mt-1 px-3 py-2 bg-slate-950/70 border border-emerald-800/40 rounded-xl text-sm text-emerald-300 font-mono cursor-not-allowed opacity-90"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                20% Base: <strong className="text-slate-200 font-mono">{formatCurrencyMasked(currentCalculation.khumsCalculated20PctPKR, 'PKR', isPrivacyMasked)}</strong>
                {' + '}Voluntary: <strong className="text-slate-200 font-mono">{formatCurrencyMasked(currentCalculation.extraVoluntaryPKR, 'PKR', isPrivacyMasked)}</strong>
                {' + '}Round-Up: <strong className="text-cyan-300 font-mono">{formatCurrencyMasked(currentCalculation.roundUpAdjustmentPKR || 0, 'PKR', isPrivacyMasked)}</strong>
                {' = '}Final Payable: <strong className="text-white font-mono">{formatCurrencyMasked(totalPayablePKR, 'PKR', isPrivacyMasked)}</strong>
              </p>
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
                onClick={async () => {
                  await handleLockSnapshot(cutoffPassed ? true : isLocked);
                  setManualUnlock(false);
                }}
                className="w-full flex items-center justify-center space-x-1.5 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{manualUnlock ? `Save & Re-Lock ${selectedYear}` : `Save ${selectedYear} Changes`}</span>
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
            <h4 className="text-base font-bold text-white">Khums History (2016–{activeCycleYear})</h4>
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
                        {rem > 0 ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-amber-950 text-amber-300 border border-amber-800">
                            {k.isLocked ? 'Locked · Pending Pay' : 'Pending'}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                            {k.year === activeCycleYear ? 'Active' : k.isLocked ? 'Paid · Locked' : 'Paid'}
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

      <TransactionModal
        isOpen={Boolean(editingKhumsTx)}
        onClose={() => setEditingKhumsTx(null)}
        accounts={accounts}
        fxRates={fxRates}
        editingTransaction={editingKhumsTx}
        onSuccess={() => {
          setEditingKhumsTx(null);
          onRefreshData();
        }}
      />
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
