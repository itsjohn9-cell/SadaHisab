import React, { useEffect, useState } from 'react';
import { Account, Sponsorship, Transaction } from '../types';
import { MonthlyRosterView } from './MonthlyRosterView';
import { LedgerView } from './LedgerView';
import { SponsorshipView } from './SponsorshipView';
import { CalendarCheck2, BookOpen, HeartHandshake, Plus } from 'lucide-react';

interface BillsAndLedgerViewProps {
  accounts: Account[];
  transactions: Transaction[];
  sponsorships: Sponsorship[];
  initialSubTab?: 'bills' | 'ledger' | 'sponsorships';
  initialLedgerFilter?: 'ALL' | 'NEEDS_REVIEW' | 'KHUMS';
  initialAccountFilter?: 'ALL' | string;
  initialCardLast4Filter?: 'ALL' | string;
  onRefreshData: () => void;
  onOpenAddTransaction: () => void;
  onOpenNewBill: () => void;
  onNavigateToCoordinators: () => void;
  isPrivacyMasked: boolean;
  isOriginalCurrencyMode?: boolean;
}

export const BillsAndLedgerView: React.FC<BillsAndLedgerViewProps> = ({
  accounts,
  transactions,
  sponsorships,
  initialSubTab = 'ledger',
  initialLedgerFilter = 'ALL',
  initialAccountFilter = 'ALL',
  initialCardLast4Filter = 'ALL',
  onRefreshData,
  onOpenAddTransaction,
  onOpenNewBill,
  onNavigateToCoordinators,
  isPrivacyMasked,
  isOriginalCurrencyMode = true
}) => {
  const [subTab, setSubTab] = useState<'bills' | 'ledger' | 'sponsorships'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  return (
    <div className="space-y-5">
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-semibold">
          <button
            onClick={() => setSubTab('ledger')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition ${
              subTab === 'ledger'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            <span>Bills &amp; Entries ({transactions.length})</span>
          </button>
          <button
            onClick={() => setSubTab('bills')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition ${
              subTab === 'bills'
                ? 'bg-cyan-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <CalendarCheck2 className="h-4 w-4" />
            <span>Monthly Roster</span>
          </button>
          <button
            onClick={() => setSubTab('sponsorships')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition ${
              subTab === 'sponsorships'
                ? 'bg-purple-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <HeartHandshake className="h-4 w-4" />
            <span>Sponsorships ({sponsorships.length})</span>
          </button>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={onOpenNewBill}
            className="flex items-center space-x-1 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Monthly Bill</span>
          </button>
          <button
            onClick={onOpenAddTransaction}
            className="flex items-center space-x-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Entry</span>
          </button>
        </div>
      </div>

      {subTab === 'bills' && (
        <MonthlyRosterView
          accounts={accounts}
          onRefreshData={onRefreshData}
          onNavigateToCoordinators={onNavigateToCoordinators}
        />
      )}

      {subTab === 'ledger' && (
        <LedgerView
          transactions={transactions}
          accounts={accounts}
          initialFilterTab={initialLedgerFilter}
          initialAccountFilter={initialAccountFilter}
          initialCardLast4Filter={initialCardLast4Filter}
          onOpenAddModal={onOpenAddTransaction}
          onRefreshData={onRefreshData}
          isPrivacyMasked={isPrivacyMasked}
          isOriginalCurrencyMode={isOriginalCurrencyMode}
        />
      )}

      {subTab === 'sponsorships' && (
        <SponsorshipView
          sponsorships={sponsorships}
          accounts={accounts}
          onRefreshData={onRefreshData}
        />
      )}
    </div>
  );
};
