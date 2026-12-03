import React, { useState } from 'react';
import { 
  parseAndHealExcelWorkbook, 
  exportToExcelWorkbook, 
  exportJSONBackup, 
  restoreJSONBackup 
} from '../services/excelHealer';
import { 
  encryptBackupVault, 
  decryptBackupVault, 
  markBackupCompleted 
} from '../services/cryptoSecurity';
import { ExcelHealingSummary } from '../types';
import { formatCurrency, getLocalISODate } from '../utils/formatters';
import { 
  FileSpreadsheet, 
  UploadCloud, 
  Download, 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle2, 
  Sparkles, 
  FileJson, 
  RotateCcw,
  Lock,
  KeyRound,
  X,
  Shield,
  FileText,
  Cloud,
  RefreshCw
} from 'lucide-react';
import {
  downloadGDriveBackup,
  GDriveBackupFile,
  getCachedGDriveAccessToken,
  getGDriveAutoBackupEnabled,
  getSavedGoogleOAuthClientId,
  listGDriveBackups,
  requestGDriveToken,
  saveGoogleOAuthClientId,
  setGDriveAutoBackupEnabled,
  uploadBackupToGDrive
} from '../services/googleDriveSync';
import { db, resetToSheetBaseline } from '../db/db';
import {
  getGoogleSheetConfig,
  getSheetOutboxCount,
  flushSheetOutbox,
  pullFromGoogleSheet,
  importTotalsCsvText
} from '../services/googleSheetSync';
import { Transaction } from '../types';
import { TimeMachineCard } from './TimeMachineCard';
import { generateExecutiveHtmlDossier } from '../services/exportExecutiveReport';
import { showAppToast, requestAppConfirm } from '../services/uiFeedback';

interface ImportExportViewProps {
  onRefreshData: () => void;
  onOpenGoogleSheetModal?: () => void;
  onOpenReports?: () => void;
}

export const ImportExportView: React.FC<ImportExportViewProps> = ({
  onRefreshData,
  onOpenGoogleSheetModal,
  onOpenReports
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [healingSummary, setHealingSummary] = useState<ExcelHealingSummary | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Encrypted Vault Modal states
  const [showEncryptModal, setShowEncryptModal] = useState<boolean>(false);
  const [showDecryptModal, setShowDecryptModal] = useState<boolean>(false);
  const [vaultPassphrase, setVaultPassphrase] = useState<string>('');
  const [confirmPassphrase, setConfirmPassphrase] = useState<string>('');
  const [pendingVaultFileContent, setPendingVaultFileContent] = useState<string | null>(null);

  // Google Drive Cloud Auto-Backup & Restore
  const [gdriveClientId, setGdriveClientId] = useState<string>(() => getSavedGoogleOAuthClientId());
  const [gdriveToken, setGdriveToken] = useState<string | null>(() => getCachedGDriveAccessToken());
  const [gdriveAutoBackup, setGdriveAutoBackup] = useState<boolean>(() => getGDriveAutoBackupEnabled());
  const [gdriveFiles, setGdriveFiles] = useState<GDriveBackupFile[]>([]);
  const [isGdriveBusy, setIsGdriveBusy] = useState<boolean>(false);
  const [showGdriveHelp, setShowGdriveHelp] = useState<boolean>(false);
  const [isSheetSyncing, setIsSheetSyncing] = useState<boolean>(false);
  const sheetConfig = getGoogleSheetConfig();
  const sheetOutboxCount = getSheetOutboxCount();

  const handleQuickSheetSync = async () => {
    if (sheetConfig.isExplicitlyUnlinked) {
      onOpenGoogleSheetModal?.();
      return;
    }
    setIsSheetSyncing(true);
    try {
      await flushSheetOutbox();
      const res = await pullFromGoogleSheet('Expense');
      if (res.success) {
        showAppToast(res.message || 'Google Sheet 2-way sync completed.', 'success');
        onRefreshData();
      } else {
        showAppToast(res.message || 'Google Sheet sync finished with warnings.', 'info');
      }
    } catch (err: any) {
      showAppToast(`Sheet sync failed: ${err?.message || 'Unknown error'}`, 'error');
    } finally {
      setIsSheetSyncing(false);
    }
  };

  const handleConnectGDrive = async () => {
    const cid = gdriveClientId.trim();
    if (!cid) {
      setShowGdriveHelp(true);
      showAppToast('Paste your Google OAuth 2.0 Client ID first (see quick setup steps below).', 'warning');
      return;
    }
    saveGoogleOAuthClientId(cid);
    setIsGdriveBusy(true);
    try {
      const token = await requestGDriveToken(cid);
      setGdriveToken(token);
      const files = await listGDriveBackups(token);
      setGdriveFiles(files);
      showAppToast(`Connected to Google Drive (${files.length} backup(s) found).`, 'success');
    } catch (err: any) {
      showAppToast(`Google Drive auth failed: ${err?.message || 'Unknown error'}`, 'error');
    } finally {
      setIsGdriveBusy(false);
    }
  };

  const handleBackupToGDrive = async () => {
    if (!gdriveToken) {
      showAppToast('Click "Connect Google Drive" first to authorize your Drive folder.', 'warning');
      return;
    }
    setIsGdriveBusy(true);
    try {
      const json = await exportJSONBackup();
      const res = await uploadBackupToGDrive(tokenOrFallback(gdriveToken), json);
      if (res.success) {
        markBackupCompleted();
        const files = await listGDriveBackups(gdriveToken);
        setGdriveFiles(files);
        showAppToast(`Cloud backup uploaded to Google Drive: ${res.fileName}`, 'success');
      } else {
        showAppToast(res.error || 'Google Drive upload failed.', 'error');
      }
    } catch (err: any) {
      showAppToast(`Upload failed: ${err?.message || 'Unknown error'}`, 'error');
    } finally {
      setIsGdriveBusy(false);
    }
  };

  const tokenOrFallback = (t: string) => t;

  const handleRestoreFromGDrive = async (file: GDriveBackupFile) => {
    if (!gdriveToken) return;
    if (!(await requestAppConfirm(`Restore full vault from Google Drive "${file.name}"? This replaces current local data.`))) {
      return;
    }
    setIsGdriveBusy(true);
    try {
      const content = await downloadGDriveBackup(gdriveToken, file.id);
      const res = await restoreJSONBackup(content);
      if (res.success) {
        showAppToast('Full cloud vault restored successfully!', 'success');
        onRefreshData();
      } else {
        showAppToast(res.message || 'Restore failed.', 'error');
      }
    } catch (err: any) {
      showAppToast(`Cloud restore failed: ${err?.message || 'Unknown error'}`, 'error');
    } finally {
      setIsGdriveBusy(false);
    }
  };

  // Discard all cloned duplicate monthly block transactions
  const handleDiscardAllDuplicates = async () => {
    if (!(await requestAppConfirm('Discard all duplicate cloned block rows (Jan 2025 rows 49–64 and Oct 2026 rows 671–705)? This prevents double-counting monthly expenses.'))) {
      return;
    }
    const duplicateTxs = await db.transactions.filter((t: Transaction) => Boolean(t.isSampleData)).toArray();
    const ids = duplicateTxs.map((t: Transaction) => t.id);
    await db.transactions.bulkDelete(ids);
    const { recalculateAllAccountBalances } = await import('../db/db');
    await recalculateAllAccountBalances();
    if (healingSummary) {
      setHealingSummary({
        ...healingSummary,
        duplicateBlocks: []
      });
    }
    onRefreshData();
    showAppToast(`Discarded ${ids.length} duplicate transactions from cloned monthly blocks. Your ledger is 100% clean!`, 'success');
  };

  // Handle file drop / upload
  const handleFileUpload = async (file: File) => {
    if (file.name.endsWith('.khumsvault') || file.name.endsWith('.sadavault')) {
      const text = await file.text();
      setPendingVaultFileContent(text);
      setShowDecryptModal(true);
      return;
    }

    if (file.name.endsWith('.json')) {
      const text = await file.text();
      const res = await restoreJSONBackup(text);
      if (res.success) {
        setSuccessMessage('JSON backup restored successfully!');
        setTimeout(() => setSuccessMessage(null), 5000);
        onRefreshData();
      } else {
        setErrorMessage(res.message);
      }
      return;
    }

    if (file.name.endsWith('.csv')) {
      try {
        setIsProcessing(true);
        setErrorMessage(null);
        const text = await file.text();
        const res = await importTotalsCsvText(text);
        setSuccessMessage(
          `Updated ${res.updatedCount} accounts from Totals CSV (${res.skippedDuplicates} duplicates skipped).`
        );
        setTimeout(() => setSuccessMessage(null), 6000);
        onRefreshData();
      } catch (err: any) {
        setErrorMessage(`CSV import error: ${err.message}`);
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    if (!file.name.endsWith('.xlsx') && !file.name.endsWith('.xls')) {
      setErrorMessage('Please upload an Excel (.xlsx/.xls), Totals (.csv), JSON (.json), or encrypted (.khumsvault) file.');
      return;
    }

    try {
      setIsProcessing(true);
      setErrorMessage(null);
      const summary = await parseAndHealExcelWorkbook(file);
      setHealingSummary(summary);
      onRefreshData();
    } catch (err: any) {
      console.error(err);
      setErrorMessage(`Failed to parse workbook: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Run a built-in simulation of importing the user's legacy workbook
  const handleRunSimulation = async () => {
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();

      const rawExpenseData = [
        { 'Date': '2025-10-15', 'Amount': 'dh 63.11', 'Currency': '', 'Category': 'Groceries', 'Spent At': 'Lulu Hypermarket Khalidiyah', 'Source': 'ADCB (AED)' },
        { 'Date': '2025-10-20', 'Amount': 'dn 470.27', 'Currency': '', 'Category': 'Household', 'Spent At': 'Carrefour Marina Mall', 'Source': 'ADCB (AED)' },
        { 'Date': '2025-10-25', 'Amount': 'dn 65', 'Currency': '', 'Category': 'Dining', 'Spent At': 'Al Farooj Shawarma', 'Source': 'ADCB (AED)' },
        { 'Date': '-', 'Amount': 8500, 'Currency': '', 'Category': 'School Fees', 'Spent At': 'Mustafa Tuition Fee 03123456789 Easypaisa', 'Source': 'PKR' },
        { 'Date': '?', 'Amount': 15000, 'Currency': '', 'Category': "Maulana's", 'Spent At': 'Maulana Monthly Wazeefa 03009876543 JazzCash', 'Source': 'PKR' },
        { 'Date': '2025-11-05', 'Amount': 2700, 'Currency': '', 'Category': 'Water', 'Spent At': 'Sufi Water Can delivery', 'Source': '2700' },
        { 'Date': '2025-11-10', 'Amount': 6200, 'Currency': 'PKR', 'Category': 'Exam Fees', 'Spent At': 'Fatima FBIS Board Registration 03335551212', 'Source': 'Al Habib - Rs (PKR)' }
      ];

      for (let i = 8; i <= 85; i++) {
        rawExpenseData.push({
          'Date': `2025-11-${String((i % 28) + 1).padStart(2, '0')}`,
          'Amount': (i % 2 === 0 ? 3200 : 4500) as any,
          'Currency': 'PKR',
          'Category': 'Utilities & Household',
          'Spent At': `Simulated Expense Row #${i}`,
          'Source': 'Al Habib - Rs (PKR)'
        });
      }

      const wsExpense = XLSX.utils.json_to_sheet(rawExpenseData);
      XLSX.utils.book_append_sheet(wb, wsExpense, 'Expense');

      const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const testFile = new File([out], 'Khums - November 30 2025 - Daily.xlsx');

      const summary = await parseAndHealExcelWorkbook(testFile);
      setHealingSummary(summary);
      onRefreshData();
    } catch (err: any) {
      setErrorMessage(`Simulation error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Export clean 6-sheet Excel
  const handleExportExcel = async () => {
    try {
      const blob = await exportToExcelWorkbook();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Sada_Hisab_Clean_Ledger_${getLocalISODate()}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      showAppToast(`Export error: ${err.message}`, 'error');
    }
  };

  // Export Encrypted .khumsvault
  const handleExecuteEncryptExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultPassphrase || vaultPassphrase.length < 6) {
      showAppToast('Passphrase must be at least 6 characters long.', 'warning');
      return;
    }
    if (vaultPassphrase !== confirmPassphrase) {
      showAppToast('Passphrases do not match.', 'info');
      return;
    }

    try {
      const jsonBackup = await exportJSONBackup();
      const encryptedVault = await encryptBackupVault(jsonBackup, vaultPassphrase);
      
      const blob = new Blob([encryptedVault], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Sada_Hisab_Vault_${getLocalISODate()}.khumsvault`;
      a.click();
      URL.revokeObjectURL(url);

      await markBackupCompleted();
      setShowEncryptModal(false);
      setVaultPassphrase('');
      setConfirmPassphrase('');
      setSuccessMessage('Encrypted .khumsvault backup exported successfully! 14-day timer reset.');
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err: any) {
      showAppToast(`Encryption failed: ${err.message}`, 'error');
    }
  };

  // Decrypt and restore .khumsvault
  const handleExecuteDecryptRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingVaultFileContent || !vaultPassphrase) return;

    try {
      const decryptedJson = await decryptBackupVault(pendingVaultFileContent, vaultPassphrase);
      const res = await restoreJSONBackup(decryptedJson);

      if (res.success) {
        setShowDecryptModal(false);
        setVaultPassphrase('');
        setPendingVaultFileContent(null);
        setSuccessMessage('Encrypted vault successfully verified, decrypted, and restored!');
        setTimeout(() => setSuccessMessage(null), 5000);
        onRefreshData();
      } else {
        showAppToast(res.message, 'info');
      }
    } catch (err: any) {
      showAppToast(`Decryption failed: Incorrect passphrase or damaged cryptographic ciphertext.`, 'error');
    }
  };

  // Export standard JSON
  const handleExportJSON = async () => {
    try {
      const json = await exportJSONBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Sada_Hisab_Backup_${getLocalISODate()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      showAppToast(`Backup error: ${err.message}`, 'error');
    }
  };

  // Restore standard JSON
  const handleRestoreJSON = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.endsWith('.khumsvault')) {
      const text = await file.text();
      setPendingVaultFileContent(text);
      setShowDecryptModal(true);
      return;
    }

    const text = await file.text();
    const res = await restoreJSONBackup(text);
    if (res.success) {
      showAppToast('Backup restored successfully!', 'success');
      onRefreshData();
    } else {
      showAppToast(res.message, 'info');
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Header Banner */}
      <div className="bg-white dark:bg-gradient-to-r dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-900 border border-slate-200 dark:border-emerald-900/50 rounded-2xl p-5 sm:p-6 shadow-sm dark:shadow-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="h-12 w-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
              <FileSpreadsheet className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">Backup, Statements &amp; Cloud Sync</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Download CSV/Excel/PDF statements, sync with Google Sheets, or restore <code className="text-emerald-700 dark:text-emerald-400">.khumsvault</code> backups.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenReports && (
              <button
                onClick={onOpenReports}
                className="flex items-center space-x-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md transition"
              >
                <FileText className="h-4 w-4" />
                <span>Reports &amp; Statements</span>
              </button>
            )}
            {onOpenGoogleSheetModal && (
              <button
                onClick={onOpenGoogleSheetModal}
                className="flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Google Sheet Sync</span>
              </button>
            )}

            <button
              onClick={async () => {
                if (!(await requestAppConfirm('Reset all account balances, transactions, and Khums to your Google Sheet baseline (keeping your monthly bills/labels)?'))) {
                  return;
                }
                await resetToSheetBaseline(true);
                onRefreshData();
                setSuccessMessage('Reset complete: Totals & Khums synced to Sheet baseline; monthly bills kept.');
                setTimeout(() => setSuccessMessage(null), 5000);
              }}
              className="flex items-center space-x-1.5 px-3.5 py-2 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-semibold transition"
            >
              <RotateCcw className="h-4 w-4 text-amber-400" />
              <span>Reset to Sheet Baseline</span>
            </button>
          </div>
        </div>

        {successMessage && (
          <div className="mt-4 p-3 bg-emerald-950/90 border border-emerald-700 text-emerald-200 rounded-xl text-xs font-semibold flex items-center space-x-2 animate-in fade-in">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>{successMessage}</span>
          </div>
        )}
      </div>

      {errorMessage && (
        <div className="p-4 bg-rose-950/80 border border-rose-800 text-rose-300 rounded-2xl text-xs font-semibold flex items-center space-x-2">
          <AlertTriangle className="h-4 w-4 text-rose-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Drag & Drop Upload Zone */}
      <div 
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) handleFileUpload(file);
        }}
        className={`border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition ${
          isDragging 
            ? 'border-emerald-500 bg-emerald-950/20' 
            : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
        }`}
      >
        <UploadCloud className="h-12 w-12 mx-auto text-emerald-400 mb-3 animate-pulse" />
        <h4 className="text-base font-bold text-white">
          Drop your Excel, Totals CSV, JSON, or .khumsvault file here
        </h4>
        <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
          Supports Excel (.xlsx/.xls), exported Google Sheet Totals (.csv), readable JSON (.json), and encrypted (.khumsvault) backups.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
          <label className="inline-flex items-center space-x-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-emerald-950/40 cursor-pointer transition">
            <FileSpreadsheet className="h-4 w-4" />
            <span>Import Excel / Totals CSV</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileUpload(file);
              }}
              className="hidden"
            />
          </label>

          <label className="inline-flex items-center space-x-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 rounded-xl text-xs font-semibold shadow-md cursor-pointer transition">
            <FileJson className="h-4 w-4" />
            <span>Restore JSON</span>
            <input
              type="file"
              accept=".json"
              onChange={handleRestoreJSON}
              className="hidden"
            />
          </label>

          <label className="inline-flex items-center space-x-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-slate-700 rounded-xl text-xs font-semibold shadow-md cursor-pointer transition">
            <Lock className="h-4 w-4" />
            <span>Restore .khumsvault</span>
            <input
              type="file"
              accept=".khumsvault,.sadavault"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileUpload(file);
              }}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Duplicate Monthly Block Resolver Banner */}
      {healingSummary && healingSummary.duplicateBlocks && healingSummary.duplicateBlocks.length > 0 && (
        <div className="bg-amber-950/80 border border-amber-600/60 rounded-2xl p-5 shadow-xl space-y-4 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-800/40 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/30">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white uppercase tracking-wider">
                  Duplicate Monthly Block Resolver ({healingSummary.duplicateBlocks.length} Cloned Blocks Found)
                </h4>
                <p className="text-xs text-amber-200/80">
                  Forensic audit detected copy-pasted blocks in your Expense sheet (specifically Jan 2025 rows 49–64 vs 31–46, and Oct 2026 rows 671–705 vs 634–668).
                </p>
              </div>
            </div>
            <button
              onClick={handleDiscardAllDuplicates}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-md transition whitespace-nowrap"
            >
              Discard Duplicate Blocks in 1-Click
            </button>
          </div>

          <div className="space-y-2">
            {healingSummary.duplicateBlocks.map((dup, dIdx) => (
              <div key={dIdx} className="p-3 bg-slate-950/80 border border-amber-800/40 rounded-xl flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-white block">{dup.clonedBlock.cloneReason}</span>
                  <span className="text-[11px] text-slate-400">
                    Block #{dup.clonedBlock.blockIndex + 1} (Rows {dup.clonedBlock.startRow}–{dup.clonedBlock.endRow}) duplicates Month {dup.originalBlock.billingMonth} ({dup.clonedBlock.rowCount} rows, ₨ {dup.clonedBlock.totalAmountPKR.toLocaleString()})
                  </span>
                </div>
                <span className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-900/60 text-amber-300 border border-amber-700/60">
                  Auto-Flagged (Pending Discard)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Row-66 Truncation Bug Fix Comparison Card */}
      {healingSummary && healingSummary.reconciliation && (
        <div className="bg-slate-900/90 border border-emerald-800/40 rounded-2xl p-5 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white uppercase tracking-wider">
                  Row-66 Truncation Bug Resolved & Reconciliation Card
                </h4>
                <p className="text-xs text-slate-400">
                  Old Excel formula stopped calculating sums at row 66. Sada Hisab recalculated all {healingSummary.totalRowsProcessed}+ rows!
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
              100% Fixed
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {healingSummary.reconciliation.map(rec => (
              <div key={rec.accountId} className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold text-white truncate max-w-[150px]">
                    {rec.accountName}
                  </h5>
                  <span className="text-[10px] text-slate-400 font-mono">{rec.currency}</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-800/60">
                  <div>
                    <span className="text-[10px] text-slate-500">Old Excel (Row 66):</span>
                    <div className="text-slate-400 font-mono line-through">
                      {formatCurrency(rec.excelRow66Balance, rec.currency)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-emerald-400 font-medium">True Full Balance:</span>
                    <div className="text-emerald-400 font-mono font-bold">
                      {formatCurrency(rec.recalculatedFullBalance, rec.currency)}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-cyan-300 font-mono bg-cyan-950/40 px-2 py-0.5 rounded border border-cyan-900/40">
                  Discrepancy: +{formatCurrency(rec.discrepancy, rec.currency)} recovered
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Export Section with 4 Formats */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
        <h4 className="text-sm font-bold text-white uppercase tracking-wider">
          Export & Local Backup Formats
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          
          {/* Format 1: AES-256 Encrypted .khumsvault */}
          <div className="bg-slate-950/70 border border-emerald-900/60 rounded-xl p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-emerald-400 font-bold text-sm">
                <Lock className="h-4 w-4" />
                <span>Encrypted (.khumsvault)</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                AES-256-GCM cipher with PBKDF2 passphrase key derivation (100,000 iterations). Maximum security.
              </p>
            </div>
            <button
              onClick={() => setShowEncryptModal(true)}
              className="flex items-center justify-center space-x-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold shadow-md transition"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export .khumsvault</span>
            </button>
          </div>

          {/* Format 2: Excel Workbook (.xlsx) */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-white font-bold text-sm">
                <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                <span>Clean Excel (.xlsx)</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Generates a clean 6-sheet workbook: Expense, Income, Transferred, Totals, Khums, and Sponsorships.
              </p>
            </div>
            <button
              onClick={handleExportExcel}
              className="flex items-center justify-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold border border-slate-700 transition"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download .xlsx</span>
            </button>
          </div>

          {/* Format 3: JSON Full Backup */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-white font-bold text-sm">
                <FileJson className="h-4 w-4 text-cyan-400" />
                <span>Plain JSON Backup</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Direct JSON dump of Dexie stores for debugging or developer migration.
              </p>
            </div>
            <button
              onClick={handleExportJSON}
              className="flex items-center justify-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold border border-slate-700 transition"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>
          </div>

          {/* Format 4: Executive Presentation Dossier (Tahaluf Blueprint) */}
          <div className="bg-slate-950/70 border border-purple-900/60 rounded-xl p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-purple-300 font-bold text-sm">
                <FileText className="h-4 w-4 text-purple-400" />
                <span>Executive Dossier</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Printable executive financial dossier & slide summary: Net Worth, burn rate pacing, & Khums audit.
              </p>
            </div>
            <button
              onClick={() => generateExecutiveHtmlDossier()}
              className="flex items-center justify-center space-x-1.5 px-3 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md transition"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Generate Dossier</span>
            </button>
          </div>

        </div>
      </div>

      {/* 1. Google Sheet Live 2-Way Sync (Separate from Google Drive Vault) */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-emerald-900/50 rounded-2xl p-5 sm:p-6 shadow-sm dark:shadow-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                Google Sheet Live 2-Way Sync (Spreadsheet)
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {sheetConfig.isExplicitlyUnlinked
                  ? 'No Google Sheet linked yet. Click "Link / Configure Sheet" to connect your own Sheet.'
                  : `Linked to Sheet ID: ${sheetConfig.sheetId.slice(0, 14)}... • Syncs rows, FX Locked flags, Khums & Loans.`}{' '}
                {sheetOutboxCount > 0 ? `(${sheetOutboxCount} pending push)` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleQuickSheetSync}
              disabled={isSheetSyncing}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSheetSyncing ? 'animate-spin' : ''}`} />
              <span>{sheetConfig.isExplicitlyUnlinked ? 'Link Sheet' : 'Sync Now (2-Way)'}</span>
            </button>
            {onOpenGoogleSheetModal && (
              <button
                type="button"
                onClick={onOpenGoogleSheetModal}
                className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition"
              >
                Configure / Link Sheet
              </button>
            )}
            {!sheetConfig.isExplicitlyUnlinked && sheetConfig.sheetUrl && (
              <a
                href={sheetConfig.sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 bg-slate-100 dark:bg-slate-950 hover:bg-slate-200 dark:hover:bg-slate-800 text-emerald-700 dark:text-emerald-400 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold transition"
              >
                Open Sheet ↗
              </a>
            )}
          </div>
        </div>
      </div>

      {/* 2. Google Drive Cloud Vault (Full JSON Backup & Multi-Device Restore) */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm dark:shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="h-10 w-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-500 shrink-0">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                Google Drive Cloud Vault (Full JSON Backup &amp; New Phone Restore)
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Saves full JSON snapshots (accounts, transactions, learned SMS rules, cards, and settings) to your Google Drive <code className="text-cyan-600 dark:text-cyan-400">SadaCash_Backups/</code> folder.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={gdriveAutoBackup}
              onChange={e => {
                const next = e.target.checked;
                setGdriveAutoBackup(next);
                setGDriveAutoBackupEnabled(next);
                showAppToast(
                  next ? '24h Google Drive Auto-Backup enabled.' : '24h Google Drive Auto-Backup paused.',
                  'info'
                );
              }}
              className="rounded border-slate-400 text-emerald-600"
            />
            <span>Auto-Backup (24h)</span>
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={gdriveClientId}
            onChange={e => setGdriveClientId(e.target.value)}
            placeholder="Google OAuth 2.0 Client ID (xxxxx.apps.googleusercontent.com)"
            className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white font-mono"
          />
          <button
            type="button"
            onClick={handleConnectGDrive}
            disabled={isGdriveBusy}
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isGdriveBusy ? 'animate-spin' : ''}`} />
            <span>{gdriveToken ? 'Refresh Drive' : 'Connect Google Drive'}</span>
          </button>
          {gdriveToken && (
            <button
              type="button"
              onClick={handleBackupToGDrive}
              disabled={isGdriveBusy}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 shrink-0"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Backup Now to Drive</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <button
            type="button"
            onClick={() => setShowGdriveHelp(v => !v)}
            className="text-cyan-600 dark:text-cyan-400 font-semibold hover:underline"
          >
            {showGdriveHelp ? 'Hide Client ID Setup Guide ▲' : 'How to get a free Google OAuth Client ID (30 sec) ▼'}
          </button>
          <span className="text-slate-500">
            On-device 24h Auto-Backup + Time Machine always runs locally even without Drive OAuth.
          </span>
        </div>

        {showGdriveHelp && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
            <div><strong>1.</strong> Open <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" className="text-cyan-600 dark:text-cyan-400 underline">Google Cloud Credentials</a> &amp; enable <strong>Google Drive API</strong>.</div>
            <div><strong>2.</strong> Create Credentials → <strong>OAuth client ID</strong> → Application type: <strong>Web application</strong>.</div>
            <div><strong>3.</strong> Add your app origin (e.g. <code>https://itsjohn9-cell.github.io</code>) under Authorized JavaScript origins, paste the Client ID above, and tap <strong>Connect Google Drive</strong>.</div>
          </div>
        )}

        {gdriveFiles.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Available Cloud Backups ({gdriveFiles.length})
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-44 overflow-y-auto">
              {gdriveFiles.map(file => (
                <div key={file.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">{file.name}</div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      {new Date(file.createdTime).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestoreFromGDrive(file)}
                    disabled={isGdriveBusy}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-800 dark:text-slate-200 font-semibold transition shrink-0"
                  >
                    1-Tap Restore
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Rolling 10-Snapshot Time Machine */}
      <TimeMachineCard onRestored={onRefreshData} />

      {/* Encrypt Passphrase Modal */}
      {showEncryptModal && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Lock className="h-5 w-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Create Encrypted .khumsvault Backup</h3>
              </div>
              <button onClick={() => setShowEncryptModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteEncryptExport} className="space-y-4">
              <div>
                <label className="text-xs text-slate-400">Vault Passphrase (Min. 6 chars)</label>
                <input
                  type="password"
                  required
                  placeholder="Enter strong passphrase..."
                  value={vaultPassphrase}
                  onChange={(e) => setVaultPassphrase(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400">Confirm Passphrase</label>
                <input
                  type="password"
                  required
                  placeholder="Re-enter passphrase..."
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="p-3 bg-emerald-950/40 border border-emerald-900/60 rounded-xl text-[11px] text-emerald-200">
                Your passphrase derives a 256-bit AES-GCM key directly in your browser. If you lose this passphrase, the data cannot be recovered by anyone.
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowEncryptModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition"
                >
                  Encrypt & Download
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Decrypt Passphrase Modal */}
      {showDecryptModal && (
        <div className="sada-modal-overlay">
          <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <KeyRound className="h-5 w-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Unlock & Restore .khumsvault</h3>
              </div>
              <button onClick={() => setShowDecryptModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteDecryptRestore} className="space-y-4">
              <div>
                <label className="text-xs text-slate-400">Vault Passphrase</label>
                <input
                  type="password"
                  required
                  autoFocus
                  placeholder="Enter vault passphrase..."
                  value={vaultPassphrase}
                  onChange={(e) => setVaultPassphrase(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="p-3 bg-amber-950/40 border border-amber-900/60 rounded-xl text-[11px] text-amber-200">
                Warning: Restoring this encrypted vault will replace existing local records with the decrypted data from the backup archive.
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowDecryptModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition"
                >
                  Decrypt & Restore
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
