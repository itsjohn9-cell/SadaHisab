import Dexie, { Table } from 'dexie';
import { 
  Account, 
  Transaction, 
  FXRate, 
  KhumsSnapshot, 
  Sponsorship, 
  MerchantRule, 
  RosterItem, 
  RosterBatchDraftItem,
  LoanRecord,
  CoordinatorGroup,
  KematiRecord,
  TimeMachineSnapshot,
  CustomParserRule,
  CustomAssetClass,
  CardMapping,
  TransactionAttachment,
  DeletedTransaction,
  TransactionRevision
} from '../types';
import { 
  DEFAULT_ACCOUNTS, 
  DEFAULT_FX_RATES, 
  HISTORICAL_KHUMS_SNAPSHOTS, 
  DEFAULT_SPONSORSHIPS,
  DEFAULT_MERCHANT_RULES,
  DEFAULT_ROSTER_ITEMS,
  DEFAULT_LOANS,
  DEFAULT_COORDINATOR_GROUPS,
  DEFAULT_KEMATI,
  DEFAULT_CARD_MAPPINGS
} from './defaultData';
import { convertBetweenCurrencies, convertToPKR } from '../services/fxService';
import { syncKhumsRolloverIfNeeded } from '../services/khumsEngine';
import { reconcileDec2026Submissions } from '../services/monthlySubmissions';
import { getLocalISODate } from '../utils/formatters';
import {
  CUSTOM_CATEGORIES_KEY,
  deduplicateCategories,
  normalizeCategoryName
} from '../services/categoryService';

export const SHEET_BASELINE_MIGRATION_KEY = 'sheet_baseline_2026_11_30_v1';
export const HARIS_LOAN_PATCH_KEY = 'sheet_patch_haris_loan_2026_12_01_v1';
export const KHUMS_ROUNDUP_PATCH_KEY = 'khums_roundup_2026_12_01_v3';
export const CARD_REGISTRY_SEED_KEY = 'card_registry_seed_2026_12_01_v1';
export const BANK_REGISTRY_SEED_KEY = 'bank_registry_seed_2026_12_01_v1';
export const ZERO_CC_PENDING_KEY = 'zero_cc_pending_2026_12_01_v1';
export const AED_CARDS_TYPE_PATCH_KEY = 'aed_cards_type_patch_2026_12_01_v1';
export const CC_BALANCES_SYNC_DEC_2026_KEY = 'cc_balances_sync_2026_12_02_v2';
export const AUDIT_DEC_2026_V3_KEY = 'audit_dec_2026_v4';
export const REMOVE_ADCB_365_SAMPLE_KEY = 'remove_adcb_365_87_sample_2026_12_02_v1';
export const CARREFOUR_POINTS_PATCH_KEY = 'carrefour_points_type_patch_2026_12_02_v1';
export const CC_RENAME_AND_SHARE_AUDIT_KEY = 'cc_rename_share_audit_2026_12_02_v1';
export const SHARES_ALEC_HOLDINGS_PATCH_KEY = 'shares_alec_holdings_2026_12_02_v1';
export const E_ISLAMIC_CASHBACK_366_PATCH_KEY = 'e_islamic_cashback_366_2026_12_02_v1';
export const KHUMS_2026_SHARES_UPDATE_KEY = 'khums_2026_shares_1700k_2026_12_02_v1';
export const DEC_2026_LEDGER_CLEANUP_KEY = 'dec_2026_ledger_cleanup_v1';
export const DEC_2026_NAYAB_HANDI_SLIP_KEY = 'dec_2026_nayab_handi_slip_v1';
export const DEDUPE_KHUMS_200K_DEC_2026_KEY = 'dedupe_khums_200k_dec_2026_v1';
export const FIX_SHEET_UTC_DATE_SHIFT_2026_12_V1 = 'fix_sheet_utc_date_shift_2026_12_v1';
export const CATEGORY_AND_CARD_CONSOLIDATION_V1_KEY = 'category_and_card_consolidation_2026_12_v1';
export const LINK_CARD_POINTS_V1_KEY = 'link_card_points_2026_12_v1';
export const RESTORE_EI_AMAZON_CARD_V1_KEY = 'restore_ei_amazon_card_2026_12_v1';
export const EI_AMAZON_POINTS_AND_DEDUPE_V1_KEY = 'ei_amazon_points_and_dedupe_2026_12_v1';
export const FIX_EI_7683_RECONCILE_V1_KEY = 'fix_ei_7683_reconcile_2026_12_v1';
export const PUBLIC_ONBOARDING_COMPLETED_KEY = 'v2_onboarding_completed';

export interface AppSetting {
  key: string;
  value: any;
}

export interface ReceiptBlobRecord {
  id: string;
  data: string; // Base64 DataURL string
  mimeType: string;
  name?: string;
  size?: number;
  createdAt: string;
}

export async function saveReceiptAttachment(file: File): Promise<TransactionAttachment> {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read attachment'));
    reader.readAsDataURL(file);
  });
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const mimeType = file.type || 'application/octet-stream';
  await db.receipt_blobs.put({
    id,
    data,
    mimeType,
    name: file.name,
    size: file.size,
    createdAt: new Date().toISOString()
  });
  return {
    id,
    name: file.name,
    mimeType,
    size: file.size
  };
}

export async function getReceiptBlob(id: string): Promise<ReceiptBlobRecord | undefined> {
  return db.receipt_blobs.get(id);
}

export async function deleteReceiptBlob(id: string): Promise<void> {
  await db.receipt_blobs.delete(id);
}

export class SadaHisabDatabase extends Dexie {
  accounts!: Table<Account, string>;
  transactions!: Table<Transaction, string>;
  fx_rates!: Table<FXRate, string>;
  khums_snapshots!: Table<KhumsSnapshot, number>;
  sponsorships!: Table<Sponsorship, string>;
  merchant_rules!: Table<MerchantRule, string>;
  roster_items!: Table<RosterItem, string>;
  loans!: Table<LoanRecord, string>;
  receipt_blobs!: Table<ReceiptBlobRecord, string>;
  app_settings!: Table<AppSetting, string>;
  coordinator_groups!: Table<CoordinatorGroup, string>;
  kemati_records!: Table<KematiRecord, string>;
  time_machine_snapshots!: Table<TimeMachineSnapshot, string>;
  custom_parser_rules!: Table<CustomParserRule, string>;
  custom_assets!: Table<CustomAssetClass, string>;
  card_mappings!: Table<CardMapping, string>;
  deleted_transactions!: Table<DeletedTransaction, string>;
  transaction_revisions!: Table<TransactionRevision, string>;

  constructor() {
    super('SadaHisabDB');
    this.version(6).stores({
      accounts: 'id, name, type, currency, isCustodial, isKhumsExempt, country, isSampleData',
      transactions: 'id, date, type, currency, category, status, isSampleData, sourceAccountId, destinationAccountId, rosterBatchMonth, dedupeHash, billingMonth, subBeneficiary, parentTransferId',
      fx_rates: 'currency, baseCurrency',
      khums_snapshots: 'year, cutoffDate, isLocked, isSampleData',
      sponsorships: 'id, category, active, dueDay',
      merchant_rules: 'id, keyword, category, defaultAccountId',
      roster_items: 'id, name, category, defaultDay, isActive, isBillReminder, coordinatorGroupId',
      loans: 'id, type, counterpartyName, isRecoverable',
      receipt_blobs: 'id',
      app_settings: 'key',
      coordinator_groups: 'id, coordinatorName, phone, defaultAccountId',
      kemati_records: 'id, name, isPayoutReceived, includeInKhums',
      time_machine_snapshots: 'id, timestamp, triggerType',
      custom_parser_rules: 'id, ruleName, sourceKeyword, isActive',
      custom_assets: 'id, name, category, khumsInclusionRule',
      card_mappings: 'id, last4, accountId, currency'
    });
    this.version(7).stores({
      accounts: 'id, name, type, currency, isCustodial, isKhumsExempt, country, isSampleData',
      transactions: 'id, date, type, currency, category, status, isSampleData, sourceAccountId, destinationAccountId, rosterBatchMonth, dedupeHash, billingMonth, subBeneficiary, parentTransferId',
      fx_rates: 'currency, baseCurrency',
      khums_snapshots: 'year, cutoffDate, isLocked, isSampleData',
      sponsorships: 'id, category, active, dueDay',
      merchant_rules: 'id, keyword, category, defaultAccountId',
      roster_items: 'id, name, category, defaultDay, isActive, isBillReminder, coordinatorGroupId',
      loans: 'id, type, counterpartyName, isRecoverable',
      receipt_blobs: 'id',
      app_settings: 'key',
      coordinator_groups: 'id, coordinatorName, phone, defaultAccountId',
      kemati_records: 'id, name, isPayoutReceived, includeInKhums',
      time_machine_snapshots: 'id, timestamp, triggerType',
      custom_parser_rules: 'id, ruleName, sourceKeyword, isActive',
      custom_assets: 'id, name, category, khumsInclusionRule',
      card_mappings: 'id, last4, accountId, currency',
      deleted_transactions: 'id, originalTxId, deletedAt, fingerprint, purged, category, sourceAccountId'
    });
    this.version(8).stores({
      accounts: 'id, name, type, currency, isCustodial, isKhumsExempt, country, isSampleData',
      transactions: 'id, date, type, currency, category, status, isSampleData, sourceAccountId, destinationAccountId, rosterBatchMonth, dedupeHash, billingMonth, subBeneficiary, parentTransferId',
      fx_rates: 'currency, baseCurrency',
      khums_snapshots: 'year, cutoffDate, isLocked, isSampleData',
      sponsorships: 'id, category, active, dueDay',
      merchant_rules: 'id, keyword, category, defaultAccountId',
      roster_items: 'id, name, category, defaultDay, isActive, isBillReminder, coordinatorGroupId',
      loans: 'id, type, counterpartyName, isRecoverable',
      receipt_blobs: 'id',
      app_settings: 'key',
      coordinator_groups: 'id, coordinatorName, phone, defaultAccountId',
      kemati_records: 'id, name, isPayoutReceived, includeInKhums',
      time_machine_snapshots: 'id, timestamp, triggerType',
      custom_parser_rules: 'id, ruleName, sourceKeyword, isActive',
      custom_assets: 'id, name, category, khumsInclusionRule',
      card_mappings: 'id, last4, accountId, currency',
      deleted_transactions: 'id, originalTxId, deletedAt, fingerprint, purged, category, sourceAccountId',
      transaction_revisions: 'id, txId, action, timestamp'
    });
  }
}

export const db = new SadaHisabDatabase();

/**
 * Reset all account totals, Khums snapshots, and spending logs to the deduplicated
 * Google Sheet baseline (Totals gid=1328045165 + Khums gid=66221109), while preserving
 * recurring monthly bills/labels (roster_items, sponsorships, coordinator_groups, merchant_rules).
 */
export async function resetToSheetBaseline(preserveCustomBills = true): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.accounts,
      db.transactions,
      db.fx_rates,
      db.khums_snapshots,
      db.loans,
      db.kemati_records,
      db.roster_items,
      db.sponsorships,
      db.merchant_rules,
      db.coordinator_groups,
      db.app_settings,
      db.card_mappings
    ],
    async () => {
      await db.transactions.clear();
      await db.accounts.clear();
      await db.accounts.bulkAdd(DEFAULT_ACCOUNTS);

      await db.fx_rates.clear();
      await db.fx_rates.bulkAdd(DEFAULT_FX_RATES);

      await db.khums_snapshots.clear();
      await db.khums_snapshots.bulkAdd(HISTORICAL_KHUMS_SNAPSHOTS);

      await db.loans.clear();
      if (DEFAULT_LOANS.length > 0) await db.loans.bulkAdd(DEFAULT_LOANS);

      await db.kemati_records.clear();
      if (DEFAULT_KEMATI.length > 0) await db.kemati_records.bulkAdd(DEFAULT_KEMATI);

      if (!preserveCustomBills || (await db.roster_items.count()) === 0) {
        await db.roster_items.clear();
        await db.roster_items.bulkAdd(DEFAULT_ROSTER_ITEMS);
      } else {
        // Ensure every existing roster item points to a valid account ID
        const validIds = new Set(DEFAULT_ACCOUNTS.map(a => a.id));
        const existingRoster = await db.roster_items.toArray();
        for (const item of existingRoster) {
          if (!validIds.has(item.sourceAccountId)) {
            const fallback =
              item.currency === 'AED' ? 'adcb-aed' : item.currency === 'USD' ? 'wise-usd' : 'al-habib-pkr';
            await db.roster_items.update(item.id, { sourceAccountId: fallback });
          }
        }
        for (const item of DEFAULT_ROSTER_ITEMS) {
          const exists = await db.roster_items.get(item.id);
          if (!exists) await db.roster_items.add(item);
        }
      }

      if ((await db.sponsorships.count()) === 0) {
        await db.sponsorships.bulkAdd(DEFAULT_SPONSORSHIPS);
      }
      if ((await db.merchant_rules.count()) === 0) {
        await db.merchant_rules.bulkAdd(DEFAULT_MERCHANT_RULES);
      }
      if ((await db.coordinator_groups.count()) === 0) {
        await db.coordinator_groups.bulkAdd(DEFAULT_COORDINATOR_GROUPS);
      }
      if ((await db.card_mappings.count()) === 0) {
        await db.card_mappings.bulkPut(DEFAULT_CARD_MAPPINGS);
      }

      await db.app_settings.put({ key: SHEET_BASELINE_MIGRATION_KEY, value: new Date().toISOString() });
      await db.app_settings.put({ key: HARIS_LOAN_PATCH_KEY, value: new Date().toISOString() });
      await db.app_settings.put({ key: KHUMS_ROUNDUP_PATCH_KEY, value: new Date().toISOString() });
      await db.app_settings.put({ key: CARD_REGISTRY_SEED_KEY, value: new Date().toISOString() });
      await db.app_settings.put({ key: BANK_REGISTRY_SEED_KEY, value: new Date().toISOString() });
    }
  );
}

/**
 * Create a new account, sub-account (e.g., Loaned To person/company), or Others/Custom entry.
 */
export async function createNewAccount(params: {
  name: string;
  type: Account['type'];
  currency: Account['currency'];
  initialBalance: number;
  country?: Account['country'];
  isCustodial?: boolean;
  isKhumsExempt?: boolean;
  subAccountName?: string;
  counterpartyType?: Account['counterpartyType'];
  customCategoryLabel?: string;
  dueDate?: string;
  cardLast4?: string;
  notes?: string;
  companyName?: string;
  shareQuantity?: number;
  shareTicker?: string;
}): Promise<Account> {
  const cleanName = params.name.trim();
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const id = `${slug || 'account'}-${params.currency.toLowerCase()}-${Date.now().toString(36)}`;
  const bal = Math.round((Number(params.initialBalance) || 0) * 100) / 100;
  const inferredCountry: Account['country'] =
    params.country ||
    (params.currency === 'PKR' ? 'PK' : params.currency === 'AED' ? 'AE' : 'INTL');

  const account: Account = {
    id,
    name: cleanName,
    type: params.type,
    currency: params.currency,
    initialBalance: bal,
    currentBalance: bal,
    isCustodial: Boolean(params.isCustodial || params.type === 'CUSTODIAL'),
    isKhumsExempt: Boolean(params.isKhumsExempt || params.isCustodial || params.type === 'CUSTODIAL'),
    country: inferredCountry,
    subAccountName: params.subAccountName?.trim() || undefined,
    counterpartyType: params.counterpartyType,
    customCategoryLabel: params.customCategoryLabel?.trim() || undefined,
    dueDate: params.dueDate?.trim() || undefined,
    cardLast4: params.cardLast4?.replace(/\D/g, '').slice(-4) || undefined,
    notes: params.notes?.trim() || undefined,
    companyName: params.companyName?.trim() || undefined,
    shareQuantity: typeof params.shareQuantity === 'number' && !Number.isNaN(params.shareQuantity) ? params.shareQuantity : undefined,
    shareTicker: params.shareTicker?.trim() || undefined,
    updatedAt: new Date().toISOString()
  };

  await db.accounts.add(account);
  return account;
}

export async function saveAccountCardLast4(
  accountId: string,
  last4: string,
  cardName?: string,
  entryType?: CardMapping['entryType']
): Promise<string | undefined> {
  const clean = last4.replace(/\D/g, '').slice(-4);
  if (clean.length !== 4 || !accountId) return undefined;
  const now = new Date().toISOString();
  const account = await db.accounts.get(accountId);
  if (account && !account.cardLast4 && (!entryType || entryType === 'CARD')) {
    await db.accounts.update(accountId, { cardLast4: clean, updatedAt: now });
  }
  const existing = await db.card_mappings.where('last4').equals(clean).first();
  const resolvedType: CardMapping['entryType'] =
    entryType || existing?.entryType || (account?.type === 'CREDIT_CARD' ? 'CARD' : 'BANK');
  const idPrefix = resolvedType === 'BANK' ? 'bank' : resolvedType === 'OTHER' ? 'other' : 'card';
  await db.card_mappings.put({
    id: existing?.id || `${idPrefix}-${clean}`,
    last4: clean,
    entryType: resolvedType,
    cardName: cardName?.trim() || existing?.cardName || account?.name || `${resolvedType} *${clean}`,
    bankName: existing?.bankName,
    network: resolvedType === 'CARD' ? existing?.network : undefined,
    cardKind:
      resolvedType === 'CARD'
        ? existing?.cardKind || (account?.type === 'CREDIT_CARD' ? 'CREDIT' : 'DEBIT')
        : undefined,
    holderLabel: existing?.holderLabel || 'Primary',
    currency: existing?.currency || account?.currency || 'AED',
    accountId,
    updatedAt: now
  });
  return clean;
}

export async function upsertCardMapping(
  mapping: Omit<CardMapping, 'id' | 'updatedAt'> & { id?: string }
): Promise<CardMapping> {
  const clean = mapping.last4.replace(/\D/g, '').slice(-4);
  const now = new Date().toISOString();
  const existing = await db.card_mappings.where('last4').equals(clean).first();
  const record: CardMapping = {
    ...mapping,
    id: mapping.id || existing?.id || `card-${clean}`,
    last4: clean,
    cardName: mapping.cardName.trim() || `Card *${clean}`,
    holderLabel: mapping.holderLabel?.trim() || undefined,
    bankName: mapping.bankName?.trim() || undefined,
    updatedAt: now
  };
  await db.card_mappings.put(record);
  return record;
}

export async function deleteCardMapping(id: string): Promise<void> {
  await db.card_mappings.delete(id);
}

export async function recordCardAvailableLimit(params: {
  accountId?: string;
  cardLast4?: string;
  availableLimit?: number;
  availableLimitCurrency?: Account['currency'];
}): Promise<void> {
  const { accountId, cardLast4, availableLimit, availableLimitCurrency } = params;
  if (typeof availableLimit !== 'number' || !Number.isFinite(availableLimit) || availableLimit < 0) {
    return;
  }
  const now = new Date().toISOString();
  const clean = cardLast4 ? cardLast4.replace(/\D/g, '').slice(-4) : '';
  if (clean.length === 4) {
    const existing = await db.card_mappings.where('last4').equals(clean).first();
    if (existing) {
      await db.card_mappings.update(existing.id, {
        availableLimit,
        availableLimitCurrency: availableLimitCurrency || existing.currency,
        limitUpdatedAt: now,
        updatedAt: now
      });
    }
  }
  if (accountId) {
    const acc = await db.accounts.get(accountId);
    if (acc) {
      await db.accounts.update(accountId, {
        availableLimit,
        availableLimitCurrency: availableLimitCurrency || acc.currency,
        limitUpdatedAt: now,
        updatedAt: now
      });
    }
  }
}

// Add or subtract an amount in any currency to an existing account (logs an audit transaction)
export async function adjustAccountBalance(params: {
  accountId: string;
  amount: number;
  inputCurrency: string;
  mode: 'ADD' | 'SUBTRACT' | 'SET';
  category?: string;
  note?: string;
  itemizedList?: string;
  attachments?: TransactionAttachment[];
}): Promise<{ accountName: string; newBalance: number; accountCurrency: string; transaction?: Transaction }> {
  const { accountId, amount, inputCurrency, mode, category = 'Balance Update', note, itemizedList, attachments } = params;
  const account = await db.accounts.get(accountId);
  if (!account) throw new Error('Account not found');

  const { convertedAmount: amountInAccountCur } = await convertBetweenCurrencies(
    Math.abs(amount),
    inputCurrency,
    account.currency
  );

  if (mode === 'SET') {
    const txs = await db.transactions.toArray();
    const txDelta = computeAccountTransactionDelta(account, txs);
    const targetInitial = Math.round((amountInAccountCur - txDelta) * 100) / 100;
    await db.accounts.update(account.id, {
      initialBalance: targetInitial,
      currentBalance: Math.round(amountInAccountCur * 100) / 100,
      updatedAt: new Date().toISOString()
    });
    return {
      accountName: account.name,
      newBalance: Math.round(amountInAccountCur * 100) / 100,
      accountCurrency: account.currency
    };
  }

  const [{ amountPKR }, { rate: crossRate }] = await Promise.all([
    convertToPKR(Math.abs(amount), inputCurrency),
    convertBetweenCurrencies(1, inputCurrency, account.currency)
  ]);

  const isAdd = mode === 'ADD';
  const tx: Transaction = {
    id: `bal-${Date.now()}`,
    date: getLocalISODate(),
    type: isAdd ? 'INCOME' : 'EXPENSE',
    amount: amountInAccountCur,
    currency: account.currency,
    convertedAmountPKR: amountPKR,
    fxRateUsed: crossRate,
    category,
    merchantOrRecipient: note?.trim() || `${isAdd ? 'Added' : 'Subtracted'} ${amount} ${inputCurrency}`,
    sourceAccountId: isAdd ? undefined : account.id,
    destinationAccountId: isAdd ? account.id : undefined,
    description: note?.trim() || `Quick balance update (${amount} ${inputCurrency})`,
    itemizedList: itemizedList?.trim() || undefined,
    attachments: attachments && attachments.length > 0 ? attachments : undefined,
    receiptBlobId: attachments?.[0]?.id,
    status: 'CONFIRMED',
    sourceChannel: 'MANUAL',
    createdAt: new Date().toISOString()
  };

  await db.transactions.add(tx);
  await recalculateAllAccountBalances();
  const updated = await db.accounts.get(account.id);
  return {
    accountName: account.name,
    newBalance: updated?.currentBalance ?? amountInAccountCur,
    accountCurrency: account.currency,
    transaction: tx
  };
}

export async function completePublicOnboarding(options: {
  mode: 'OWNER_BASELINE' | 'UAE_STARTER' | 'PK_STARTER' | 'GLOBAL_STARTER' | 'BLANK';
  primaryCurrency?: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  if (options.mode === 'OWNER_BASELINE') {
    await resetToSheetBaseline(true);
    await db.app_settings.put({ key: PUBLIC_ONBOARDING_COMPLETED_KEY, value: 'owner_profile' });
    return;
  }

  const fxCount = await db.fx_rates.count();
  if (fxCount === 0) await db.fx_rates.bulkAdd(DEFAULT_FX_RATES);
  const rulesCount = await db.merchant_rules.count();
  if (rulesCount === 0) await db.merchant_rules.bulkAdd(DEFAULT_MERCHANT_RULES);

  const starterAccounts: Account[] =
    options.mode === 'UAE_STARTER'
      ? [
          { id: 'starter-bank-aed', name: 'Main Bank (AED)', type: 'BANK', currency: 'AED', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: false, country: 'AE', updatedAt: nowIso },
          { id: 'starter-cash-aed', name: 'Cash in Wallet', type: 'CASH', currency: 'AED', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: false, country: 'AE', updatedAt: nowIso },
          { id: 'starter-cc-aed', name: 'Credit Card (AED)', type: 'CREDIT_CARD', currency: 'AED', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: true, country: 'AE', updatedAt: nowIso }
        ]
      : options.mode === 'PK_STARTER'
      ? [
          { id: 'starter-bank-pkr', name: 'Main Bank (PKR)', type: 'BANK', currency: 'PKR', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: false, country: 'PK', updatedAt: nowIso },
          { id: 'starter-wallet-pkr', name: 'Easypaisa / NayaPay', type: 'DIGITAL_WALLET', currency: 'PKR', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: false, country: 'PK', updatedAt: nowIso },
          { id: 'starter-cash-pkr', name: 'Cash in Wallet', type: 'CASH', currency: 'PKR', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: false, country: 'PK', updatedAt: nowIso }
        ]
      : options.mode === 'GLOBAL_STARTER'
      ? [
          { id: 'starter-bank-usd', name: 'Main Bank (USD)', type: 'BANK', currency: options.primaryCurrency || 'USD', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: false, country: 'INTL', updatedAt: nowIso },
          { id: 'starter-cash-usd', name: 'Cash in Wallet', type: 'CASH', currency: options.primaryCurrency || 'USD', initialBalance: 0, currentBalance: 0, isCustodial: false, isKhumsExempt: false, country: 'INTL', updatedAt: nowIso }
        ]
      : [];

  if (starterAccounts.length > 0) {
    await db.accounts.bulkPut(starterAccounts);
  }

  await db.app_settings.bulkPut([
    { key: SHEET_BASELINE_MIGRATION_KEY, value: nowIso },
    { key: PUBLIC_ONBOARDING_COMPLETED_KEY, value: options.mode.toLowerCase() }
  ]);
}

// Seed initial default accounts, FX rates, historical snapshots, merchant rules, roster items and loans
export async function initializeDatabase(): Promise<{ needsOnboarding: boolean }> {
  const migrationDone = await db.app_settings.get(SHEET_BASELINE_MIGRATION_KEY);
  const onboardingDone = await db.app_settings.get(PUBLIC_ONBOARDING_COMPLETED_KEY);
  const accountCount = await db.accounts.count();

  // Brand-new public user: keep DB clean of personal data & trigger Onboarding Wizard
  if (!migrationDone && !onboardingDone && accountCount === 0) {
    const fxCount = await db.fx_rates.count();
    if (fxCount === 0) await db.fx_rates.bulkAdd(DEFAULT_FX_RATES);
    const rulesCount = await db.merchant_rules.count();
    if (rulesCount === 0) await db.merchant_rules.bulkAdd(DEFAULT_MERCHANT_RULES);
    return { needsOnboarding: true };
  }

  if (!onboardingDone && (migrationDone || accountCount > 0)) {
    await db.app_settings.put({ key: PUBLIC_ONBOARDING_COMPLETED_KEY, value: 'existing_user' });
  }

  if (!migrationDone) {
    await resetToSheetBaseline(true);
  } else {
    const accountCount = await db.accounts.count();
    if (accountCount === 0) {
      await db.accounts.bulkAdd(DEFAULT_ACCOUNTS);
    }

    const fxCount = await db.fx_rates.count();
    if (fxCount === 0) {
      await db.fx_rates.bulkAdd(DEFAULT_FX_RATES);
    }

    const khumsCount = await db.khums_snapshots.count();
    if (khumsCount === 0) {
      await db.khums_snapshots.bulkAdd(HISTORICAL_KHUMS_SNAPSHOTS);
    }

    // Apply incremental Haris Loan + Nov 30 2026 Lock + 2027 rollover patch without wiping user data
    const harisPatchDone = await db.app_settings.get(HARIS_LOAN_PATCH_KEY);
    if (!harisPatchDone) {
      const harisDef = DEFAULT_ACCOUNTS.find(a => a.id === 'haris-loan-aed');
      if (harisDef && !(await db.accounts.get('haris-loan-aed'))) {
        await db.accounts.add(harisDef);
      }
      for (const accId of ['ezzat-loan-pkr', 'qaim-loan-pkr', 'hani-loan-pkr', 'marium-appa-loan-pkr']) {
        const def = DEFAULT_ACCOUNTS.find(a => a.id === accId);
        if (def) {
          await db.accounts.update(accId, {
            subAccountName: def.subAccountName,
            counterpartyType: def.counterpartyType
          });
        }
      }
      const bench2026 = HISTORICAL_KHUMS_SNAPSHOTS.find(s => s.year === 2026);
      const bench2027 = HISTORICAL_KHUMS_SNAPSHOTS.find(s => s.year === 2027);
      if (bench2026) {
        const existing2026 = await db.khums_snapshots.get(2026);
        await db.khums_snapshots.put({
          ...bench2026,
          khumsPaidPKR: existing2026?.khumsPaidPKR ?? bench2026.khumsPaidPKR,
          isLocked: true
        });
      }
      if (bench2027 && !(await db.khums_snapshots.get(2027))) {
        await db.khums_snapshots.put(bench2027);
      }
      await db.app_settings.put({ key: HARIS_LOAN_PATCH_KEY, value: new Date().toISOString() });
    }

    const roundUpPatchDone = await db.app_settings.get(KHUMS_ROUNDUP_PATCH_KEY);
    if (!roundUpPatchDone) {
      const bench2026 = HISTORICAL_KHUMS_SNAPSHOTS.find(s => s.year === 2026);
      const bench2027 = HISTORICAL_KHUMS_SNAPSHOTS.find(s => s.year === 2027);
      if (bench2026) {
        const existing2026 = await db.khums_snapshots.get(2026);
        await db.khums_snapshots.put({
          ...bench2026,
          khumsPaidPKR: existing2026?.khumsPaidPKR ?? bench2026.khumsPaidPKR,
          isLocked: true
        });
      }
      if (bench2027) {
        await db.khums_snapshots.put({
          ...(await db.khums_snapshots.get(2027) || bench2027),
          pendingLiabilitiesCCSubtractPKR: bench2027.pendingLiabilitiesCCSubtractPKR,
          priorYearKhumsedCapitalPKR: bench2027.priorYearKhumsedCapitalPKR,
          roundUpToNearestPKR: 10000
        });
      }
      await db.app_settings.put({ key: KHUMS_ROUNDUP_PATCH_KEY, value: new Date().toISOString() });
    }
  }

  // Seed 16 AED & PKR card last-4 mappings incrementally without touching balances
  const cardRegistrySeeded = await db.app_settings.get(CARD_REGISTRY_SEED_KEY);
  if (!cardRegistrySeeded) {
    for (const card of DEFAULT_CARD_MAPPINGS) {
      const exists = await db.card_mappings.where('last4').equals(card.last4).first();
      if (!exists) {
        await db.card_mappings.put(card);
      }
    }
    await db.app_settings.put({ key: CARD_REGISTRY_SEED_KEY, value: new Date().toISOString() });
  }

  // Seed Bank Account suffixes (e.g. *2488 Al Habib Savings PKR) incrementally
  const bankRegistrySeeded = await db.app_settings.get(BANK_REGISTRY_SEED_KEY);
  if (!bankRegistrySeeded) {
    for (const item of DEFAULT_CARD_MAPPINGS.filter(c => c.entryType === 'BANK')) {
      const exists = await db.card_mappings.where('last4').equals(item.last4).first();
      if (!exists) {
        await db.card_mappings.put(item);
      }
    }
    await db.app_settings.put({ key: BANK_REGISTRY_SEED_KEY, value: new Date().toISOString() });
  }

  // Zero all Credit Card pending amounts on initial rollout if requested
  const zeroCcDone = await db.app_settings.get(ZERO_CC_PENDING_KEY);
  if (!zeroCcDone) {
    const allAccounts = await db.accounts.toArray();
    for (const acc of allAccounts) {
      if (acc.type === 'CREDIT_CARD') {
        await db.accounts.update(acc.id, {
          initialBalance: 0,
          currentBalance: 0,
          updatedAt: new Date().toISOString()
        });
      }
    }
    await db.app_settings.put({ key: ZERO_CC_PENDING_KEY, value: new Date().toISOString() });
  }

  const aedCardsPatched = await db.app_settings.get(AED_CARDS_TYPE_PATCH_KEY);
  if (!aedCardsPatched) {
    const targetIds = ['endb-main-aed', 'e-islamic-aed', 'e-islamic-amazon-aed', 'al-hilal-aed'];
    for (const id of targetIds) {
      const existing = await db.accounts.get(id);
      if (existing && existing.type === 'BANK') {
        await db.accounts.update(id, {
          type: 'CREDIT_CARD',
          isKhumsExempt: true,
          updatedAt: new Date().toISOString()
        });
      }
    }
    await db.app_settings.put({ key: AED_CARDS_TYPE_PATCH_KEY, value: new Date().toISOString() });
  }

  const ccDec2026Synced = await db.app_settings.get(CC_BALANCES_SYNC_DEC_2026_KEY);
  if (!ccDec2026Synced) {
    const nowIso = new Date().toISOString();

    // Remove synthetic duplicate if v1 created it
    await db.transactions.delete('tx-switch-110-2026-12-02');

    // Confirm existing 110 AED transaction on Switch Cashback (if pending/needs-review)
    const allTxs = await db.transactions.toArray();
    for (const tx of allTxs) {
      if (
        Number(tx.amount) === 110 &&
        tx.currency === 'AED' &&
        (tx.sourceAccountId === 'e-islamic-aed' || (tx.merchantOrRecipient || '').toLowerCase().includes('switch')) &&
        tx.status !== 'CONFIRMED'
      ) {
        await db.transactions.update(tx.id, { status: 'CONFIRMED', sourceAccountId: 'e-islamic-aed' });
      }
    }

    const updatedTxs = await db.transactions.toArray();
    const computeTxDelta = (accountId: string) => {
      let delta = 0;
      for (const tx of updatedTxs) {
        if (tx.sourceAccountId === accountId && ['EXPENSE', 'CREDIT_CARD_PAYMENT', 'RECONCILIATION_ADJUSTMENT', 'TRANSFER', 'CREDIT_CARD_SWIPE'].includes(tx.type)) {
          delta -= Number(tx.amount || 0);
        }
        if (tx.destinationAccountId === accountId && ['TRANSFER', 'INCOME', 'CREDIT_CARD_PAYMENT', 'RECONCILIATION_ADJUSTMENT'].includes(tx.type)) {
          delta += Number(tx.destinationAmount ?? tx.amount ?? 0);
        }
      }
      return delta;
    };

    const targetMap = new Map<string, number>([
      ['e-islamic-aed', -8292.16],
      ['e-islamic-cashback-aed', 6.0],
      ['e-islamic-amazon-aed', 76.83],
      ['mashriq-card-aed', -0.62]
    ]);

    const allAccounts = await db.accounts.toArray();
    for (const acc of allAccounts) {
      if (targetMap.has(acc.id) || acc.type === 'CREDIT_CARD') {
        const target = targetMap.get(acc.id) ?? 0;
        const txDelta = computeTxDelta(acc.id);
        await db.accounts.update(acc.id, {
          initialBalance: Math.round((target - txDelta) * 100) / 100,
          currentBalance: target,
          updatedAt: nowIso
        });
      }
    }

    await recalculateAllAccountBalances();
    await db.app_settings.put({ key: CC_BALANCES_SYNC_DEC_2026_KEY, value: nowIso });
  }

  const auditV3Done = await db.app_settings.get(AUDIT_DEC_2026_V3_KEY);
  if (!auditV3Done) {
    const nowIso = new Date().toISOString();
    const pointsIds = ['adcb-touch-points-aed', 'e-islamic-cashback-aed', 'endb-share-cashback-aed'];
    const transitIds = ['nol-card-jhon-aed', 'nol-card-muq-aed', 'sayer-sharjah-bus-aed', 'salik-aed', 'parking-balance-aed'];
    const storeWalletIds = ['amazon-wallet-aed', 'noon-wallet-aed', 'carrefour-wallet-aed', 'careen-wallet-aed', 'daraz-pkr'];

    for (const id of pointsIds) {
      const acc = await db.accounts.get(id);
      if (acc) await db.accounts.update(id, { type: 'POINTS', isKhumsExempt: false, updatedAt: nowIso });
    }
    for (const id of transitIds) {
      const acc = await db.accounts.get(id);
      if (acc) await db.accounts.update(id, { type: 'TRANSIT', updatedAt: nowIso });
    }
    for (const id of storeWalletIds) {
      const acc = await db.accounts.get(id);
      if (acc) await db.accounts.update(id, { type: 'STORE_WALLET', updatedAt: nowIso });
    }

    // Roll back synthetic 200k Khums duplicate if v3 created it
    const v3Duplicate = await db.transactions.get('tx-khums-200k-mashriq-2026-12-02');
    if (v3Duplicate) {
      await db.transactions.delete('tx-khums-200k-mashriq-2026-12-02');
      const snaps = await db.khums_snapshots.toArray();
      const latestSnap = [...snaps].sort((a, b) => b.year - a.year)[0];
      if (latestSnap && (latestSnap.khumsPaidPKR || 0) >= 200000) {
        await db.khums_snapshots.put({
          ...latestSnap,
          khumsPaidPKR: Math.round(((latestSnap.khumsPaidPKR || 0) - 200000) * 100) / 100
        });
      }
    }

    // Restore Nov 30 baselines so actual ledger transactions drive balances accurately
    const adcbAcc = await db.accounts.get('adcb-aed');
    if (adcbAcc) {
      await db.accounts.update('adcb-aed', { initialBalance: 32260.72, updatedAt: nowIso });
    }
    const mashriqPkAcc = await db.accounts.get('mashriq-rs-pkr');
    if (mashriqPkAcc) {
      await db.accounts.update('mashriq-rs-pkr', { initialBalance: 470875.0, updatedAt: nowIso });
    }

    // Fix any existing 200,000 PKR Khums tx that had missing or mis-mapped sourceAccountId
    const existingTxs = await db.transactions.toArray();
    for (const tx of existingTxs) {
      const text = `${tx.description || ''} ${tx.merchantOrRecipient || ''} ${tx.paymentChannel || ''}`.toLowerCase();
      if (
        Math.abs(Number(tx.amount || 0) - 200000) < 1 &&
        tx.currency === 'PKR' &&
        (Boolean(tx.isKhumsPayment) || (tx.category || '').toLowerCase() === 'khums') &&
        (!tx.sourceAccountId || (tx.sourceAccountId === 'al-habib-pkr' && (text.includes('mashriq') || text.includes('mashreq'))))
      ) {
        await db.transactions.update(tx.id, { sourceAccountId: 'mashriq-rs-pkr' });
      }
    }

    await recalculateAllAccountBalances();
    await db.app_settings.put({ key: AUDIT_DEC_2026_V3_KEY, value: nowIso });
  }

  const adcb365Cleaned = await db.app_settings.get(REMOVE_ADCB_365_SAMPLE_KEY);
  if (!adcb365Cleaned) {
    const txs = await db.transactions.toArray();
    let deletedAny = false;
    for (const tx of txs) {
      const isSampleOrSim365 =
        tx.sourceAccountId === 'adcb-aed' &&
        Math.abs(Number(tx.amount || 0) - 365.87) < 0.01 &&
        tx.currency === 'AED' &&
        (tx.id === 'sample-tx-3' ||
          Boolean(tx.isSampleData) ||
          (tx.merchantOrRecipient || '').includes('DEWA Dubai Electricity & Water') ||
          (tx.merchantOrRecipient || '').includes('ADDC Abu Dhabi Distribution'));
      if (isSampleOrSim365) {
        await db.transactions.delete(tx.id);
        deletedAny = true;
      }
    }
    if (deletedAny) {
      await recalculateAllAccountBalances();
    }
    await db.app_settings.put({ key: REMOVE_ADCB_365_SAMPLE_KEY, value: new Date().toISOString() });
  }

  const carrefourPointsPatched = await db.app_settings.get(CARREFOUR_POINTS_PATCH_KEY);
  if (!carrefourPointsPatched) {
    const carrefourPoints = await db.accounts.get('carrefour-share-points-aed');
    if (carrefourPoints && carrefourPoints.type === 'INVESTMENT' && !carrefourPoints.customCategoryLabel) {
      await db.accounts.update('carrefour-share-points-aed', {
        type: 'POINTS',
        updatedAt: new Date().toISOString()
      });
    }
    await db.app_settings.put({ key: CARREFOUR_POINTS_PATCH_KEY, value: new Date().toISOString() });
  }

  const ccAuditDone = await db.app_settings.get(CC_RENAME_AND_SHARE_AUDIT_KEY);
  if (!ccAuditDone) {
    const nowIso = new Date().toISOString();
    const renameMap: Record<string, string> = {
      'mashriq-card-aed': 'Mashreq Cashback Card - AED',
      'endb-main-aed': 'Emirates NBD Main',
      'endb-share-cashback-aed': 'Emirates NBD Share Cashback',
      'e-islamic-aed': 'Emirates Islamic Switch Cashback',
      'e-islamic-amazon-aed': 'Emirates Islamic Amazon',
      'e-islamic-cashback-aed': 'Emirates Islamic Cashback',
      'al-hilal-aed': 'Al Hilal Mastercard Cashback',
      'credit-card-scb-pkr': 'Standard Chartered Platinum - PKR',
      'adcb-lulu-credit-card-aed': 'ADCB LuLu Mastercard',
      'adcb-touch-point-credit-card-aed': 'ADCB TouchPoints Mastercard'
    };
    for (const [id, name] of Object.entries(renameMap)) {
      const existing = await db.accounts.get(id);
      if (existing) {
        await db.accounts.update(id, { name, updatedAt: nowIso });
      }
    }

    // Ensure Emirates NBD Share Credit Card exists and card-3151 points to it
    const shareCardDef = DEFAULT_ACCOUNTS.find(a => a.id === 'endb-share-card-aed');
    if (shareCardDef && !(await db.accounts.get('endb-share-card-aed'))) {
      await db.accounts.add(shareCardDef);
    }
    const card3151 = await db.card_mappings.get('card-3151');
    if (card3151 && card3151.accountId !== 'endb-share-card-aed') {
      await db.card_mappings.update('card-3151', { accountId: 'endb-share-card-aed', updatedAt: nowIso });
    }

    // Re-anchor initialBalance for Switch Cashback (-4), Amazon (0), and ENBD Share (-8182.16)
    // relative to their actual ledger transactions (never hardcoding over future transactions).
    const allTxs = await db.transactions.toArray();
    const targetBaselines = new Map<string, number>([
      ['e-islamic-aed', -4.0],
      ['e-islamic-amazon-aed', 0.0],
      ['endb-share-card-aed', -8182.16]
    ]);
    for (const [accId, target] of targetBaselines.entries()) {
      const acc = await db.accounts.get(accId);
      if (acc) {
        const txDelta = computeAccountTransactionDelta(acc, allTxs);
        await db.accounts.update(accId, {
          initialBalance: Math.round((target - txDelta) * 100) / 100,
          updatedAt: nowIso
        });
      }
    }

    await recalculateAllAccountBalances();
    await db.app_settings.put({ key: CC_RENAME_AND_SHARE_AUDIT_KEY, value: nowIso });
  }

  const sharesPatched = await db.app_settings.get(SHARES_ALEC_HOLDINGS_PATCH_KEY);
  if (!sharesPatched) {
    const nowIso = new Date().toISOString();
    const shareCard = await db.accounts.get('endb-share-card-aed');
    if (shareCard) {
      await db.accounts.update('endb-share-card-aed', {
        name: 'Emirates NBD Share Visa Credit Card',
        updatedAt: nowIso
      });
    }
    const sharesAcc = await db.accounts.get('shares-aed');
    if (sharesAcc) {
      const allTxs = await db.transactions.toArray();
      const txDelta = computeAccountTransactionDelta(sharesAcc, allTxs);
      await db.accounts.update('shares-aed', {
        name: 'Alec Holdings (Company Shares)',
        companyName: 'Alec Holdings',
        shareQuantity: 2017,
        notes: 'Company Shares — Alec Holdings (2,017 shares)',
        initialBalance: Math.round((755.08 - txDelta) * 100) / 100,
        updatedAt: nowIso
      });
      await recalculateAllAccountBalances();
    }
    await db.app_settings.put({ key: SHARES_ALEC_HOLDINGS_PATCH_KEY, value: nowIso });
  }

  const cashback366Patched = await db.app_settings.get(E_ISLAMIC_CASHBACK_366_PATCH_KEY);
  if (!cashback366Patched) {
    const nowIso = new Date().toISOString();
    const cbAcc = await db.accounts.get('e-islamic-cashback-aed');
    if (cbAcc) {
      const allTxs = await db.transactions.toArray();
      const txDelta = computeAccountTransactionDelta(cbAcc, allTxs);
      await db.accounts.update('e-islamic-cashback-aed', {
        type: 'POINTS',
        initialBalance: Math.round((366.0 - txDelta) * 100) / 100,
        updatedAt: nowIso
      });
      await recalculateAllAccountBalances();
    }
    await db.app_settings.put({ key: E_ISLAMIC_CASHBACK_366_PATCH_KEY, value: nowIso });
  }

  const khums2026Updated = await db.app_settings.get(KHUMS_2026_SHARES_UPDATE_KEY);
  if (!khums2026Updated) {
    const nowIso = new Date().toISOString();
    const bench2026 = HISTORICAL_KHUMS_SNAPSHOTS.find(s => s.year === 2026);
    const bench2027 = HISTORICAL_KHUMS_SNAPSHOTS.find(s => s.year === 2027);
    if (bench2026) {
      const existing2026 = await db.khums_snapshots.get(2026);
      await db.khums_snapshots.put({
        ...bench2026,
        khumsPaidPKR: existing2026?.khumsPaidPKR ?? bench2026.khumsPaidPKR,
        isLocked: true
      });
    }
    if (bench2027) {
      const existing2027 = await db.khums_snapshots.get(2027);
      await db.khums_snapshots.put({
        ...(existing2027 || bench2027),
        pendingLiabilitiesCCSubtractPKR: bench2027.pendingLiabilitiesCCSubtractPKR,
        priorYearKhumsedCapitalPKR: bench2027.priorYearKhumsedCapitalPKR
      });
    }
    await db.app_settings.put({ key: KHUMS_2026_SHARES_UPDATE_KEY, value: nowIso });
  }

  const decLedgerCleaned = await db.app_settings.get(DEC_2026_LEDGER_CLEANUP_KEY);
  if (!decLedgerCleaned) {
    const nowIso = new Date().toISOString();
    const txs = await db.transactions.toArray();
    for (const tx of txs) {
      const desc = `${tx.description || ''} ${tx.merchantOrRecipient || ''}`.toLowerCase();
      // 1. Delete known sample/test/pre-baseline duplicate rows
      const isSampleOrTest =
        Boolean(tx.isSampleData) ||
        desc.includes('inv-882194') ||
        desc.includes('imtiaz super market') ||
        desc.includes('4821 was used') ||
        desc.includes('dewa dubai') ||
        desc.includes('365 point 87');
      if (isSampleOrTest) {
        await db.transactions.delete(tx.id);
        continue;
      }

      // 2. Fix 110 AED Nayab Handi swipe (route from ENDB Share Cashback Points -> Emirates NBD Share Visa Credit Card)
      if (
        Math.abs(Number(tx.amount || 0) - 110) < 0.01 &&
        tx.currency === 'AED' &&
        (tx.sourceAccountId === 'endb-share-cashback-aed' || desc.includes('emiratesnbd') || desc.includes('nayab handi'))
      ) {
        await db.transactions.update(tx.id, {
          date: '2026-12-01',
          type: 'CREDIT_CARD_SWIPE',
          category: 'Food & Dining',
          merchantOrRecipient: 'Nayab Handi',
          sourceAccountId: 'endb-share-card-aed',
          description: 'Dining at Nayab Handi (ENBD Share Visa *3151)'
        });
        continue;
      }

      // 3. Fix 10 AED Switch Cashback CC payment (route destination from Amazon -> Switch Cashback)
      if (
        Math.abs(Number(tx.amount || 0) - 10) < 0.01 &&
        tx.currency === 'AED' &&
        tx.type === 'CREDIT_CARD_PAYMENT' &&
        tx.destinationAccountId === 'e-islamic-amazon-aed'
      ) {
        await db.transactions.update(tx.id, {
          date: '2026-12-02',
          destinationAccountId: 'e-islamic-aed',
          merchantOrRecipient: 'Pay Emirates Islamic Switch Cashback'
        });
        continue;
      }

      // 4. Normalize Dec 1 Khums 200,000 PKR payment date & sourceAccountId
      if (
        Math.abs(Number(tx.amount || 0) - 200000) < 1 &&
        tx.currency === 'PKR' &&
        (Boolean(tx.isKhumsPayment) || (tx.category || '').toLowerCase() === 'khums')
      ) {
        await db.transactions.update(tx.id, {
          date: tx.date && tx.date < '2026-12-01' ? '2026-12-01' : tx.date,
          sourceAccountId: 'mashriq-rs-pkr',
          isKhumsPayment: true
        });
      }
    }

    // Re-anchor Nov 30 initialBalance on affected accounts so recalculateAllAccountBalances()
    // yields exact verified balances from the cleaned Dec 1-2 transactions
    const cleanedTxs = await db.transactions.toArray();
    const has110OnShare = cleanedTxs.some(t => t.sourceAccountId === 'endb-share-card-aed' && Math.abs(Number(t.amount) - 110) < 0.01);
    const has10OnSwitch = cleanedTxs.some(t => t.destinationAccountId === 'e-islamic-aed' && Math.abs(Number(t.amount) - 10) < 0.01);
    const has76OnAmazon = cleanedTxs.some(t => t.destinationAccountId === 'e-islamic-amazon-aed' && Math.abs(Number(t.amount) - 76.83) < 0.01);

    if (await db.accounts.get('adcb-aed')) {
      await db.accounts.update('adcb-aed', { initialBalance: 32260.72, updatedAt: nowIso });
    }
    if (await db.accounts.get('mashriq-rs-pkr')) {
      await db.accounts.update('mashriq-rs-pkr', { initialBalance: 470875.0, updatedAt: nowIso });
    }
    if (await db.accounts.get('al-habib-pkr')) {
      await db.accounts.update('al-habib-pkr', { initialBalance: 210977.96, updatedAt: nowIso });
    }
    if (await db.accounts.get('endb-share-cashback-aed')) {
      await db.accounts.update('endb-share-cashback-aed', { initialBalance: 8292.16, updatedAt: nowIso });
    }
    if (await db.accounts.get('endb-share-card-aed')) {
      await db.accounts.update('endb-share-card-aed', { initialBalance: has110OnShare ? -8292.16 : -8182.16, updatedAt: nowIso });
    }
    if (await db.accounts.get('e-islamic-aed')) {
      await db.accounts.update('e-islamic-aed', { initialBalance: has10OnSwitch ? 6.0 : -4.0, updatedAt: nowIso });
    }
    if (await db.accounts.get('e-islamic-amazon-aed')) {
      await db.accounts.update('e-islamic-amazon-aed', { initialBalance: has76OnAmazon ? 76.83 : 0.0, updatedAt: nowIso });
    }

    await recalculateAllAccountBalances();

    // Sync 2026 Khums paid total from actual Dec 1-2 Khums transactions
    const totalKhumsPaid = cleanedTxs
      .filter(t => Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums')
      .reduce((s, t) => s + Number(t.convertedAmountPKR || t.amount || 0), 0);
    const snap2026 = await db.khums_snapshots.get(2026);
    if (snap2026 && totalKhumsPaid > 0) {
      await db.khums_snapshots.put({
        ...snap2026,
        khumsPaidPKR: Math.round(totalKhumsPaid * 100) / 100
      });
    }

    await db.app_settings.put({ key: DEC_2026_LEDGER_CLEANUP_KEY, value: nowIso });
  }

  const nayabSlipDone = await db.app_settings.get(DEC_2026_NAYAB_HANDI_SLIP_KEY);
  if (!nayabSlipDone) {
    const nowIso = new Date().toISOString();
    const allTxs = await db.transactions.toArray();
    for (const tx of allTxs) {
      if (
        Math.abs(Number(tx.amount || 0) - 110) < 0.01 &&
        tx.currency === 'AED' &&
        (tx.sourceAccountId === 'endb-share-card-aed' || (tx.merchantOrRecipient || '').toLowerCase().includes('nayab handi'))
      ) {
        await db.transactions.update(tx.id, {
          receiptAmount: 102,
          tipOrExtraAmount: 8,
          itemizedList: tx.itemizedList || 'Slip Subtotal: 102.00 AED | Tip: 8.00 AED | Total Paid: 110.00 AED',
          description: 'Dining at Nayab Handi (Slip 102.00 + Tip 8.00 = 110.00 AED, ENBD Share Visa *3151)'
        });
      }
    }
    await db.app_settings.put({ key: DEC_2026_NAYAB_HANDI_SLIP_KEY, value: nowIso });
  }

  const dedupeKhumsDone = await db.app_settings.get(DEDUPE_KHUMS_200K_DEC_2026_KEY);
  if (!dedupeKhumsDone) {
    const nowIso = new Date().toISOString();
    const allTxs = await db.transactions.toArray();

    // 1. Deduplicate 200,000 PKR Khums payments down to the 2 real Dec 1 & Dec 2 payments (400,000 total)
    const khums200k = allTxs.filter(
      t =>
        Math.abs(Number(t.amount || 0) - 200000) < 1 &&
        t.currency === 'PKR' &&
        (Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums')
    );
    if (khums200k.length > 2) {
      // Prefer keeping one Dec 1/Noor Ali and one Mashreq SMS, deleting extra duplicates
      const sorted = [...khums200k].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      for (let i = 2; i < sorted.length; i++) {
        await db.transactions.delete(sorted[i].id);
      }
      await db.transactions.update(sorted[0].id, {
        date: '2026-12-02',
        sourceAccountId: 'mashriq-rs-pkr',
        isKhumsPayment: true,
        khumsCycleYear: 2026
      });
      await db.transactions.update(sorted[1].id, {
        date: '2026-12-01',
        sourceAccountId: 'mashriq-rs-pkr',
        isKhumsPayment: true,
        khumsCycleYear: 2026
      });
    }

    // 2. Normalize FX rate on Dec 1 Rent 10,000 AED & Nayab Handi 110 AED to 75.25
    const refreshedTxs = await db.transactions.toArray();
    for (const tx of refreshedTxs) {
      if (tx.currency === 'AED' && Math.abs(Number(tx.amount) - 10000) < 0.01) {
        await db.transactions.update(tx.id, {
          date: '2026-12-01',
          convertedAmountPKR: 752500,
          fxRateUsed: 75.25
        });
      } else if (tx.currency === 'AED' && Math.abs(Number(tx.amount) - 110) < 0.01) {
        await db.transactions.update(tx.id, {
          date: '2026-12-01',
          convertedAmountPKR: 8277.5,
          fxRateUsed: 75.25
        });
      }
    }

    await recalculateAllAccountBalances();

    const finalTxs = await db.transactions.toArray();
    const paidSum = finalTxs
      .filter(t => Boolean(t.isKhumsPayment) || (t.category || '').toLowerCase() === 'khums')
      .reduce((s, t) => s + Number(t.convertedAmountPKR || t.amount || 0), 0);
    const snap2026 = await db.khums_snapshots.get(2026);
    if (snap2026 && paidSum > 0) {
      await db.khums_snapshots.put({
        ...snap2026,
        khumsPaidPKR: Math.round(paidSum * 100) / 100
      });
    }

    await db.app_settings.put({ key: DEDUPE_KHUMS_200K_DEC_2026_KEY, value: nowIso });
  }

  const utcShiftFixed = await db.app_settings.get(FIX_SHEET_UTC_DATE_SHIFT_2026_12_V1);
  if (!utcShiftFixed) {
    const nowIso = new Date().toISOString();
    const allTxs = await db.transactions.toArray();
    let changed = false;
    for (const tx of allTxs) {
      const patch: Partial<Transaction> = {};
      if (tx.billingMonth && tx.billingMonth.includes('T')) {
        const d = new Date(tx.billingMonth);
        if (!isNaN(d.getTime())) {
          patch.billingMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        }
      }
      if (tx.date === '2026-11-30') {
        const isDec1Rent = tx.currency === 'AED' && Math.abs(Number(tx.amount) - 10000) < 0.01;
        const isDec1Nayab = tx.currency === 'AED' && Math.abs(Number(tx.amount) - 110) < 0.01;
        const isDec1Khums = tx.currency === 'PKR' && Math.abs(Number(tx.amount) - 200000) < 1 && (tx.isKhumsPayment || (tx.category || '').toLowerCase() === 'khums');
        if (isDec1Rent || isDec1Nayab || isDec1Khums) {
          patch.date = '2026-12-01';
          if (isDec1Rent) {
            patch.convertedAmountPKR = 752500;
            patch.fxRateUsed = 75.25;
          } else if (isDec1Nayab) {
            patch.convertedAmountPKR = 8277.5;
            patch.fxRateUsed = 75.25;
          }
        }
      }
      if (Object.keys(patch).length > 0) {
        await db.transactions.update(tx.id, patch);
        changed = true;
      }
    }
    if (changed) {
      await recalculateAllAccountBalances();
    }
    await db.app_settings.put({ key: FIX_SHEET_UTC_DATE_SHIFT_2026_12_V1, value: nowIso });
  }

  // Normalize duplicate categories & merge duplicate ENBD Share cards
  const consolidationDone = await db.app_settings.get(CATEGORY_AND_CARD_CONSOLIDATION_V1_KEY);
  if (!consolidationDone) {
    const nowIso = new Date().toISOString();

    // 1. Merge any duplicate Emirates NBD Share CREDIT_CARD accounts into endb-share-card-aed
    const sharePrimary = await db.accounts.get('endb-share-card-aed');
    if (sharePrimary) {
      const allAccsNow = await db.accounts.toArray();
      const dupShares = allAccsNow.filter(
        a =>
          a.id !== 'endb-share-card-aed' &&
          a.type === 'CREDIT_CARD' &&
          /emirates\s*nbd\s*share|enbd\s*share/i.test(a.name || '')
      );
      if (dupShares.length > 0) {
        const allTxs = await db.transactions.toArray();
        const allCards = await db.card_mappings.toArray();
        let extraInitial = 0;
        for (const dup of dupShares) {
          for (const tx of allTxs) {
            const txPatch: Partial<Transaction> = {};
            if (tx.sourceAccountId === dup.id) txPatch.sourceAccountId = 'endb-share-card-aed';
            if (tx.destinationAccountId === dup.id) txPatch.destinationAccountId = 'endb-share-card-aed';
            if (Object.keys(txPatch).length > 0) {
              await db.transactions.update(tx.id, txPatch);
            }
          }
          for (const cm of allCards) {
            if (cm.accountId === dup.id) {
              await db.card_mappings.update(cm.id, { accountId: 'endb-share-card-aed', updatedAt: nowIso });
            }
          }
          extraInitial += Number(dup.initialBalance || 0);
          await db.accounts.delete(dup.id);
        }
        await db.accounts.update('endb-share-card-aed', {
          initialBalance: Math.round(((sharePrimary.initialBalance || 0) + extraInitial) * 100) / 100,
          updatedAt: nowIso
        });
      }
    }

    // 2. Normalize duplicate categories across transactions, roster_items, merchant_rules, and app_settings
    const txsForCat = await db.transactions.toArray();
    for (const tx of txsForCat) {
      if (tx.type === 'TRANSFER' || tx.type === 'CREDIT_CARD_PAYMENT') continue;
      const norm = normalizeCategoryName(tx.category);
      if (norm !== tx.category) {
        await db.transactions.update(tx.id, { category: norm });
      }
    }
    const rosterForCat = await db.roster_items.toArray();
    for (const item of rosterForCat) {
      const norm = normalizeCategoryName(item.category);
      if (norm !== item.category) {
        await db.roster_items.update(item.id, { category: norm });
      }
    }
    const rulesForCat = await db.merchant_rules.toArray();
    for (const rule of rulesForCat) {
      const norm = normalizeCategoryName(rule.category);
      if (norm !== rule.category) {
        await db.merchant_rules.update(rule.id, { category: norm });
      }
    }
    const catSettingsRow = await db.app_settings.get(CUSTOM_CATEGORIES_KEY);
    if (catSettingsRow?.value) {
      const val = catSettingsRow.value;
      await db.app_settings.put({
        key: CUSTOM_CATEGORIES_KEY,
        value: {
          ...val,
          expenseCategories: Array.isArray(val.expenseCategories)
            ? deduplicateCategories(val.expenseCategories)
            : undefined,
          incomeCategories: Array.isArray(val.incomeCategories)
            ? deduplicateCategories(val.incomeCategories)
            : undefined
        }
      });
    }

    await recalculateAllAccountBalances();
    await db.app_settings.put({ key: CATEGORY_AND_CARD_CONSOLIDATION_V1_KEY, value: nowIso });
  }

  // Link Credit Cards to collective or dedicated POINTS accounts (many-to-one)
  const linkPointsDone = await db.app_settings.get(LINK_CARD_POINTS_V1_KEY);
  if (!linkPointsDone) {
    const nowIso = new Date().toISOString();
    const defaultLinks: Record<string, string> = {
      'adcb-lulu-credit-card-aed': 'adcb-touch-points-aed',
      'adcb-touch-point-credit-card-aed': 'adcb-touch-points-aed',
      'e-islamic-aed': 'e-islamic-cashback-aed',
      'endb-share-card-aed': 'endb-share-cashback-aed'
    };
    for (const [cardId, pointsId] of Object.entries(defaultLinks)) {
      const card = await db.accounts.get(cardId);
      const pts = await db.accounts.get(pointsId);
      if (card && pts && !card.linkedPointsAccountId) {
        await db.accounts.update(cardId, { linkedPointsAccountId: pointsId, updatedAt: nowIso });
      }
    }
    await db.app_settings.put({ key: LINK_CARD_POINTS_V1_KEY, value: nowIso });
  }

  // Restore Emirates Islamic Amazon Credit Card - World Mastercard (*1196) if merged earlier
  const eiAmazonRestored = await db.app_settings.get(RESTORE_EI_AMAZON_CARD_V1_KEY);
  if (!eiAmazonRestored) {
    const nowIso = new Date().toISOString();
    const eiPrimary = await db.accounts.get('e-islamic-aed');
    if (eiPrimary) {
      await db.accounts.update('e-islamic-aed', {
        name: 'Emirates Islamic Switch Cashback',
        linkedPointsAccountId: 'e-islamic-cashback-aed',
        notes: 'Emirates Islamic Switch Cashback (*2748)',
        updatedAt: nowIso
      });
    }
    const eiAmazon = await db.accounts.get('e-islamic-amazon-aed');
    if (!eiAmazon) {
      await db.accounts.add({
        id: 'e-islamic-amazon-aed',
        name: 'Emirates Islamic Amazon Credit Card - World Mastercard',
        type: 'CREDIT_CARD',
        currency: 'AED',
        initialBalance: 0,
        currentBalance: 0,
        isCustodial: false,
        isKhumsExempt: true,
        country: 'AE',
        linkedPointsAccountId: 'e-islamic-cashback-aed',
        notes: 'Emirates Islamic Amazon World Mastercard (*1196)',
        updatedAt: nowIso
      });
    } else {
      await db.accounts.update('e-islamic-amazon-aed', {
        name: 'Emirates Islamic Amazon Credit Card - World Mastercard',
        linkedPointsAccountId: 'e-islamic-cashback-aed',
        updatedAt: nowIso
      });
    }
    const card1196 = await db.card_mappings.get('card-1196');
    if (card1196) {
      await db.card_mappings.update('card-1196', {
        cardName: 'Emirates Islamic Amazon Credit Card - World Mastercard',
        accountId: 'e-islamic-amazon-aed',
        updatedAt: nowIso
      });
    }
    await recalculateAllAccountBalances();
    await db.app_settings.put({ key: RESTORE_EI_AMAZON_CARD_V1_KEY, value: nowIso });
  }

  // Separate Points account for EI Amazon & fix 31.56 AED Amazon vs Switch Cashback duplicate
  const eiAmazonPtsDone = await db.app_settings.get(EI_AMAZON_POINTS_AND_DEDUPE_V1_KEY);
  if (!eiAmazonPtsDone) {
    const nowIso = new Date().toISOString();

    // 1. Ensure separate e-islamic-amazon-points-aed account exists and link e-islamic-amazon-aed to it
    if (!(await db.accounts.get('e-islamic-amazon-points-aed'))) {
      await db.accounts.add({
        id: 'e-islamic-amazon-points-aed',
        name: 'Emirates Islamic Amazon Cashback',
        type: 'POINTS',
        currency: 'AED',
        initialBalance: 0,
        currentBalance: 0,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE',
        notes: 'Amazon World Mastercard Cashback / Rewards',
        updatedAt: nowIso
      });
    }
    if (await db.accounts.get('e-islamic-amazon-aed')) {
      await db.accounts.update('e-islamic-amazon-aed', {
        linkedPointsAccountId: 'e-islamic-amazon-points-aed',
        updatedAt: nowIso
      });
    }

    // 2. Fix 31.56 AED Amazon transaction duplicated/routed onto Switch Cashback (e-islamic-aed)
    const allTxs = await db.transactions.toArray();
    const txs3156 = allTxs.filter(t => Math.abs(Number(t.amount || 0) - 31.56) < 0.01);
    const has3156OnAmazon = txs3156.some(
      t => t.sourceAccountId === 'e-islamic-amazon-aed' || t.destinationAccountId === 'e-islamic-amazon-aed'
    );
    for (const tx of txs3156) {
      const onSwitch = tx.sourceAccountId === 'e-islamic-aed' || tx.destinationAccountId === 'e-islamic-aed';
      if (!onSwitch) continue;
      if (has3156OnAmazon) {
        // Already exists on EI Amazon -> remove duplicate from Switch Cashback
        await db.transactions.delete(tx.id);
      } else {
        // Move the 31.56 transaction back to EI Amazon
        const patch: Partial<Transaction> = {};
        if (tx.sourceAccountId === 'e-islamic-aed') patch.sourceAccountId = 'e-islamic-amazon-aed';
        if (tx.destinationAccountId === 'e-islamic-aed') patch.destinationAccountId = 'e-islamic-amazon-aed';
        await db.transactions.update(tx.id, patch);
      }
    }

    // 3. Also re-route any other *1196 / Amazon-specific EI transactions off Switch Cashback -> EI Amazon
    const refreshedTxs = await db.transactions.toArray();
    for (const tx of refreshedTxs) {
      const text = `${tx.merchantOrRecipient || ''} ${tx.description || ''} ${tx.rawSms || ''}`.toLowerCase();
      if (
        (text.includes('1196') || (text.includes('amazon') && text.includes('emirates islamic'))) &&
        (tx.sourceAccountId === 'e-islamic-aed' || tx.destinationAccountId === 'e-islamic-aed')
      ) {
        const patch: Partial<Transaction> = {};
        if (tx.sourceAccountId === 'e-islamic-aed') patch.sourceAccountId = 'e-islamic-amazon-aed';
        if (tx.destinationAccountId === 'e-islamic-aed') patch.destinationAccountId = 'e-islamic-amazon-aed';
        await db.transactions.update(tx.id, patch);
      }
    }

    await recalculateAllAccountBalances();
    await db.app_settings.put({ key: EI_AMAZON_POINTS_AND_DEDUPE_V1_KEY, value: nowIso });
  }

  // Reconcile 76.83 AED belonging to EI Amazon (undo any leftover +76.83 on Switch Cashback from V1 merge)
  const ei7683Done = await db.app_settings.get(FIX_EI_7683_RECONCILE_V1_KEY);
  if (!ei7683Done) {
    const nowIso = new Date().toISOString();
    const allTxs = await db.transactions.toArray();

    // 1. Move any 76.83 AED transaction off Switch Cashback (e-islamic-aed) -> EI Amazon (e-islamic-amazon-aed)
    for (const tx of allTxs) {
      if (Math.abs(Number(tx.amount || 0) - 76.83) < 0.01) {
        const patch: Partial<Transaction> = {};
        if (tx.sourceAccountId === 'e-islamic-aed') patch.sourceAccountId = 'e-islamic-amazon-aed';
        if (tx.destinationAccountId === 'e-islamic-aed') patch.destinationAccountId = 'e-islamic-amazon-aed';
        if (Object.keys(patch).length > 0) {
          await db.transactions.update(tx.id, patch);
        }
      }
    }

    // 2. Remove leftover +76.83 from Switch Cashback initialBalance if it was inflated by V1 merge
    const eiSwitch = await db.accounts.get('e-islamic-aed');
    if (eiSwitch && Number(eiSwitch.initialBalance || 0) > 40) {
      await db.accounts.update('e-islamic-aed', {
        initialBalance: Math.round((Number(eiSwitch.initialBalance || 0) - 76.83) * 100) / 100,
        updatedAt: nowIso
      });
    }

    // 3. Ensure EI Amazon initialBalance offsets its 76.83 payment to 0.00 (when no 76.83 swipe exists)
    const refreshedTxs = await db.transactions.toArray();
    const eiAmazon = await db.accounts.get('e-islamic-amazon-aed');
    if (eiAmazon) {
      const has76Payment = refreshedTxs.some(
        t => t.destinationAccountId === 'e-islamic-amazon-aed' && Math.abs(Number(t.amount || 0) - 76.83) < 0.01
      );
      const has76Swipe = refreshedTxs.some(
        t => t.sourceAccountId === 'e-islamic-amazon-aed' && Math.abs(Number(t.amount || 0) - 76.83) < 0.01
      );
      if (has76Payment && !has76Swipe && Number(eiAmazon.initialBalance || 0) < 70) {
        await db.accounts.update('e-islamic-amazon-aed', {
          initialBalance: Math.round((Number(eiAmazon.initialBalance || 0) + 76.83) * 100) / 100,
          updatedAt: nowIso
        });
      }
    }

    await recalculateAllAccountBalances();
    await db.app_settings.put({ key: FIX_EI_7683_RECONCILE_V1_KEY, value: nowIso });
  }

  // Initialize blocked OTP counter & settings
  const otpSetting = await db.app_settings.get('blockedOTPsCount');
  if (!otpSetting) {
    await db.app_settings.put({ key: 'blockedOTPsCount', value: 0 });
  }

  const cutoffSetting = await db.app_settings.get('customKhumsCutoffMonthDay');
  if (!cutoffSetting) {
    await db.app_settings.put({ key: 'customKhumsCutoffMonthDay', value: '11-30' });
  }

  await syncKhumsRolloverIfNeeded();
  await reconcileDec2026Submissions();
  return { needsOnboarding: false };
}

// Security: Increment Blocked OTPs Protected Counter
export async function incrementBlockedOTPCounter(): Promise<number> {
  const current = await db.app_settings.get('blockedOTPsCount');
  const count = (current ? Number(current.value) : 0) + 1;
  await db.app_settings.put({ key: 'blockedOTPsCount', value: count });
  return count;
}

export async function getBlockedOTPCounter(): Promise<number> {
  const current = await db.app_settings.get('blockedOTPsCount');
  return current ? Number(current.value) : 0;
}

// Learn or update a merchant rule permanently
export async function learnMerchantRule(
  keyword: string,
  category: string,
  subCategory?: string,
  defaultAccountId?: string
): Promise<MerchantRule> {
  const existing = await db.merchant_rules.where('keyword').equalsIgnoreCase(keyword.trim()).first();
  
  const rule: MerchantRule = {
    id: existing ? existing.id : `rule-${Date.now()}`,
    keyword: keyword.trim(),
    category: category.trim(),
    subCategory: subCategory?.trim() || undefined,
    defaultAccountId,
    matchCount: existing ? (existing.matchCount || 0) + 1 : 1,
    createdAt: existing ? existing.createdAt : new Date().toISOString()
  };

  await db.merchant_rules.put(rule);
  return rule;
}

// 1-Click Commit Monthly Recurring Batch
export async function commitRosterBatch(
  monthStr: string, // e.g. "2026-11"
  items: RosterBatchDraftItem[]
): Promise<{ count: number; totalPKR: number }> {
  const transactionsToCreate: Transaction[] = [];
  let totalPKR = 0;

  for (const item of items) {
    if (!item.selected) continue;

    const dayStr = String(item.defaultDay || 1).padStart(2, '0');
    const txDate = `${monthStr}-${dayStr}`;

    const converted = await convertToPKR(item.adjustedAmount, item.currency);
    totalPKR += converted.amountPKR;

    const tx: Transaction = {
      id: `roster-tx-${item.id}-${monthStr}-${Date.now()}`,
      date: txDate,
      transactionTime: `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`,
      type: item.category.toLowerCase().includes('income') ? 'INCOME' : 'EXPENSE',
      amount: item.adjustedAmount,
      currency: item.currency,
      convertedAmountPKR: converted.amountPKR,
      fxRateUsed: converted.fxRate,
      category: item.category,
      subCategory: item.subCategory,
      merchantOrRecipient: item.name,
      sourceAccountId: item.sourceAccountId,
      beneficiaryPhone: item.beneficiaryPhone,
      paymentChannel: item.paymentChannel,
      description: item.adjustmentNote ? `[Batch ${monthStr}] ${item.adjustmentNote}` : `Monthly recurring roster: ${monthStr}`,
      status: 'CONFIRMED',
      rosterBatchMonth: monthStr
    };

    transactionsToCreate.push(tx);

    // Update roster item lastCommittedMonth
    await db.roster_items.update(item.id, {
      lastCommittedMonth: monthStr
    });
  }

  if (transactionsToCreate.length > 0) {
    await db.transactions.bulkAdd(transactionsToCreate);
    await recalculateAllAccountBalances();
  }

  return {
    count: transactionsToCreate.length,
    totalPKR
  };
}

// Recalculate account balances based on initialBalance + all non-sample or sample transactions
/**
 * Computes the net transaction delta for an account.
 * For CREDIT_CARD accounts (where positive = pending bill owed, negative = credit in favor):
 *   - Swipes / expenses from the card INCREASE pending owed (+amount)
 *   - Payments / refunds to the card DECREASE pending owed (-amount)
 * For all other accounts (banks, cash, wallets, loans):
 *   - Outflows from sourceAccountId DECREASE balance (-amount)
 *   - Inflows to destinationAccountId INCREASE balance (+amount)
 */
export function computeAccountTransactionDelta(
  acc: Pick<Account, 'id' | 'type'>,
  transactions: Transaction[]
): number {
  let delta = 0;
  const isCC = acc.type === 'CREDIT_CARD';

  for (const tx of transactions) {
    if (tx.sourceAccountId === acc.id) {
      if (isCC) {
        if (
          tx.type === 'EXPENSE' ||
          tx.type === 'CREDIT_CARD_SWIPE' ||
          tx.type === 'TRANSFER' ||
          tx.type === 'RECONCILIATION_ADJUSTMENT' ||
          tx.type === 'CREDIT_CARD_PAYMENT'
        ) {
          delta += Number(tx.amount || 0);
        }
      } else if (
        tx.type === 'EXPENSE' ||
        tx.type === 'CREDIT_CARD_PAYMENT' ||
        tx.type === 'RECONCILIATION_ADJUSTMENT' ||
        tx.type === 'TRANSFER' ||
        tx.type === 'CREDIT_CARD_SWIPE'
      ) {
        delta -= Number(tx.amount || 0);
      }
    }

    if (tx.destinationAccountId === acc.id) {
      const destAmt = Number(tx.destinationAmount ?? tx.amount ?? 0);
      if (isCC) {
        if (
          tx.type === 'TRANSFER' ||
          tx.type === 'INCOME' ||
          tx.type === 'CREDIT_CARD_PAYMENT' ||
          tx.type === 'RECONCILIATION_ADJUSTMENT'
        ) {
          delta -= destAmt;
        }
      } else if (
        tx.type === 'TRANSFER' ||
        tx.type === 'INCOME' ||
        tx.type === 'CREDIT_CARD_PAYMENT' ||
        tx.type === 'RECONCILIATION_ADJUSTMENT'
      ) {
        delta += destAmt;
      }
    }
  }

  return delta;
}

export async function recalculateAllAccountBalances() {
  const accounts = await db.accounts.toArray();
  const transactions = await db.transactions.toArray();

  for (const acc of accounts) {
    const balance = Number(acc.initialBalance || 0) + computeAccountTransactionDelta(acc, transactions);

    await db.accounts.update(acc.id, {
      currentBalance: Math.round(balance * 100) / 100,
      updatedAt: new Date().toISOString()
    });
  }
}

// 1-Click Load Realistic Sample Data
export async function loadSampleData() {
  await clearSampleData();

  const sampleTransactions: Transaction[] = [
    {
      id: 'sample-tx-1',
      date: '2026-10-28',
      type: 'INCOME',
      amount: 14500,
      currency: 'AED',
      convertedAmountPKR: 14500 * 74.31,
      fxRateUsed: 74.31,
      category: 'Salary',
      subCategory: 'Direct Deposit',
      merchantOrRecipient: 'UAE Employer Payroll',
      sourceAccountId: undefined,
      destinationAccountId: 'adcb-aed',
      description: 'Monthly salary credit ADCB account',
      status: 'CONFIRMED',
      isSampleData: true
    },
    {
      id: 'sample-tx-2',
      date: '2026-10-30',
      type: 'EXPENSE',
      amount: 470.27,
      currency: 'AED',
      convertedAmountPKR: 470.27 * 74.31,
      fxRateUsed: 74.31,
      category: 'Groceries',
      subCategory: 'Supermarket',
      merchantOrRecipient: 'Lulu Hypermarket Khalidiyah',
      sourceAccountId: 'adcb-aed',
      description: 'Monthly household grocery stock (healed from dn 470.27)',
      status: 'CONFIRMED',
      isSampleData: true,
      healingNotes: ['Healed prefix: "dn 470.27" -> 470.27 AED']
    },
    {
      id: 'sample-tx-3',
      date: '2026-11-01',
      type: 'EXPENSE',
      amount: 365.87,
      currency: 'AED',
      convertedAmountPKR: 365.87 * 74.31,
      fxRateUsed: 74.31,
      category: 'Utilities',
      subCategory: 'Electricity & Water',
      merchantOrRecipient: 'ADDC Abu Dhabi Distribution Co',
      sourceAccountId: 'adcb-aed',
      description: 'Monthly utility bill (healed from dh 365.87)',
      status: 'CONFIRMED',
      isSampleData: true,
      healingNotes: ['Healed prefix: "dh 365.87" -> 365.87 AED']
    },
    {
      id: 'sample-tx-4',
      date: '2026-11-02',
      type: 'EXPENSE',
      amount: 8500,
      currency: 'PKR',
      convertedAmountPKR: 8500,
      fxRateUsed: 1.0,
      category: 'Charity & Sponsorships',
      subCategory: 'School Fees',
      merchantOrRecipient: 'Mustafa School Fee - 03123456789',
      sourceAccountId: 'easypaisa-pkr',
      beneficiaryPhone: '03123456789',
      paymentChannel: 'Easypaisa',
      description: 'Class 9 student sponsorship fees',
      status: 'CONFIRMED',
      isSampleData: true,
      healingNotes: ['Extracted beneficiary mobile: 03123456789']
    },
    {
      id: 'sample-tx-5',
      date: '2026-11-03',
      type: 'EXPENSE',
      amount: 15000,
      currency: 'PKR',
      convertedAmountPKR: 15000,
      fxRateUsed: 1.0,
      category: 'Charity & Sponsorships',
      subCategory: "Maulana's",
      merchantOrRecipient: "Maulana Monthly Wazeefa - 03009876543",
      sourceAccountId: 'jazzcash-pkr',
      beneficiaryPhone: '03009876543',
      paymentChannel: 'JazzCash',
      description: 'Monthly religious teaching wazeefa',
      status: 'CONFIRMED',
      isSampleData: true,
      healingNotes: ['Extracted beneficiary mobile: 03009876543']
    },
    {
      id: 'sample-tx-6',
      date: '2026-11-04',
      type: 'EXPENSE',
      amount: 6200,
      currency: 'PKR',
      convertedAmountPKR: 6200,
      fxRateUsed: 1.0,
      category: 'Charity & Sponsorships',
      subCategory: 'FBIS Exam Fees',
      merchantOrRecipient: 'Federal Board Exam Fee',
      sourceAccountId: 'al-habib-pkr',
      beneficiaryPhone: '03335551212',
      paymentChannel: 'Bank Transfer',
      description: 'Intermediate exam board fee',
      status: 'CONFIRMED',
      isSampleData: true
    },
    {
      id: 'sample-tx-7',
      date: '2026-11-04',
      type: 'TRANSFER',
      amount: 3000,
      currency: 'AED',
      convertedAmountPKR: 3000 * 74.31,
      fxRateUsed: 74.31,
      category: 'Remittance',
      subCategory: 'Home Remittance',
      merchantOrRecipient: 'Self Transfer ADCB to Al Habib PKR',
      sourceAccountId: 'adcb-aed',
      destinationAccountId: 'al-habib-pkr',
      description: 'Remittance for household maintenance & sponsorships',
      status: 'CONFIRMED',
      isSampleData: true
    },
    {
      id: 'sample-tx-8',
      date: '2026-11-05',
      type: 'INCOME',
      amount: 1800,
      currency: 'USD',
      convertedAmountPKR: 1800 * 275.53,
      fxRateUsed: 275.53,
      category: 'Freelance & Consulting',
      subCategory: 'Software Architecture',
      merchantOrRecipient: 'US Client Remittance',
      sourceAccountId: undefined,
      destinationAccountId: 'wise-usd',
      description: 'Consulting milestone payout',
      status: 'CONFIRMED',
      isSampleData: true
    },
    {
      id: 'sample-tx-9',
      date: '2026-11-06',
      type: 'EXPENSE',
      amount: 2700,
      currency: 'PKR',
      convertedAmountPKR: 2700,
      fxRateUsed: 1.0,
      category: 'Household',
      subCategory: 'Water Delivery',
      merchantOrRecipient: 'Sufi Water Can delivery',
      sourceAccountId: 'al-habib-pkr',
      lastMonthReferenceAmount: 2700,
      description: 'Healed row: Currency shifted to PKR, numerical income source preserved as reference amount',
      status: 'NEEDS_REVIEW',
      isSampleData: true,
      healingNotes: [
        'Shifted column fixed: "PKR" restored to Currency',
        'Numeric reference "2700" preserved from source cell',
        'Flagged for review because date was inferred from adjacent row'
      ]
    },
    {
      id: 'sample-tx-10',
      date: '2026-11-06',
      type: 'INCOME',
      amount: 5000,
      currency: 'PKR',
      convertedAmountPKR: 5000,
      fxRateUsed: 1.0,
      category: 'Gift & Eidi',
      subCategory: 'Children Galla',
      merchantOrRecipient: 'Grandparents Eidi',
      destinationAccountId: 'cupboard-children-galla',
      description: 'Eidi savings for kids piggy bank (Amanat/Custodial)',
      status: 'CONFIRMED',
      isSampleData: true
    }
  ];

  await db.transactions.bulkAdd(sampleTransactions);
  await recalculateAllAccountBalances();
}

// 1-Click Clear Sample Data
export async function clearSampleData() {
  await db.transactions.where('isSampleData').equals(1).delete();
  await db.transactions.filter(tx => tx.isSampleData === true).delete();
  await recalculateAllAccountBalances();
}
