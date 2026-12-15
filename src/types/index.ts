// Core Domain Types for Sada Hisab (سادہ حساب)

export type AccountType = 
  | 'BANK' 
  | 'DIGITAL_WALLET' 
  | 'STORE_WALLET'
  | 'TRANSIT'
  | 'POINTS'
  | 'CASH' 
  | 'PRIZE_BOND' 
  | 'CREDIT_CARD' 
  | 'CUSTODIAL' 
  | 'FOREIGN_CASH'
  | 'LOAN_RECEIVABLE'
  | 'INVESTMENT'
  | 'OTHER';

export type DisplayCurrency = 'PKR' | 'AED' | 'USD';
export type Currency = 'PKR' | 'AED' | 'USD' | 'GBP' | 'SAR' | 'MYR' | 'IQD' | 'KWD' | 'EUR' | string;

export type AccountCountry = 'PK' | 'AE' | 'INTL';

export type TransactionType = 
  | 'EXPENSE' 
  | 'INCOME' 
  | 'TRANSFER' 
  | 'CREDIT_CARD_SWIPE' 
  | 'CREDIT_CARD_PAYMENT'
  | 'RECONCILIATION_ADJUSTMENT';

export type TransactionStatus = 'CONFIRMED' | 'NEEDS_REVIEW';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: Currency;
  initialBalance: number;
  currentBalance: number;
  isCustodial: boolean; // Excluded from Khums (e.g. Children Galla, Wife Savings, Hajj)
  isKhumsExempt: boolean;
  notes?: string;
  country?: AccountCountry;
  isSampleData?: boolean;
  lastReconciledDate?: string;
  lastReconciledBalance?: number;
  updatedAt?: string;
  travelNotes?: string; // e.g. "Taken to Dubai"
  reconciliationNotes?: string; // e.g. Foreign tab tracker 7,416.60 USD vs 6,716.33 USD
  subAccountName?: string; // e.g. Loaned To ("Haris", "ABC Company"), or "Cashback / Travel"
  counterpartyType?: 'PERSON' | 'COMPANY' | 'FAMILY' | 'INSTITUTION' | 'OTHER';
  customCategoryLabel?: string; // Used when type is OTHER or custom tag
  dueDate?: string; // Optional expected repayment/maturity date
  cardLast4?: string; // Last 4 digits for SMS auto-matching (e.g. "4805")
  linkedPointsAccountId?: string; // Optional link to a collective or card-specific POINTS account
  minRedeemPoints?: number; // Optional minimum threshold before points/cashback can be redeemed
  availableLimit?: number; // Latest available credit limit captured from SMS or manual entry
  availableLimitCurrency?: Currency;
  limitUpdatedAt?: string;
  companyName?: string; // e.g. "Alec Holdings" for company shares
  shareQuantity?: number; // Number of shares held (e.g. 2017)
  shareTicker?: string; // Optional ticker/symbol
}

export interface Transaction {
  id: string;
  date: string; // ISO YYYY-MM-DD
  transactionTime?: string; // 24h HH:mm (when transaction occurred, not createdAt)
  type: TransactionType;
  amount: number;
  currency: Currency;
  convertedAmountPKR: number;
  fxRateUsed: number;
  fxLocked?: boolean;
  category: string;
  subCategory?: string;
  merchantOrRecipient?: string;
  sourceAccountId?: string;
  destinationAccountId?: string; // For transfers & CC settlements
  destinationAmount?: number; // Converted amount credited to destinationAccountId when currencies differ
  beneficiaryPhone?: string;
  whatsappNumber?: string; // e.g. 03120976573
  paymentChannel?: string; // Easypaisa, JazzCash, NayaPay, Raast, IBFT
  cardLast4?: string; // Last 4 digits of primary/secondary card used (e.g. "0468")
  description?: string;
  rawSms?: string; // Original SMS or notification text when captured via SMS/Notification
  status: TransactionStatus;
  isSampleData?: boolean;
  healingNotes?: string[];
  lastMonthReferenceAmount?: number;
  rosterBatchMonth?: string;
  fuelDetails?: {
    liters?: number;
    pricePerLiter?: number;
  };
  isReconciliationAdjustment?: boolean;
  dedupeHash?: string; // SHA-256 deterministic fingerprint
  receiptThumbnail?: string;
  receiptBlobId?: string; // Reference to receipt image/PDF in IndexedDB
  attachments?: TransactionAttachment[];
  itemizedList?: string; // Grocery list, invoice line items, or breakdown notes
  receiptAmount?: number; // Slip / invoice subtotal before tip or extra fee (e.g. 102 vs 110 paid)
  tipOrExtraAmount?: number; // Computed difference (amount - receiptAmount, e.g. 8 tip)
  sourceChannel?: 'MANUAL' | 'EXCEL' | 'SMS' | 'OCR' | 'AI_VISION' | 'VOICE' | 'STATEMENT';
  linkedTransferTxId?: string;
  createdAt?: string;

  // Domain Intelligence additions:
  billingMonth?: string; // YYYY-MM (e.g. 2025-08)
  monthsCovered?: number; // 1, 2, 3 months
  formulaNote?: string; // e.g. "2 months × 4,500" from "=4500*2"
  subBeneficiary?: string; // e.g. "Bais Ali", "Saiqa", "Shaneela"
  parentTransferId?: string; // Links auto-split child rows to coordinator transfer
  isPrepaid?: boolean;
  prepaidUntilMonth?: string; // YYYY-MM
  isKematiLockedSavings?: boolean; // Kemati committee locked savings flag
  isKhumsPayment?: boolean; // Explicitly counts toward Khums Paid for khumsCycleYear
  khumsCycleYear?: number;
  rosterItemId?: string; // Explicit link to a Planned Schedule / RosterItem
}

export interface TransactionAttachment {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
}

export interface FXRate {
  currency: Currency;
  baseCurrency: Currency | 'PKR'; // Default PKR
  liveRate: number;
  spreadAdjustment: number; // e.g. -1 PKR for conservative valuation
  effectiveRate: number;
  snapshotRate?: number; // Fixed manual rate from Income tab (e.g. USD=278, AED=75.5)
  updatedAt: string;
}

export type FXValuationMode = 
  | 'CONSERVATIVE_SPREAD' // Live Rate - 1 PKR (Matches Totals tab)
  | 'LIVE_MID_MARKET'     // Direct open.er-api.com live rate
  | 'FIXED_SNAPSHOT';     // Manual snapshot rates (Matches Income tab)

export interface KhumsSnapshot {
  year: number; // e.g. 2024, 2025
  cutoffDate: string; // Configurable date, default November 30 (YYYY-11-30)
  totalSavingsPKR: number;
  unusedConsumables20PctPKR: number; // Consumables / perfumes
  newUnusedItems25PctPKR: number; // Unused items
  householdLeftPKR?: number; // Household leftover items included in Khums sheet
  loansGivenReceivablesPKR: number; // Separate receivables added if not in Totals
  kematiLockedEquityPKR?: number; // Accumulated committee savings
  wifeAndCustodialSubtractPKR: number; // Excluded custodial cash
  pendingLiabilitiesCCSubtractPKR: number; // CC / loans taken
  priorYearKhumsedCapitalPKR: number; // Prior year purified capital deducted
  netKhumsableAmountPKR: number;
  khumsCalculated20PctPKR: number;
  extraVoluntaryPKR: number;
  roundUpToNearestPKR?: number; // e.g. 10000 for Google Sheet =ROUNDUP(K18, -4)
  roundUpAdjustmentPKR?: number; // Auto-calculated difference added to reach nearest step
  khumsPayablePKR?: number; // Total obligation = 20% + extraVoluntary + roundUpAdjustmentPKR
  khumsPaidPKR: number; // Actual payments made toward this year's Khums
  totalLiquidAssetsPKR?: number;
  consumablesValuePKR?: number;
  newGoodsValuePKR?: number;
  loanReceivablesPKR?: number;
  custodialDeductionsPKR?: number;
  creditCardLiabilitiesPKR?: number;
  previousPurifiedCapitalPKR?: number;
  sahmImamPKR?: number;
  sahmSadatPKR?: number;
  isLocked: boolean;
  isSampleData?: boolean;
  notes?: string;
}

export type SponsorshipCategory = 
  | 'STUDENT_FEE' 
  | 'RELIGIOUS' 
  | 'FAMILY_SUPPORT' 
  | 'HEALTHCARE' 
  | 'SADAQAH' 
  | 'CLERGY_STIPEND' 
  | 'FAMILY_AID';

export interface Sponsorship {
  id: string;
  name?: string;
  beneficiaryName?: string; // e.g. "Maulana Qalbe Ali (Students)", "Khatoon Khatoon"
  category: SponsorshipCategory;
  subCategory?: string;
  monthlyAmount: number;
  currency: Currency;
  dueDay: number; // 1-31
  contactPhone?: string;
  recipientPhone?: string;
  paymentChannel?: string;
  preferredChannel?: string;
  preferredAccountId?: string;
  notes?: string;
  active: boolean;
  coordinatorGroupId?: string;
  lastPaidDate?: string;
}

export interface MerchantRule {
  id: string;
  keyword: string;
  category: string;
  subCategory?: string;
  defaultAccountId?: string;
  defaultCurrency?: Currency;
  matchCount?: number;
  createdAt?: string;
}

export interface RosterItem {
  id: string;
  name: string;
  category: string;
  subCategory?: string;
  defaultAmount: number;
  currency: Currency;
  sourceAccountId: string;
  beneficiaryPhone?: string;
  whatsappNumber?: string;
  paymentChannel?: string;
  defaultDay: number; // 1-31
  notes?: string;
  isActive: boolean;
  isBillReminder?: boolean;
  reminderType?: 'FAMILY_ALLOWANCE' | 'FIXED_BILL' | 'EDUCATION' | 'SADAQAH_ROSTER';
  lastCommittedMonth?: string;
  // Domain Intelligence additions:
  coordinatorGroupId?: string;
  subBeneficiary?: string;
  prepaidUntilMonth?: string; // YYYY-MM
  lastMonthAmount?: number; // Col J / L reference for anomaly detection
  isWifeDualCurrency?: boolean; // Dual currency rule: 350 AED in UAE vs 14,000/18,000 PKR
  isVariableAmount?: boolean; // Variable monthly bill (e.g. DEWA/utilities) — matches by name/keywords without ±15% cap
  merchantKeywords?: string[]; // Additional merchant/SMS keywords for auto-matching
  monthlyOverrides?: Record<
    string,
    {
      status: 'PENDING' | 'COMPLETED' | 'PASSED';
      amount?: number;
      linkedTxIds?: string[];
      note?: string;
      updatedAt?: string;
    }
  >;
}

export interface RosterBatchDraftItem extends RosterItem {
  selected: boolean;
  adjustedAmount: number;
  adjustmentNote?: string;
  monthsCovered?: number;
  isPrepaidSkipped?: boolean;
}

// Coordinator / Aggregator Groups
export interface CoordinatorSubItemMonthStatus {
  status: 'PAID' | 'PENDING' | 'PASSED';
  amount?: number;
  linkedTxId?: string;
  periodLabel?: string; // e.g. "Sep - Nov", "Dec 2026"
  note?: string;
  updatedAt?: string;
}

export interface CoordinatorSubItem {
  id: string;
  studentName: string;
  fatherName?: string;
  defaultAmount: number;
  subCategory: string;
  schoolName?: string;
  className?: string;
  rollOrGrNo?: string;
  onlinePayAccount?: string; // e.g. "Nayapay / Sadapay 0315-1200027"
  invoiceId?: string; // e.g. Blinq/1Bill invoice ID
  challanNo?: string;
  dueDate?: string;
  notes?: string;
  phone?: string;
  whatsappNumber?: string;
  attachments?: TransactionAttachment[];
  monthlyStatus?: Record<string, CoordinatorSubItemMonthStatus>;
}

export interface CoordinatorGroup {
  id: string;
  coordinatorName: string; // e.g. "Maulana Qalbe Ali"
  phone: string; // e.g. "03165777490"
  whatsappNumber?: string; // WhatsApp contact for receipts/challans
  defaultAccountId: string; // e.g. "al-habib-pkr"
  paymentChannel: string; // e.g. "Al Habib - Rs"
  bankOrWalletName?: string; // e.g. "EasyPaisa", "Al Habib", "HMBL", "BAFL"
  accountNumberOrIban?: string; // e.g. "*0601", "03165777490"
  rosterItemId?: string;
  totalMonthlyCommitment: number;
  subItems: CoordinatorSubItem[];
  notes?: string;
}

// Kemati / Committee (ROSCA) Accounting
export interface KematiRecord {
  id: string;
  name: string; // e.g. "Kemati 50k (Jhone)"
  monthlyAmount: number; // e.g. 50,000 PKR
  currency: Currency;
  startDate: string; // YYYY-MM-DD
  durationMonths: number; // e.g. 10 or 20 months
  monthsPaid: number;
  payoutAmount: number; // e.g. 1,000,000 PKR
  expectedPayoutMonth: string; // YYYY-MM
  isPayoutReceived: boolean;
  includeInKhums: boolean;
  notes?: string;
}

// Monthly Block Detection & Clone Resolution
export interface MonthlyBlock {
  blockIndex: number;
  startRow: number;
  endRow: number;
  billingMonth: string; // YYYY-MM
  monthNameTag: string; // e.g. "August"
  rowCount: number;
  totalAmountPKR: number;
  isClone?: boolean;
  clonedFromBlockIndex?: number;
  cloneReason?: string;
  rows: any[];
}

export interface CloneResolutionBannerData {
  duplicateBlocks: Array<{
    originalBlock: MonthlyBlock;
    clonedBlock: MonthlyBlock;
    resolvedAction?: 'DISCARD_DUPLICATE' | 'KEEP_BOTH' | 'MERGE';
  }>;
}

// Loans & Receivables Ledger
export interface LoanRecord {
  id: string;
  type: 'LENT_RECEIVABLE' | 'BORROWED_LIABILITY';
  counterpartyName: string;
  relationship?: string;
  originalAmount: number;
  remainingAmount: number;
  currency: Currency;
  lentDate: string; // YYYY-MM-DD
  dueDate?: string;
  isRecoverable: boolean; // Accessible/Recoverable (Include in Khums) vs Doubtful (Exclude)
  notes?: string;
  repayments?: Array<{
    date: string;
    amount: number;
    notes?: string;
  }>;
}

// App Settings & Security
export interface AppSecuritySettings {
  isAppLockEnabled: boolean;
  pinHash?: string;
  pinSalt?: string;
  pinLength?: number; // 4 or 6 digits (default 4)
  hasBiometrics: boolean;
  biometricCredentialId?: string;
  autoLockTimeoutMs?: number;
  lastBackupDate?: string;
  geminiApiKey?: string;
  customKhumsCutoffMonthDay?: string; // e.g. "11-30" (Nov 30 default)
  targetDonationPercentage?: number; // e.g. 10%
  googleDriveClientId?: string;
  googleDriveAccessToken?: string;
  googleDriveAutoSync?: boolean;
  googleDriveLastSync?: string;
  blockScreenshots?: boolean; // Android FLAG_SECURE: false by default (screenshots allowed)
}

export interface ReceiptBlobRecord {
  id: string;
  mimeType: string;
  dataBase64?: string;
  data?: string;
  originalName?: string;
  extractedText?: string;
  createdAt: string;
}

export interface ExtractedBillData {
  merchant?: string;
  totalAmount?: number;
  taxAmount?: number;
  date?: string;
  currency?: Currency;
  accountHint?: string;
  category?: string;
  subCategory?: string;
  billReferenceNumber?: string;
  lineItems?: Array<{ description: string; amount: number; quantity?: number }>;
  rawOcrText?: string;
  rawText?: string;
  sourceConfidence?: number;
  confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  sourceEngine?: 'LOCAL_PDF' | 'LOCAL_OCR' | 'GEMINI_VISION';
}

export interface StatementRowDraft {
  id: string;
  selected: boolean;
  date: string;
  description: string;
  amount: number;
  type?: TransactionType;
  direction?: TransactionType;
  currency: Currency;
  category?: string;
  inferredCategory?: string;
  subCategory?: string;
  sourceAccountId?: string;
  inferredAccountId?: string;
  isDuplicate?: boolean;
  duplicateConfidence?: number;
  duplicateMatchId?: string;
}

export interface PotentialDuplicateMatch {
  existingTransaction?: Transaction;
  existingTx?: Transaction;
  incomingTransaction?: Partial<Transaction>;
  incomingDraft?: Partial<Transaction>;
  matchReason: string;
  confidenceScore?: number;
  dateDiffDays?: number;
  amountDiffPercent?: number;
}

export interface CardMapping {
  id: string;
  last4: string;
  entryType?: 'CARD' | 'BANK' | 'OTHER';
  cardName: string;
  bankName?: string;
  network?: 'VISA' | 'MASTERCARD' | 'PAYPAK' | 'OTHER';
  cardKind?: 'CREDIT' | 'DEBIT';
  holderLabel?: string;
  currency: Currency;
  accountId: string;
  availableLimit?: number;
  availableLimitCurrency?: Currency;
  limitUpdatedAt?: string;
  updatedAt: string;
}

export interface ParsedSMSResult {
  rawText: string;
  isOTPBlocked: boolean;
  blockedReason?: string;
  date: string;
  transactionTime?: string;
  amount: number;
  currency: Currency;
  direction: TransactionType;
  inferredAccountId?: string;
  destinationAccountId?: string;
  merchantOrRecipient: string;
  category: string;
  subCategory?: string;
  beneficiaryPhone?: string;
  whatsappNumber?: string;
  paymentChannel?: string;
  referenceNumber?: string;
  cardLast4?: string;
  cardLast4Matched?: boolean;
  matchedCardName?: string;
  isNewCardDetected?: boolean;
  detectedSuffixKind?: 'CARD' | 'BANK' | 'OTHER';
  availableLimit?: number;
  availableLimitCurrency?: Currency;
  isKhumsPayment?: boolean;
  khumsCycleYear?: number;
  attachments?: TransactionAttachment[];
  itemizedList?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  fuelDetails?: {
    liters?: number;
    pricePerLiter?: number;
  };
  ruleApplied?: string;
}

export interface ReconciliationComparison {
  accountId: string;
  accountName: string;
  currency: Currency;
  excelRow66Balance: number;
  recalculatedFullBalance: number;
  discrepancy: number;
  totalTransactionsCount: number;
}

export interface HealingReportItem {
  id: string;
  rowNumber: number;
  sheet: string;
  issueType: 'STRING_AMOUNT' | 'SHIFTED_COLUMN' | 'MISSING_DATE' | 'EXTRACTED_PHONE' | 'TRUNCATED_ROW' | 'CLONED_BLOCK' | 'FORMULA_PARSED';
  description: string;
  before: string;
  after: string;
  status: 'AUTO_HEALED' | 'FLAGGED_REVIEW';
}

export interface ExcelHealingSummary {
  totalRowsProcessed: number;
  expenseRows: number;
  incomeRows: number;
  transferRows: number;
  healedAmountsCount: number;
  shiftedColumnsFixedCount: number;
  missingDatesInferredCount: number;
  phonesExtractedCount: number;
  items: HealingReportItem[];
  reconciliation: ReconciliationComparison[];
  monthlyBlocks?: MonthlyBlock[];
  duplicateBlocks?: Array<{
    originalBlock: MonthlyBlock;
    clonedBlock: MonthlyBlock;
    resolvedAction?: 'DISCARD_DUPLICATE' | 'KEEP_BOTH' | 'MERGE';
  }>;
}

// Multi-Platform & Hybrid Storage Types
export interface TimeMachineSnapshot {
  id: string;
  timestamp: string; // ISO format
  label: string;
  triggerType: 'EXCEL_IMPORT' | 'ROSTER_BATCH' | 'DELETE' | 'MANUAL';
  dataJSON: string;
  transactionsCount: number;
  accountsCount: number;
}

export interface BankingAppPackage {
  packageName: string;
  appName: string;
  region: 'UAE' | 'PK' | 'INTL' | 'GLOBAL';
  currency: Currency;
  isWhitelisted: boolean;
  sampleSender: string;
}

// No-Code Extensibility Studio Types
export type KhumsInclusionRule = 
  | 'EXEMPT' 
  | 'SAVINGS_100' 
  | 'CONSUMABLE_20' 
  | 'UNUSED_GOODS_25';

export interface CustomAssetClass {
  id: string;
  name: string; // e.g. "Gold / Jewelry", "Rental Property", "Stocks / Crypto", "Kemati / ROSCA"
  category: 'LIQUID' | 'FIXED' | 'COMMODITY' | 'RECEIVABLE';
  estimatedValuePKR: number;
  khumsInclusionRule: KhumsInclusionRule;
  notes?: string;
  updatedAt: string;
}

export interface CustomParserRule {
  id: string;
  ruleName: string;
  sourceKeyword: string; // e.g. "ADCB", "NAYAPAY", "HBL"
  regexPattern: string;
  amountCaptureGroupIndex: number;
  currencyCaptureGroupIndex: number;
  merchantCaptureGroupIndex: number;
  defaultCategory: string;
  defaultSubCategory?: string;
  defaultAccountId: string;
  isActive: boolean;
  createdAt: string;
}

export interface DeletedTransaction {
  id: string;
  originalTxId: string;
  deletedAt: string;
  deletedFrom: string;
  fingerprint: string;
  category: string;
  sourceAccountId?: string;
  purged?: boolean;
  transaction: Transaction;
}

export interface TransactionRevision {
  id: string;
  txId: string;
  action: 'EDIT' | 'RESTORE' | 'ROLLBACK';
  timestamp: string;
  source: string;
  summary: string;
  beforeSnapshot: Transaction;
  afterSnapshot: Transaction;
}

