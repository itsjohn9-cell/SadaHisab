import React, { useState, useEffect, useCallback, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import {
  db,
  initializeDatabase
} from './db/db';
import {
  Account,
  Transaction,
  FXRate,
  KhumsSnapshot,
  Sponsorship,
  RosterItem,
  AppSecuritySettings,
  DisplayCurrency
} from './types';
import { fetchLiveFXRates } from './services/fxService';
import {
  getSecuritySettings,
  saveSecuritySettings,
  checkBackupRecency,
  applyNativeScreenshotProtection
} from './services/cryptoSecurity';
import { getKhumsRemainingPKR } from './services/khumsEngine';
import {
  FeatureRegistryState,
  OptionalFeatureKey,
  dismissUnusedNudge,
  getFeatureRegistryState,
  markFeatureUsed,
  setFeatureEnabled
} from './services/featureFlags';
import { Navbar, NavTabType } from './components/Navbar';
import { startLiveBridgeListener, broadcastBudgetSnapshot, broadcastFXRates } from './services/liveBridgeSync';
import {
  autoSyncGoogleSheetInBackground,
  getGoogleSheetConfig,
  getSheetOutboxCount
} from './services/googleSheetSync';
import { runAutoBackupIfDue } from './services/excelHealer';
import { parseSsoHashOnBoot, getActivePassportSession } from './services/sada-bridge';
import { DashboardView } from './components/DashboardView';
import type { PlusMenuMode } from './components/QuickActionHubModal';
import { AppLockScreen } from './components/AppLockScreen';
import { SmartCaptureModal } from './components/SmartCaptureModal';
import { PrivacyRevealModal } from './components/PrivacyRevealModal';
import { SecuritySettingsModal } from './components/SecuritySettingsModal';
import { BackupReminderBanner } from './components/BackupReminderBanner';
import { AppFeedbackHost } from './components/AppFeedbackHost';

const QuickActionHubModal = React.lazy(() =>
  import('./components/QuickActionHubModal').then(m => ({ default: m.QuickActionHubModal }))
);
const TransactionModal = React.lazy(() =>
  import('./components/TransactionModal').then(m => ({ default: m.TransactionModal }))
);
const QuickPasteModal = React.lazy(() =>
  import('./components/QuickPasteModal').then(m => ({ default: m.QuickPasteModal }))
);
const OnboardingWizardModal = React.lazy(() =>
  import('./components/OnboardingWizardModal').then(m => ({ default: m.OnboardingWizardModal }))
);
const BillScannerModal = React.lazy(() =>
  import('./components/BillScannerModal').then(m => ({ default: m.BillScannerModal }))
);
const VoiceLoggerModal = React.lazy(() =>
  import('./components/VoiceLoggerModal').then(m => ({ default: m.VoiceLoggerModal }))
);
const GoogleSheetSyncModal = React.lazy(() =>
  import('./components/GoogleSheetSyncModal').then(m => ({ default: m.GoogleSheetSyncModal }))
);
const DeletedHistoryModal = React.lazy(() =>
  import('./components/DeletedHistoryModal').then(m => ({ default: m.DeletedHistoryModal }))
);

const BillsAndLedgerView = React.lazy(() =>
  import('./components/BillsAndLedgerView').then(m => ({ default: m.BillsAndLedgerView }))
);
const KhumsView = React.lazy(() =>
  import('./components/KhumsView').then(m => ({ default: m.KhumsView }))
);
const MoreFeaturesView = React.lazy(() =>
  import('./components/MoreFeaturesView').then(m => ({ default: m.MoreFeaturesView }))
);
const MagicInboxView = React.lazy(() =>
  import('./components/MagicInboxView').then(m => ({ default: m.MagicInboxView }))
);
const HealerQueueView = React.lazy(() =>
  import('./components/HealerQueueView').then(m => ({ default: m.HealerQueueView }))
);
const PlannedRemindersView = React.lazy(() =>
  import('./components/PlannedRemindersView').then(m => ({ default: m.PlannedRemindersView }))
);
const ImportExportView = React.lazy(() =>
  import('./components/ImportExportView').then(m => ({ default: m.ImportExportView }))
);
const ReconciliationAuditView = React.lazy(() =>
  import('./components/ReconciliationAuditView').then(m => ({ default: m.ReconciliationAuditView }))
);
const AdvancedReportsView = React.lazy(() =>
  import('./components/AdvancedReportsView').then(m => ({ default: m.AdvancedReportsView }))
);
const LoansLedgerView = React.lazy(() =>
  import('./components/LoansLedgerView').then(m => ({ default: m.LoansLedgerView }))
);
const CoordinatorManagerView = React.lazy(() =>
  import('./components/CoordinatorManagerView').then(m => ({ default: m.CoordinatorManagerView }))
);
const NoCodeStudioView = React.lazy(() =>
  import('./components/NoCodeStudioView').then(m => ({ default: m.NoCodeStudioView }))
);
const AccountsAndCardsView = React.lazy(() =>
  import('./components/AccountsAndCardsView').then(m => ({ default: m.AccountsAndCardsView }))
);
import { platformBridge } from './services/platformBridge';
import {
  STAGED_QUEUE_EVENT,
  drainNativeNotificationsToQueue,
  loadStagedInbox,
  stageParsedResults
} from './services/magicQueue';
import { parseSMSMessage } from './services/smsParser';
import { pushAppNotification } from './services/syncGuard';
import { Plus, ArrowLeft } from 'lucide-react';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTabType>('dashboard');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [fxRates, setFxRates] = useState<FXRate[]>([]);
  const [khumsSnapshots, setKhumsSnapshots] = useState<KhumsSnapshot[]>([]);
  const [sponsorships, setSponsorships] = useState<Sponsorship[]>([]);
  const [rosterItems, setRosterItems] = useState<RosterItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncingFX, setIsSyncingFX] = useState(false);

  // Modals
  const [isPlusHubOpen, setIsPlusHubOpen] = useState(false);
  const [plusHubMode, setPlusHubMode] = useState<PlusMenuMode>('MENU');
  const [plusHubAccountId, setPlusHubAccountId] = useState<string | undefined>(undefined);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isQuickPasteOpen, setIsQuickPasteOpen] = useState(false);
  const [isBillScannerOpen, setIsBillScannerOpen] = useState(false);
  const [isVoiceLoggerOpen, setIsVoiceLoggerOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isGoogleSheetModalOpen, setIsGoogleSheetModalOpen] = useState(false);
  const [isGlobalHistoryOpen, setIsGlobalHistoryOpen] = useState(false);
  const [focusKhumsPay, setFocusKhumsPay] = useState(false);
  const [billsLedgerSubTab, setBillsLedgerSubTab] = useState<'bills' | 'ledger' | 'sponsorships'>('ledger');
  const [billsLedgerFilter, setBillsLedgerFilter] = useState<'ALL' | 'NEEDS_REVIEW' | 'KHUMS'>('ALL');
  const [billsAccountFilter, setBillsAccountFilter] = useState<'ALL' | string>('ALL');
  const [billsCardLast4Filter, setBillsCardLast4Filter] = useState<'ALL' | string>('ALL');
  const [pastedClipboardText, setPastedClipboardText] = useState('');

  // Display Currency (Original Currencies by default on every app open, or PKR | AED | USD)
  const [primaryCurrency, setPrimaryCurrency] = useState<DisplayCurrency>('PKR');
  const [isOriginalCurrencyMode, setIsOriginalCurrencyMode] = useState<boolean>(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Feature Toggles & 30-day usage tracker
  const [featureState, setFeatureState] = useState<FeatureRegistryState>(getFeatureRegistryState);
  const [stagedInboxCount, setStagedInboxCount] = useState<number>(() => loadStagedInbox().length);

  // Security & App Lock State (Always locked on launch)
  const [securitySettings, setSecuritySettings] = useState<AppSecuritySettings>({
    isAppLockEnabled: true,
    hasBiometrics: false,
    autoLockTimeoutMs: 300000
  });
  const [isLocked, setIsLocked] = useState<boolean>(true);
  const [isPrivacyRevealModalOpen, setIsPrivacyRevealModalOpen] = useState<boolean>(false);
  const lastActivityRef = useRef<number>(Date.now());

  // 14-Day Backup Health Reminder
  const [backupReminder, setBackupReminder] = useState<{ daysSinceLastBackup: number; needsReminder: boolean }>({
    daysSinceLastBackup: 0,
    needsReminder: false
  });
  const [dismissedReminder, setDismissedReminder] = useState<boolean>(false);

  // 2-Way Sheet Sync Badge State
  const [sheetSyncStatus, setSheetSyncStatus] = useState<'IDLE' | 'SYNCING' | 'SUCCESS' | 'ERROR'>(() => getGoogleSheetConfig().syncStatus);
  const [sheetOutboxCount, setSheetOutboxCount] = useState<number>(() => getSheetOutboxCount());
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const [isSmartCaptureOpen, setIsSmartCaptureOpen] = useState<boolean>(false);
  const [pullDistance, setPullDistance] = useState<number>(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState<boolean>(false);
  const pullStartYRef = useRef<number | null>(null);
  const backgroundedAtRef = useRef<number | null>(null);

  // Discreet Privacy Mode (Always masked on launch)
  const [isPrivacyMasked, setIsPrivacyMasked] = useState<boolean>(true);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleTogglePrivacyMask = () => {
    if (isPrivacyMasked) {
      if (securitySettings.pinHash || securitySettings.hasBiometrics) {
        setIsPrivacyRevealModalOpen(true);
      } else {
        setIsPrivacyMasked(false);
        showToast('Balances revealed.');
      }
    } else {
      setIsPrivacyMasked(true);
      showToast('Balances hidden.');
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleTogglePrivacyMask();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPrivacyMasked, securitySettings]);

  // Multi-Platform Bridge Initializer
  useEffect(() => {
    platformBridge.requestPersistentStorage();
    platformBridge.setupDeepLinkListener(({ text, source }) => {
      setPastedClipboardText(text);
      setIsQuickPasteOpen(true);
      showToast(`Pushed from ${source || 'Android Intent'}!`);
    });
    db.khums_snapshots.toArray().then(snaps => {
      const pending = snaps
        .filter(s => s.year >= 2026 && getKhumsRemainingPKR(s) > 0)
        .sort((a, b) => b.year - a.year)[0];
      platformBridge.schedulePersistentReminders(
        pending ? { year: pending.year, remainingPKR: getKhumsRemainingPKR(pending) } : undefined
      );
    }).catch(() => {
      platformBridge.schedulePersistentReminders();
    });

    let stopBridge: (() => void) | null = null;
    (async () => {
      const sso = await parseSsoHashOnBoot();
      const session = sso || getActivePassportSession();
      if (session && session.sada_uid_hash && session.master_key_raw) {
        stopBridge = startLiveBridgeListener(session.sada_uid_hash, session.master_key_raw);
      }
    })();

    const unsubNativeNotif = platformBridge.subscribeNativeNotifications(async text => {
      const currentAccs = await db.accounts.toArray();
      const parsed = await parseSMSMessage(text, currentAccs);
      const { added, allStaged } = stageParsedResults([parsed], 'AUTO_NOTIFICATION');
      setStagedInboxCount(allStaged.length);
      if (added.length > 0) {
        showToast('Auto-captured bank alert in Magic Inbox (awaiting your edit/confirm).');
      }
    });

    const handleQueueChanged = () => setStagedInboxCount(loadStagedInbox().length);
    window.addEventListener(STAGED_QUEUE_EVENT, handleQueueChanged);

    const handleShortcutAction = (e: any) => {
      const act = e.detail?.action;
      if (act === 'paste') setIsQuickPasteOpen(true);
      else if (act === 'voice') setIsVoiceLoggerOpen(true);
      else if (act === 'scan') setIsBillScannerOpen(true);
      else if (act === 'roster') setActiveTab('activity');
    };
    window.addEventListener('sadacash-shortcut-action', handleShortcutAction);

    const runAutoSheetSync = () => {
      setSheetSyncStatus('SYNCING');
      autoSyncGoogleSheetInBackground().then(res => {
        setSheetSyncStatus(getGoogleSheetConfig().syncStatus);
        setSheetOutboxCount(getSheetOutboxCount());
        if (res.changed) {
          refreshAllData();
          showToast(`Synced from Google Sheet (${res.importedCount} new, ${res.updatedCount} updated, ${res.deletedCount} deleted).`);
        }
      });
    };
    runAutoSheetSync();
    window.addEventListener('focus', runAutoSheetSync);
    window.addEventListener('online', runAutoSheetSync);

    return () => {
      if (stopBridge) stopBridge();
      unsubNativeNotif();
      window.removeEventListener(STAGED_QUEUE_EVENT, handleQueueChanged);
      window.removeEventListener('sadacash-shortcut-action', handleShortcutAction);
      window.removeEventListener('focus', runAutoSheetSync);
      window.removeEventListener('online', runAutoSheetSync);
    };
  }, []);

  const refreshAllData = useCallback(async () => {
    try {
      const [accs, txs, fx, khums, spons, roster, sec, bRecency] = await Promise.all([
        db.accounts.toArray(),
        db.transactions.toArray(),
        db.fx_rates.toArray(),
        db.khums_snapshots.toArray(),
        db.sponsorships.toArray(),
        db.roster_items.toArray(),
        getSecuritySettings(),
        checkBackupRecency()
      ]);

      setAccounts(accs);
      setTransactions(txs);
      setFxRates(fx);
      setKhumsSnapshots(khums);
      setSponsorships(spons);
      setRosterItems(roster);
      setSecuritySettings(sec);
      setBackupReminder(bRecency);
      setSheetSyncStatus(getGoogleSheetConfig().syncStatus);
      setSheetOutboxCount(getSheetOutboxCount());

      const totalBalancePKR = accs.reduce((sum, a) => sum + (a.currency === 'PKR' ? a.currentBalance : 0), 0);
      const totalAED = accs.filter(a => a.currency === 'AED').reduce((sum, a) => sum + a.currentBalance, 0);
      const totalUSD = accs.filter(a => a.currency === 'USD').reduce((sum, a) => sum + a.currentBalance, 0);
      void broadcastBudgetSnapshot({
        totalBalancePKR,
        totalAED,
        totalUSD,
        accountsCount: accs.length
      });
    } catch (err) {
      console.error('Error refreshing local database:', err);
    }
  }, []);

  useEffect(() => {
    refreshAllData();
  }, [activeTab, refreshAllData]);

  useEffect(() => {
    async function init() {
      setIsLoading(true);
      const initRes = await initializeDatabase();
      if (initRes?.needsOnboarding) {
        setIsOnboardingOpen(true);
      }
      await runAutoBackupIfDue();
      await refreshAllData();
      const sec = await getSecuritySettings();
      setSecuritySettings(sec);
      applyNativeScreenshotProtection(Boolean(sec.blockScreenshots));
      setIsLocked(!initRes?.needsOnboarding);
      setIsLoading(false);

      const urlParams = new URLSearchParams(window.location.search);
      const quickAddParam = urlParams.get('quickAdd');
      if (quickAddParam) {
        setPastedClipboardText(quickAddParam);
        setIsQuickPasteOpen(true);
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }
    init();
  }, [refreshAllData]);

  // 5-Minute Inactivity Auto-Lock & 2-Min Re-Mask
  useEffect(() => {
    const handleUserActivity = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('mousemove', handleUserActivity);
    window.addEventListener('keydown', handleUserActivity);
    window.addEventListener('click', handleUserActivity);
    window.addEventListener('touchstart', handleUserActivity);

    const interval = setInterval(() => {
      const idleTime = Date.now() - lastActivityRef.current;
      if (!isPrivacyMasked && idleTime >= 20000) {
        setIsPrivacyMasked(true);
      }
      if (!isLocked && idleTime >= (securitySettings.autoLockTimeoutMs || 300000)) {
        setIsLocked(true);
        setIsPrivacyMasked(true);
      }
    }, 5000);

    const handleVisibilityChange = () => {
      if (document.hidden) {
        backgroundedAtRef.current = Date.now();
      } else if (backgroundedAtRef.current) {
        const awayMs = Date.now() - backgroundedAtRef.current;
        backgroundedAtRef.current = null;
        if (awayMs >= 60000 && securitySettings.isAppLockEnabled && securitySettings.pinHash) {
          setIsLocked(true);
          setIsPrivacyMasked(true);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const handleCloseTopmostOverlay = (): boolean => {
      // 1. Check App-level modals first
      if (isSmartCaptureOpen) { setIsSmartCaptureOpen(false); return true; }
      if (isPrivacyRevealModalOpen) { setIsPrivacyRevealModalOpen(false); return true; }
      if (isPlusHubOpen) { setIsPlusHubOpen(false); return true; }
      if (isAddModalOpen) { setIsAddModalOpen(false); return true; }
      if (isQuickPasteOpen) { setIsQuickPasteOpen(false); return true; }
      if (isBillScannerOpen) { setIsBillScannerOpen(false); return true; }
      if (isVoiceLoggerOpen) { setIsVoiceLoggerOpen(false); return true; }
      if (isSecurityModalOpen) { setIsSecurityModalOpen(false); return true; }
      if (isGoogleSheetModalOpen) { setIsGoogleSheetModalOpen(false); return true; }

      // 2. Close any child modal/sheet (.sada-modal-overlay or .sada-sheet-card)
      const overlays = Array.from(document.querySelectorAll('.sada-modal-overlay, .sada-sheet-card'));
      if (overlays.length > 0) {
        const top = overlays[overlays.length - 1];
        const closeBtn = top.querySelector(
          'button[aria-label*="Close"], button:has(svg.lucide-x)'
        ) as HTMLButtonElement | null;
        if (closeBtn) {
          closeBtn.click();
          return true;
        }
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return true;
      }
      return false;
    };

    const backListenerPromise = platformBridge.isNative()
      ? CapacitorApp.addListener('backButton', ({ canGoBack }) => {
          if (handleCloseTopmostOverlay()) return;
          if (activeTab !== 'dashboard') {
            setActiveTab('dashboard');
            return;
          }
          if (canGoBack) {
            window.history.back();
          } else {
            CapacitorApp.minimizeApp().catch(() => {});
          }
        })
      : null;

    const handlePopState = () => {
      handleCloseTopmostOverlay();
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('mousemove', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('click', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('popstate', handlePopState);
      backListenerPromise?.then(h => h.remove()).catch(() => {});
      clearInterval(interval);
    };
  }, [
    securitySettings,
    isLocked,
    isPrivacyMasked,
    activeTab,
    isSmartCaptureOpen,
    isPrivacyRevealModalOpen,
    isPlusHubOpen,
    isAddModalOpen,
    isQuickPasteOpen,
    isBillScannerOpen,
    isVoiceLoggerOpen,
    isSecurityModalOpen,
    isGoogleSheetModalOpen
  ]);

  const handleSyncSheetNow = async () => {
    setSheetSyncStatus('SYNCING');
    const res = await autoSyncGoogleSheetInBackground(true);
    setSheetSyncStatus(getGoogleSheetConfig().syncStatus);
    setSheetOutboxCount(getSheetOutboxCount());
    if (res.changed) {
      await refreshAllData();
      showToast(`Synced: ${res.importedCount} new, ${res.updatedCount} updated, ${res.deletedCount} deleted.`);
    } else {
      showToast(getGoogleSheetConfig().lastSyncMessage || 'Google Sheet is up to date.');
    }
  };

  const handleSyncFX = async () => {
    setIsSyncingFX(true);
    const res = await fetchLiveFXRates();
    await refreshAllData();
    setIsSyncingFX(false);
    showToast(res.message);

    const ratesMap: Record<string, number> = {};
    const fxList = await db.fx_rates.toArray();
    fxList.forEach(r => {
      ratesMap[r.currency] = r.effectiveRate || r.liveRate;
    });
    void broadcastFXRates(ratesMap);
  };

  const openPlusMenu = (mode: PlusMenuMode = 'MENU', accountId?: string) => {
    setPlusHubMode(mode);
    setPlusHubAccountId(accountId);
    setIsPlusHubOpen(true);
  };

  const handleLaunchOptionalFeature = (key: OptionalFeatureKey, targetTab?: NavTabType) => {
    setFeatureState(markFeatureUsed(key));
    if (key === 'sms_paste') setIsQuickPasteOpen(true);
    else if (key === 'bill_scanner') setIsBillScannerOpen(true);
    else if (key === 'voice_logger') setIsVoiceLoggerOpen(true);
    else if (targetTab) setActiveTab(targetTab);
  };

  const needsReviewCount =
    transactions.filter(t => t.status === 'NEEDS_REVIEW').length + stagedInboxCount;
  const khumsPendingBadge = khumsSnapshots.some(k => k.year >= 2026 && getKhumsRemainingPKR(k) > 0);
  const isMoreSubTab = [
    'magic-inbox',
    'coordinators',
    'reminders',
    'reports',
    'loans',
    'reconcile',
    'healer',
    'studio'
  ].includes(activeTab);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center animate-pulse">
          <div className="h-6 w-6 rounded-lg bg-emerald-400" />
        </div>
        <p className="text-sm font-semibold text-slate-300">Loading Sada Hisab...</p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-slate-950 text-slate-100 flex flex-col selection:bg-emerald-500 selection:text-white relative">
      {isLocked && (
        <AppLockScreen
          securitySettings={securitySettings}
          onUnlock={async () => {
            setIsLocked(false);
            lastActivityRef.current = Date.now();
            const currentAccs = await db.accounts.toArray();
            const { addedCount, totalStaged } = await drainNativeNotificationsToQueue(currentAccs);
            setStagedInboxCount(totalStaged);
            if (addedCount > 0) {
              pushAppNotification({
                kind: 'SMS_PULLED',
                title: `Pulled ${addedCount} New SMS Alert(s)`,
                detail: `${totalStaged} item(s) staged in Magic Inbox for review.`,
                severity: 'info'
              });
              setActiveTab('magic-inbox');
              showToast(`Staged ${addedCount} captured alert(s) in Magic Inbox for review.`);
            }
          }}
          onSaveSecuritySettings={async updated => {
            await saveSecuritySettings(updated);
            setSecuritySettings(updated);
          }}
        />
      )}

      <PrivacyRevealModal
        isOpen={isPrivacyRevealModalOpen}
        onClose={() => setIsPrivacyRevealModalOpen(false)}
        onSuccess={() => {
          setIsPrivacyMasked(false);
          lastActivityRef.current = Date.now();
          showToast('Balances revealed.');
        }}
        securitySettings={securitySettings}
      />

      <Navbar
        activeTab={activeTab}
        setActiveTab={tab => {
          setFocusKhumsPay(false);
          setActiveTab(tab);
        }}
        primaryCurrency={primaryCurrency}
        setPrimaryCurrency={setPrimaryCurrency}
        isOriginalCurrencyMode={isOriginalCurrencyMode}
        setIsOriginalCurrencyMode={setIsOriginalCurrencyMode}
        onOpenPlusMenu={() => openPlusMenu('MENU')}
        onOpenSecurityModal={() => setIsSecurityModalOpen(true)}
        onOpenVersionHistory={() => setIsGlobalHistoryOpen(true)}
        onSyncFX={handleSyncFX}
        isSyncingFX={isSyncingFX}
        isPrivacyMasked={isPrivacyMasked}
        onTogglePrivacyMask={handleTogglePrivacyMask}
        khumsPendingBadge={khumsPendingBadge}
        showKhumsTab={Boolean(featureState.khums?.enabled)}
        needsReviewCount={needsReviewCount}
        stagedInboxCount={stagedInboxCount}
        sheetSyncStatus={sheetSyncStatus}
        sheetOutboxCount={sheetOutboxCount}
        onSyncSheetNow={handleSyncSheetNow}
      />

      {toastMessage && (
        <div className="fixed bottom-24 sm:bottom-8 right-4 sm:right-24 z-50 bg-slate-900 border border-emerald-500/50 text-slate-100 px-4 py-3 rounded-2xl shadow-2xl flex items-center space-x-3 text-xs font-semibold max-w-[calc(100vw-2rem)]">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      {/* Floating + Action Button (hidden in Magic Inbox so it never blocks Approve & Save) */}
      {activeTab !== 'magic-inbox' && (
        <button
          onClick={() => openPlusMenu('MENU')}
          className="sada-fab flex fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 right-4 sm:right-6 z-40 p-3.5 bg-gradient-to-tr from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white rounded-full shadow-2xl shadow-emerald-600/40 hover:scale-105 active:scale-95 transition-all border-2 border-emerald-400/40"
          title="Quick Add Account, Amount, Expense, Bill, or Khums Payment"
        >
          <Plus className="w-5 h-5 sm:w-6 sm:h-6" />
        </button>
      )}

      <main
        onTouchStart={e => {
          if (window.scrollY <= 4 && e.touches.length === 1) {
            pullStartYRef.current = e.touches[0].clientY;
          } else {
            pullStartYRef.current = null;
          }
        }}
        onTouchMove={e => {
          if (pullStartYRef.current === null || isPullRefreshing) return;
          const dy = e.touches[0].clientY - pullStartYRef.current;
          if (dy > 12 && window.scrollY <= 4) {
            setPullDistance(Math.min(72, Math.round(dy * 0.45)));
          } else {
            setPullDistance(0);
          }
        }}
        onTouchEnd={async () => {
          const dist = pullDistance;
          pullStartYRef.current = null;
          setPullDistance(0);
          if (dist >= 48 && !isPullRefreshing) {
            setIsPullRefreshing(true);
            try {
              await Promise.all([handleSyncFX(), handleSyncSheetNow()]);
            } finally {
              setIsPullRefreshing(false);
            }
          }
        }}
        className="flex-1 w-full max-w-7xl mx-auto pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-6 lg:px-8 pt-4 pb-28 sm:pb-12"
      >
        {(pullDistance > 16 || isPullRefreshing) && (
          <div className="mb-3 py-1.5 px-3 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold text-center w-fit mx-auto transition-all">
            {isPullRefreshing ? 'Refreshing live FX & Google Sheet...' : pullDistance >= 48 ? 'Release to refresh FX & Sheet' : 'Pull down to refresh'}
          </div>
        )}
        {backupReminder.needsReminder && !dismissedReminder && (
          <BackupReminderBanner
            daysSinceLastBackup={backupReminder.daysSinceLastBackup}
            onOpenBackupModal={() => setActiveTab('backup')}
            onDismiss={() => setDismissedReminder(true)}
          />
        )}

        {isMoreSubTab && (
          <div className="mb-4">
            <button
              onClick={() => setActiveTab('more')}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to More Tools</span>
            </button>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            accounts={accounts}
            transactions={transactions}
            fxRates={fxRates}
            khumsSnapshots={khumsSnapshots}
            rosterItems={rosterItems}
            primaryCurrency={primaryCurrency}
            isOriginalCurrencyMode={isOriginalCurrencyMode}
            onNavigateTab={setActiveTab}
            onQuickAccountEdit={accId => openPlusMenu('ACCOUNT_AMOUNT', accId)}
            onOpenPayKhums={() => {
              setFocusKhumsPay(true);
              setActiveTab('khums');
            }}
            onOpenPlusMenu={() => openPlusMenu('MENU')}
            onOpenNewAccount={() => openPlusMenu('NEW_ACCOUNT')}
            onViewAllTransactions={() => {
              setBillsLedgerSubTab('ledger');
              setBillsLedgerFilter('ALL');
              setBillsAccountFilter('ALL');
              setBillsCardLast4Filter('ALL');
              setActiveTab('activity');
            }}
            isPrivacyMasked={isPrivacyMasked}
            onTogglePrivacyMask={handleTogglePrivacyMask}
            onRefreshData={refreshAllData}
            onOpenSmartCapture={() => setIsSmartCaptureOpen(true)}
            showKhumsFeature={Boolean(featureState.khums?.enabled)}
          />
        )}

        <React.Suspense
          fallback={
            <div className="py-16 text-center text-xs text-slate-400 font-mono">
              Loading module...
            </div>
          }
        >
        {(activeTab === 'activity' || activeTab === 'roster' || activeTab === 'sponsorships') && (
          <BillsAndLedgerView
            accounts={accounts}
            transactions={transactions}
            sponsorships={sponsorships}
            initialSubTab={activeTab === 'roster' ? 'bills' : activeTab === 'sponsorships' ? 'sponsorships' : billsLedgerSubTab}
            initialLedgerFilter={billsLedgerFilter}
            initialAccountFilter={billsAccountFilter}
            initialCardLast4Filter={billsCardLast4Filter}
            onRefreshData={refreshAllData}
            onOpenAddTransaction={() => setIsAddModalOpen(true)}
            onOpenNewBill={() => openPlusMenu('NEW_BILL')}
            onNavigateToCoordinators={() => handleLaunchOptionalFeature('coordinators', 'coordinators')}
            isPrivacyMasked={isPrivacyMasked}
            isOriginalCurrencyMode={isOriginalCurrencyMode}
          />
        )}

        {activeTab === 'accounts' && (
          <AccountsAndCardsView
            mode="ACCOUNTS"
            accounts={accounts}
            transactions={transactions}
            fxRates={fxRates}
            primaryCurrency={primaryCurrency}
            isOriginalCurrencyMode={isOriginalCurrencyMode}
            isPrivacyMasked={isPrivacyMasked}
            onRefreshData={refreshAllData}
            onOpenAccountStatement={(acc, cardLast4) => {
              setBillsLedgerSubTab('ledger');
              setBillsLedgerFilter('ALL');
              setBillsAccountFilter(acc.id);
              setBillsCardLast4Filter(cardLast4 || 'ALL');
              setActiveTab('activity');
            }}
          />
        )}

        {activeTab === 'cards' && (
          <AccountsAndCardsView
            mode="CARDS"
            accounts={accounts}
            transactions={transactions}
            fxRates={fxRates}
            primaryCurrency={primaryCurrency}
            isOriginalCurrencyMode={isOriginalCurrencyMode}
            isPrivacyMasked={isPrivacyMasked}
            onRefreshData={refreshAllData}
            onOpenPayCard={cardId => openPlusMenu('ACCOUNT_AMOUNT', cardId)}
            onOpenAccountStatement={(acc, cardLast4) => {
              setBillsLedgerSubTab('ledger');
              setBillsLedgerFilter('ALL');
              setBillsAccountFilter(acc.id);
              setBillsCardLast4Filter(cardLast4 || 'ALL');
              setActiveTab('activity');
            }}
          />
        )}

        {activeTab === 'khums' && (
          <KhumsView
            khumsSnapshots={khumsSnapshots}
            accounts={accounts}
            transactions={transactions}
            fxRates={fxRates}
            primaryCurrency={primaryCurrency}
            onRefreshData={refreshAllData}
            isPrivacyMasked={isPrivacyMasked}
            focusPaySection={focusKhumsPay}
            onViewKhumsTransactions={() => {
              setBillsLedgerSubTab('ledger');
              setBillsLedgerFilter('KHUMS');
              setBillsAccountFilter('ALL');
              setBillsCardLast4Filter('ALL');
              setActiveTab('activity');
            }}
          />
        )}
        {activeTab === 'backup' && (
          <ImportExportView
            onRefreshData={refreshAllData}
            onOpenGoogleSheetModal={() => setIsGoogleSheetModalOpen(true)}
            onOpenReports={() => setActiveTab('reports')}
          />
        )}

        {activeTab === 'more' && (
          <MoreFeaturesView
            featureState={featureState}
            onToggleFeature={(key, enabled) => {
              setFeatureState(setFeatureEnabled(key, enabled));
              showToast(`${enabled ? 'Enabled' : 'Turned off'} feature.`);
            }}
            onDismissUnusedNudge={key => setFeatureState(dismissUnusedNudge(key))}
            onLaunchFeature={handleLaunchOptionalFeature}
            needsReviewCount={needsReviewCount}
            stagedInboxCount={stagedInboxCount}
            primaryCurrency={primaryCurrency}
            setPrimaryCurrency={setPrimaryCurrency}
            isPrivacyMasked={isPrivacyMasked}
            onTogglePrivacyMask={handleTogglePrivacyMask}
            onOpenSecurityModal={() => setIsSecurityModalOpen(true)}
            onOpenGoogleSheetModal={() => setIsGoogleSheetModalOpen(true)}
            onNavigateTab={setActiveTab}
            onSyncSheetNow={handleSyncSheetNow}
          />
        )}

        {activeTab === 'magic-inbox' && (
          <MagicInboxView
            accounts={accounts}
            onRefreshData={refreshAllData}
            initialPastedText={pastedClipboardText}
            showKhumsOption={Boolean(featureState.khums?.enabled)}
          />
        )}

        {activeTab === 'coordinators' && <CoordinatorManagerView />}
        {activeTab === 'reminders' && <PlannedRemindersView />}
        {activeTab === 'reports' && <AdvancedReportsView />}
        {activeTab === 'loans' && <LoansLedgerView />}
        {activeTab === 'reconcile' && (
          <ReconciliationAuditView
            accounts={accounts}
            transactions={transactions}
            onRefreshData={refreshAllData}
          />
        )}
        {activeTab === 'healer' && (
          <HealerQueueView
            transactions={transactions}
            accounts={accounts}
            onRefreshData={refreshAllData}
          />
        )}
        {activeTab === 'studio' && (
          <NoCodeStudioView accounts={accounts} onRefreshData={refreshAllData} />
        )}
        </React.Suspense>
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-center text-xs text-slate-500">
        <p>Sada Hisab &bull; Local-First Accounts, Bills &amp; Khums</p>
      </footer>

      <React.Suspense fallback={null}>
      <QuickActionHubModal
        isOpen={isPlusHubOpen}
        initialMode={plusHubMode}
        initialAccountId={plusHubAccountId}
        onClose={() => setIsPlusHubOpen(false)}
        accounts={accounts}
        fxRates={fxRates}
        featureState={featureState}
        onOpenTransactionModal={() => setIsAddModalOpen(true)}
        onOpenKhumsPayment={() => {
          setFocusKhumsPay(true);
          setActiveTab('khums');
        }}
        onOpenQuickPaste={() => handleLaunchOptionalFeature('sms_paste')}
        onOpenBillScanner={() => handleLaunchOptionalFeature('bill_scanner')}
        onOpenVoiceLogger={() => handleLaunchOptionalFeature('voice_logger')}
        onSuccess={msg => {
          refreshAllData();
          if (msg) showToast(msg);
        }}
      />

      <TransactionModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        accounts={accounts}
        fxRates={fxRates}
        onSuccess={refreshAllData}
        showKhumsOption={Boolean(featureState.khums?.enabled)}
      />

      <QuickPasteModal
        isOpen={isQuickPasteOpen}
        onClose={() => setIsQuickPasteOpen(false)}
        accounts={accounts}
        initialPastedText={pastedClipboardText}
        onSuccess={refreshAllData}
      />

      <BillScannerModal
        isOpen={isBillScannerOpen}
        onClose={() => setIsBillScannerOpen(false)}
        accounts={accounts}
        onSuccess={refreshAllData}
      />

      <SmartCaptureModal
        isOpen={isSmartCaptureOpen}
        onClose={() => setIsSmartCaptureOpen(false)}
        onSelectPhotoOCR={() => handleLaunchOptionalFeature('bill_scanner')}
        onSelectSmartText={() => handleLaunchOptionalFeature('sms_paste')}
        onSelectVoice={() => handleLaunchOptionalFeature('voice_logger')}
        onSelectMagicInbox={() => setActiveTab('magic-inbox')}
        stagedInboxCount={stagedInboxCount}
      />

      <OnboardingWizardModal
        isOpen={isOnboardingOpen}
        onComplete={async cur => {
          setPrimaryCurrency(cur);
          setFeatureState(getFeatureRegistryState());
          setIsOnboardingOpen(false);
          await refreshAllData();
          showToast('Welcome to Sada Hisab v2.0!');
        }}
      />

      <VoiceLoggerModal
        isOpen={isVoiceLoggerOpen}
        onClose={() => setIsVoiceLoggerOpen(false)}
        accounts={accounts}
        onSuccess={refreshAllData}
      />

      <SecuritySettingsModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
        securitySettings={securitySettings}
        onUpdateSettings={newSec => {
          setSecuritySettings(newSec);
          showToast('Security settings updated.');
        }}
        primaryCurrency={primaryCurrency}
        onChangePrimaryCurrency={cur => {
          setPrimaryCurrency(cur);
          showToast(`Display currency switched to ${cur}.`);
        }}
        onSyncFXNow={handleSyncFX}
        onOpenSMSInbox={() => setActiveTab('magic-inbox')}
        onOpenLoans={() => setActiveTab('loans')}
        onOpenBackup={() => setActiveTab('backup')}
        onOpenGoogleSheet={() => setIsGoogleSheetModalOpen(true)}
      />

      <GoogleSheetSyncModal
        isOpen={isGoogleSheetModalOpen}
        onClose={() => setIsGoogleSheetModalOpen(false)}
        onRefreshData={refreshAllData}
        showToast={showToast}
      />

      <React.Suspense fallback={null}>
        <DeletedHistoryModal
          isOpen={isGlobalHistoryOpen}
          onClose={() => setIsGlobalHistoryOpen(false)}
          accounts={accounts}
          onRefreshData={refreshAllData}
          isPrivacyMasked={isPrivacyMasked}
        />
      </React.Suspense>
      </React.Suspense>
      <AppFeedbackHost />
    </div>
  );
};

export default App;
