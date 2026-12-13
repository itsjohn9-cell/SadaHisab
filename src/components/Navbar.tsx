import React, { useEffect, useState } from 'react';
import {
  Wallet,
  CalendarCheck2,
  Scale,
  CloudUpload,
  Grid,
  Plus,
  Lock,
  Eye,
  EyeOff,
  RefreshCw,
  Sun,
  Moon,
  Bell,
  AlertTriangle,
  CheckCircle2,
  X,
  Settings,
  MessageSquareText,
  Landmark,
  CreditCard,
  History
} from 'lucide-react';
import { DisplayCurrency } from '../types';
import { SadaLogo } from './SadaLogo';
import { AppThemeMode, getAppTheme, toggleAppTheme } from '../services/themeService';
import {
  AppNotification,
  clearAppNotifications,
  getUnreadNotificationCount,
  loadAppNotifications,
  markAllNotificationsRead
} from '../services/syncGuard';
import {
  IntegrityReport,
  runInAppIntegrityCheck,
  runIntegrityAutoRepair
} from '../services/integrityMonitor';

export type NavTabType =
  | 'dashboard'
  | 'activity'
  | 'accounts'
  | 'cards'
  | 'khums'
  | 'backup'
  | 'more'
  | 'magic-inbox'
  | 'roster'
  | 'coordinators'
  | 'reminders'
  | 'reports'
  | 'loans'
  | 'reconcile'
  | 'healer'
  | 'sponsorships'
  | 'studio';

interface NavbarProps {
  activeTab: NavTabType;
  setActiveTab: (tab: NavTabType) => void;
  primaryCurrency: DisplayCurrency;
  setPrimaryCurrency: (c: DisplayCurrency) => void;
  isOriginalCurrencyMode?: boolean;
  setIsOriginalCurrencyMode?: (v: boolean) => void;
  onOpenPlusMenu: () => void;
  onOpenSecurityModal: () => void;
  onOpenVersionHistory?: () => void;
  onSyncFX: () => void;
  isSyncingFX: boolean;
  isPrivacyMasked: boolean;
  onTogglePrivacyMask: () => void;
  khumsPendingBadge?: boolean;
  showKhumsTab?: boolean;
  needsReviewCount?: number;
  stagedInboxCount?: number;
  sheetSyncStatus?: 'IDLE' | 'SYNCING' | 'SUCCESS' | 'ERROR';
  sheetOutboxCount?: number;
  onSyncSheetNow?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  primaryCurrency,
  setPrimaryCurrency,
  isOriginalCurrencyMode = true,
  setIsOriginalCurrencyMode,
  onOpenPlusMenu,
  onOpenSecurityModal,
  onOpenVersionHistory,
  onSyncFX,
  isSyncingFX,
  isPrivacyMasked,
  onTogglePrivacyMask,
  khumsPendingBadge = false,
  showKhumsTab = true,
  needsReviewCount = 0,
  stagedInboxCount = 0,
  sheetSyncStatus = 'IDLE',
  sheetOutboxCount = 0,
  onSyncSheetNow
}) => {
  const [themeMode, setThemeMode] = React.useState<AppThemeMode>(() => getAppTheme());
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifTab, setNotifTab] = useState<'ALERTS' | 'MONITOR'>('ALERTS');
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);
  const [isCheckingIntegrity, setIsCheckingIntegrity] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>(() => loadAppNotifications());
  const [unreadCount, setUnreadCount] = useState<number>(() => getUnreadNotificationCount());

  useEffect(() => {
    const refreshNotifs = () => {
      setNotifications(loadAppNotifications());
      setUnreadCount(getUnreadNotificationCount());
    };
    window.addEventListener('sada-notifications-updated', refreshNotifs);
    return () => window.removeEventListener('sada-notifications-updated', refreshNotifs);
  }, []);

  React.useEffect(() => {
    const onThemeChange = (e: Event) => {
      const detail = (e as CustomEvent<AppThemeMode>).detail;
      if (detail) setThemeMode(detail);
    };
    window.addEventListener('sada-theme-change', onThemeChange);
    return () => window.removeEventListener('sada-theme-change', onThemeChange);
  }, []);

  const handleToggleTheme = () => {
    const next = toggleAppTheme();
    setThemeMode(next);
  };

  const isMoreSubTab = [
    'more',
    'backup',
    'magic-inbox',
    'coordinators',
    'reminders',
    'reports',
    'loans',
    'reconcile',
    'healer',
    'studio'
  ].includes(activeTab);

  const isActivitySubTab = ['activity', 'roster', 'sponsorships'].includes(activeTab);

  const navItems: Array<{
    id: NavTabType;
    label: string;
    mobileLabel?: string;
    icon: React.ReactNode;
    active: boolean;
    badge?: number | string;
  }> = [
    {
      id: 'dashboard',
      label: 'Home',
      icon: <Wallet className="h-4 w-4" />,
      active: activeTab === 'dashboard'
    },
    {
      id: 'activity',
      label: 'Bills',
      icon: <CalendarCheck2 className="h-4 w-4" />,
      active: isActivitySubTab
    },
    {
      id: 'accounts',
      label: 'Accounts',
      mobileLabel: 'Accts',
      icon: <Landmark className="h-4 w-4" />,
      active: activeTab === 'accounts'
    },
    {
      id: 'cards',
      label: 'Cards',
      icon: <CreditCard className="h-4 w-4" />,
      active: activeTab === 'cards'
    },
    ...(showKhumsTab
      ? [
          {
            id: 'khums' as NavTabType,
            label: 'Khums',
            icon: <Scale className="h-4 w-4" />,
            active: activeTab === 'khums',
            badge: khumsPendingBadge ? 'Due' : undefined
          }
        ]
      : []),
    {
      id: 'more',
      label: 'More',
      icon: <Grid className="h-4 w-4" />,
      active: isMoreSubTab,
      badge: needsReviewCount > 0 ? needsReviewCount : undefined
    }
  ];

  return (
    <>
    <header className="sticky top-0 z-40 w-full max-w-full overflow-x-clip bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 safe-top transition-colors">
      <div className="max-w-7xl mx-auto pl-[max(0.5rem,env(safe-area-inset-left,0px))] pr-[max(0.5rem,env(safe-area-inset-right,0px))] sm:px-6 lg:px-8">
        <div className="flex items-center justify-between min-h-[3.25rem] sm:h-16 py-1.5 gap-1 sm:gap-1.5 min-w-0">
          {/* Brand */}
          <div
            className="flex items-center space-x-2 cursor-pointer shrink-0"
            onClick={() => setActiveTab('dashboard')}
          >
            <SadaLogo size={28} className="shrink-0 sm:w-8 sm:h-8 shadow-md shadow-emerald-500/20 rounded-xl" />
            <div className="hidden sm:block min-w-0">
              <div className="flex items-center space-x-1.5 min-w-0">
                <span className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white tracking-tight truncate">Sada Hisab</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded-full font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shrink-0">
                  v2.8
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden md:block">Smart Multi-Currency Ledger</p>
            </div>
          </div>

          {/* Clean 5-Tab Desktop Nav */}
          <nav className="hidden lg:flex items-center space-x-1 bg-slate-100/90 dark:bg-slate-950/70 p-1 rounded-full border border-slate-200/80 dark:border-slate-800">
            {navItems.map(item => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                  item.active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm border border-slate-200/80 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/50'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className="px-1.5 py-0.2 text-[10px] rounded-full font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Right Controls: Display Currency (PKR | AED | USD), Privacy, Lock, + Add */}
          <div className="flex items-center space-x-0.5 sm:space-x-2 shrink-0 min-w-0">
            <div className="flex items-center bg-slate-100 dark:bg-slate-950 p-0.5 rounded-full border border-slate-200/80 dark:border-slate-800 text-[10px] sm:text-xs font-bold">
              {setIsOriginalCurrencyMode && (
                <button
                  type="button"
                  onClick={() => setIsOriginalCurrencyMode(true)}
                  className={`px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full transition ${
                    isOriginalCurrencyMode
                      ? 'bg-white dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 shadow-sm border border-slate-200/80 dark:border-slate-700'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                  title="Show each account and transaction in its original currency"
                >
                  ORIG
                </button>
              )}
              {(['PKR', 'AED', 'USD'] as DisplayCurrency[]).map(cur => {
                const isSelected = !isOriginalCurrencyMode && primaryCurrency === cur;
                return (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => {
                      if (isSelected && setIsOriginalCurrencyMode) {
                        setIsOriginalCurrencyMode(true);
                      } else {
                        setPrimaryCurrency(cur);
                        setIsOriginalCurrencyMode?.(false);
                      }
                    }}
                    className={`px-1 sm:px-2.5 py-0.5 sm:py-1 rounded-full transition ${
                      isSelected
                        ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                    title={
                      isSelected
                        ? `Unselect ${cur} to return to original currencies`
                        : `Convert all totals to ${cur}`
                    }
                  >
                    {cur}
                  </button>
                );
              })}
            </div>

            {onSyncSheetNow && (
              <button
                type="button"
                onClick={onSyncSheetNow}
                disabled={sheetSyncStatus === 'SYNCING'}
                className={`hidden sm:inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition ${
                  sheetSyncStatus === 'ERROR'
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25'
                    : sheetOutboxCount > 0
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                    : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border-slate-700'
                }`}
                title="2-Way Google Sheet Sync (click to sync now)"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    sheetSyncStatus === 'SYNCING'
                      ? 'bg-cyan-400 animate-ping'
                      : sheetSyncStatus === 'ERROR'
                      ? 'bg-rose-400'
                      : sheetOutboxCount > 0
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                  }`}
                />
                <span className="hidden md:inline">
                  {sheetSyncStatus === 'SYNCING'
                    ? 'Syncing'
                    : sheetSyncStatus === 'ERROR'
                    ? 'Sync Err'
                    : sheetOutboxCount > 0
                    ? `Pending (${sheetOutboxCount})`
                    : 'Synced'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onSyncFX}
              disabled={isSyncingFX}
              className="hidden sm:flex p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
              title="Refresh live FX rates"
            >
              <RefreshCw className={`h-4 w-4 text-cyan-400 ${isSyncingFX ? 'animate-spin' : ''}`} />
            </button>

            {onOpenVersionHistory && (
              <button
                type="button"
                onClick={onOpenVersionHistory}
                className="flex p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 transition"
                title="Global Version History & Deleted Items"
                aria-label="Global Version History"
              >
                <History className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onTogglePrivacyMask}
              className={`flex p-1.5 sm:p-2 rounded-xl border transition ${
                isPrivacyMasked
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
              }`}
              title={isPrivacyMasked ? 'Show balances (Ctrl+B)' : 'Hide balances (Ctrl+B)'}
              aria-label="Toggle Balance Privacy"
            >
              {isPrivacyMasked ? <EyeOff className="h-4 w-4 text-amber-400" /> : <Eye className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('magic-inbox')}
              className={`relative p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border text-[11px] font-bold transition flex items-center space-x-1 ${
                activeTab === 'magic-inbox'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : stagedInboxCount > 0
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
              }`}
              title="Open SMS Read List & Magic Inbox"
            >
              <MessageSquareText className="h-4 w-4 shrink-0" />
              <span className="hidden md:inline">SMS</span>
              {stagedInboxCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-extrabold leading-none">
                  {stagedInboxCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              className="hidden sm:flex p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition"
              title={themeMode === 'dark' ? 'Switch to Banking Light Mode' : 'Switch to Executive Dark Mode'}
              aria-label="Toggle Light or Dark Theme"
            >
              {themeMode === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-700" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setNotifOpen(true);
                markAllNotificationsRead();
              }}
              className="relative p-1.5 sm:p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition"
              title="Notifications, SMS Pulls & Sync Safeguard Alerts"
              aria-label="Open Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 flex items-center justify-center text-[9px] font-extrabold rounded-full bg-rose-600 text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenSecurityModal}
              className="hidden sm:flex p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition"
              title="Settings & Preferences (FX, SMS, Accounts, Security & Guide)"
              aria-label="Open Settings"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenPlusMenu}
              className="flex items-center space-x-1 px-2.5 sm:px-3 py-1.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md transition"
              title="Add Account, Amount, Expense, Bill, or Khums Payment"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add</span>
            </button>
          </div>
        </div>
      </div>
    </header>

    {/* v2.1 Fixed Mobile Bottom Banking Dock */}
    <nav
      data-mobile-nav="true"
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border-t border-slate-200 dark:border-slate-800/80 pb-[max(0.35rem,env(safe-area-inset-bottom,0px))] pt-1 px-2 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] dark:shadow-none"
    >
      <div
        className={`grid gap-0.5 text-[10px] ${
          navItems.length === 6 ? 'grid-cols-6' : navItems.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
        }`}
      >
        {navItems.map(item => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`flex flex-col items-center justify-center py-1.5 px-0.5 rounded-xl font-semibold transition min-w-0 relative ${
              item.active
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <div className="relative">
              {item.icon}
              {item.badge !== undefined && (
                <span className="absolute -top-1.5 -right-2.5 px-1 text-[8px] leading-tight rounded-full bg-amber-500 text-slate-950 font-extrabold">
                  {item.badge}
                </span>
              )}
            </div>
            <span className="truncate w-full text-center mt-0.5">
              {item.mobileLabel || item.label}
            </span>
          </button>
        ))}
      </div>
    </nav>

    {notifOpen && (
      <div className="sada-modal-overlay" onClick={() => setNotifOpen(false)}>
        <div
          className="sada-modal-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-4 sm:p-5 shadow-2xl space-y-3"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Safeguard Monitor &amp; Alerts
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {notifTab === 'ALERTS' && notifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => clearAppNotifications()}
                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-500 transition"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setNotifTab('ALERTS')}
              className={`flex-1 py-1.5 rounded-lg transition ${
                notifTab === 'ALERTS'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Activity &amp; Alerts ({notifications.length})
            </button>
            <button
              type="button"
              onClick={async () => {
                setNotifTab('MONITOR');
                setIsCheckingIntegrity(true);
                try {
                  setIntegrityReport(await runInAppIntegrityCheck());
                } finally {
                  setIsCheckingIntegrity(false);
                }
              }}
              className={`flex-1 py-1.5 rounded-lg transition ${
                notifTab === 'MONITOR'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Live Health Check
            </button>
          </div>

          {notifTab === 'MONITOR' ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                    System Integrity Score
                  </div>
                  <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white">
                    {isCheckingIntegrity ? 'Checking...' : integrityReport ? `${integrityReport.scorePct}%` : '—'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isCheckingIntegrity}
                    onClick={async () => {
                      setIsCheckingIntegrity(true);
                      try {
                        setIntegrityReport(await runInAppIntegrityCheck());
                      } finally {
                        setIsCheckingIntegrity(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold"
                  >
                    Re-Check
                  </button>
                  {integrityReport && integrityReport.checks.some(c => c.repairable) && (
                    <button
                      type="button"
                      disabled={isCheckingIntegrity}
                      onClick={async () => {
                        setIsCheckingIntegrity(true);
                        try {
                          const res = await runIntegrityAutoRepair();
                          setIntegrityReport(res.report);
                        } finally {
                          setIsCheckingIntegrity(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                    >
                      Auto-Repair
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {integrityReport?.checks.map(chk => (
                  <div key={chk.id} className="py-2 flex items-start gap-2.5">
                    {chk.status === 'PASS' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className={`h-4 w-4 shrink-0 mt-0.5 ${chk.status === 'FAIL' ? 'text-rose-500' : 'text-amber-500'}`} />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white">{chk.label}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{chk.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {notifications.length === 0 ? (
              <div className="py-8 text-center text-slate-500 dark:text-slate-400">
                No sync alerts, SMS pulls, or safeguard flags yet.
              </div>
            ) : (
              notifications.map(n => {
                const targetTab: NavTabType =
                  n.kind === 'SMS_PULLED'
                    ? 'magic-inbox'
                    : n.kind === 'SHEET_PULL' || n.kind === 'SHEET_PUSH'
                    ? 'backup'
                    : 'activity';
                const targetLabel =
                  n.kind === 'SMS_PULLED'
                    ? 'Magic Inbox'
                    : n.kind === 'SHEET_PULL' || n.kind === 'SHEET_PUSH'
                    ? 'Sync & Backup'
                    : 'Ledger';
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(targetTab);
                      setNotifOpen(false);
                    }}
                    className="w-full text-left py-2.5 px-1.5 -mx-1.5 rounded-xl flex items-start gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition cursor-pointer"
                  >
                    {n.severity === 'warning' || n.severity === 'error' ? (
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                        <span className="truncate">{n.title}</span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                        {n.detail}
                      </p>
                      <span className="inline-block mt-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                        Open {targetLabel} &rarr;
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          )}
        </div>
      </div>
    )}
    </>
  );
};
