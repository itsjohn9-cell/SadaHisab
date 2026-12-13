import { describe, it, expect } from 'vitest';
import {
  buildMonthlyRosterReport,
  doesTransactionMatchRosterItem,
  findMatchingRosterItemsForTransaction,
  resolveRosterMonthState
} from '../rosterMatcher';
import { RosterItem, Transaction } from '../../types';

describe('Planned Schedules Matcher & Monthly Reporting', () => {
  const baseDewa: RosterItem = {
    id: 'roster-dewa',
    name: 'DEWA Electricity',
    category: 'Bills & Utilities',
    defaultAmount: 500,
    currency: 'AED',
    sourceAccountId: 'adcb-aed',
    defaultDay: 15,
    isActive: true,
    isVariableAmount: true,
    merchantKeywords: ['DEWA', 'DUBAI ELECTRICITY']
  };

  const baseRent: RosterItem = {
    id: 'roster-rent',
    name: 'House Rent',
    category: 'Rent & Housing',
    defaultAmount: 10000,
    currency: 'AED',
    sourceAccountId: 'adcb-aed',
    defaultDay: 1,
    isActive: true
  };

  const txs: Transaction[] = [
    {
      id: 'tx-dewa-dec',
      date: '2026-12-10',
      type: 'EXPENSE',
      amount: 820,
      currency: 'AED',
      convertedAmountPKR: 61705,
      fxRateUsed: 75.25,
      category: 'Bills & Utilities',
      merchantOrRecipient: 'DEWA AutoPay Bill',
      sourceAccountId: 'adcb-aed',
      status: 'CONFIRMED'
    }
  ];

  it('matches variable-price schedule by keyword even when amount differs >15%', () => {
    expect(doesTransactionMatchRosterItem(baseDewa, txs[0])).toBe(true);
    const res = resolveRosterMonthState(baseDewa, '2026-12', txs);
    expect(res.status).toBe('COMPLETED');
    expect(res.actualSentAmount).toBe(820);
    expect(res.actualSentPKR).toBe(61705);
    expect(res.variance).toBe(320);
  });

  it('supports PASSED override and monthly reporting totals', () => {
    const passedRent: RosterItem = {
      ...baseRent,
      monthlyOverrides: {
        '2026-12': { status: 'PASSED', updatedAt: '2026-12-02T00:00:00Z' }
      }
    };

    const report = buildMonthlyRosterReport([baseDewa, passedRent], txs, '2026-12');
    expect(report.completedCount).toBe(1);
    expect(report.passedCount).toBe(1);
    expect(report.pendingCount).toBe(0);
    expect(report.totalSentPKR).toBe(61705);
  });

  it('matches 1-to-many planned schedules from Paid To / Description details', () => {
    const matched = findMatchingRosterItemsForTransaction([baseDewa, baseRent], {
      type: 'EXPENSE',
      merchantOrRecipient: 'DEWA + House Rent combined transfer',
      description: 'Paid Dubai Electricity and monthly house rent together'
    });
    expect(matched.map(m => m.id)).toEqual(['roster-dewa', 'roster-rent']);
  });
});
