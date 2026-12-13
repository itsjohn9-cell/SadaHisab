import { AccountType, SponsorshipCategory } from '../types';
import { db, recalculateAllAccountBalances } from '../db/db';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_SUBCATEGORIES_MAP
} from '../db/defaultData';

export const CUSTOM_CATEGORIES_KEY = 'custom_categories_v1';
export const LIQUID_CASH_CONFIG_KEY = 'liquid_cash_config_v1';
export const MASTER_LISTS_KEY = 'master_lists_v1';
export const CATEGORY_BUDGETS_KEY = 'category_budgets_v1';

export async function loadCategoryBudgets(): Promise<Record<string, number>> {
  const row = await db.app_settings.get(CATEGORY_BUDGETS_KEY);
  if (!row || !row.value || typeof row.value !== 'object') return {};
  return row.value as Record<string, number>;
}

export async function saveCategoryBudgets(budgets: Record<string, number>): Promise<void> {
  await db.app_settings.put({
    key: CATEGORY_BUDGETS_KEY,
    value: budgets
  });
}

export interface CategorySettings {
  expenseCategories: string[];
  incomeCategories: string[];
  subCategoriesMap: Record<string, string[]>;
}

export interface LiquidCashConfig {
  includedTypes: AccountType[];
  includeCustodial: boolean;
  deductCreditCardPending: boolean;
  excludedAccountIds: string[];
  includedAccountIds: string[];
}

export const DEFAULT_CATEGORY_SETTINGS: CategorySettings = {
  expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
  incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
  subCategoriesMap: { ...DEFAULT_SUBCATEGORIES_MAP }
};

export const DEFAULT_LIQUID_CASH_CONFIG: LiquidCashConfig = {
  includedTypes: ['BANK', 'CASH', 'DIGITAL_WALLET', 'FOREIGN_CASH', 'INVESTMENT', 'OTHER'],
  includeCustodial: false,
  deductCreditCardPending: false,
  excludedAccountIds: [],
  includedAccountIds: []
};

export const ACCOUNT_CATEGORY_OPTIONS: { type: AccountType; label: string; hint: string }[] = [
  { type: 'BANK', label: 'Bank Accounts', hint: 'Checking, current & savings accounts' },
  { type: 'CASH', label: 'Cash in Hand / Cupboard', hint: 'Physical PKR cash & cupboard' },
  { type: 'FOREIGN_CASH', label: 'Foreign Cash', hint: 'Physical AED, USD, GBP, SAR cash' },
  { type: 'DIGITAL_WALLET', label: 'Digital Wallets', hint: 'Easypaisa, JazzCash, SadaPay, NayaPay, Wise' },
  { type: 'STORE_WALLET', label: 'Wallets', hint: 'Amazon Wallet, Noon Wallet, Carrefour, Careem, Daraz' },
  { type: 'TRANSIT', label: 'Transit & Prepaid Cards', hint: 'Nol Card, Sayer Bus, Salik, Parking Balance' },
  { type: 'POINTS', label: 'Points & Cashback', hint: 'ADCB TouchPoints, Share Cashback, EI Cashback' },
  { type: 'INVESTMENT', label: 'Investments', hint: 'Stocks, mutual funds, term deposits' },
  { type: 'PRIZE_BOND', label: 'Prize Bonds', hint: 'National Savings prize bonds' },
  { type: 'LOAN_RECEIVABLE', label: 'Loans Receivable', hint: 'Qard-e-Hasana & recoverable loans' },
  { type: 'OTHER', label: 'Other Accounts', hint: 'Custom & miscellaneous accounts' }
];

export const CATEGORY_ALIAS_MAP: Record<string, string> = {
  donation: 'Donation & Welfare',
  'donations': 'Donation & Welfare',
  charity: 'Donation & Welfare',
  'charity & donation': 'Donation & Welfare',
  'donation & welfare': 'Donation & Welfare',
  'eat out': 'Food & Dining',
  'eat-out': 'Food & Dining',
  dining: 'Food & Dining',
  'food and dining': 'Food & Dining',
  'food & dining': 'Food & Dining',
  groceries: 'Grocery',
  grocery: 'Grocery',
  utilities: 'Bills & Utilities',
  'bill payment': 'Bills & Utilities',
  'bills & utilities': 'Bills & Utilities',
  petrol: 'Transport & Fuel',
  transport: 'Transport & Fuel',
  'transport & fuel': 'Transport & Fuel',
  household: 'Household & Family',
  family: 'Household & Family',
  'household & family': 'Household & Family',
  'health / medicine': 'Health & Medical',
  health: 'Health & Medical',
  medical: 'Health & Medical',
  'health & medical': 'Health & Medical',
  'rent & housing': 'Rent & Housing',
  others: 'Misc / Others',
  misc: 'Misc / Others',
  other: 'Misc / Others',
  'misc / others': 'Misc / Others',
  salary: 'Salary / Paycheck',
  'salary / paycheck': 'Salary / Paycheck',
  refund: 'Refund & Reversal',
  'refund & reversal': 'Refund & Reversal',
  income: 'Misc Income',
  'misc income': 'Misc Income'
};

export function normalizeCategoryName(category: string | undefined | null): string {
  const trimmed = (category || '').trim();
  if (!trimmed) return 'Misc / Others';
  const mapped = CATEGORY_ALIAS_MAP[trimmed.toLowerCase()];
  return mapped || trimmed;
}

export function deduplicateCategories(list: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    const normalized = normalizeCategoryName(item);
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(normalized);
    }
  }
  return result;
}

export async function loadCategorySettings(): Promise<CategorySettings> {
  const row = await db.app_settings.get(CUSTOM_CATEGORIES_KEY);
  if (!row || !row.value) return DEFAULT_CATEGORY_SETTINGS;
  const val = row.value as Partial<CategorySettings>;
  return {
    expenseCategories: Array.isArray(val.expenseCategories) && val.expenseCategories.length > 0
      ? deduplicateCategories(val.expenseCategories)
      : [...DEFAULT_EXPENSE_CATEGORIES],
    incomeCategories: Array.isArray(val.incomeCategories) && val.incomeCategories.length > 0
      ? deduplicateCategories(val.incomeCategories)
      : [...DEFAULT_INCOME_CATEGORIES],
    subCategoriesMap: {
      ...DEFAULT_SUBCATEGORIES_MAP,
      ...(val.subCategoriesMap || {})
    }
  };
}

export async function saveCategorySettings(settings: CategorySettings): Promise<void> {
  await db.app_settings.put({
    key: CUSTOM_CATEGORIES_KEY,
    value: settings
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sada-categories-updated', { detail: settings }));
  }
}

export async function resetCategorySettings(): Promise<CategorySettings> {
  await db.app_settings.put({
    key: CUSTOM_CATEGORIES_KEY,
    value: DEFAULT_CATEGORY_SETTINGS
  });
  return DEFAULT_CATEGORY_SETTINGS;
}

export async function loadLiquidCashConfig(): Promise<LiquidCashConfig> {
  const row = await db.app_settings.get(LIQUID_CASH_CONFIG_KEY);
  if (!row || !row.value) return DEFAULT_LIQUID_CASH_CONFIG;
  const val = row.value as Partial<LiquidCashConfig>;
  return {
    includedTypes: Array.isArray(val.includedTypes)
      ? val.includedTypes
      : [...DEFAULT_LIQUID_CASH_CONFIG.includedTypes],
    includeCustodial: Boolean(val.includeCustodial),
    deductCreditCardPending: Boolean(val.deductCreditCardPending),
    excludedAccountIds: Array.isArray(val.excludedAccountIds) ? val.excludedAccountIds : [],
    includedAccountIds: Array.isArray(val.includedAccountIds) ? val.includedAccountIds : []
  };
}

export async function saveLiquidCashConfig(config: LiquidCashConfig): Promise<void> {
  await db.app_settings.put({
    key: LIQUID_CASH_CONFIG_KEY,
    value: config
  });
}

export interface MasterListsSettings {
  beneficiaries: string[];
  paymentChannels: string[];
}

export const DEFAULT_PAYMENT_CHANNELS: string[] = [
  'Bank Transfer / IBFT',
  'Raast',
  'Credit Card',
  'Debit Card',
  'Cash',
  'Easypaisa',
  'JazzCash',
  'NayaPay',
  'SadaPay',
  'Apple Pay'
];

export const DEFAULT_BENEFICIARIES: string[] = [
  'Wife',
  'Children',
  'Abu',
  'Mama',
  'Maulana',
  'Muhammadi Welfare',
  'Qalbe Ali Trust',
  'Carrefour',
  'Lulu Hypermarket',
  'Imtiaz',
  'DEWA',
  'Etisalat',
  'StromFiber'
];

export async function loadMasterLists(): Promise<MasterListsSettings> {
  const row = await db.app_settings.get(MASTER_LISTS_KEY);
  if (!row || !row.value) {
    return {
      beneficiaries: [...DEFAULT_BENEFICIARIES],
      paymentChannels: [...DEFAULT_PAYMENT_CHANNELS]
    };
  }
  const val = row.value as Partial<MasterListsSettings>;
  return {
    beneficiaries: Array.isArray(val.beneficiaries) && val.beneficiaries.length > 0
      ? val.beneficiaries
      : [...DEFAULT_BENEFICIARIES],
    paymentChannels: Array.isArray(val.paymentChannels) && val.paymentChannels.length > 0
      ? val.paymentChannels
      : [...DEFAULT_PAYMENT_CHANNELS]
  };
}

export async function saveMasterLists(lists: MasterListsSettings): Promise<void> {
  await db.app_settings.put({
    key: MASTER_LISTS_KEY,
    value: lists
  });
}

export interface ReferenceBreakdown {
  transactions: number;
  rosterItems: number;
  merchantRules: number;
  sponsorships: number;
  total: number;
}

export async function countCategoryReferences(
  category: string,
  typeScope?: 'EXPENSE' | 'INCOME'
): Promise<ReferenceBreakdown> {
  const norm = category.trim().toLowerCase();
  const [txs, rosters, rules, sponsors] = await Promise.all([
    db.transactions.toArray(),
    db.roster_items.toArray(),
    db.merchant_rules.toArray(),
    db.sponsorships.toArray()
  ]);

  const txCount = txs.filter(t => {
    if ((t.category || '').trim().toLowerCase() !== norm) return false;
    if (typeScope === 'INCOME') return t.type === 'INCOME';
    if (typeScope === 'EXPENSE') return t.type !== 'INCOME';
    return true;
  }).length;
  const rosterCount =
    typeScope === 'INCOME'
      ? 0
      : rosters.filter(r => (r.category || '').trim().toLowerCase() === norm).length;
  const ruleCount = rules.filter(r => (r.category || '').trim().toLowerCase() === norm).length;
  const sponsorCount =
    typeScope === 'INCOME'
      ? 0
      : sponsors.filter(s => (s.category || '').trim().toLowerCase() === norm).length;

  return {
    transactions: txCount,
    rosterItems: rosterCount,
    merchantRules: ruleCount,
    sponsorships: sponsorCount,
    total: txCount + rosterCount + ruleCount + sponsorCount
  };
}

export async function reassignCategory(
  oldCategory: string,
  newCategory: string,
  typeScope?: 'EXPENSE' | 'INCOME'
): Promise<number> {
  const oldNorm = oldCategory.trim().toLowerCase();
  const target = newCategory.trim();
  if (!target || oldNorm === target.toLowerCase()) return 0;

  let updated = 0;
  const [txs, rosters, rules, sponsors] = await Promise.all([
    db.transactions.toArray(),
    db.roster_items.toArray(),
    db.merchant_rules.toArray(),
    db.sponsorships.toArray()
  ]);

  for (const tx of txs) {
    if ((tx.category || '').trim().toLowerCase() !== oldNorm) continue;
    if (typeScope === 'INCOME' && tx.type !== 'INCOME') continue;
    if (typeScope === 'EXPENSE' && tx.type === 'INCOME') continue;
    await db.transactions.update(tx.id, { category: target });
    updated++;
  }
  if (typeScope !== 'INCOME') {
    for (const r of rosters) {
      if ((r.category || '').trim().toLowerCase() === oldNorm) {
        await db.roster_items.update(r.id, { category: target });
        updated++;
      }
    }
    for (const s of sponsors) {
      if ((s.category || '').trim().toLowerCase() === oldNorm) {
        await db.sponsorships.update(s.id, { category: target as SponsorshipCategory });
        updated++;
      }
    }
  }
  for (const rule of rules) {
    if ((rule.category || '').trim().toLowerCase() === oldNorm) {
      await db.merchant_rules.update(rule.id, { category: target });
      updated++;
    }
  }
  return updated;
}

export async function countSubCategoryReferences(
  subCategory: string,
  parentCategory?: string
): Promise<ReferenceBreakdown> {
  const norm = subCategory.trim().toLowerCase();
  const catNorm = parentCategory?.trim().toLowerCase();
  const [txs, rosters, rules] = await Promise.all([
    db.transactions.toArray(),
    db.roster_items.toArray(),
    db.merchant_rules.toArray()
  ]);

  const txCount = txs.filter(t => {
    if ((t.subCategory || '').trim().toLowerCase() !== norm) return false;
    if (catNorm && (t.category || '').trim().toLowerCase() !== catNorm) return false;
    return true;
  }).length;
  const rosterCount = rosters.filter(r => (r.subCategory || '').trim().toLowerCase() === norm).length;
  const ruleCount = rules.filter(r => (r.subCategory || '').trim().toLowerCase() === norm).length;

  return {
    transactions: txCount,
    rosterItems: rosterCount,
    merchantRules: ruleCount,
    sponsorships: 0,
    total: txCount + rosterCount + ruleCount
  };
}

export async function reassignSubCategory(
  oldSub: string,
  newSub: string,
  parentCategory?: string
): Promise<number> {
  const norm = oldSub.trim().toLowerCase();
  const catNorm = parentCategory?.trim().toLowerCase();
  const target = newSub.trim();
  if (!target || norm === target.toLowerCase()) return 0;

  let updated = 0;
  const [txs, rosters, rules] = await Promise.all([
    db.transactions.toArray(),
    db.roster_items.toArray(),
    db.merchant_rules.toArray()
  ]);

  for (const tx of txs) {
    if ((tx.subCategory || '').trim().toLowerCase() !== norm) continue;
    if (catNorm && (tx.category || '').trim().toLowerCase() !== catNorm) continue;
    await db.transactions.update(tx.id, { subCategory: target });
    updated++;
  }
  for (const r of rosters) {
    if ((r.subCategory || '').trim().toLowerCase() === norm) {
      await db.roster_items.update(r.id, { subCategory: target });
      updated++;
    }
  }
  for (const rule of rules) {
    if ((rule.subCategory || '').trim().toLowerCase() === norm) {
      await db.merchant_rules.update(rule.id, { subCategory: target });
      updated++;
    }
  }
  return updated;
}

export async function countBeneficiaryReferences(name: string): Promise<ReferenceBreakdown> {
  const norm = name.trim().toLowerCase();
  const txs = await db.transactions.toArray();
  const txCount = txs.filter(
    t =>
      (t.merchantOrRecipient || '').trim().toLowerCase() === norm ||
      (t.subBeneficiary || '').trim().toLowerCase() === norm
  ).length;
  return {
    transactions: txCount,
    rosterItems: 0,
    merchantRules: 0,
    sponsorships: 0,
    total: txCount
  };
}

export async function reassignBeneficiary(oldName: string, newName: string): Promise<number> {
  const norm = oldName.trim().toLowerCase();
  const target = newName.trim();
  if (!target || norm === target.toLowerCase()) return 0;
  let updated = 0;
  const txs = await db.transactions.toArray();
  for (const tx of txs) {
    const patch: { merchantOrRecipient?: string; subBeneficiary?: string } = {};
    if ((tx.merchantOrRecipient || '').trim().toLowerCase() === norm) {
      patch.merchantOrRecipient = target;
    }
    if ((tx.subBeneficiary || '').trim().toLowerCase() === norm) {
      patch.subBeneficiary = target;
    }
    if (patch.merchantOrRecipient !== undefined || patch.subBeneficiary !== undefined) {
      await db.transactions.update(tx.id, patch);
      updated++;
    }
  }
  return updated;
}

export async function countChannelReferences(channel: string): Promise<ReferenceBreakdown> {
  const norm = channel.trim().toLowerCase();
  const txs = await db.transactions.toArray();
  const txCount = txs.filter(t => (t.paymentChannel || '').trim().toLowerCase() === norm).length;
  return {
    transactions: txCount,
    rosterItems: 0,
    merchantRules: 0,
    sponsorships: 0,
    total: txCount
  };
}

export async function reassignChannel(oldChannel: string, newChannel: string): Promise<number> {
  const norm = oldChannel.trim().toLowerCase();
  const target = newChannel.trim();
  if (!target || norm === target.toLowerCase()) return 0;
  let updated = 0;
  const txs = await db.transactions.toArray();
  for (const tx of txs) {
    if ((tx.paymentChannel || '').trim().toLowerCase() === norm) {
      await db.transactions.update(tx.id, { paymentChannel: target });
      updated++;
    }
  }
  return updated;
}

export async function countAccountReferences(accountId: string): Promise<ReferenceBreakdown> {
  const [txs, rosters, rules] = await Promise.all([
    db.transactions.toArray(),
    db.roster_items.toArray(),
    db.merchant_rules.toArray()
  ]);
  const txCount = txs.filter(
    t => t.sourceAccountId === accountId || t.destinationAccountId === accountId
  ).length;
  const rosterCount = rosters.filter(r => r.sourceAccountId === accountId).length;
  const ruleCount = rules.filter(r => r.defaultAccountId === accountId).length;
  return {
    transactions: txCount,
    rosterItems: rosterCount,
    merchantRules: ruleCount,
    sponsorships: 0,
    total: txCount + rosterCount + ruleCount
  };
}

export async function reassignAccountAndDelete(
  oldAccountId: string,
  targetAccountId: string | null
): Promise<number> {
  let updated = 0;
  if (targetAccountId && targetAccountId !== oldAccountId) {
    const [txs, rosters, rules, cards] = await Promise.all([
      db.transactions.toArray(),
      db.roster_items.toArray(),
      db.merchant_rules.toArray(),
      db.card_mappings.toArray()
    ]);

    for (const tx of txs) {
      const patch: { sourceAccountId?: string; destinationAccountId?: string } = {};
      if (tx.sourceAccountId === oldAccountId) patch.sourceAccountId = targetAccountId;
      if (tx.destinationAccountId === oldAccountId) patch.destinationAccountId = targetAccountId;
      if (patch.sourceAccountId !== undefined || patch.destinationAccountId !== undefined) {
        await db.transactions.update(tx.id, patch);
        updated++;
      }
    }
    for (const r of rosters) {
      if (r.sourceAccountId === oldAccountId) {
        await db.roster_items.update(r.id, { sourceAccountId: targetAccountId });
        updated++;
      }
    }
    for (const rule of rules) {
      if (rule.defaultAccountId === oldAccountId) {
        await db.merchant_rules.update(rule.id, { defaultAccountId: targetAccountId });
        updated++;
      }
    }
    for (const card of cards) {
      if (card.accountId === oldAccountId) {
        await db.card_mappings.update(card.id, { accountId: targetAccountId });
      }
    }
  }

  await db.accounts.delete(oldAccountId);
  await recalculateAllAccountBalances();
  return updated;
}
