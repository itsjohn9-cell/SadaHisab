import React from 'react';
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
  RefreshCw
} from 'lucide-react';
import { DisplayCurrency } from '../types';

export type NavTabType =
  | 'dashboard'
  | 'activity'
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
  onOpenPlusMenu: () => void;
  onOpenSecurityModal: () => void;
  onSyncFX: () => void;
  isSyncingFX: boolean;
  isPrivacyMasked: boolean;
  onTogglePrivacyMask: () => void;
  khumsPendingBadge?: boolean;
  needsReviewCount?: number;
  sheetSyncStatus?: 'IDLE' | 'SYNCING' | 'SUCCESS' | 'ERROR';
  sheetOutboxCount?: number;
  onSyncSheetNow?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  primaryCurrency,
  setPrimaryCurrency,
  onOpenPlusMenu,
  onOpenSecurityModal,
  onSyncFX,
  isSyncingFX,
  isPrivacyMasked,
  onTogglePrivacyMask,
  khumsPendingBadge = false,
  needsReviewCount = 0,
  sheetSyncStatus = 'IDLE',
  sheetOutboxCount = 0,
  onSyncSheetNow
}) => {
  const isMoreSubTab = [
    'more',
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
      label: 'Bills & Ledger',
      icon: <CalendarCheck2 className="h-4 w-4" />,
      active: isActivitySubTab
    },
    {
      id: 'khums',
      label: 'Khums',
      icon: <Scale className="h-4 w-4" />,
      active: activeTab === 'khums',
      badge: khumsPendingBadge ? 'Due' : undefined
    },
    {
      id: 'backup',
      label: 'Backup & Sync',
      icon: <CloudUpload className="h-4 w-4" />,
      active: activeTab === 'backup'
    },
    {
      id: 'more',
      label: 'More',
      icon: <Grid className="h-4 w-4" />,
      active: isMoreSubTab,
      badge: needsReviewCount > 0 ? needsReviewCount : undefined
    }
  ];

  return (
    <header className="sticky top-0 z-40 w-full max-w-full overflow-x-clip bg-slate-900/95 backdrop-blur-md border-b border-slate-800 safe-top">
      <div className="max-w-7xl mx-auto pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-6 lg:px-8">
        <div className="flex items-center justify-between min-h-[3.5rem] sm:h-16 py-1.5 gap-1.5 min-w-0">
          {/* Brand */}
          <div
            className="flex items-center space-x-2 cursor-pointer min-w-0 flex-1 lg:flex-initial"
            onClick={() => setActiveTab('dashboard')}
          >
            <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-400 p-0.5 shadow-md flex items-center justify-center shrink-0">
              <div className="h-full w-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                <Scale className="h-4 w-4 text-emerald-400" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-1.5 min-w-0">
                <span className="font-bold text-sm sm:text-base text-white tracking-tight truncate">Sada Hisab</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-semibold bg-emerald-950 text-emerald-400 border border-emerald-800 hidden sm:inline shrink-0">
                  سادہ حساب
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden md:block">Simple Totals, Bills &amp; Khums</p>
            </div>
          </div>

          {/* Clean 5-Tab Desktop Nav */}
          <nav className="hidden lg:flex items-center space-x-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800">
            {navItems.map(item => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  item.active
                    ? 'bg-slate-800 text-emerald-400 shadow-sm border border-slate-700'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/50'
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
          <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
            <div className="flex items-center bg-slate-950 p-0.5 rounded-xl border border-slate-800 text-[11px] sm:text-xs font-bold">
              {(['PKR', 'AED', 'USD'] as DisplayCurrency[]).map(cur => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setPrimaryCurrency(cur)}
                  className={`px-1.5 sm:px-2.5 py-1 rounded-lg transition ${
                    primaryCurrency === cur
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={`Show all totals in ${cur}`}
                >
                  {cur}
                </button>
              ))}
            </div>

            {onSyncSheetNow && (
              <button
                type="button"
                onClick={onSyncSheetNow}
                disabled={sheetSyncStatus === 'SYNCING'}
                className={`inline-flex items-center space-x-1 sm:space-x-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-[10px] sm:text-[11px] font-semibold transition ${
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
                <span>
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

            <button
              type="button"
              onClick={onTogglePrivacyMask}
              className={`p-1.5 sm:p-2 rounded-xl border transition ${
                isPrivacyMasked
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
              }`}
              title={isPrivacyMasked ? 'Show balances (Ctrl+B)' : 'Hide balances (Ctrl+B)'}
            >
              {isPrivacyMasked ? <EyeOff className="h-4 w-4 text-amber-400" /> : <Eye className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenSecurityModal}
              className="p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
              title="App Lock & Security"
            >
              <Lock className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenPlusMenu}
              className="flex items-center space-x-1 px-2 sm:px-3 py-1.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md transition"
              title="Add Account, Amount, Expense, Bill, or Khums Payment"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add</span>
            </button>
          </div>
        </div>

        {/* Mobile Symmetrical 5-Column Sub-Nav (fits screen width cleanly with no horizontal shift) */}
        <div className="grid grid-cols-5 lg:hidden gap-1 py-1.5 border-t border-slate-800/60 text-[10px]">
          {navItems.map(item => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-lg font-semibold transition min-w-0 relative ${
                item.active ? 'bg-slate-800 text-emerald-400' : 'text-slate-400 hover:text-slate-200'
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
              <span className="truncate w-full text-center mt-0.5">{item.label === 'Backup & Sync' ? 'Backup' : item.label === 'Bills & Ledger' ? 'Bills' : item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </header>
  );
};
