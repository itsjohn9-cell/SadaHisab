import { Account, FXRate } from '../types';
import { getSyncFXRate } from './fxService';
import type { LiquidCashConfig } from './categoryService';

export const HOLDING_CATEGORIES = [
  'Bank',
  'With Family',
  'With Friend',
  'Loan',
  'Cash in Wallet',
  'Cash at Home',
  'Digital Wallets',
  'Store Wallets',
  'Transit',
  'Points',
  'Credit Card',
  'Investment',
  'Custodial',
  'Others'
] as const;

export type HoldingCategory = (typeof HOLDING_CATEGORIES)[number];

export interface PortfolioBalanceBreakdown {
  totalNetWorthPKR: number;
  spendableCashPKR: number;
  liquidAccountCount: number;
  custodialCashPKR: number;
  totalLiabilitiesPKR: number;
  ccCreditFavorPKR: number;
  pointsTotalPKR: number;
  storeWalletsTotalPKR: number;
  transitTotalPKR: number;
}

export interface HoldingCategoryTotal {
  category: string;
  totalPKR: number;
  count: number;
}

export interface CurrencyTotal {
  currency: string;
  total: number;
  pkrEquiv: number;
  accountCount: number;
}

/**
 * Classifies an account into its human-readable holding category.
 * Checks explicit customCategoryLabel (migrating legacy 'Wallets'),
 * then semantic type and name rules (checking 'cash in wallet' / 'spent today'
 * before FOREIGN_CASH so physical AED wallet cash is not lumped into Cash at Home).
 */
export function getHoldingCategory(acc: Account): string {
  if (acc.customCategoryLabel === 'Wallets') {
    return acc.type === 'DIGITAL_WALLET' ? 'Digital Wallets' : 'Store Wallets';
  }
  if (acc.customCategoryLabel && (HOLDING_CATEGORIES as readonly string[]).includes(acc.customCategoryLabel)) {
    return acc.customCategoryLabel;
  }
  const lowerName = (acc.name || '').toLowerCase();
  if (acc.isCustodial) return 'Custodial';
  if (acc.type === 'CREDIT_CARD') return 'Credit Card';
  if (acc.type === 'POINTS') return 'Points';
  if (acc.type === 'TRANSIT') return 'Transit';
  if (acc.type === 'DIGITAL_WALLET') return 'Digital Wallets';
  if (acc.type === 'STORE_WALLET') return 'Store Wallets';
  if (acc.type === 'LOAN_RECEIVABLE') return 'Loan';
  if (acc.type === 'INVESTMENT' || acc.type === 'PRIZE_BOND') return 'Investment';
  if (lowerName.includes('with abu') || lowerName.includes('family') || lowerName.includes('mama')) return 'With Family';
  if (lowerName.includes('friend')) return 'With Friend';
  if (lowerName.includes('cash in wallet') || lowerName.includes('spent today')) return 'Cash in Wallet';
  if (acc.type === 'FOREIGN_CASH' || lowerName.includes('at home') || lowerName.includes('cupboard')) return 'Cash at Home';
  if (acc.type === 'CASH') return 'Cash in Wallet';
  if (acc.type === 'BANK') return 'Bank';
  return 'Others';
}

/**
 * Computes portfolio-level PKR totals for Net Worth, Spendable Liquid Cash,
 * Credit Card favor/liabilities, Points, Store Wallets, and Transit balances.
 */
export function computePortfolioBalanceBreakdown(
  accounts: Account[],
  fxRates: FXRate[],
  liquidConfig: LiquidCashConfig
): PortfolioBalanceBreakdown {
  let totalNetWorthPKR = 0;
  let spendableCashPKR = 0;
  let liquidAccountCount = 0;
  let custodialCashPKR = 0;
  let totalLiabilitiesPKR = 0;
  let ccCreditFavorPKR = 0;
  let pointsTotalPKR = 0;
  let storeWalletsTotalPKR = 0;
  let transitTotalPKR = 0;

  accounts.forEach(acc => {
    const rate = getSyncFXRate(acc.currency, fxRates);
    const balancePKR = (acc.currentBalance || 0) * rate;

    if (acc.type === 'POINTS') {
      pointsTotalPKR += balancePKR;
      return;
    }
    if (acc.type === 'STORE_WALLET') {
      storeWalletsTotalPKR += balancePKR;
      return;
    }
    if (acc.type === 'TRANSIT') {
      transitTotalPKR += balancePKR;
      return;
    }

    if (acc.type === 'CREDIT_CARD') {
      if (balancePKR < 0) {
        const favor = Math.abs(balancePKR);
        ccCreditFavorPKR += favor;
        totalNetWorthPKR += favor;
      } else if (balancePKR > 0) {
        totalLiabilitiesPKR += balancePKR;
        totalNetWorthPKR -= balancePKR;
      }
      return;
    }

    totalNetWorthPKR += balancePKR;

    if (acc.isCustodial) {
      custodialCashPKR += balancePKR;
    } else if (balancePKR < 0) {
      totalLiabilitiesPKR += Math.abs(balancePKR);
    }

    const isExcluded = liquidConfig.excludedAccountIds.includes(acc.id);
    const isForceIncluded = liquidConfig.includedAccountIds.includes(acc.id);
    if (!isExcluded) {
      if (isForceIncluded) {
        spendableCashPKR += balancePKR;
        if (Math.abs(acc.currentBalance || 0) >= 0.005) liquidAccountCount += 1;
      } else if (
        (!acc.isCustodial || liquidConfig.includeCustodial) &&
        balancePKR >= 0 &&
        liquidConfig.includedTypes.includes(acc.type)
      ) {
        spendableCashPKR += balancePKR;
        if (Math.abs(acc.currentBalance || 0) >= 0.005) liquidAccountCount += 1;
      }
    }
  });

  if (liquidConfig.deductCreditCardPending) {
    spendableCashPKR -= totalLiabilitiesPKR;
  }

  return {
    totalNetWorthPKR,
    spendableCashPKR,
    liquidAccountCount,
    custodialCashPKR,
    totalLiabilitiesPKR,
    ccCreditFavorPKR,
    pointsTotalPKR,
    storeWalletsTotalPKR,
    transitTotalPKR
  };
}

/**
 * Aggregates account PKR balances by holding category.
 */
export function computeHoldingCategoryTotals(accounts: Account[], fxRates: FXRate[]): HoldingCategoryTotal[] {
  const map = new Map<string, HoldingCategoryTotal>();
  for (const cat of HOLDING_CATEGORIES) {
    map.set(cat, { category: cat, totalPKR: 0, count: 0 });
  }
  for (const acc of accounts) {
    const cat = getHoldingCategory(acc);
    const rate = getSyncFXRate(acc.currency, fxRates);
    const balPKR = (acc.currentBalance || 0) * rate;
    const entry = map.get(cat) || { category: cat, totalPKR: 0, count: 0 };
    entry.totalPKR += balPKR;
    if (Math.abs(acc.currentBalance || 0) >= 0.005) entry.count += 1;
    map.set(cat, entry);
  }
  return Array.from(map.values()).filter(e => e.count > 0 || Math.abs(e.totalPKR) >= 0.01);
}

/**
 * Aggregates Net Worth accounts by original currency so that the sum of
 * pkrEquiv across all returned currencies reconciles with totalNetWorthPKR.
 * Excludes POINTS, STORE_WALLET, and TRANSIT; negates CREDIT_CARD balances
 * so credit-in-favor adds and pending liabilities subtract.
 */
export function computeCurrencyTotals(accounts: Account[], fxRates: FXRate[]): CurrencyTotal[] {
  const map = new Map<string, CurrencyTotal>();
  for (const acc of accounts) {
    if (acc.type === 'POINTS' || acc.type === 'STORE_WALLET' || acc.type === 'TRANSIT') continue;
    const rawBal = Number(acc.currentBalance || 0);
    if (Math.abs(rawBal) < 0.005) continue;
    const effectiveBal = acc.type === 'CREDIT_CARD' ? -rawBal : rawBal;
    const cur = acc.currency || 'PKR';
    const rate = getSyncFXRate(cur, fxRates);
    const existing = map.get(cur) || { currency: cur, total: 0, pkrEquiv: 0, accountCount: 0 };
    existing.total = Math.round((existing.total + effectiveBal) * 100) / 100;
    existing.pkrEquiv = Math.round((existing.pkrEquiv + effectiveBal * rate) * 100) / 100;
    existing.accountCount += 1;
    map.set(cur, existing);
  }
  return Array.from(map.values()).sort((a, b) => b.pkrEquiv - a.pkrEquiv);
}
