import React, { useEffect, useState } from 'react';
import {
  ClipboardPaste,
  ScanLine,
  Mic,
  Users,
  Calendar,
  FileText,
  HandCoins,
  Wrench,
  ShieldCheck,
  Sliders,
  AlertCircle,
  Power,
  ChevronRight,
  BellRing,
  CreditCard,
  FolderTree,
  Scale,
  Sun,
  Moon,
  Lock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  BarChart3,
  Download,
  RefreshCw
} from 'lucide-react';
import { AppThemeMode, applyAppTheme, getAppTheme } from '../services/themeService';
import { getGoogleSheetConfig, getSheetOutboxCount } from '../services/googleSheetSync';
import { Account, DisplayCurrency, Transaction } from '../types';
import { db } from '../db/db';
import { CardRegistryModal } from './CardRegistryModal';
import { ManagementCenterModal } from './ManagementCenterModal';
import {
  FeatureRegistryState,
  OPTIONAL_FEATURES,
  OptionalFeatureKey,
  getUnusedEnabledFeatures
} from '../services/featureFlags';
import { platformBridge } from '../services/platformBridge';
import { NavTabType } from './Navbar';

interface MoreFeaturesViewProps {
  featureState: FeatureRegistryState;
  onToggleFeature: (key: OptionalFeatureKey, enabled: boolean) => void;
  onDismissUnusedNudge: (key: OptionalFeatureKey) => void;
  onLaunchFeature: (key: OptionalFeatureKey, targetTab?: NavTabType) => void;
  needsReviewCount: number;
  stagedInboxCount?: number;
  primaryCurrency?: DisplayCurrency;
  setPrimaryCurrency?: (c: DisplayCurrency) => void;
  isPrivacyMasked?: boolean;
  onTogglePrivacyMask?: () => void;
  onOpenSecurityModal?: () => void;
  onOpenGoogleSheetModal?: () => void;
  onNavigateTab?: (tab: NavTabType) => void;
  onSyncSheetNow?: () => Promise<void> | void;
}

export const MoreFeaturesView: React.FC<MoreFeaturesViewProps> = ({
  featureState,
  onToggleFeature,
  onDismissUnusedNudge,
  onLaunchFeature,
  needsReviewCount,
  stagedInboxCount = 0,
  primaryCurrency = 'AED',
  setPrimaryCurrency,
  isPrivacyMasked = false,
  onTogglePrivacyMask,
  onOpenSecurityModal,
  onOpenGoogleSheetModal,
  onNavigateTab,
  onSyncSheetNow
}) => {
  const unusedOver30Days = getUnusedEnabledFeatures(featureState);

  const featureActionMap: Record<OptionalFeatureKey, { icon: React.ReactNode; tab?: NavTabType }> = {
    khums: { icon: <Scale className="h-5 w-5 text-purple-400" />, tab: 'khums' },
    sponsorships: { icon: <Users className="h-5 w-5 text-pink-400" />, tab: 'sponsorships' },
    kemati: { icon: <ShieldCheck className="h-5 w-5 text-emerald-300" />, tab: 'loans' },
    sms_paste: { icon: <ClipboardPaste className="h-5 w-5 text-emerald-400" /> },
    magic_inbox: { icon: <BellRing className="h-5 w-5 text-emerald-400" />, tab: 'magic-inbox' },
    bill_scanner: { icon: <ScanLine className="h-5 w-5 text-teal-400" /> },
    voice_logger: { icon: <Mic className="h-5 w-5 text-rose-400" /> },
    coordinators: { icon: <Users className="h-5 w-5 text-cyan-400" />, tab: 'coordinators' },
    reminders: { icon: <Calendar className="h-5 w-5 text-teal-400" />, tab: 'reminders' },
    reports: { icon: <FileText className="h-5 w-5 text-amber-400" />, tab: 'reports' },
    loans: { icon: <HandCoins className="h-5 w-5 text-indigo-400" />, tab: 'loans' },
    reconcile: { icon: <Wrench className="h-5 w-5 text-amber-400" />, tab: 'reconcile' },
    healer: { icon: <ShieldCheck className="h-5 w-5 text-amber-300" />, tab: 'healer' },
    studio: { icon: <Sliders className="h-5 w-5 text-indigo-400" />, tab: 'studio' }
  };

  const enabledFeatures = OPTIONAL_FEATURES.filter(f => featureState[f.key]?.enabled);
  const isNativeAndroid = platformBridge.isNative() && platformBridge.getPlatformName() === 'android';
  const hasNotifAccess = platformBridge.hasNotificationAccess();

  const [isCardRegistryOpen, setIsCardRegistryOpen] = useState(false);
  const [isManagementOpen, setIsManagementOpen] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [cardCount, setCardCount] = useState<number>(0);
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => getAppTheme());

  useEffect(() => {
    const onThemeChange = (e: Event) => {
      const detail = (e as CustomEvent<AppThemeMode>).detail;
      if (detail) setThemeMode(detail);
    };
    window.addEventListener('sada-theme-change', onThemeChange);
    return () => window.removeEventListener('sada-theme-change', onThemeChange);
  }, []);

  useEffect(() => {
    db.accounts.toArray().then(setAccounts);
    db.transactions.toArray().then(setTransactions);
    db.card_mappings.count().then(setCardCount);
  }, [isCardRegistryOpen, isManagementOpen]);

  return (
    <div className="space-y-6">
      {/* Unified ADCB-Style Settings & Preferences Hub */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5 shadow-sm dark:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">Settings, Reports &amp; Tools</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Manage appearance, currency, security, Google Sheet sync, statement downloads, and optional modules.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchFeature('magic_inbox', 'magic-inbox')}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 self-start sm:self-auto"
          >
            <BellRing className="h-4 w-4" />
            <span>
              Auto-SMS &amp; Inbox
              {stagedInboxCount > 0 ? ` (${stagedInboxCount})` : ''}
            </span>
          </button>
        </div>

        {/* Grouped Banking Settings Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. Appearance & Display */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Appearance &amp; Display
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">App Theme</span>
              <div className="inline-flex items-center bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => { applyAppTheme('light'); setThemeMode('light'); }}
                  className={`px-2.5 py-1 rounded-md flex items-center space-x-1 transition ${
                    themeMode === 'light'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => { applyAppTheme('dark'); setThemeMode('dark'); }}
                  className={`px-2.5 py-1 rounded-md flex items-center space-x-1 transition ${
                    themeMode === 'dark'
                      ? 'bg-slate-800 text-amber-300 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>Dark</span>
                </button>
              </div>
            </div>

            {setPrimaryCurrency && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Display Currency</span>
                <div className="inline-flex items-center bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold">
                  {(['AED', 'PKR', 'USD'] as DisplayCurrency[]).map(cur => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setPrimaryCurrency(cur)}
                      className={`px-2.5 py-1 rounded-md transition ${
                        primaryCurrency === cur
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {onTogglePrivacyMask && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Balance Privacy Mask</span>
                <button
                  type="button"
                  onClick={onTogglePrivacyMask}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center space-x-1.5"
                >
                  {isPrivacyMasked ? <EyeOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" /> : <Eye className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />}
                  <span>{isPrivacyMasked ? 'Hidden' : 'Visible'}</span>
                </button>
              </div>
            )}
          </div>

          {/* 2. Accounts, Sync, Reports & Security */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Banking Administration &amp; Reports
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsManagementOpen(true)}
                className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
              >
                <FolderTree className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                <span className="truncate">Management Center</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCardRegistryOpen(true)}
                className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
              >
                <CreditCard className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <span className="truncate">Cards ({cardCount})</span>
              </button>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('reports')}
                  className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
                >
                  <BarChart3 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="truncate">Reports &amp; Charts</span>
                </button>
              )}
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('backup')}
                  className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
                >
                  <Download className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">Backup &amp; Export</span>
                </button>
              )}
              {onOpenGoogleSheetModal && (
                <button
                  type="button"
                  onClick={onOpenGoogleSheetModal}
                  className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="truncate">Google Sheet Sync</span>
                </button>
              )}
              {onOpenSecurityModal && (
                <button
                  type="button"
                  onClick={onOpenSecurityModal}
                  className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
                >
                  <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="truncate">Settings, FX, SMS &amp; Lock</span>
                </button>
              )}
            </div>
            {isNativeAndroid && (
              <button
                type="button"
                onClick={() => platformBridge.openNotificationAccessSettings()}
                className={`w-full px-3 py-2 rounded-xl text-xs font-bold border transition ${
                  hasNotifAccess
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/60'
                    : 'bg-amber-600 hover:bg-amber-500 text-white border-amber-500'
                }`}
              >
                {hasNotifAccess ? 'Android Notification Auto-Read: ON' : 'Grant Android Notification Access'}
              </button>
            )}
          </div>
        </div>

        {/* Live Google Sheet Sync Health Bar */}
        {(() => {
          const sheetCfg = getGoogleSheetConfig();
          const outbox = getSheetOutboxCount();
          const isLinked = Boolean(sheetCfg.sheetId && !sheetCfg.isExplicitlyUnlinked);
          return (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start space-x-2.5">
                <div className={`mt-1 h-2.5 w-2.5 rounded-full shrink-0 ${
                  !isLinked ? 'bg-slate-400' : sheetCfg.syncStatus === 'ERROR' ? 'bg-rose-500' : outbox > 0 ? 'bg-amber-500' : 'bg-emerald-500'
                }`} />
                <div className="text-xs">
                  <div className="font-bold text-slate-900 dark:text-white">
                    Google Sheet Health:{' '}
                    <span className={isLinked ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}>
                      {isLinked ? 'Linked (Transactions • Accounts_Live • Monthly_Summary)' : 'Not Linked Yet'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                    {isLinked
                      ? `${sheetCfg.lastSyncMessage || 'Ready'} • Pending outbox: ${outbox}${sheetCfg.lastSyncTimestamp ? ` • ${new Date(sheetCfg.lastSyncTimestamp).toLocaleTimeString()}` : ''}`
                      : 'Attach or create your own private Google Sheet anytime.'}
                  </div>
                </div>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                {isLinked && onSyncSheetNow && (
                  <button
                    type="button"
                    onClick={() => onSyncSheetNow()}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center space-x-1 transition"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Sync Now</span>
                  </button>
                )}
                {onOpenGoogleSheetModal && (
                  <button
                    type="button"
                    onClick={onOpenGoogleSheetModal}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    {isLinked ? 'Configure' : 'Attach / Create Sheet'}
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* 30-Day Unused Feature Nudge */}
      {unusedOver30Days.length > 0 && (
        <div className="bg-amber-950/60 border border-amber-700/60 rounded-2xl p-4 space-y-2">
          <div className="flex items-center space-x-2 text-xs font-bold text-amber-200">
            <AlertCircle className="h-4 w-4 text-amber-400" />
            <span>Unused for 30+ Days — Simplify Your App?</span>
          </div>
          <div className="space-y-2">
            {unusedOver30Days.map(item => (
              <div
                key={item.key}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-950/70 border border-amber-800/40 rounded-xl p-3 text-xs"
              >
                <span className="text-slate-200">
                  <strong>{item.label}</strong> hasn&apos;t been used in over 30 days.
                </span>
                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    onClick={() => onToggleFeature(item.key, false)}
                    className="px-3 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold"
                  >
                    Turn Off
                  </button>
                  <button
                    onClick={() => onDismissUnusedNudge(item.key)}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg"
                  >
                    Keep
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Tools Quick Launcher */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Enabled Tools ({enabledFeatures.length})
        </h4>
        {enabledFeatures.length === 0 ? (
          <div className="p-6 bg-slate-900/60 border border-slate-800 rounded-2xl text-center text-xs text-slate-400">
            All optional tools are turned off. Toggle any tool below whenever you need it.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {enabledFeatures.map(f => {
              const info = featureActionMap[f.key];
              return (
                <button
                  key={f.key}
                  onClick={() => onLaunchFeature(f.key, info.tab)}
                  className="p-4 bg-slate-900/90 hover:bg-slate-800/80 border border-slate-800 rounded-2xl text-left flex items-center justify-between transition group"
                >
                  <div className="flex items-start space-x-3">
                    <div className="p-2 rounded-xl bg-slate-950 border border-slate-800 shrink-0">
                      {info.icon}
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white flex items-center space-x-2">
                        <span>{f.label}</span>
                        {f.key === 'healer' && needsReviewCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            {needsReviewCount}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">{f.description}</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-500 group-hover:text-white shrink-0 ml-2" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Feature Toggles */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center space-x-2 border-b border-slate-800 pb-3">
          <Power className="h-4 w-4 text-emerald-400" />
          <h4 className="text-sm font-bold text-white">Feature Toggles (Auto-checked every 30 days)</h4>
        </div>
        <div className="divide-y divide-slate-800/60">
          {OPTIONAL_FEATURES.map(f => {
            const rec = featureState[f.key];
            const enabled = Boolean(rec?.enabled);
            return (
              <div key={f.key} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-white">{f.label}</div>
                  <div className="text-[11px] text-slate-400">
                    {f.description}
                    {rec?.lastUsedAt && (
                      <span className="ml-2 text-slate-500">
                        &bull; Last used {new Date(rec.lastUsedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  data-feature-toggle={f.key}
                  onClick={() => onToggleFeature(f.key, !enabled)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 ${
                    enabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* User Guide & Keyboard Shortcuts */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center space-x-2">
          <Scale className="h-4 w-4 text-emerald-400" />
          <h4 className="text-sm font-bold text-white">App Guide &amp; Shortcuts</h4>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-300">
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="font-bold text-white">Privacy Mask Shortcut</div>
            <p className="text-[11px] text-slate-400">
              Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono">Ctrl+B</kbd> (or{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono">Cmd+B</kbd> on Mac) anytime, or tap the yellow hidden banner on Home to reveal balances.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="font-bold text-white">Loan Repayment (Loan &rarr; Bank)</div>
            <p className="text-[11px] text-slate-400">
              Open <strong>Transfer &rarr; Loan Repaid</strong> (or <strong>Loans Ledger</strong>) to receive cash into your bank; it adds to your bank and settles the loan down to 0.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="font-bold text-white">Slip vs Paid Tip Flagging</div>
            <p className="text-[11px] text-slate-400">
              Enter <strong>Slip / Receipt Amount</strong> in any transaction (e.g. 102 vs 110 paid) to automatically flag tips or extra charges in the Ledger.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="font-bold text-white">Safeguard Monitor &amp; Alerts</div>
            <p className="text-[11px] text-slate-400">
              Tap the <strong>Bell</strong> icon in the top bar for pulled SMS alerts, Google Sheet sync checks, and 1-click <strong>Live Health Check &amp; Auto-Repair</strong>.
            </p>
          </div>
        </div>
      </div>

      <CardRegistryModal
        isOpen={isCardRegistryOpen}
        onClose={() => setIsCardRegistryOpen(false)}
        accounts={accounts}
      />

      <ManagementCenterModal
        isOpen={isManagementOpen}
        onClose={() => setIsManagementOpen(false)}
        accounts={accounts}
        transactions={transactions}
        onDataChanged={() => {
          db.accounts.toArray().then(setAccounts);
          db.transactions.toArray().then(setTransactions);
          db.card_mappings.count().then(setCardCount);
        }}
      />
    </div>
  );
};
