import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, recalculateAllAccountBalances, adjustAccountBalance, createNewAccount } from '../../db/db';
import {
  countAccountReferences,
  countCategoryReferences,
  reassignAccountAndDelete,
  reassignCategory
} from '../categoryService';
import { getKhumsPayablePKR, getKhumsRemainingPKR, generateKhumsDraftFromAccounts } from '../khumsEngine';
import { parseSMSMessage, parseBulkSMSMessages } from '../smsParser';
import { convertCurrencySync, getSyncFXRate } from '../fxService';
import { exportJSONBackup, restoreJSONBackup, runAutoBackupIfDue, getLatestAutoBackup } from '../excelHealer';
import { parseExtractedReceiptText } from '../billScanner';
import { buildSheetRowForTransaction, ORGANIZED_SHEET_HEADERS, processGoogleSheetRows } from '../googleSheetSync';
import { KhumsSnapshot } from '../../types';
import { DEFAULT_ACCOUNTS, DEFAULT_FX_RATES, HISTORICAL_KHUMS_SNAPSHOTS } from '../../db/defaultData';
import { DEFAULT_LIQUID_CASH_CONFIG } from '../categoryService';
import {
  computePortfolioBalanceBreakdown,
  computeHoldingCategoryTotals,
  computeCurrencyTotals,
  getHoldingCategory
} from '../portfolioMath';
import { validateTransactionSafeguard } from '../syncGuard';
import { runInAppIntegrityCheck, runIntegrityAutoRepair } from '../integrityMonitor';

describe('SadaHisab Financial Core', () => {
  beforeEach(async () => {
    await db.accounts.clear();
    await db.transactions.clear();
    await db.roster_items.clear();
    await db.merchant_rules.clear();
    await db.sponsorships.clear();
    await db.card_mappings.clear();
  });

  it('recalculates balances accurately for cross-currency transfers and CC payments', async () => {
    await db.accounts.bulkAdd([
      {
        id: 'acc-aed',
        name: 'Mashriq AED',
        type: 'BANK',
        currency: 'AED',
        initialBalance: 1000,
        currentBalance: 1000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'acc-pkr',
        name: 'Al Habib PKR',
        type: 'BANK',
        currency: 'PKR',
        initialBalance: 10000,
        currentBalance: 10000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      },
      {
        id: 'cc-aed',
        name: 'ADCB Card',
        type: 'CREDIT_CARD',
        currency: 'AED',
        initialBalance: 0,
        currentBalance: 0,
        isCustodial: false,
        isKhumsExempt: true,
        country: 'AE'
      }
    ]);

    await db.transactions.bulkAdd([
      {
        id: 'tx-1',
        date: '2026-12-01',
        type: 'TRANSFER',
        amount: 200,
        currency: 'AED',
        convertedAmountPKR: 15000,
        fxRateUsed: 75,
        category: 'Transfer',
        sourceAccountId: 'acc-aed',
        destinationAccountId: 'acc-pkr',
        destinationAmount: 15100, // Custom manual FX amount
        status: 'CONFIRMED'
      },
      {
        id: 'tx-2',
        date: '2026-12-01',
        type: 'CREDIT_CARD_SWIPE',
        amount: 150,
        currency: 'AED',
        convertedAmountPKR: 11250,
        fxRateUsed: 75,
        category: 'Grocery',
        sourceAccountId: 'cc-aed',
        status: 'CONFIRMED'
      },
      {
        id: 'tx-3',
        date: '2026-12-01',
        type: 'CREDIT_CARD_PAYMENT',
        amount: 100,
        currency: 'AED',
        convertedAmountPKR: 7500,
        fxRateUsed: 75,
        category: 'Bank & Fees',
        sourceAccountId: 'acc-aed',
        destinationAccountId: 'cc-aed',
        destinationAmount: 100,
        status: 'CONFIRMED'
      }
    ]);

    await recalculateAllAccountBalances();

    const aed = await db.accounts.get('acc-aed');
    const pkr = await db.accounts.get('acc-pkr');
    const cc = await db.accounts.get('cc-aed');

    expect(aed?.currentBalance).toBe(700); // 1000 - 200 - 100
    expect(pkr?.currentBalance).toBe(25100); // 10000 + 15100
    expect(cc?.currentBalance).toBe(50); // 0 + 150 swipe - 100 payment (plus=pending, minus=favor)
  });

  it('reduces CC pending balance on payment (Switch 6 - 10 = -4, Amazon 76.83 - 76.83 = 0)', async () => {
    await db.accounts.bulkAdd([
      {
        id: 'adcb-aed',
        name: 'ADCB',
        type: 'BANK',
        currency: 'AED',
        initialBalance: 1000,
        currentBalance: 1000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'e-islamic-aed',
        name: 'Emirates Islamic Switch Cashback',
        type: 'CREDIT_CARD',
        currency: 'AED',
        initialBalance: 6,
        currentBalance: 6,
        isCustodial: false,
        isKhumsExempt: true,
        country: 'AE'
      },
      {
        id: 'e-islamic-amazon-aed',
        name: 'Emirates Islamic Amazon',
        type: 'CREDIT_CARD',
        currency: 'AED',
        initialBalance: 76.83,
        currentBalance: 76.83,
        isCustodial: false,
        isKhumsExempt: true,
        country: 'AE'
      }
    ]);

    await db.transactions.bulkAdd([
      {
        id: 'tx-pay-switch',
        date: '2026-12-02',
        type: 'CREDIT_CARD_PAYMENT',
        amount: 10,
        currency: 'AED',
        convertedAmountPKR: 752.5,
        fxRateUsed: 75.25,
        category: 'Credit Card Bill',
        sourceAccountId: 'adcb-aed',
        destinationAccountId: 'e-islamic-aed',
        destinationAmount: 10,
        status: 'CONFIRMED'
      },
      {
        id: 'tx-pay-amazon',
        date: '2026-12-02',
        type: 'CREDIT_CARD_PAYMENT',
        amount: 76.83,
        currency: 'AED',
        convertedAmountPKR: 5781.46,
        fxRateUsed: 75.25,
        category: 'Credit Card Bill',
        sourceAccountId: 'adcb-aed',
        destinationAccountId: 'e-islamic-amazon-aed',
        destinationAmount: 76.83,
        status: 'CONFIRMED'
      }
    ]);

    await recalculateAllAccountBalances();

    const adcb = await db.accounts.get('adcb-aed');
    const switchCard = await db.accounts.get('e-islamic-aed');
    const amazonCard = await db.accounts.get('e-islamic-amazon-aed');

    expect(adcb?.currentBalance).toBe(913.17);
    expect(switchCard?.currentBalance).toBe(-4);
    expect(amazonCard?.currentBalance).toBe(0);
  });

  it('enforces reference counting and reassigns categories & accounts before delete', async () => {
    await db.accounts.bulkAdd([
      {
        id: 'old-bank',
        name: 'Old Bank',
        type: 'BANK',
        currency: 'PKR',
        initialBalance: 5000,
        currentBalance: 5000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      },
      {
        id: 'new-bank',
        name: 'New Bank',
        type: 'BANK',
        currency: 'PKR',
        initialBalance: 1000,
        currentBalance: 1000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      }
    ]);

    await db.transactions.add({
      id: 'tx-cat-1',
      date: '2026-12-01',
      type: 'EXPENSE',
      amount: 500,
      currency: 'PKR',
      convertedAmountPKR: 500,
      fxRateUsed: 1,
      category: 'Eat-Out',
      sourceAccountId: 'old-bank',
      status: 'CONFIRMED'
    });

    const catRefs = await countCategoryReferences('Eat-Out', 'EXPENSE');
    expect(catRefs.total).toBe(1);

    await reassignCategory('Eat-Out', 'Food & Dining', 'EXPENSE');
    const updatedTx = await db.transactions.get('tx-cat-1');
    expect(updatedTx?.category).toBe('Food & Dining');

    const accRefs = await countAccountReferences('old-bank');
    expect(accRefs.total).toBe(1);

    await reassignAccountAndDelete('old-bank', 'new-bank');
    expect(await db.accounts.get('old-bank')).toBeUndefined();
    const movedTx = await db.transactions.get('tx-cat-1');
    expect(movedTx?.sourceAccountId).toBe('new-bank');
    const newBank = await db.accounts.get('new-bank');
    expect(newBank?.currentBalance).toBe(500); // 1000 - 500
  });

  it('computes Khums payable and remaining accurately', () => {
    const snap: KhumsSnapshot = {
      year: 2026,
      cutoffDate: '2026-11-30',
      totalSavingsPKR: 1000000,
      priorYearKhumsedCapitalPKR: 500000,
      unusedConsumables20PctPKR: 0,
      newUnusedItems25PctPKR: 0,
      loansGivenReceivablesPKR: 0,
      wifeAndCustodialSubtractPKR: 0,
      pendingLiabilitiesCCSubtractPKR: 0,
      netKhumsableAmountPKR: 500000,
      khumsCalculated20PctPKR: 100000,
      extraVoluntaryPKR: 0,
      khumsPayablePKR: 100000,
      khumsPaidPKR: 25000,
      isLocked: false
    };
    expect(getKhumsPayablePKR(snap)).toBe(100000); // 20% of 500,000 surplus
    expect(getKhumsRemainingPKR(snap)).toBe(75000);
  });

  it('parses bank account last-4, available credit limit, and Khums SMS alerts', async () => {
    await db.card_mappings.add({
      id: 'card-2488',
      last4: '2488',
      entryType: 'BANK',
      cardName: 'Al Habib Savings PKR',
      currency: 'PKR',
      accountId: 'al-habib-pkr',
      updatedAt: '2026-12-01T00:00:00.000Z'
    });

    const res = await parseSMSMessage(
      'PKR 50,000 debited from Account 0024-xxxx-2488 for Khums payment on 01/12/2026'
    );
    expect(res.amount).toBe(50000);
    expect(res.currency).toBe('PKR');
    expect(res.cardLast4).toBe('2488');
    expect(res.isKhumsPayment).toBe(true);
  });

  it('converts currencies accurately via fxService', () => {
    const rates = [
      { currency: 'AED', baseCurrency: 'PKR' as const, liveRate: 75, spreadAdjustment: -1, effectiveRate: 74, snapshotRate: 74, updatedAt: '' },
      { currency: 'USD', baseCurrency: 'PKR' as const, liveRate: 278, spreadAdjustment: -1, effectiveRate: 277, snapshotRate: 277, updatedAt: '' }
    ];
    expect(getSyncFXRate('AED', rates)).toBe(74);
    expect(getSyncFXRate('AED', rates, 'LIVE_MID_MARKET')).toBe(75);
    expect(convertCurrencySync(100, 'AED', 'PKR', rates)).toBe(7400);
    expect(convertCurrencySync(27700, 'PKR', 'USD', rates)).toBe(100);
  });

  it('round-trips full JSON backup including cardMappings, appSettings, and receiptBlobs', async () => {
    await db.accounts.add({
      id: 'acc-1',
      name: 'Test Bank',
      type: 'BANK',
      currency: 'PKR',
      initialBalance: 1000,
      currentBalance: 1000,
      isCustodial: false,
      isKhumsExempt: false,
      country: 'PK'
    });
    await db.transactions.add({
      id: 'tx-b1',
      date: '2026-12-01',
      type: 'EXPENSE',
      amount: 100,
      currency: 'PKR',
      convertedAmountPKR: 100,
      fxRateUsed: 1,
      category: 'Grocery',
      sourceAccountId: 'acc-1',
      status: 'CONFIRMED'
    });
    await db.card_mappings.add({
      id: 'card-9999',
      last4: '9999',
      entryType: 'CARD',
      cardName: 'Test Card',
      currency: 'PKR',
      accountId: 'acc-1',
      updatedAt: '2026-12-01T00:00:00.000Z'
    });
    await db.app_settings.put({ key: 'test_setting', value: { ok: true } });

    const json = await exportJSONBackup();
    await db.accounts.clear();
    await db.transactions.clear();
    await db.card_mappings.clear();
    await db.app_settings.delete('test_setting');

    const res = await restoreJSONBackup(json);
    expect(res.success).toBe(true);
    expect((await db.accounts.get('acc-1'))?.name).toBe('Test Bank');
    expect((await db.card_mappings.get('card-9999'))?.last4).toBe('9999');
    expect((await db.app_settings.get('test_setting'))?.value).toEqual({ ok: true });
  });

  it('builds organized Google Sheet rows matching ORGANIZED_SHEET_HEADERS', () => {
    const accMap = new Map<string, string>([['acc-aed', 'Mashriq AED (AED)']]);
    const row = buildSheetRowForTransaction(
      {
        id: 'tx-sheet-1',
        date: '2026-12-01',
        type: 'EXPENSE',
        amount: 50,
        currency: 'AED',
        convertedAmountPKR: 3750,
        fxRateUsed: 75,
        category: 'Grocery',
        subCategory: 'Supermarket',
        merchantOrRecipient: 'Carrefour',
        paymentChannel: 'Credit Card',
        sourceAccountId: 'acc-aed',
        billingMonth: '2026-12',
        status: 'CONFIRMED'
      },
      accMap
    );
    expect(row.length).toBe(ORGANIZED_SHEET_HEADERS.length);
    expect(row[0]).toBe('2026-12-01');
    expect(row[2]).toBe('Grocery');
    expect(row[3]).toBe('Supermarket');
    expect(row[16]).toBe('tx-sheet-1');
  });

  it('saves itemizedList and attachments via adjustAccountBalance', async () => {
    await db.accounts.add({
      id: 'acc-att-1',
      name: 'ADCB AED',
      type: 'BANK',
      currency: 'AED',
      initialBalance: 1000,
      currentBalance: 1000,
      isCustodial: false,
      isKhumsExempt: false,
      country: 'AE'
    });

    const res = await adjustAccountBalance({
      accountId: 'acc-att-1',
      amount: 120,
      inputCurrency: 'AED',
      mode: 'SUBTRACT',
      category: 'Grocery',
      note: 'Carrefour',
      itemizedList: 'Milk, Bread, Eggs',
      attachments: [{ id: 'att-1', name: 'bill.pdf', mimeType: 'application/pdf', size: 1024 }]
    });

    expect(res.newBalance).toBe(880);
    expect(res.transaction?.itemizedList).toBe('Milk, Bread, Eggs');
    expect(res.transaction?.attachments?.[0]?.name).toBe('bill.pdf');
    expect(res.transaction?.receiptBlobId).toBe('att-1');
  });

  it('blocks OTP messages and extracts AED credit card available limit from SMS', async () => {
    const otpRes = await parseSMSMessage(
      'Your OTP for transaction is 482910. Do not share with anyone.'
    );
    expect(otpRes.isOTPBlocked).toBe(true);

    const ccRes = await parseSMSMessage(
      'AED 125.00 spent on Credit Card **4805 at CARREFOUR. Available limit AED 14,500.00'
    );
    expect(ccRes.isOTPBlocked).toBe(false);
    expect(ccRes.amount).toBe(125);
    expect(ccRes.currency).toBe('AED');
    expect(ccRes.cardLast4).toBe('4805');
    expect(ccRes.availableLimit).toBe(14500);
  });

  it('updates existing transaction when edited in Google Sheet by Tx ID (2-way sync)', async () => {
    await db.accounts.add({
      id: 'al-habib-pkr',
      name: 'Al Habib - Rs',
      type: 'BANK',
      currency: 'PKR',
      initialBalance: 10000,
      currentBalance: 10000,
      isCustodial: false,
      isKhumsExempt: false,
      country: 'PK'
    });
    await db.transactions.add({
      id: 'tx-sync-1',
      date: '2026-12-01',
      type: 'EXPENSE',
      amount: 500,
      currency: 'PKR',
      convertedAmountPKR: 500,
      fxRateUsed: 1,
      category: 'Grocery',
      merchantOrRecipient: 'Imtiaz',
      sourceAccountId: 'al-habib-pkr',
      status: 'CONFIRMED'
    });

    const res = await processGoogleSheetRows([
      ORGANIZED_SHEET_HEADERS,
      [
        '2026-12-01',
        'EXPENSE',
        'Food & Dining',
        'Restaurant',
        'Imtiaz Cafe',
        '',
        'Cash',
        'Al Habib - Rs (PKR)',
        '',
        750,
        'PKR',
        '',
        750,
        '2026-12',
        'No',
        'Updated in Sheet',
        'tx-sync-1'
      ]
    ]);

    expect(res.updatedCount).toBe(1);
    const updated = await db.transactions.get('tx-sync-1');
    expect(updated?.amount).toBe(750);
    expect(updated?.category).toBe('Food & Dining');
    expect(updated?.subCategory).toBe('Restaurant');
    const acc = await db.accounts.get('al-habib-pkr');
    expect(acc?.currentBalance).toBe(9250); // 10000 - 750
  });

  it('deletes existing transaction when marked [DELETED] in Google Sheet and runs 24h auto-backup', async () => {
    await db.accounts.add({
      id: 'al-habib-pkr',
      name: 'Al Habib - Rs',
      type: 'BANK',
      currency: 'PKR',
      initialBalance: 10000,
      currentBalance: 9500,
      isCustodial: false,
      isKhumsExempt: false,
      country: 'PK'
    });
    await db.transactions.add({
      id: 'tx-del-1',
      date: '2026-12-01',
      type: 'EXPENSE',
      amount: 500,
      currency: 'PKR',
      convertedAmountPKR: 500,
      fxRateUsed: 1,
      category: 'Grocery',
      merchantOrRecipient: 'Imtiaz',
      sourceAccountId: 'al-habib-pkr',
      status: 'CONFIRMED'
    });

    const delRes = await processGoogleSheetRows([
      ORGANIZED_SHEET_HEADERS,
      [
        '2026-12-01',
        'EXPENSE',
        'Grocery',
        '',
        'Imtiaz',
        '',
        'Cash',
        'Al Habib - Rs (PKR)',
        '',
        500,
        'PKR',
        '',
        500,
        '2026-12',
        'No',
        '[DELETED]',
        'tx-del-1'
      ]
    ]);
    expect(delRes.deletedCount).toBe(1);
    expect(await db.transactions.get('tx-del-1')).toBeUndefined();
    const accAfterDel = await db.accounts.get('al-habib-pkr');
    expect(accAfterDel?.currentBalance).toBe(10000);

    await db.app_settings.clear();
    const firstBackup = await runAutoBackupIfDue();
    expect(firstBackup.ran).toBe(true);
    const secondBackup = await runAutoBackupIfDue();
    expect(secondBackup.ran).toBe(false);
    const latest = await getLatestAutoBackup();
    expect(latest).not.toBeNull();
    expect(latest?.json).not.toContain('auto_backup_latest_json');
  });

  it('parses UAE bank transaction screenshot text accurately without picking Balance amount', () => {
    const sampleOcr = `12:50
Transaction details
Amount
Ð10,000.00
1 Dec 2026 7:58:40 AM
Success
Transaction description
PDC I/W CLEARING CHEQUE SAEED MOHAMMED ALI ALKAMDA
Balance amount
Ð22,260.72
Value date
01 Dec 2026
Ref / cheque number
28672931519
Product number
**** 0001`;

    const parsed = parseExtractedReceiptText(sampleOcr, 'LOCAL_OCR');
    expect(parsed.totalAmount).toBe(10000);
    expect(parsed.currency).toBe('AED');
    expect(parsed.date).toBe('2026-12-01');
    expect(parsed.merchant).toContain('PDC I/W CLEARING CHEQUE SAEED MOHAMMED ALI ALKAMDA');
    expect(parsed.billReferenceNumber).toBe('28672931519');
  });

  it('recognizes multiple freeform entries in parseBulkSMSMessages and maps Switch Cashback / Amazon cards', async () => {
    const bulk = await parseBulkSMSMessages(
      'Switch Cashback 110 AED groceries\nEmirates Islamic Amazon 76.83 AED shopping'
    );
    expect(bulk.length).toBe(2);
    expect(bulk[0].amount).toBe(110);
    expect(bulk[0].currency).toBe('AED');
    expect(bulk[0].inferredAccountId).toBe('e-islamic-aed');
    expect(bulk[1].amount).toBe(76.83);
    expect(bulk[1].inferredAccountId).toBe('e-islamic-amazon-aed');
  });

  it('includes POINTS in Khums, excludes TRANSIT/STORE_WALLET, and applies CC minus=favor / plus=pending', async () => {
    await db.accounts.bulkAdd([
      {
        id: 'bank-1',
        name: 'ADCB',
        type: 'BANK',
        currency: 'PKR',
        initialBalance: 100000,
        currentBalance: 100000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'points-1',
        name: 'ADCB TouchPoints',
        type: 'POINTS',
        currency: 'PKR',
        initialBalance: 5000,
        currentBalance: 5000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'transit-1',
        name: 'Nol Card',
        type: 'TRANSIT',
        currency: 'PKR',
        initialBalance: 2000,
        currentBalance: 2000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'store-1',
        name: 'Amazon Wallet',
        type: 'STORE_WALLET',
        currency: 'PKR',
        initialBalance: 3000,
        currentBalance: 3000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'cc-favor',
        name: 'Switch Cashback',
        type: 'CREDIT_CARD',
        currency: 'PKR',
        initialBalance: -10000,
        currentBalance: -10000,
        isCustodial: false,
        isKhumsExempt: true,
        country: 'AE'
      },
      {
        id: 'cc-owe',
        name: 'Amazon Card',
        type: 'CREDIT_CARD',
        currency: 'PKR',
        initialBalance: 1000,
        currentBalance: 1000,
        isCustodial: false,
        isKhumsExempt: true,
        country: 'AE'
      }
    ]);

    const snap = await generateKhumsDraftFromAccounts(2026);
    // Savings = 100000 (bank) + 5000 (points) + 10000 (cc-favor) = 115000
    // Liability = 1000 (cc-owe)
    expect(snap.totalSavingsPKR).toBe(115000);
    expect(snap.pendingLiabilitiesCCSubtractPKR).toBe(1000);
  });

  it('reconciles DEFAULT_ACCOUNTS across holding categories, currencies, and Khums benchmarks', () => {
    const breakdown = computePortfolioBalanceBreakdown(
      DEFAULT_ACCOUNTS,
      DEFAULT_FX_RATES,
      DEFAULT_LIQUID_CASH_CONFIG
    );
    const holdingTotals = computeHoldingCategoryTotals(DEFAULT_ACCOUNTS, DEFAULT_FX_RATES);
    const currencyTotals = computeCurrencyTotals(DEFAULT_ACCOUNTS, DEFAULT_FX_RATES);

    // 1. Cash in Wallet vs Cash at Home & Digital vs Store Wallets & Carrefour Share Points classification
    const walletCashAcc = DEFAULT_ACCOUNTS.find(a => a.id === 'cash-wallet-aed');
    const spentTodayAcc = DEFAULT_ACCOUNTS.find(a => a.id === 'spent-today-aed');
    const carrefourPointsAcc = DEFAULT_ACCOUNTS.find(a => a.id === 'carrefour-share-points-aed');
    expect(walletCashAcc && getHoldingCategory(walletCashAcc)).toBe('Cash in Wallet');
    expect(spentTodayAcc && getHoldingCategory(spentTodayAcc)).toBe('Cash in Wallet');
    expect(carrefourPointsAcc && getHoldingCategory(carrefourPointsAcc)).toBe('Points');

    // Legacy customCategoryLabel === 'Wallets' migration
    expect(
      getHoldingCategory({
        ...DEFAULT_ACCOUNTS[0],
        type: 'DIGITAL_WALLET',
        customCategoryLabel: 'Wallets'
      })
    ).toBe('Digital Wallets');
    expect(
      getHoldingCategory({
        ...DEFAULT_ACCOUNTS[0],
        type: 'STORE_WALLET',
        customCategoryLabel: 'Wallets'
      })
    ).toBe('Store Wallets');

    // 2. Sum of Net Worth holding categories (excluding Points, Store Wallets, Transit; negating Credit Card) === totalNetWorthPKR
    const excludedFromNetWorth = new Set(['Points', 'Store Wallets', 'Transit']);
    const holdingNetWorthSum = holdingTotals.reduce((sum, entry) => {
      if (excludedFromNetWorth.has(entry.category)) return sum;
      return sum + (entry.category === 'Credit Card' ? -entry.totalPKR : entry.totalPKR);
    }, 0);
    expect(Math.abs(holdingNetWorthSum - breakdown.totalNetWorthPKR)).toBeLessThan(0.05);

    // 3. Sum of currencyTotals.pkrEquiv === totalNetWorthPKR
    const currencyNetWorthSum = currencyTotals.reduce((sum, c) => sum + c.pkrEquiv, 0);
    expect(Math.abs(currencyNetWorthSum - breakdown.totalNetWorthPKR)).toBeLessThan(0.05);

    // 4. Exact expected totals for DEFAULT_ACCOUNTS
    expect(breakdown.totalNetWorthPKR).toBeCloseTo(22431093.61, 1);
    expect(breakdown.spendableCashPKR).toBeCloseTo(19931615.42, 1);
    expect(breakdown.ccCreditFavorPKR).toBeCloseTo(616055.2, 1);
    expect(breakdown.totalLiabilitiesPKR).toBe(0);
    expect(breakdown.pointsTotalPKR).toBeCloseTo(674893.17, 1);
    expect(breakdown.storeWalletsTotalPKR).toBeCloseTo(42553.87, 1);
    expect(breakdown.transitTotalPKR).toBeCloseTo(27161.49, 1);

    // 5. Khums 2026 locked benchmark check
    const snap2026 = HISTORICAL_KHUMS_SNAPSHOTS.find(s => s.year === 2026);
    expect(snap2026).toBeDefined();
    if (snap2026) {
      expect(getKhumsPayablePKR(snap2026)).toBeGreaterThan(0);
      expect(getKhumsRemainingPKR(snap2026)).toBe(
        Math.max(0, getKhumsPayablePKR(snap2026) - (snap2026.khumsPaidPKR || 0))
      );
    }
  });

  it('persists companyName, shareQuantity, and shareTicker when creating Company Shares', async () => {
    const created = await createNewAccount({
      name: 'Alec Holdings (Company Shares)',
      type: 'INVESTMENT',
      currency: 'AED',
      initialBalance: 755.08,
      companyName: 'Alec Holdings',
      shareQuantity: 2017,
      shareTicker: 'ALEC'
    });
    const fetched = await db.accounts.get(created.id);
    expect(fetched?.companyName).toBe('Alec Holdings');
    expect(fetched?.shareQuantity).toBe(2017);
    expect(fetched?.shareTicker).toBe('ALEC');
    expect(fetched?.currentBalance).toBe(755.08);
  });

  it('blocks sample/pre-baseline rows and flags POINTS misuse & Slip vs Paid variance in syncGuard', () => {
    const sampleCheck = validateTransactionSafeguard(
      {
        id: 't-sample',
        date: '2026-12-02',
        type: 'EXPENSE',
        amount: 4850,
        currency: 'PKR',
        convertedAmountPKR: 4850,
        fxRateUsed: 1,
        category: 'Grocery',
        merchantOrRecipient: 'Imtiaz Super Market',
        description: 'Invoice Ref: INV-882194',
        status: 'CONFIRMED'
      },
      [],
      DEFAULT_ACCOUNTS,
      { enforceBaselineCutoff: true }
    );
    expect(sampleCheck.allow).toBe(false);

    const preBaselineCheck = validateTransactionSafeguard(
      {
        id: 't-old',
        date: '2026-11-25',
        type: 'EXPENSE',
        amount: 100,
        currency: 'AED',
        convertedAmountPKR: 7525,
        fxRateUsed: 75.25,
        category: 'Food & Dining',
        merchantOrRecipient: 'Old Cafe',
        status: 'CONFIRMED'
      },
      [],
      DEFAULT_ACCOUNTS,
      { enforceBaselineCutoff: true }
    );
    expect(preBaselineCheck.allow).toBe(false);

    const varianceAndPointsCheck = validateTransactionSafeguard(
      {
        id: 't-nayab',
        date: '2026-12-01',
        type: 'CREDIT_CARD_SWIPE',
        amount: 110,
        receiptAmount: 102,
        currency: 'AED',
        convertedAmountPKR: 8277.5,
        fxRateUsed: 75.25,
        category: 'Food & Dining',
        merchantOrRecipient: 'Nayab Handi',
        sourceAccountId: 'endb-share-cashback-aed',
        status: 'CONFIRMED'
      },
      [],
      DEFAULT_ACCOUNTS
    );
    expect(varianceAndPointsCheck.allow).toBe(true);
    expect(varianceAndPointsCheck.warnings.some(w => w.includes('POINTS'))).toBe(true);
    expect(varianceAndPointsCheck.warnings.some(w => w.includes('Slip 102 vs Paid 110'))).toBe(true);
  });

  it('detects sample contamination in runInAppIntegrityCheck and repairs it via runIntegrityAutoRepair', async () => {
    await db.accounts.bulkAdd(DEFAULT_ACCOUNTS);
    await db.fx_rates.bulkPut(DEFAULT_FX_RATES);
    await db.khums_snapshots.bulkPut(HISTORICAL_KHUMS_SNAPSHOTS);
    await db.transactions.add({
      id: 'bad-sample-tx',
      date: '2026-12-02',
      type: 'EXPENSE',
      amount: 4850,
      currency: 'PKR',
      convertedAmountPKR: 4850,
      fxRateUsed: 1,
      category: 'Grocery',
      merchantOrRecipient: 'Imtiaz Super Market',
      description: 'Invoice Ref: INV-882194',
      sourceAccountId: 'al-habib-pkr',
      status: 'CONFIRMED'
    });

    const initialReport = await runInAppIntegrityCheck();
    const contam = initialReport.checks.find(c => c.id === 'contamination_scan');
    expect(contam?.status).toBe('FAIL');

    const repaired = await runIntegrityAutoRepair();
    expect(repaired.fixedCount).toBeGreaterThanOrEqual(1);
    const contamAfter = repaired.report.checks.find(c => c.id === 'contamination_scan');
    expect(contamAfter?.status).toBe('PASS');
  });

  it('round-trips transactionTime & receiptAmount in Google Sheet sync and sorts by date+time', async () => {
    const { compareTransactionsDateTimeDesc } = await import('../../utils/formatters');
    await db.accounts.bulkAdd(DEFAULT_ACCOUNTS);
    await db.fx_rates.bulkPut(DEFAULT_FX_RATES);

    const txEarly = {
      id: 'tx-time-early',
      date: '2026-12-02',
      transactionTime: '09:15',
      type: 'EXPENSE' as const,
      amount: 110,
      currency: 'AED',
      convertedAmountPKR: 8277.5,
      fxRateUsed: 75.25,
      category: 'Food & Dining',
      merchantOrRecipient: 'Nayab Handi',
      sourceAccountId: 'endb-share-card-aed',
      receiptAmount: 102,
      tipOrExtraAmount: 8,
      status: 'CONFIRMED' as const
    };
    const txLate = {
      id: 'tx-time-late',
      date: '2026-12-02',
      transactionTime: '18:45',
      type: 'EXPENSE' as const,
      amount: 200000,
      currency: 'PKR',
      convertedAmountPKR: 200000,
      fxRateUsed: 1,
      category: 'Khums',
      merchantOrRecipient: 'Noor Ali',
      sourceAccountId: 'mashriq-rs-pkr',
      status: 'CONFIRMED' as const
    };

    const sorted = [txEarly, txLate].sort(compareTransactionsDateTimeDesc);
    expect(sorted[0].id).toBe('tx-time-late');
    expect(sorted[1].id).toBe('tx-time-early');

    const accMap = new Map(DEFAULT_ACCOUNTS.map(a => [a.id, a.name]));
    const row = buildSheetRowForTransaction(txEarly, accMap);
    const pullRes = await processGoogleSheetRows([ORGANIZED_SHEET_HEADERS, row]);
    expect(pullRes.importedCount).toBe(1);

    const saved = await db.transactions.get('tx-time-early');
    expect(saved?.transactionTime).toBe('09:15');
    expect(saved?.receiptAmount).toBe(102);
    expect(saved?.tipOrExtraAmount).toBe(8);
  });

  it('auto-detects Loan Repaid from credited SMS and settles Loan -> Bank balances toward 0', async () => {
    await db.accounts.bulkAdd([
      {
        id: 'al-habib-pkr',
        name: 'Al Habib - Rs',
        type: 'BANK',
        currency: 'PKR',
        initialBalance: 10000,
        currentBalance: 10000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      },
      {
        id: 'qaim-loan-pkr',
        name: 'Qaim Loan',
        type: 'LOAN_RECEIVABLE',
        currency: 'PKR',
        initialBalance: 5000,
        currentBalance: 5000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      }
    ]);

    const accounts = await db.accounts.toArray();
    const parsed = await parseSMSMessage(
      '8810: Dear Customer, your BAHL A/C **3013 has been credited with Rs 2000.00 from Qaim at 14:20',
      accounts
    );
    expect(parsed.direction).toBe('TRANSFER');
    expect(parsed.category).toBe('Loan');
    expect(parsed.subCategory).toBe('Loan Repayment');
    expect(parsed.inferredAccountId).toBe('qaim-loan-pkr');
    expect(parsed.destinationAccountId).toBe('al-habib-pkr');
    expect(parsed.transactionTime).toBe('14:20');

    await db.transactions.add({
      id: 'loan-repay-1',
      date: parsed.date,
      transactionTime: parsed.transactionTime,
      type: 'TRANSFER',
      amount: 2000,
      currency: 'PKR',
      convertedAmountPKR: 2000,
      fxRateUsed: 1,
      category: 'Loan',
      subCategory: 'Loan Repayment',
      subBeneficiary: 'Qaim',
      merchantOrRecipient: parsed.merchantOrRecipient,
      sourceAccountId: parsed.inferredAccountId,
      destinationAccountId: parsed.destinationAccountId,
      status: 'CONFIRMED'
    });
    await recalculateAllAccountBalances();

    const bankAfter = await db.accounts.get('al-habib-pkr');
    const loanAfter = await db.accounts.get('qaim-loan-pkr');
    expect(bankAfter?.currentBalance).toBe(12000);
    expect(loanAfter?.currentBalance).toBe(3000);

    // Give Loan without a person name (General Loan account)
    await db.accounts.add({
      id: 'general-loan-pkr',
      name: 'General Loan (PKR)',
      type: 'LOAN_RECEIVABLE',
      currency: 'PKR',
      initialBalance: 0,
      currentBalance: 0,
      isCustodial: false,
      isKhumsExempt: false,
      country: 'PK'
    });
    await db.transactions.add({
      id: 'give-loan-1',
      date: '2026-12-02',
      type: 'TRANSFER',
      amount: 3000,
      currency: 'PKR',
      convertedAmountPKR: 3000,
      fxRateUsed: 1,
      category: 'Loan',
      subCategory: 'Loan Given',
      merchantOrRecipient: 'Loan Given: Bank Al Habib → General Loan (PKR)',
      sourceAccountId: 'al-habib-pkr',
      destinationAccountId: 'general-loan-pkr',
      status: 'CONFIRMED'
    });
    await recalculateAllAccountBalances();

    const bankAfterGive = await db.accounts.get('al-habib-pkr');
    const generalLoanAfter = await db.accounts.get('general-loan-pkr');
    expect(bankAfterGive?.currentBalance).toBe(9000);
    expect(generalLoanAfter?.currentBalance).toBe(3000);
  });

  it('restores full custom experience on fresh install via JSON backup and converts Apps Script UTC dates on Sheet pull', async () => {
    const { exportJSONBackup, restoreJSONBackup } = await import('../excelHealer');
    await db.accounts.bulkAdd(DEFAULT_ACCOUNTS);
    await db.fx_rates.bulkPut(DEFAULT_FX_RATES);
    await db.khums_snapshots.bulkPut(HISTORICAL_KHUMS_SNAPSHOTS);
    await db.card_mappings.add({
      id: 'map-3013',
      last4: '3013',
      cardName: 'Al Habib - Rs',
      cardKind: 'DEBIT',
      entryType: 'BANK',
      accountId: 'al-habib-pkr',
      currency: 'PKR',
      updatedAt: new Date().toISOString()
    });
    await db.transactions.add({
      id: 'custom-tx-1',
      date: '2026-12-01',
      transactionTime: '13:58',
      type: 'CREDIT_CARD_SWIPE',
      amount: 110,
      currency: 'AED',
      convertedAmountPKR: 8277.5,
      fxRateUsed: 75.25,
      category: 'Food & Dining',
      merchantOrRecipient: 'Nayab Handi',
      sourceAccountId: 'endb-share-card-aed',
      receiptAmount: 102,
      tipOrExtraAmount: 8,
      status: 'CONFIRMED'
    });

    const backupJson = await exportJSONBackup();

    // Simulate clean uninstall + reinstall (wipe all tables)
    await Promise.all([
      db.accounts.clear(),
      db.transactions.clear(),
      db.card_mappings.clear(),
      db.khums_snapshots.clear(),
      db.fx_rates.clear()
    ]);

    const restored = await restoreJSONBackup(backupJson);
    expect(restored.success).toBe(true);
    const restoredTx = await db.transactions.get('custom-tx-1');
    expect(restoredTx?.transactionTime).toBe('13:58');
    expect(restoredTx?.receiptAmount).toBe(102);
    expect(restoredTx?.tipOrExtraAmount).toBe(8);
    expect((await db.card_mappings.toArray()).length).toBe(1);
    expect((await db.accounts.toArray()).length).toBe(DEFAULT_ACCOUNTS.length);

    // Also verify fresh-install Google Sheet pull parses Apps Script UTC ISO dates (2026-11-30T20:00:00.000Z -> local 2026-12-01 in +04:00)
    await db.transactions.clear();
    const appsScriptRow = [
      '2026-11-30T20:00:00.000Z',
      'EXPENSE',
      'Rent & Housing',
      '',
      'Saeed Alkamda',
      '',
      'Cheque',
      'ADCB (AED)',
      '',
      10000,
      'AED',
      '',
      752500,
      '2026-11-30T20:00:00.000Z',
      'No',
      'Rent Dec 1',
      'sheet-rent-dec1',
      '10:00',
      ''
    ];
    const pullRes = await processGoogleSheetRows([ORGANIZED_SHEET_HEADERS, appsScriptRow]);
    expect(pullRes.importedCount).toBe(1);
    const pulledTx = await db.transactions.get('sheet-rent-dec1');
    expect((pulledTx?.date || '') >= '2026-11-30').toBe(true);
    expect(pulledTx?.transactionTime).toBe('10:00');
  });

  it('handles Give Loan & Loan Repaid edge cases: Liquid vs Net Worth, cross-currency, subBeneficiary, Sheet round-trip, and deletion rollback', async () => {
    const { computePortfolioBalanceBreakdown } = await import('../portfolioMath');
    const { DEFAULT_LIQUID_CASH_CONFIG } = await import('../categoryService');
    const liquidConfig = DEFAULT_LIQUID_CASH_CONFIG;
    await db.accounts.bulkAdd([
      {
        id: 'adcb-aed',
        name: 'ADCB (AED)',
        type: 'BANK',
        currency: 'AED',
        initialBalance: 1000,
        currentBalance: 1000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'bank-pkr',
        name: 'Bank Al Habib',
        type: 'BANK',
        currency: 'PKR',
        initialBalance: 50000,
        currentBalance: 50000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      },
      {
        id: 'general-loan-pkr',
        name: 'General Loan (PKR)',
        type: 'LOAN_RECEIVABLE',
        currency: 'PKR',
        initialBalance: 0,
        currentBalance: 0,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      }
    ]);
    await db.fx_rates.bulkPut(DEFAULT_FX_RATES);
    const { getSyncFXRate } = await import('../fxService');
    const fxRates = await db.fx_rates.toArray();
    const aedRate = getSyncFXRate('AED', fxRates);
    const expectedBaseline = 1000 * aedRate + 50000;
    const baselinePortfolio = computePortfolioBalanceBreakdown(
      await db.accounts.toArray(),
      fxRates,
      liquidConfig
    );
    expect(baselinePortfolio.spendableCashPKR).toBe(expectedBaseline);
    expect(baselinePortfolio.totalNetWorthPKR).toBe(expectedBaseline);

    // 1. Give Loan (no person name) in PKR: 10,000 PKR from Bank -> General Loan
    await db.transactions.add({
      id: 'loan-give-nameless',
      date: '2026-12-02',
      type: 'TRANSFER',
      amount: 10000,
      currency: 'PKR',
      convertedAmountPKR: 10000,
      fxRateUsed: 1,
      category: 'Loan',
      subCategory: 'Loan Given',
      merchantOrRecipient: 'Loan Given: Bank Al Habib → General Loan (PKR)',
      sourceAccountId: 'bank-pkr',
      destinationAccountId: 'general-loan-pkr',
      status: 'CONFIRMED'
    });

    // 2. Cross-currency Give Loan with subBeneficiary: 200 AED from ADCB -> 200 * aedRate PKR in General Loan
    const crossLoanPKR = Math.round(200 * aedRate);
    await db.transactions.add({
      id: 'loan-give-cross-fx',
      date: '2026-12-02',
      type: 'TRANSFER',
      amount: 200,
      currency: 'AED',
      convertedAmountPKR: crossLoanPKR,
      fxRateUsed: aedRate,
      category: 'Loan',
      subCategory: 'Loan Given',
      subBeneficiary: 'Ali',
      merchantOrRecipient: 'Loan Given: Ali',
      sourceAccountId: 'adcb-aed',
      destinationAccountId: 'general-loan-pkr',
      destinationAmount: crossLoanPKR,
      status: 'CONFIRMED'
    });

    await recalculateAllAccountBalances();

    expect((await db.accounts.get('bank-pkr'))?.currentBalance).toBe(40000);
    expect((await db.accounts.get('adcb-aed'))?.currentBalance).toBe(800);
    expect((await db.accounts.get('general-loan-pkr'))?.currentBalance).toBe(10000 + crossLoanPKR);

    // Liquid Cash drops by (10,000 + crossLoanPKR), while Total Net Worth remains unchanged!
    const afterGivePortfolio = computePortfolioBalanceBreakdown(
      await db.accounts.toArray(),
      fxRates,
      liquidConfig
    );
    expect(afterGivePortfolio.spendableCashPKR).toBe(expectedBaseline - 10000 - crossLoanPKR);
    expect(afterGivePortfolio.totalNetWorthPKR).toBe(expectedBaseline);

    // 3. Partial Loan Repayment: Ali repays crossLoanPKR into Bank Al Habib
    await db.transactions.add({
      id: 'loan-repay-partial',
      date: '2026-12-03',
      type: 'TRANSFER',
      amount: crossLoanPKR,
      currency: 'PKR',
      convertedAmountPKR: crossLoanPKR,
      fxRateUsed: 1,
      category: 'Loan',
      subCategory: 'Loan Repayment',
      subBeneficiary: 'Ali',
      merchantOrRecipient: 'Loan Repaid: Ali',
      sourceAccountId: 'general-loan-pkr',
      destinationAccountId: 'bank-pkr',
      status: 'CONFIRMED'
    });
    await recalculateAllAccountBalances();

    expect((await db.accounts.get('bank-pkr'))?.currentBalance).toBe(40000 + crossLoanPKR);
    expect((await db.accounts.get('general-loan-pkr'))?.currentBalance).toBe(10000);

    const afterRepayPortfolio = computePortfolioBalanceBreakdown(
      await db.accounts.toArray(),
      fxRates,
      liquidConfig
    );
    expect(afterRepayPortfolio.spendableCashPKR).toBe(expectedBaseline - 10000);
    expect(afterRepayPortfolio.totalNetWorthPKR).toBe(expectedBaseline);

    // 4. Google Sheet export -> re-import preserves Loan category, subCategory, and subBeneficiary
    const accMap = new Map((await db.accounts.toArray()).map(a => [a.id, a.name]));
    const txsSnap = await db.transactions.toArray();
    const sheetRows = [
      ORGANIZED_SHEET_HEADERS,
      ...txsSnap.map(t => buildSheetRowForTransaction(t, accMap))
    ];
    await db.transactions.clear();
    const reimport = await processGoogleSheetRows(sheetRows);
    expect(reimport.importedCount).toBe(3);

    const reimportedCross = await db.transactions.get('loan-give-cross-fx');
    expect(reimportedCross?.category).toBe('Loan');
    expect(reimportedCross?.subCategory).toBe('Loan Given');
    expect(reimportedCross?.subBeneficiary).toBe('Ali');

    const reimportedRepay = await db.transactions.get('loan-repay-partial');
    expect(reimportedRepay?.category).toBe('Loan');
    expect(reimportedRepay?.subCategory).toBe('Loan Repayment');
    expect(reimportedRepay?.subBeneficiary).toBe('Ali');

    // 5. Deleting a Give Loan transaction rolls back balances cleanly
    await db.transactions.delete('loan-give-nameless');
    await recalculateAllAccountBalances();
    expect((await db.accounts.get('bank-pkr'))?.currentBalance).toBe(50000 + crossLoanPKR);
    expect((await db.accounts.get('general-loan-pkr'))?.currentBalance).toBe(0);
  });

  it('blocks promo/advertising SMS, merges duplicate SMS into one entry, and learns from dismissed templates', async () => {
    const store = new Map<string, string>();
    const prevLS = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear()
    };
    try {
      const { isPromotionalOrSpamSMS } = await import('../smsParser');
      const { stageParsedResults, removeStagedInboxItem, clearStagedInbox } = await import('../magicQueue');
      clearStagedInbox();

      expect(
        isPromotionalOrSpamSMS('Exclusive Offer! Get up to 50% off at Carrefour. Apply now! T&C apply')
      ).toBe(true);
      expect(
        isPromotionalOrSpamSMS('Your ADCB Card *4412 was debited for AED 120.00 at Carrefour')
      ).toBe(false);

      const promoParsed = await parseSMSMessage(
        'Exclusive Offer! Get up to 50% off on dining. Limited time offer. Apply now!',
        []
      );
      expect(promoParsed.isOTPBlocked).toBe(true);

      // Smart duplicate merge: two alerts on same date, currency, and amount -> 1 merged entry
      const first = await parseSMSMessage('Your Card was debited for AED 250.00 on 2026-12-03', []);
      const second = await parseSMSMessage('ADCB Purchase on Card *4412 for AED 250.00 at Lulu Hypermarket on 2026-12-03 14:10', []);
      const staged1 = stageParsedResults([first], 'AUTO_NOTIFICATION');
      expect(staged1.allStaged.length).toBe(1);
      const staged2 = stageParsedResults([second], 'MANUAL_PASTE');
      expect(staged2.allStaged.length).toBe(1);
      expect(staged2.allStaged[0].cardLast4).toBe('4412');
      expect(staged2.allStaged[0].transactionTime).toBe('14:10');

      // Historical deletion learning: dismissing same template twice auto-blocks 3rd
      removeStagedInboxItem(staged2.allStaged[0].id);
      const s1 = await parseSMSMessage('Alert: Promo voucher AED 15.00 credited to loyalty portal', []);
      const r1 = stageParsedResults([s1], 'AUTO_NOTIFICATION');
      if (r1.allStaged[0]) removeStagedInboxItem(r1.allStaged[0].id);
      const s2 = await parseSMSMessage('Alert: Promo voucher AED 25.00 credited to loyalty portal', []);
      const r2 = stageParsedResults([s2], 'AUTO_NOTIFICATION');
      if (r2.allStaged[0]) removeStagedInboxItem(r2.allStaged[0].id);
      const s3 = await parseSMSMessage('Alert: Promo voucher AED 35.00 credited to loyalty portal', []);
      const r3 = stageParsedResults([s3], 'AUTO_NOTIFICATION');
      expect(r3.added.length).toBe(0);
      clearStagedInbox();
    } finally {
      (globalThis as any).localStorage = prevLS;
    }
  });

  it('includes Etisalat Wallet, formats [CC] & sorts A-Z, and locks manual GBP Khums conversion', async () => {
    const { formatAccountDisplayName, sortAccountsAlphabetically } = await import('../accountDisplay');
    const { recordKhumsPayment } = await import('../khumsEngine');

    expect(DEFAULT_ACCOUNTS.some(a => a.id === 'etisalat-wallet-aed')).toBe(true);

    const sorted = sortAccountsAlphabetically([
      { name: 'Zain Wallet', type: 'DIGITAL_WALLET' },
      { name: 'Emirates NBD Main', type: 'CREDIT_CARD' },
      { name: 'ADCB Current Account', type: 'BANK' }
    ]);
    expect(sorted[0].name).toBe('ADCB Current Account');
    expect(formatAccountDisplayName(sorted[1])).toBe('Emirates NBD Main [CC]');

    await db.accounts.add({
      id: 'adcb-aed',
      name: 'ADCB (AED)',
      type: 'BANK',
      currency: 'AED',
      initialBalance: 5000,
      currentBalance: 5000,
      isCustodial: false,
      isKhumsExempt: false,
      country: 'AE'
    });
    await db.fx_rates.bulkPut(DEFAULT_FX_RATES);
    const res = await recordKhumsPayment({
      year: 2026,
      amount: 100,
      inputCurrency: 'GBP',
      accountId: 'adcb-aed',
      recipient: 'Al Qaim',
      date: '2026-12-03',
      overrideAmountPKR: 37500
    });
    expect(res.amountPKR).toBe(37500);
    const savedTx = (await db.transactions.toArray()).find(t => t.category === 'Khums');
    expect(savedTx?.fxLocked).toBe(true);
    expect(savedTx?.convertedAmountPKR).toBe(37500);
  });

  it('keeps manually locked PKR fixed while dynamically updating unlocked auto-converted transactions to live FX', async () => {
    const { getEffectiveTransactionPKR, getEffectiveTransactionInDisplayCurrency } = await import('../fxService');
    const updatedRates = DEFAULT_FX_RATES.map(r =>
      r.currency === 'GBP'
        ? { ...r, liveRate: 380, effectiveRate: 380, snapshotRate: 380 }
        : r.currency === 'AED'
        ? { ...r, liveRate: 75, effectiveRate: 75, snapshotRate: 75 }
        : r
    );

    const lockedTx = {
      amount: 100,
      currency: 'GBP' as const,
      convertedAmountPKR: 37500,
      fxLocked: true
    };
    const unlockedTx = {
      amount: 100,
      currency: 'GBP' as const,
      convertedAmountPKR: 36000,
      fxLocked: false
    };

    // Locked entry ignores GBP->PKR rate change (keeps 37,500 PKR), while converting to AED uses fixed 37,500 PKR
    expect(getEffectiveTransactionPKR(lockedTx, updatedRates)).toBe(37500);
    expect(getEffectiveTransactionInDisplayCurrency(lockedTx, 'GBP', updatedRates)).toBe(100);
    expect(getEffectiveTransactionInDisplayCurrency(lockedTx, 'AED', updatedRates)).toBe(500);

    // Unlocked entry dynamically updates to current live GBP->PKR rate (100 * 380 = 38,000 PKR)
    expect(getEffectiveTransactionPKR(unlockedTx, updatedRates)).toBe(38000);
  });

  it('computes effective display currency values across PKR, AED, and USD for locked, unlocked, and PKR-native entries', async () => {
    const { getEffectiveTransactionPKR, getEffectiveTransactionInDisplayCurrency } = await import('../fxService');
    const customRates = DEFAULT_FX_RATES.map(r =>
      r.currency === 'USD'
        ? { ...r, liveRate: 280, effectiveRate: 280, snapshotRate: 280 }
        : r.currency === 'AED'
        ? { ...r, liveRate: 76, effectiveRate: 76, snapshotRate: 76 }
        : r
    );

    // PKR-native entry: PKR stays exact, AED/USD convert live
    const pkrTx = { amount: 7600, currency: 'PKR' as const, convertedAmountPKR: 7600, fxLocked: false };
    expect(getEffectiveTransactionPKR(pkrTx, customRates)).toBe(7600);
    expect(getEffectiveTransactionInDisplayCurrency(pkrTx, 'AED', customRates)).toBe(100);

    // Manually locked USD entry (100 USD locked at 27500 PKR instead of live 28000): PKR stays 27500, AED uses 27500 / 76
    const lockedUsdTx = { amount: 100, currency: 'USD' as const, convertedAmountPKR: 27500, fxLocked: true };
    expect(getEffectiveTransactionPKR(lockedUsdTx, customRates)).toBe(27500);
    expect(getEffectiveTransactionInDisplayCurrency(lockedUsdTx, 'USD', customRates)).toBe(100);
    expect(getEffectiveTransactionInDisplayCurrency(lockedUsdTx, 'AED', customRates)).toBeCloseTo(27500 / 76, 2);

    // Unlocked USD entry dynamically uses live rate 280 -> 28000 PKR
    const unlockedUsdTx = { amount: 100, currency: 'USD' as const, convertedAmountPKR: 27500, fxLocked: false };
    expect(getEffectiveTransactionPKR(unlockedUsdTx, customRates)).toBe(28000);
  });

  it('respects SMS Inbox preferences (blockPromoSpam, mergeDuplicates) and clears learned dismissed patterns', async () => {
    const store = new Map<string, string>();
    const prevLS = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear()
    };
    try {
      const {
        getSMSInboxPreferences,
        saveSMSInboxPreferences,
        stageParsedResults,
        removeStagedInboxItem,
        getDismissedPatternCount,
        clearDismissedPatterns,
        clearStagedInbox
      } = await import('../magicQueue');

      clearStagedInbox();
      expect(getSMSInboxPreferences()).toEqual({
        blockPromoSpam: true,
        mergeDuplicates: true,
        smartDismissFeedback: true
      });

      // Disabling mergeDuplicates & smartDismissFeedback persists cleanly
      saveSMSInboxPreferences({
        blockPromoSpam: false,
        mergeDuplicates: false,
        smartDismissFeedback: false
      });
      expect(getSMSInboxPreferences().smartDismissFeedback).toBe(false);
      const first = await parseSMSMessage('Your Card was debited for AED 150.00 on 2026-12-03', []);
      const second = await parseSMSMessage('ADCB Purchase on Card *4412 for AED 150.00 at Carrefour on 2026-12-03 10:15', []);
      const staged = stageParsedResults([first, second], 'AUTO_NOTIFICATION');
      expect(staged.allStaged.length).toBe(2);

      // Marking 1 item as AD_SPAM immediately auto-blocks future matches of that template
      clearStagedInbox();
      saveSMSInboxPreferences({
        blockPromoSpam: true,
        mergeDuplicates: true,
        smartDismissFeedback: true
      });
      const ad1 = await parseSMSMessage('Alert: Special cashback AED 50.00 waiting in rewards portal', []);
      const adRes1 = stageParsedResults([ad1], 'AUTO_NOTIFICATION');
      expect(adRes1.added.length).toBe(1);
      removeStagedInboxItem(adRes1.added[0].id, 'AD_SPAM');
      const ad2 = await parseSMSMessage('Alert: Special cashback AED 75.00 waiting in rewards portal', []);
      const adRes2 = stageParsedResults([ad2], 'AUTO_NOTIFICATION');
      expect(adRes2.added.length).toBe(0);

      // Marking an item as DUPLICATE suppresses repeat alerts with the same date+currency+amount
      const dup1 = await parseSMSMessage('Your Card *4412 debited AED 320.00 at Spinneys on 2026-12-03', []);
      const dupRes1 = stageParsedResults([dup1], 'AUTO_NOTIFICATION');
      expect(dupRes1.added.length).toBe(1);
      removeStagedInboxItem(dupRes1.added[0].id, 'DUPLICATE');
      const dup2 = await parseSMSMessage('Purchase on Card *4412 for AED 320.00 on 2026-12-03', []);
      const dupRes2 = stageParsedResults([dup2], 'AUTO_NOTIFICATION');
      expect(dupRes2.added.length).toBe(0);

      // Dismissing same pattern twice as OTHER increments dismissed pattern count; clearing resets it
      clearStagedInbox();
      const p1 = await parseSMSMessage('Alert: Promo voucher AED 15.00 credited to loyalty portal', []);
      const r1 = stageParsedResults([p1], 'AUTO_NOTIFICATION');
      if (r1.allStaged[0]) removeStagedInboxItem(r1.allStaged[0].id, 'OTHER');
      const p2 = await parseSMSMessage('Alert: Promo voucher AED 25.00 credited to loyalty portal', []);
      const r2 = stageParsedResults([p2], 'AUTO_NOTIFICATION');
      if (r2.allStaged[0]) removeStagedInboxItem(r2.allStaged[0].id, 'OTHER');

      expect(getDismissedPatternCount()).toBeGreaterThanOrEqual(1);
      clearDismissedPatterns();
      expect(getDismissedPatternCount()).toBe(0);

      const p3 = await parseSMSMessage('Alert: Promo voucher AED 35.00 credited to loyalty portal', []);
      const r3 = stageParsedResults([p3], 'AUTO_NOTIFICATION');
      expect(r3.added.length).toBe(1);
      clearStagedInbox();
    } finally {
      (globalThis as any).localStorage = prevLS;
    }
  });

  it('creates new DIGITAL_WALLET / CREDIT_CARD accounts and formats [CC] & A-Z sorting consistently', async () => {
    const { formatAccountDisplayName, sortAccountsAlphabetically } = await import('../accountDisplay');

    const wallet = await createNewAccount({
      name: 'Etisalat Money Test',
      type: 'DIGITAL_WALLET',
      currency: 'AED',
      initialBalance: 500,
      country: 'AE'
    });
    const cc = await createNewAccount({
      name: 'ADCB Lulu',
      type: 'CREDIT_CARD',
      currency: 'AED',
      initialBalance: 0,
      country: 'AE',
      cardLast4: '9988'
    });
    const bank = await createNewAccount({
      name: 'ADCB Current Account',
      type: 'BANK',
      currency: 'AED',
      initialBalance: 1000,
      country: 'AE'
    });

    const sorted = sortAccountsAlphabetically([wallet, cc, bank]);
    expect(sorted.map(a => a.name)).toEqual([
      'ADCB Current Account',
      'ADCB Lulu',
      'Etisalat Money Test'
    ]);
    expect(formatAccountDisplayName(cc)).toBe('ADCB Lulu [CC]');
    expect(formatAccountDisplayName(wallet)).toBe('Etisalat Money Test');
  });

  it('handles cross-currency Transfer with manual Source Cost & Destination Credit without overwriting custom FX', async () => {
    await db.accounts.bulkAdd([
      {
        id: 'adcb-src',
        name: 'ADCB',
        type: 'BANK',
        currency: 'AED',
        initialBalance: 20000,
        currentBalance: 20000,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'AE'
      },
      {
        id: 'ezzat-loan-dst',
        name: 'Ezzat Loan',
        type: 'LOAN_RECEIVABLE',
        currency: 'PKR',
        initialBalance: 0,
        currentBalance: 0,
        isCustodial: false,
        isKhumsExempt: false,
        country: 'PK'
      }
    ]);

    await db.transactions.add({
      id: 'tx-manual-cross-transfer',
      date: '2026-12-03',
      type: 'TRANSFER',
      amount: 8545.18,
      currency: 'AED',
      convertedAmountPKR: 643025,
      fxRateUsed: 643025 / 8545.18,
      fxLocked: true,
      category: 'Transfer',
      sourceAccountId: 'adcb-src',
      destinationAccountId: 'ezzat-loan-dst',
      destinationAmount: 643025,
      status: 'CONFIRMED'
    });

    await recalculateAllAccountBalances();

    const src = await db.accounts.get('adcb-src');
    const dst = await db.accounts.get('ezzat-loan-dst');
    expect(src?.currentBalance).toBeCloseTo(20000 - 8545.18, 2);
    expect(dst?.currentBalance).toBe(643025);
  });

  it('round-trips encrypted .khumsvault, JSON with learned SMS rules, FX Locked Sheet sync, and rejects wrong passphrases / corrupt files', async () => {
    const store = new Map<string, string>();
    const prevLS = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear()
    };
    try {
      const { encryptBackupVault, decryptBackupVault } = await import('../cryptoSecurity');
      const { exportToExcelWorkbook } = await import('../excelHealer');

      await db.accounts.bulkAdd([
        {
          id: 'adcb-vault-aed',
          name: 'ADCB',
          type: 'BANK',
          currency: 'AED',
          initialBalance: 10000,
          currentBalance: 10000,
          isCustodial: false,
          isKhumsExempt: false,
          country: 'AE'
        }
      ]);
      await db.transactions.add({
        id: 'tx-vault-fx-locked',
        date: '2026-12-03',
        type: 'EXPENSE',
        amount: 100,
        currency: 'GBP',
        convertedAmountPKR: 37500,
        fxRateUsed: 375,
        fxLocked: true,
        category: 'Khums',
        merchantOrRecipient: 'Al Qaim',
        sourceAccountId: 'adcb-vault-aed',
        status: 'CONFIRMED'
      });

      store.set('SADA_HISAB_SMS_PREFS_V1', JSON.stringify({ blockPromoSpam: true, mergeDuplicates: true, smartDismissFeedback: false }));
      store.set('SADA_HISAB_DISMISSED_SMS_PATTERNS_V1', JSON.stringify({ 'exclusive offer # off': 2 }));

      // 1. JSON export & encrypted .khumsvault round-trip
      const json = await exportJSONBackup();
      const parsedJson = JSON.parse(json);
      expect(parsedJson.smsPreferences?.smartDismissFeedback).toBe(false);
      expect(parsedJson.learnedSmsPatterns?.['exclusive offer # off']).toBe(2);

      const encrypted = await encryptBackupVault(json, 'StrongPass!123');
      await expect(decryptBackupVault(encrypted, 'WrongPass')).rejects.toThrow();
      const decrypted = await decryptBackupVault(encrypted, 'StrongPass!123');

      // 2. Simulate fresh app install wipe + restore
      await db.accounts.clear();
      await db.transactions.clear();
      store.clear();

      // Corrupt restore fails safely without throwing
      const badRestore = await restoreJSONBackup('{"invalid": true}');
      expect(badRestore.success).toBe(false);

      const goodRestore = await restoreJSONBackup(decrypted);
      expect(goodRestore.success).toBe(true);

      const restoredTx = await db.transactions.get('tx-vault-fx-locked');
      expect(restoredTx?.fxLocked).toBe(true);
      expect(restoredTx?.convertedAmountPKR).toBe(37500);
      expect(JSON.parse(store.get('SADA_HISAB_SMS_PREFS_V1') || '{}').smartDismissFeedback).toBe(false);
      expect(JSON.parse(store.get('SADA_HISAB_DISMISSED_SMS_PATTERNS_V1') || '{}')['exclusive offer # off']).toBe(2);

      // 3. Google Sheet FX Locked column round-trip
      const accMap = new Map([['adcb-vault-aed', 'ADCB']]);
      const sheetRow = buildSheetRowForTransaction(restoredTx!, accMap);
      expect(sheetRow[ORGANIZED_SHEET_HEADERS.indexOf('FX Locked')]).toBe('Yes');

      await db.transactions.clear();
      await processGoogleSheetRows([ORGANIZED_SHEET_HEADERS, sheetRow]);
      const pulledTx = await db.transactions.get('tx-vault-fx-locked');
      expect(pulledTx?.fxLocked).toBe(true);
      expect(pulledTx?.convertedAmountPKR).toBe(37500);

      // 4. Clean Excel (.xlsx) workbook export produces non-empty Blob
      const xlsxBlob = await exportToExcelWorkbook();
      expect(xlsxBlob.size).toBeGreaterThan(1000);
    } finally {
      (globalThis as any).localStorage = prevLS;
    }
  });

  it('computes Khums with 30K household, copies 2026 extras to 2027, and updates remaining after payment', async () => {
    const { computeKhums, saveKhumsSnapshot, generateKhumsDraftFromAccounts, recordKhumsPayment } = await import('../khumsEngine');

    await db.khums_snapshots.clear();
    await db.accounts.add({
      id: 'adcb-khums-test',
      name: 'ADCB',
      type: 'BANK',
      currency: 'AED',
      initialBalance: 10000,
      currentBalance: 10000,
      isCustodial: false,
      isKhumsExempt: false,
      country: 'AE'
    });
    await db.fx_rates.bulkPut(DEFAULT_FX_RATES);

    const snap2026 = computeKhums({
      year: 2026,
      cutoffDate: '2026-11-30',
      totalSavingsPKR: 22634447,
      unusedConsumables20PctPKR: 10000,
      newUnusedItems25PctPKR: 20000,
      householdLeftPKR: 30000,
      loansGivenReceivablesPKR: 0,
      wifeAndCustodialSubtractPKR: 0,
      pendingLiabilitiesCCSubtractPKR: 0,
      priorYearKhumsedCapitalPKR: 14242905.16,
      extraVoluntaryPKR: 5000,
      roundUpToNearestPKR: 10000,
      khumsPaidPKR: 0,
      isLocked: true
    });
    expect(snap2026.householdLeftPKR).toBe(30000);
    expect(snap2026.khumsPayablePKR).toBe(1700000);
    await saveKhumsSnapshot(snap2026);

    // 2027 inherits all 2026 extras automatically when not yet customized
    const draft2027 = await generateKhumsDraftFromAccounts(2027, false);
    expect(draft2027.unusedConsumables20PctPKR).toBe(10000);
    expect(draft2027.newUnusedItems25PctPKR).toBe(20000);
    expect(draft2027.householdLeftPKR).toBe(30000);
    expect(draft2027.extraVoluntaryPKR).toBe(5000);
    expect(draft2027.roundUpToNearestPKR).toBe(10000);

    // Paying Rs 200,000 toward 2026 reduces remaining Khums from 1,700,000 to 1,500,000
    await recordKhumsPayment({
      year: 2026,
      amount: 200000,
      inputCurrency: 'PKR',
      accountId: 'adcb-khums-test',
      recipient: 'Al Qaim',
      date: '2026-12-05'
    });
    const updated2026 = await db.khums_snapshots.where('year').equals(2026).first();
    expect(updated2026?.khumsPaidPKR).toBe(200000);
    expect(getKhumsRemainingPKR(updated2026!)).toBe(1500000);
  });

  it('reconciles Khums paid transactions to mark fully paid 2026 Khums as Cleared (0 remaining)', async () => {
    const {
      computeKhums,
      saveKhumsSnapshot,
      getKhumsTransactionsTotalPKR,
      syncKhumsRolloverIfNeeded
    } = await import('../khumsEngine');

    await db.khums_snapshots.clear();
    await db.transactions.clear();

    // Seed 2026 snapshot with khumsPaidPKR stale at 400,000 while payable is 1,700,000
    const snap2026 = computeKhums({
      year: 2026,
      cutoffDate: '2026-11-30',
      totalSavingsPKR: 22634447,
      unusedConsumables20PctPKR: 10000,
      newUnusedItems25PctPKR: 20000,
      householdLeftPKR: 30000,
      loansGivenReceivablesPKR: 0,
      wifeAndCustodialSubtractPKR: 0,
      pendingLiabilitiesCCSubtractPKR: 0,
      priorYearKhumsedCapitalPKR: 14242905.16,
      extraVoluntaryPKR: 5000,
      roundUpToNearestPKR: 10000,
      khumsPaidPKR: 400000,
      isLocked: true
    });
    await saveKhumsSnapshot(snap2026);

    // Ledger has full 1,700,000 PKR paid across 2026 Khums transactions (including Dec 2026 without khumsCycleYear)
    await db.transactions.bulkAdd([
      {
        id: 'khums-tx-1',
        date: '2026-12-01',
        billingMonth: '2026',
        type: 'EXPENSE',
        amount: 200000,
        currency: 'PKR',
        convertedAmountPKR: 200000,
        fxRateUsed: 1,
        category: 'Khums',
        isKhumsPayment: true,
        khumsCycleYear: 2026,
        status: 'CONFIRMED'
      },
      {
        id: 'khums-tx-2',
        date: '2026-12-02',
        billingMonth: '2026-12',
        type: 'EXPENSE',
        amount: 1500000,
        currency: 'PKR',
        convertedAmountPKR: 1500000,
        fxRateUsed: 1,
        category: 'Khums',
        status: 'CONFIRMED'
      },
      {
        id: 'khums-tx-2027',
        date: '2027-01-05',
        billingMonth: '2027',
        type: 'EXPENSE',
        amount: 50000,
        currency: 'PKR',
        convertedAmountPKR: 50000,
        fxRateUsed: 1,
        category: 'Khums',
        isKhumsPayment: true,
        khumsCycleYear: 2027,
        status: 'CONFIRMED'
      }
    ]);

    const allTxs = await db.transactions.toArray();
    expect(getKhumsTransactionsTotalPKR(allTxs, 2026)).toBe(1700000);
    expect(getKhumsTransactionsTotalPKR(allTxs, 2027)).toBe(50000);

    await syncKhumsRolloverIfNeeded();

    const reconciled2026 = await db.khums_snapshots.where('year').equals(2026).first();
    expect(reconciled2026?.khumsPaidPKR).toBe(1700000);
    expect(getKhumsRemainingPKR(reconciled2026!)).toBe(0);
  });

  it('defaults Khums feature toggle OFF and schedules 2-week periodic Khums reminders before Nov 30, 2027', async () => {
    const store = new Map<string, string>();
    const prevLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage: Partial<Storage> }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      }
    };

    try {
      const { getFeatureRegistryState, setFeatureEnabled } = await import('../featureFlags');
      const { buildKhumsPreCutoffReminders } = await import('../platformBridge');

      const initial = getFeatureRegistryState();
      expect(initial.khums.enabled).toBe(false);

      const enabledState = setFeatureEnabled('khums', true);
      expect(enabledState.khums.enabled).toBe(true);

      // On Dec 5, 2026, next Khums cutoff is Nov 30, 2027 with 2-week periodic reminders starting Nov 16, 2027
      const { targetYear, reminders } = buildKhumsPreCutoffReminders(new Date(2026, 11, 5, 10, 0, 0));
      expect(targetYear).toBe(2027);
      expect(reminders.length).toBe(6);
      expect(reminders[0].at.getFullYear()).toBe(2027);
      expect(reminders[0].at.getMonth()).toBe(10); // Nov (0-indexed)
      expect(reminders[0].at.getDate()).toBe(16); // 14 days before Nov 30
      expect(reminders[reminders.length - 1].at.getDate()).toBe(30);
    } finally {
      if (prevLocalStorage) {
        (globalThis as { localStorage?: Storage }).localStorage = prevLocalStorage;
      } else {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      }
    }
  });
});
