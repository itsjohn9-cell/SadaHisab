import { AccountType } from '../types';
import { db } from '../db/db';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_SUBCATEGORIES_MAP
} from '../db/defaultData';

export const CUSTOM_CATEGORIES_KEY = 'custom_categories_v1';
export const LIQUID_CASH_CONFIG_KEY = 'liquid_cash_config_v1';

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
  { type: 'DIGITAL_WALLET', label: 'Digital Wallets', hint: 'Easypaisa, JazzCash, SadaPay, NayaPay' },
  { type: 'INVESTMENT', label: 'Investments', hint: 'Stocks, mutual funds, term deposits' },
  { type: 'PRIZE_BOND', label: 'Prize Bonds', hint: 'National Savings prize bonds' },
  { type: 'LOAN_RECEIVABLE', label: 'Loans Receivable', hint: 'Qard-e-Hasana & recoverable loans' },
  { type: 'OTHER', label: 'Other Accounts', hint: 'Custom & miscellaneous accounts' }
];

export async function loadCategorySettings(): Promise<CategorySettings> {
  const row = await db.app_settings.get(CUSTOM_CATEGORIES_KEY);
  if (!row || !row.value) return DEFAULT_CATEGORY_SETTINGS;
  const val = row.value as Partial<CategorySettings>;
  return {
    expenseCategories: Array.isArray(val.expenseCategories) && val.expenseCategories.length > 0
      ? val.expenseCategories
      : [...DEFAULT_EXPENSE_CATEGORIES],
    incomeCategories: Array.isArray(val.incomeCategories) && val.incomeCategories.length > 0
      ? val.incomeCategories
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
