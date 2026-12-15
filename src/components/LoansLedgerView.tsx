import React, { useState, useEffect } from 'react';
import { db } from '../db/db';
import { KematiTrackerCard } from './KematiTrackerCard';
import { pushTransactionToGoogleSheet } from '../services/googleSheetSync';
import { LoanRecord, Account, Currency, Transaction, FXRate } from '../types';
import { TransferModal } from './TransferModal';
import { ModernPicker } from './ModernPicker';
import {
  HandCoins,
  ShieldCheck,
  AlertTriangle,
  Plus,
  ArrowUpRight,
  ArrowDownLeft,
  Calendar,
  CheckCircle2,
  DollarSign,
  Cloud,
  RefreshCw,
  FolderSync,
  HelpCircle,
  FileCheck,
  Sliders,
  X,
  Share2,
} from 'lucide-react';
import { 
  pushPacket, 
  generateUUID, 
  encryptPayload, 
  sha256Hex, 
  deriveDeterministicMasterKey, 
  getActivePassportSession, 
  SadaPacket 
} from '../services/sada-bridge';
import {
  requestGDriveToken,
  uploadBackupToGDrive,
  listGDriveBackups,
  downloadGDriveBackup,
  GDriveBackupFile,
} from '../services/googleDriveSync';
import { showAppToast, requestAppConfirm } from '../services/uiFeedback';
import { getLocalISODate } from '../utils/formatters';

export const LoansLedgerView: React.FC = () => {
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [fxRates, setFxRates] = useState<FXRate[]>([]);
  const [repayLoanAccId, setRepayLoanAccId] = useState<string | null>(null);
  const [isGiveLoanOpen, setIsGiveLoanOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'RECEIVABLES' | 'LIABILITIES'>('RECEIVABLES');

  // Khums Cutoff Date Configuration
  const [khumsCutoff, setKhumsCutoff] = useState<string>(() => {
    return localStorage.getItem('sada_khums_cutoff_date') || '11-30';
  });
  const [loanSortBy, setLoanSortBy] = useState<'DATE_DESC' | 'BALANCE_DESC' | 'NAME_ASC'>('DATE_DESC');

  const handleRemindViaSadaLink = async (loan: LoanRecord) => {
    try {
      const text = `Assalamu Alaikum ${loan.counterpartyName}, gentle reminder regarding outstanding balance of ${loan.remainingAmount.toLocaleString()} ${loan.currency}. (Logged in Sada Hisaab)`;
      const session = getActivePassportSession();
      const identifier = session?.identifier || loan.counterpartyName || 'sadahisaab_user';
      const uidHash = session?.sada_uid_hash || await sha256Hex(identifier);
      const masterKey = session?.master_key_raw || await deriveDeterministicMasterKey(identifier);

      const { ciphertext, iv } = await encryptPayload({
        text,
        borrower: loan.counterpartyName,
        amount: loan.remainingAmount,
        currency: loan.currency,
      }, masterKey);

      const pkt: SadaPacket = {
        packet_id: generateUUID(),
        idempotency_key: `hisaab_udhaar_${loan.id}_${Date.now()}`,
        sada_uid_hash: uidHash,
        source_app: 'sadahisaab',
        target_app: 'sadalink',
        action: 'SHARE_CHAT',
        encrypted_payload: ciphertext,
        iv,
        created_at: Date.now(),
      };
      await pushPacket(pkt);
      showAppToast(`✅ Reminder dispatched for ${loan.counterpartyName}! Delivering into SadaLink.`, 'success');
    } catch {
      showAppToast('Reminder saved to outbox', 'success');
    }
  };

  // Consumables Checklist state
  const [pantryValue, setPantryValue] = useState<number>(() => {
    return Number(localStorage.getItem('sada_fiqh_pantry_val') || 45000);
  });
  const [unstitchedClothesValue, setUnstitchedClothesValue] = useState<number>(() => {
    return Number(localStorage.getItem('sada_fiqh_clothes_val') || 30000);
  });
  const [unusedGiftsValue, setUnusedGiftsValue] = useState<number>(() => {
    return Number(localStorage.getItem('sada_fiqh_gifts_val') || 25000);
  });
  const [unusedCosmeticsValue, setUnusedCosmeticsValue] = useState<number>(() => {
    return Number(localStorage.getItem('sada_fiqh_cosmetics_val') || 15000);
  });

  // Google Drive state
  const [gdriveClientId, setGdriveClientId] = useState<string>(() => {
    return localStorage.getItem('gdrive_client_id') || '';
  });
  const [gdriveToken, setGdriveToken] = useState<string | null>(null);
  const [gdriveFiles, setGdriveFiles] = useState<GDriveBackupFile[]>([]);
  const [isSyncingGDrive, setIsSyncingGDrive] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);

  // New Loan Modal state
  const [isNewLoanOpen, setIsNewLoanOpen] = useState(false);
  const [newLoan, setNewLoan] = useState<Partial<LoanRecord>>({
    type: 'LENT_RECEIVABLE',
    counterpartyName: '',
    relationship: '',
    originalAmount: 10000,
    remainingAmount: 10000,
    currency: 'PKR',
    lentDate: getLocalISODate(),
    isRecoverable: true,
    notes: '',
  });

  // Repayment Modal state
  const [repayingLoan, setRepayingLoan] = useState<LoanRecord | null>(null);
  const [repaymentAmount, setRepaymentAmount] = useState<number>(0);
  const [repaymentAccountId, setRepaymentAccountId] = useState<string>('');
  const [repaymentNotes, setRepaymentNotes] = useState<string>('');

  const loadData = async () => {
    const [allLoans, allAccounts, allTxs, allFx] = await Promise.all([
      db.loans.toArray(),
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.fx_rates.toArray(),
    ]);
    setLoans(allLoans);
    setAccounts(allAccounts);
    setTransactions(allTxs);
    setFxRates(allFx);
    if (allAccounts.length > 0 && !repaymentAccountId) {
      setRepaymentAccountId(allAccounts[0].id);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleKhumsCutoffSave = (val: string) => {
    setKhumsCutoff(val);
    localStorage.setItem('sada_khums_cutoff_date', val);
    showAppToast(`Khums Cutoff Date updated to: ${val}. All annual calculations will benchmark against this day.`, 'success');
  };

  const handleSaveConsumables = () => {
    localStorage.setItem('sada_fiqh_pantry_val', String(pantryValue));
    localStorage.setItem('sada_fiqh_clothes_val', String(unstitchedClothesValue));
    localStorage.setItem('sada_fiqh_gifts_val', String(unusedGiftsValue));
    localStorage.setItem('sada_fiqh_cosmetics_val', String(unusedCosmeticsValue));
    showAppToast('Consumables & Unused Items checklist saved successfully! Integrated into Khums calculation.', 'success');
  };

  const totalConsumablesValue = pantryValue + unstitchedClothesValue + unusedGiftsValue + unusedCosmeticsValue;
  const consumablesKhumsObligation = totalConsumablesValue * 0.20; // 20% Khums on surplus

  // Google Drive Authentication & Sync
  const handleConnectGDrive = async () => {
    if (!gdriveClientId.trim()) {
      showAppToast('Please enter your Google Cloud OAuth 2.0 Client ID.', 'warning');
      return;
    }
    localStorage.setItem('gdrive_client_id', gdriveClientId.trim());
    setIsSyncingGDrive(true);
    setSyncStatusMsg('Connecting to Google Identity Services...');
    try {
      const token = await requestGDriveToken(gdriveClientId.trim());
      setGdriveToken(token);
      setSyncStatusMsg('Authorized! Fetching backups from Google Drive...');
      const files = await listGDriveBackups(token);
      setGdriveFiles(files);
      setSyncStatusMsg(`Connected to Google Drive folder 'SadaCash_Backups' (${files.length} backups found)`);
    } catch (err: any) {
      setSyncStatusMsg(`Connection failed: ${err.message || err}`);
    } finally {
      setIsSyncingGDrive(false);
    }
  };

  const handleUploadGDriveBackup = async () => {
    if (!gdriveToken) {
      showAppToast('Please authorize Google Drive first.', 'warning');
      return;
    }
    setIsSyncingGDrive(true);
    setSyncStatusMsg('Creating comprehensive local backup snapshot...');
    try {
      const [accs, txs, fx, snapshots, loansData, roster, rules] = await Promise.all([
        db.accounts.toArray(),
        db.transactions.toArray(),
        db.fx_rates.toArray(),
        db.khums_snapshots.toArray(),
        db.loans.toArray(),
        db.roster_items.toArray(),
        db.merchant_rules.toArray(),
      ]);

      const backupObj = {
        metadata: {
          app: 'Sada Hisab',
          version: '2.0.0',
          exportedAt: new Date().toISOString(),
          device: 'Local Browser (IndexedDB)',
        },
        data: {
          accounts: accs,
          transactions: txs,
          fx_rates: fx,
          khums_snapshots: snapshots,
          loans: loansData,
          roster_items: roster,
          merchant_rules: rules,
        },
      };

      const jsonStr = JSON.stringify(backupObj, null, 2);
      const res = await uploadBackupToGDrive(gdriveToken, jsonStr);

      if (res.success) {
        setSyncStatusMsg(`Backup uploaded directly to Google Drive: ${res.fileName}`);
        const files = await listGDriveBackups(gdriveToken);
        setGdriveFiles(files);
      } else {
        setSyncStatusMsg(`Upload failed: ${res.error}`);
      }
    } catch (err: any) {
      setSyncStatusMsg(`Sync error: ${err.message}`);
    } finally {
      setIsSyncingGDrive(false);
    }
  };

  const handleRestoreGDriveFile = async (file: GDriveBackupFile) => {
    if (await requestAppConfirm(`Restore local database from Google Drive backup '${file.name}'? Existing local tables will be synchronized.`)) {
      return;
    }
    if (!gdriveToken) return;

    try {
      setIsSyncingGDrive(true);
      setSyncStatusMsg(`Downloading '${file.name}'...`);
      const rawText = await downloadGDriveBackup(gdriveToken, file.id);
      const parsed = JSON.parse(rawText);

      if (parsed.data) {
        if (parsed.data.accounts) await db.accounts.bulkPut(parsed.data.accounts);
        if (parsed.data.transactions) await db.transactions.bulkPut(parsed.data.transactions);
        if (parsed.data.loans) await db.loans.bulkPut(parsed.data.loans);
        if (parsed.data.roster_items) await db.roster_items.bulkPut(parsed.data.roster_items);
        showAppToast('Database restored successfully from Google Drive!', 'success');
        await loadData();
      }
    } catch (err: any) {
      showAppToast(`Restore failed: ${err.message}`, 'error');
    } finally {
      setIsSyncingGDrive(false);
    }
  };

  // Toggle Recoverable (Khums inclusion)
  const toggleRecoverable = async (loan: LoanRecord) => {
    await db.loans.update(loan.id, { isRecoverable: !loan.isRecoverable });
    await loadData();
  };

  // Save new loan
  const handleSaveLoan = async () => {
    if (!newLoan.counterpartyName || !newLoan.originalAmount) {
      showAppToast('Please fill counterparty name and amount.', 'warning');
      return;
    }

    const item: LoanRecord = {
      id: crypto.randomUUID(),
      type: newLoan.type || 'LENT_RECEIVABLE',
      counterpartyName: newLoan.counterpartyName,
      relationship: newLoan.relationship || '',
      originalAmount: Number(newLoan.originalAmount),
      remainingAmount: Number(newLoan.remainingAmount || newLoan.originalAmount),
      currency: newLoan.currency || 'PKR',
      lentDate: newLoan.lentDate || getLocalISODate(),
      dueDate: newLoan.dueDate || '',
      isRecoverable: newLoan.isRecoverable ?? true,
      notes: newLoan.notes || '',
      repayments: [],
    };

    await db.loans.add(item);
    setIsNewLoanOpen(false);
    setNewLoan({
      type: 'LENT_RECEIVABLE',
      counterpartyName: '',
      relationship: '',
      originalAmount: 10000,
      remainingAmount: 10000,
      currency: 'PKR',
      lentDate: getLocalISODate(),
      isRecoverable: true,
      notes: '',
    });
    await loadData();
  };

  // Process Repayment
  const handleExecuteRepayment = async () => {
    if (!repayingLoan || repaymentAmount <= 0) return;

    const newRemaining = Math.max(0, repayingLoan.remainingAmount - repaymentAmount);
    const repaymentEntry = {
      date: getLocalISODate(),
      amount: repaymentAmount,
      notes: repaymentNotes || 'Repayment recorded in Loans Ledger',
    };

    const updatedRepayments = [...(repayingLoan.repayments || []), repaymentEntry];
    await db.loans.update(repayingLoan.id, {
      remainingAmount: newRemaining,
      repayments: updatedRepayments,
    });

    // Optionally create linked transaction
    if (repaymentAccountId) {
      const isLent = repayingLoan.type === 'LENT_RECEIVABLE';
      const newTx: Transaction = {
        id: crypto.randomUUID(),
        date: repaymentEntry.date,
        type: isLent ? 'INCOME' : 'EXPENSE',
        amount: repaymentAmount,
        currency: repayingLoan.currency,
        convertedAmountPKR: repayingLoan.currency === 'PKR' ? repaymentAmount : repaymentAmount * 76.5,
        fxRateUsed: repayingLoan.currency === 'PKR' ? 1 : 76.5,
        category: 'Loan',
        subCategory: isLent ? 'Loan Repayment' : 'Loan Given',
        subBeneficiary: repayingLoan.counterpartyName,
        merchantOrRecipient: repayingLoan.counterpartyName,
        sourceAccountId: isLent ? undefined : repaymentAccountId,
        destinationAccountId: isLent ? repaymentAccountId : undefined,
        description: `Loan Repayment: ${repayingLoan.counterpartyName} (${repaymentNotes || 'Partial/Full'})`,
        status: 'CONFIRMED',
        isSampleData: false,
      };

      await db.transactions.add(newTx);
      pushTransactionToGoogleSheet(newTx, 'ADD').catch(() => {});

      const acc = accounts.find(a => a.id === repaymentAccountId);
      if (acc) {
        const balChange = isLent ? repaymentAmount : -repaymentAmount;
        await db.accounts.update(repaymentAccountId, {
          currentBalance: (acc.currentBalance || 0) + balChange,
        });
      }
    }

    setRepayingLoan(null);
    setRepaymentAmount(0);
    setRepaymentNotes('');
    await loadData();
  };

  // Calculations
  const receivables = loans.filter(l => l.type === 'LENT_RECEIVABLE');
  const liabilities = loans.filter(l => l.type === 'BORROWED_LIABILITY');

  const totalRecoverableReceivablesPKR = receivables
    .filter(l => l.isRecoverable)
    .reduce((sum, l) => sum + (l.currency === 'AED' ? l.remainingAmount * 76.5 : l.remainingAmount), 0);

  const totalDoubtfulReceivablesPKR = receivables
    .filter(l => !l.isRecoverable)
    .reduce((sum, l) => sum + (l.currency === 'AED' ? l.remainingAmount * 76.5 : l.remainingAmount), 0);

  const totalLiabilitiesPKR = liabilities.reduce(
    (sum, l) => sum + (l.currency === 'AED' ? l.remainingAmount * 76.5 : l.remainingAmount),
    0
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <HandCoins className="w-6 h-6 text-amber-400" />
            <h1 className="text-2xl font-bold tracking-tight">
              Loans & Receivables Ledger, Fiqh Checklist & Cloud Sync
            </h1>
          </div>
          <p className="text-slate-300 text-xs max-w-2xl">
            Track loans given (recoverable assets vs doubtful bad debts), outstanding liabilities, 20% consumable
            reserves, and optional direct-to-Google-Drive backup sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <button
            onClick={() => setIsGiveLoanOpen(true)}
            className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md transition-all"
          >
            <ArrowUpRight className="w-4 h-4" />
            Give Loan (From Bank)
          </button>
          <button
            onClick={() => setIsNewLoanOpen(true)}
            className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-900 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md transition-all"
          >
            <Plus className="w-4 h-4" />
            Add Loan / Debt
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto">
        <button
          onClick={() => setActiveTab('RECEIVABLES')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
            activeTab === 'RECEIVABLES'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-white'
          }`}
        >
          <ArrowUpRight className="w-4 h-4 text-emerald-400" />
          Loans Given / Receivables ({receivables.length})
        </button>

        <button
          onClick={() => setActiveTab('LIABILITIES')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
            activeTab === 'LIABILITIES'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <ArrowDownLeft className="w-4 h-4 text-rose-400" />
          Loans Taken / Debts ({liabilities.length})
        </button>
      </div>

      {/* TAB 1: RECEIVABLES */}
      {activeTab === 'RECEIVABLES' && (
        <div className="space-y-6">
          {/* Live Loan Accounts Portfolio (from LOAN_RECEIVABLE accounts) */}
          {(() => {
            const loanAccounts = accounts.filter(a => a.type === 'LOAN_RECEIVABLE');
            if (loanAccounts.length === 0) return null;
            const loanRows = loanAccounts.map(acc => {
              const repaidAmt = transactions
                .filter(t => t.sourceAccountId === acc.id && t.type === 'TRANSFER')
                .reduce((s, t) => s + Number(t.amount || 0), 0);
              const originalAmt = Math.max(Number(acc.initialBalance || 0), Number(acc.currentBalance || 0) + repaidAmt);
              const pendingAmt = Math.max(0, Number(acc.currentBalance || 0));
              const isSettled = pendingAmt < 0.01;
              return { acc, originalAmt, repaidAmt, pendingAmt, isSettled };
            });
            const settledCount = loanRows.filter(r => r.isSettled).length;
            return (
              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Loan Accounts Portfolio ({loanRows.length})
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Use <strong>Home &rarr; Transfer &rarr; Loan Repaid</strong> when cash is received in Bank; it adds to your Bank and reduces the loan down to 0.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                    {settledCount} / {loanRows.length} Fully Paid
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {loanRows.map(({ acc, originalAmt, repaidAmt, pendingAmt, isSettled }) => (
                    <div
                      key={acc.id}
                      className={`p-3.5 rounded-xl border ${
                        isSettled ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60' : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                      } space-y-2 text-xs`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white truncate">{acc.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isSettled ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {isSettled ? 'Fully Paid' : 'Pending'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
                        <div>
                          <div className="text-slate-400 font-sans">Loaned</div>
                          <div className="font-bold text-slate-800 dark:text-slate-100">{originalAmt.toLocaleString()} {acc.currency}</div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Repaid</div>
                          <div className="font-bold text-emerald-700">{repaidAmt.toLocaleString()} {acc.currency}</div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Pending</div>
                          <div className="font-bold text-indigo-700">{pendingAmt.toLocaleString()} {acc.currency}</div>
                        </div>
                      </div>
                      {!isSettled && (
                        <button
                          type="button"
                          onClick={() => setRepayLoanAccId(acc.id)}
                          className="w-full mt-1 py-1.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-[11px] transition flex items-center justify-center gap-1"
                        >
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                          <span>Record Repayment</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">
                Recoverable Loans Given
              </span>
              <div className="text-2xl font-black text-emerald-600">
                ₨ {totalRecoverableReceivablesPKR.toLocaleString()}
              </div>
              <span className="text-xs text-slate-500 mt-1 block">
                Included in Khums calculations as liquid assets
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">
                Doubtful / Bad Debts
              </span>
              <div className="text-2xl font-black text-slate-400">
                ₨ {totalDoubtfulReceivablesPKR.toLocaleString()}
              </div>
              <span className="text-xs text-slate-500 mt-1 block">
                Excluded from Khums until collected in hand
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">
                Total Lent Portfolio
              </span>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                ₨ {(totalRecoverableReceivablesPKR + totalDoubtfulReceivablesPKR).toLocaleString()}
              </div>
              <span className="text-xs text-slate-500 mt-1 block">
                Across {receivables.length} counterparty records
              </span>
            </div>
          </div>

          {/* Receivables List */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Loans ({receivables.length})
            </span>
            <div className="min-w-[175px]">
              <ModernPicker
                title="Sort Loans"
                ariaLabel="Sort Loans"
                value={loanSortBy}
                options={[
                  { value: 'DATE_DESC', label: 'Sort: Date (Newest)' },
                  { value: 'BALANCE_DESC', label: 'Sort: Remaining (High)' },
                  { value: 'NAME_ASC', label: 'Sort: Name (A → Z)' }
                ]}
                onChange={val => setLoanSortBy(val as any)}
                className="!px-2.5 !py-1.5 !rounded-xl !text-xs"
              />
            </div>
          </div>
          <div className="space-y-3">
            {[...receivables]
              .sort((a, b) => {
                if (loanSortBy === 'BALANCE_DESC') return (b.remainingAmount || 0) - (a.remainingAmount || 0);
                if (loanSortBy === 'NAME_ASC') return (a.counterpartyName || '').localeCompare(b.counterpartyName || '');
                return (b.lentDate || '').localeCompare(a.lentDate || '');
              })
              .map(loan => (
              <div
                key={loan.id}
                className={`bg-white dark:bg-slate-900 rounded-xl border dark:border-slate-800 p-5 transition-all shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  loan.isRecoverable ? 'border-slate-200' : 'border-amber-200/80 bg-amber-50/20'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="font-bold text-slate-900 dark:text-white text-base">{loan.counterpartyName}</h3>
                    {loan.relationship && (
                      <span className="text-xs bg-slate-100 text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-md font-medium">
                        {loan.relationship}
                      </span>
                    )}
                    <button
                      onClick={() => toggleRecoverable(loan)}
                      className={`text-xs px-2.5 py-0.5 rounded-full font-bold border transition-all flex items-center gap-1 ${
                        loan.isRecoverable
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'bg-amber-100 text-amber-800 border-amber-300'
                      }`}
                    >
                      {loan.isRecoverable ? (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Recoverable (In Khums)
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Doubtful (Excluded from Khums)
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-500 mt-2 flex-wrap">
                    <span>Lent on: <strong className="text-slate-700 dark:text-slate-200">{loan.lentDate}</strong></span>
                    {loan.dueDate && <span>Due: <strong className="text-slate-700 dark:text-slate-200">{loan.dueDate}</strong></span>}
                    {loan.notes && <span className="italic text-slate-600">“{loan.notes}”</span>}
                  </div>
                </div>

                <div className="flex items-center justify-between md:justify-end gap-4 flex-shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-slate-100">
                  <div className="text-left md:text-right">
                    <div className="text-lg font-black text-slate-900 dark:text-white">
                      {loan.remainingAmount.toLocaleString()} {loan.currency}
                    </div>
                    {loan.remainingAmount < loan.originalAmount && (
                      <span className="text-[11px] text-emerald-600 font-semibold block">
                        Original: {loan.originalAmount.toLocaleString()} {loan.currency}
                      </span>
                    )}
                  </div>

                  <button
                    onClick={() => handleRemindViaSadaLink(loan)}
                    className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-emerald-400 border border-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm"
                    title="Remind via SadaLink"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Remind on SadaLink</span>
                  </button>

                  <button
                    onClick={() => {
                      setRepayingLoan(loan);
                      setRepaymentAmount(loan.remainingAmount);
                    }}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm"
                  >
                    Record Collection
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: LIABILITIES */}
      {activeTab === 'LIABILITIES' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">
              Total Outstanding Debts & Deductible Liabilities
            </span>
            <div className="text-2xl font-black text-rose-600">
              ₨ {totalLiabilitiesPKR.toLocaleString()}
            </div>
            <span className="text-xs text-slate-500 mt-1 block">
              Deducted from gross assets prior to calculating annual Khums surplus
            </span>
          </div>

          <div className="space-y-3">
            {liabilities.length === 0 ? (
              <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-slate-400 text-xs">
                No debts or liabilities recorded. Alhamdulillah!
              </div>
            ) : (
              liabilities.map(loan => (
                <div
                  key={loan.id}
                  className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 transition-all shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-bold text-slate-900 dark:text-white text-base">{loan.counterpartyName}</h3>
                      {loan.relationship && (
                        <span className="text-xs bg-slate-100 text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-md font-medium">
                          {loan.relationship}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-500 mt-2 flex-wrap">
                      <span>Borrowed on: <strong className="text-slate-700 dark:text-slate-200">{loan.lentDate}</strong></span>
                      {loan.dueDate && <span>Due Date: <strong className="text-slate-700 dark:text-slate-200">{loan.dueDate}</strong></span>}
                      {loan.notes && <span className="italic text-slate-600">“{loan.notes}”</span>}
                    </div>
                  </div>

                  <div className="flex items-center justify-between md:justify-end gap-4 flex-shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-slate-100">
                    <div className="text-left md:text-right">
                      <div className="text-lg font-black text-rose-600">
                        {loan.remainingAmount.toLocaleString()} {loan.currency}
                      </div>
                      {loan.remainingAmount < loan.originalAmount && (
                        <span className="text-[11px] text-slate-400 font-semibold block">
                          Original: {loan.originalAmount.toLocaleString()} {loan.currency}
                        </span>
                      )}
                    </div>

                    <button
                      onClick={() => {
                        setRepayingLoan(loan);
                        setRepaymentAmount(loan.remainingAmount);
                      }}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm"
                    >
                      Record Repayment
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Record Repayment Modal */}
      {repayingLoan && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-white dark:bg-slate-900 rounded-2xl max-w-md p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <HandCoins className="w-5 h-5 text-emerald-600" />
                Record Loan Repayment / Collection
              </h3>
              <button onClick={() => setRepayingLoan(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-4">
              Counterparty: <strong className="text-slate-800 dark:text-slate-100">{repayingLoan.counterpartyName}</strong> | Outstanding: {repayingLoan.remainingAmount.toLocaleString()} {repayingLoan.currency}
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Repayment Amount</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    max={repayingLoan.remainingAmount}
                    value={repaymentAmount}
                    onChange={e => setRepaymentAmount(Number(e.target.value))}
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-slate-900 dark:text-white"
                  />
                  <span className="font-bold text-sm text-slate-600">{repayingLoan.currency}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Account to Credit / Debit</label>
                <ModernPicker
                  title="Account to Credit / Debit"
                  ariaLabel="Loan Repayment Account Picker"
                  value={repaymentAccountId}
                  options={accounts.map(acc => ({
                    value: acc.id,
                    label: `${acc.name} (${acc.currency})`
                  }))}
                  onChange={val => setRepaymentAccountId(val)}
                  className="!px-3 !py-2 !rounded-lg !text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Bank transfer reference or cash received"
                  value={repaymentNotes}
                  onChange={e => setRepaymentNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                onClick={() => setRepayingLoan(null)}
                className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-semibold rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteRepayment}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Confirm Settlement
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add New Loan Modal */}
      {isNewLoanOpen && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-white dark:bg-slate-900 rounded-2xl max-w-lg p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-5 h-5 text-amber-500" />
                Add Loan or Debt Record
              </h3>
              <button onClick={() => setIsNewLoanOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Type</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewLoan({ ...newLoan, type: 'LENT_RECEIVABLE' })}
                    className={`py-2 text-xs font-bold rounded-xl border text-center transition-all ${
                      newLoan.type === 'LENT_RECEIVABLE'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Loan Given (Asset)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewLoan({ ...newLoan, type: 'BORROWED_LIABILITY' })}
                    className={`py-2 text-xs font-bold rounded-xl border text-center transition-all ${
                      newLoan.type === 'BORROWED_LIABILITY'
                        ? 'bg-rose-50 text-rose-800 border-rose-300'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Loan Taken (Debt)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Counterparty Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Brother, Friend, Business Partner"
                  value={newLoan.counterpartyName || ''}
                  onChange={e => setNewLoan({ ...newLoan, counterpartyName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Amount *</label>
                  <input
                    type="number"
                    value={newLoan.originalAmount || ''}
                    onChange={e =>
                      setNewLoan({
                        ...newLoan,
                        originalAmount: Number(e.target.value),
                        remainingAmount: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Currency</label>
                  <select
                    value={newLoan.currency || 'PKR'}
                    onChange={e => setNewLoan({ ...newLoan, currency: e.target.value as Currency })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 dark:text-slate-100"
                  >
                    <option value="PKR">PKR (₨)</option>
                    <option value="AED">AED (Dh)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Date Lent / Borrowed</label>
                  <input
                    type="date"
                    value={newLoan.lentDate}
                    onChange={e => setNewLoan({ ...newLoan, lentDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Due Date (Optional)</label>
                  <input
                    type="date"
                    value={newLoan.dueDate || ''}
                    onChange={e => setNewLoan({ ...newLoan, dueDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {newLoan.type === 'LENT_RECEIVABLE' && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="recoverableCheck"
                    checked={newLoan.isRecoverable}
                    onChange={e => setNewLoan({ ...newLoan, isRecoverable: e.target.checked })}
                    className="w-4 h-4 text-emerald-600 rounded"
                  />
                  <label htmlFor="recoverableCheck" className="text-xs text-slate-700 dark:text-slate-200 font-medium">
                    Recoverable Asset (Include in Khums Calculation)
                  </label>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Agreed to repay in 6 installments"
                  value={newLoan.notes || ''}
                  onChange={e => setNewLoan({ ...newLoan, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                onClick={() => setIsNewLoanOpen(false)}
                className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-semibold rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveLoan}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Save Record
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Kemati / Committee Locked Savings Tracker */}
      <KematiTrackerCard />

      <TransferModal
        isOpen={Boolean(repayLoanAccId) || isGiveLoanOpen}
        onClose={() => {
          setRepayLoanAccId(null);
          setIsGiveLoanOpen(false);
        }}
        accounts={accounts}
        fxRates={fxRates}
        isPrivacyMasked={false}
        initialMode={isGiveLoanOpen ? 'GIVE_LOAN' : 'LOAN_REPAYMENT'}
        initialFromAccountId={repayLoanAccId || undefined}
        onCompleted={() => {
          setRepayLoanAccId(null);
          setIsGiveLoanOpen(false);
          loadData();
        }}
      />
    </div>
  );
};
