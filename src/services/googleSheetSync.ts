/**
 * Google Sheet Two-Way Live Sync Service for Sada Hisab
 *
 * Linked Sheet: https://docs.google.com/spreadsheets/d/1UybhQ6dyrudvKTqgGF7yXy2Y8m6XILTNRJus5r-leUQ
 */

import { db, recalculateAllAccountBalances } from '../db/db';
import { Transaction, Account, Sponsorship, LoanRecord, KhumsSnapshot, Currency, TransactionType } from '../types';
import { checkExactDuplicate, checkFuzzyDuplicate } from './deduplicationEngine';
import { convertToPKR, convertCurrencySync, getSyncFXRate } from './fxService';
import { loadCategoryBudgets } from './categoryService';
import { getKhumsPayablePKR, getKhumsRemainingPKR } from './khumsEngine';
import { buildTransactionFingerprint } from './transactionLifecycle';
import { validateTransactionSafeguard, pushAppNotification } from './syncGuard';
import {
  createSadaHisabGoogleSheet,
  getCachedSheetsAccessToken,
  getSavedGoogleOAuthClientId,
  pullRowsViaSheetsRestApi,
  requestGSheetsToken,
  syncTabsViaSheetsRestApi
} from './googleDriveSync';
import { getLocalISODate, getLocalYearMonth, compareTransactionsDateTimeDesc } from '../utils/formatters';

export const DEFAULT_SHEET_ID = '1UybhQ6dyrudvKTqgGF7yXy2Y8m6XILTNRJus5r-leUQ';
const LEGACY_SHEET_ID = '1Bh1hquZWW1DiM-exX4cjl5o3JzJbUw4e2J_YoEpmRS4';
export const DEFAULT_SHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_SHEET_ID}/edit?gid=321512146#gid=321512146`;
export const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzR1s_SLYHpJISNYaqKisJb8G5bobd6jrbQrdr5w3Sxg-n70MCpb1uPLDMCdVT-9Ahhiw/exec';
const LEGACY_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzeslSOrs58SfuOfgrIM43mmJH-OA4ufBtcHMs-dBuJIMn1s9FkwRoCp23_IiV7VWbiHg/exec';

export interface GoogleSheetSyncConfig {
  sheetId: string;
  sheetUrl: string;
  appsScriptWebAppUrl?: string;
  authMode?: 'APPS_SCRIPT' | 'OAUTH';
  lastSyncTimestamp?: string;
  syncStatus: 'IDLE' | 'SYNCING' | 'SUCCESS' | 'ERROR';
  lastSyncMessage?: string;
  isExplicitlyUnlinked?: boolean;
}

const STORAGE_KEY = 'sada_hisab_google_sheet_config';

export function getGoogleSheetConfig(): GoogleSheetSyncConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.isExplicitlyUnlinked) {
        return {
          sheetId: '',
          sheetUrl: '',
          appsScriptWebAppUrl: '',
          syncStatus: parsed.syncStatus || 'IDLE',
          lastSyncTimestamp: parsed.lastSyncTimestamp,
          lastSyncMessage: parsed.lastSyncMessage,
          isExplicitlyUnlinked: true
        };
      }
      if (!parsed.sheetId || parsed.sheetId === LEGACY_SHEET_ID) {
        parsed.sheetId = DEFAULT_SHEET_ID;
        parsed.sheetUrl = DEFAULT_SHEET_URL;
      }
      if (!parsed.appsScriptWebAppUrl || parsed.appsScriptWebAppUrl === LEGACY_APPS_SCRIPT_URL) {
        parsed.appsScriptWebAppUrl = DEFAULT_APPS_SCRIPT_URL;
      }
      return parsed;
    }
  } catch {}
  return {
    sheetId: DEFAULT_SHEET_ID,
    sheetUrl: DEFAULT_SHEET_URL,
    appsScriptWebAppUrl: DEFAULT_APPS_SCRIPT_URL,
    syncStatus: 'IDLE'
  };
}

export function saveGoogleSheetConfig(config: Partial<GoogleSheetSyncConfig>): GoogleSheetSyncConfig {
  const current = getGoogleSheetConfig();
  const updated = { ...current, ...config };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    }
  } catch {
    // Ignore storage failures in non-browser/test environments
  }
  return updated;
}

/**
 * Generates the clean Google Apps Script code to paste inside Google Sheets (Extensions > Apps Script).
 * This provides 1-click modern overhaul, tab purging, executive design system, dynamic dropdowns, and 2-way sync.
 */
export function getAppsScriptSnippet(): string {
  return `/**
 * =========================================================================
 * Sada Hisab - Modern Executive Google Sheet Overhaul & Automation Engine
 * =========================================================================
 * 
 * Instructions:
 * 1. Open your Google Sheet: https://docs.google.com/spreadsheets/d/1UybhQ6dyrudvKTqgGF7yXy2Y8m6XILTNRJus5r-leUQ/edit
 * 2. Click Extensions > Apps Script
 * 3. Select All (Cmd+A / Ctrl+A), delete, and paste this entire script
 * 4. Click Save (Cmd+S / Ctrl+S)
 * 5. In the toolbar function dropdown, select "modernizeAndBeautifyEntireWorkbook" and click "Run"
 * 6. Grant authorization when prompted.
 * 7. Enjoy your brand new modern executive spreadsheet!
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⚡ Sada Hisab Hub')
    .addItem('🚀 Overhaul & Beautify Entire Workbook (Modern Lookout)', 'modernizeAndBeautifyEntireWorkbook')
    .addItem('🔄 Refresh Dropdowns & Auto-Filters', 'setupDropdownsAndFilters')
    .addToUi();
}

/**
 * MASTER OVERHAUL:
 * 1. Purges all old cluttered legacy tabs (Credit Card, Transferred, Income, Foreign, Totals, Backups).
 * 2. Modernizes & beautifies all 7 core tabs with a sleek modern fintech lookout (Stripe/Mercury style).
 * 3. Formats fonts, row heights, zebra striping, currency numbers, and borders.
 * 4. Sets up dynamic dropdowns and auto-filters.
 */
function modernizeAndBeautifyEntireWorkbook() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // Step 1: Remove old legacy & backup clutter tabs
  purgeLegacyClutterSheets(ss);

  // Step 2: Build or Modernize Tab 1: "Overview" Guide
  buildModernOverviewTab(ss);

  // Step 3: Build or Modernize Tab 2: "Summary" Dashboard
  buildModernSummaryTab(ss);

  // Step 4: Modernize Tab 3: "Expense" Ledger
  modernizeExpenseLedger(ss);

  // Step 5: Build or Modernize Tab 4: "Sponsorships"
  buildModernSponsorshipsTab(ss);

  // Step 6: Build or Modernize Tab 5: "Loans"
  buildModernLoansTab(ss);

  // Step 7: Build or Modernize Tab 6: "Khums"
  buildModernKhumsTab(ss);

  // Step 8: Build or Modernize Tab 7: "DropdownLists"
  buildModernDropdownListsTab(ss);

  // Step 9: Reorder tabs in pristine executive sequence
  reorderTabs(ss);

  // Step 10: Apply vibrant modern tab colors
  applyModernTabColors(ss);

  // Step 11: Connect dynamic dropdown data validation and auto-filters
  setupDropdownsAndFilters();

  try {
    SpreadsheetApp.getUi().alert('🎉 Overhaul Complete! Cluttered tabs removed, modern executive lookout applied across all 7 tabs, and dropdowns active!');
  } catch (e) {}
}

/**
 * Helper to resolve the primary ledger tab consistently across Summary, Dropdowns, doGet & doPost
 */
function getLedgerSheet(ss) {
  return ss.getSheetByName('Transactions') || ss.getSheetByName('Expense') || ss.getSheets()[0];
}

/**
 * Purges old clutter tabs from raw imports
 */
function purgeLegacyClutterSheets(ss) {
  var legacyNames = ["Credit Card (Loan)", "Transferred", "Income", "Foreign", "Totals", "Credit Card"];
  for (var i = 0; i < legacyNames.length; i++) {
    var sh = ss.getSheetByName(legacyNames[i]);
    if (sh && ss.getSheets().length > 1) {
      try { ss.deleteSheet(sh); } catch(e) {}
    }
  }

  var sheets = ss.getSheets();
  for (var j = 0; j < sheets.length; j++) {
    var name = sheets[j].getName();
    if ((name.indexOf("_backup_") !== -1 || name.indexOf("Copy of") !== -1 || name.indexOf("Sheet1") !== -1) && ss.getSheets().length > 1) {
      try { ss.deleteSheet(sheets[j]); } catch(e) {}
    }
  }
}

/**
 * Tab 1: Overview & Quick Start (ADCB Pearl-Emerald Fintech Layout)
 */
function buildModernOverviewTab(ss) {
  var sh = ss.getSheetByName('Overview');
  if (!sh) sh = ss.insertSheet('Overview');
  sh.clear();
  try {
    sh.setHiddenGridlines(true);
  } catch (e) {}

  var content = [
    ["SADA HISAB • PERSONAL BANKING & WEALTH HUB", "", "", ""],
    ["Pearl Banking Edition • Live Multi-Currency Sync (AED • PKR • USD) • Charts & Budgets", "", "", ""],
    ["", "", "", ""],
    ["WORKBOOK ARCHITECTURE", "", "", ""],
    ["Tab Name", "What It Shows", "Data Source", "Sync Mode"],
    ["Summary", "Executive Banking Dashboard, KPI Cards, Live Account Matrix & Embedded Charts.", "Live Formulas + App Snapshot", "Auto-Calculated"],
    ["Transactions / Expense", "17-column color-coded Ledger with conditional Income / Expense / Transfer pills.", "App 2-Way Live Sync", "Real-Time + Filter"],
    ["Accounts_Live", "Live multi-currency balances across banks, cash, cards & wallets (PKR & AED).", "Sada Hisab App Snapshot", "Auto-Synced"],
    ["Monthly_Summary", "Monthly Inflow, Outflow, Net Savings & Savings Rate % (PKR & AED).", "Sada Hisab App Snapshot", "Auto-Synced"],
    ["Budgets_Live", "Monthly Category Budgets vs Actual Spend, Remaining & Alert Status.", "Sada Hisab App Snapshot", "Auto-Synced"],
    ["Sponsorships", "Recurring Student & Welfare Monthly Stipends Roster.", "Monthly Commitments", "Editable Roster"],
    ["Loans", "Qard-e-Hasana (Interest-Free Loans) Receivables Tracker.", "Active Receivables", "Formula Automated"],
    ["Khums", "Annual Islamic Wealth Purification Audit & 20% Surplus Breakdown.", "Annual Cycle", "Formula Automated"],
    ["DropdownLists", "Master lists driving dropdown menus & auto-add on edit.", "Ledger Validation", "Dynamic Auto-Add"],
    ["", "", "", ""],
    ["BADGE & COLOR SYSTEM", "", "", ""],
    ["Badge Color", "Applies To", "Meaning", "Action"],
    ["Emerald (#DCFCE7)", "INCOME / ON TRACK", "Inflows, positive savings, or category under budget.", "Healthy"],
    ["Cyan (#ECFEFF)", "TRANSFER / CARD PAY", "Internal multi-currency move or credit card payment.", "Neutral"],
    ["Rose (#FFE4E6)", "EXPENSE / OVER BUDGET", "Outflows, credit card swipes, or category >=100% budget.", "Review"],
    ["Amber (#FEF3C7)", "NEAR LIMIT", "Category spending at 80%–99% of monthly budget.", "Monitor"]
  ];

  sh.getRange(1, 1, content.length, 4).setValues(content);
  sh.setColumnWidth(1, 190);
  sh.setColumnWidth(2, 420);
  sh.setColumnWidth(3, 210);
  sh.setColumnWidth(4, 150);

  sh.getRange(1, 1, content.length, 4).setBackground("#F6F8FB").setFontColor("#0F172A").setVerticalAlignment("middle");
  sh.getRange("A1:D1").setFontSize(14).setFontWeight("bold").setBackground("#064E3B").setFontColor("#FFFFFF");
  sh.setRowHeight(1, 38);
  sh.getRange("A2:D2").setFontSize(10).setFontStyle("italic").setBackground("#0B3B3C").setFontColor("#A7F3D0");
  sh.setRowHeight(2, 26);

  var secRows = [4, 16];
  for (var s = 0; s < secRows.length; s++) {
    sh.getRange(secRows[s], 1, 1, 4).setFontSize(10).setFontWeight("bold").setBackground("#065F46").setFontColor("#FFFFFF");
    sh.setRowHeight(secRows[s], 28);
  }
  var hdrRows = [5, 17];
  for (var h = 0; h < hdrRows.length; h++) {
    sh.getRange(hdrRows[h], 1, 1, 4).setFontWeight("bold").setBackground("#E2E8F0").setFontColor("#0F172A");
    sh.setRowHeight(hdrRows[h], 26);
  }
  sh.getRange(6, 1, 9, 4).setBackground("#FFFFFF").setBorder(true, true, true, true, true, true, "#E2E8F0", SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(18, 1, 4, 4).setBackground("#FFFFFF").setBorder(true, true, true, true, true, true, "#E2E8F0", SpreadsheetApp.BorderStyle.SOLID);
}

/**
 * Tab 2: Modern Executive Banking Dashboard (Pearl White + Emerald + Embedded Charts)
 */
function buildModernSummaryTab(ss) {
  var sh = ss.getSheetByName('Summary');
  if (!sh) sh = ss.insertSheet('Summary');
  sh.clear();
  try {
    sh.clearConditionalFormatRules();
    var oldCharts = sh.getCharts();
    for (var ch = 0; ch < oldCharts.length; ch++) sh.removeChart(oldCharts[ch]);
    sh.setHiddenGridlines(true);
  } catch (e) {}

  var ledgerSh = getLedgerSheet(ss);
  var ledgerRef = "'" + (ledgerSh ? ledgerSh.getName() : 'Expense') + "'";

  var data = [
    ["SADA HISAB • BANKING OVERVIEW DASHBOARD", "", "", "", "", "", ""],
    ["Live Net Liquidity, Cashflow & Category Analytics • Auto-synced with Sada Hisab App", "", "", "", "", "", ""],
    ["", "", "", "", "", "", ""],
    ["EXECUTIVE KPI METRICS", "", "", "", "", "", ""],
    ["Metric", "Value (PKR)", "AED Equivalent", "Notes", "", "", ""],
    ["Total Inflows (All-Time)", '=SUMIF(' + ledgerRef + '!B:B,"INCOME",' + ledgerRef + '!M:M)', '=B6/76.5', "Total salary, deposits & income", "", "", ""],
    ["Total Outflows (All-Time)", '=SUMIF(' + ledgerRef + '!B:B,"EXPENSE",' + ledgerRef + '!M:M)+SUMIF(' + ledgerRef + '!B:B,"CREDIT_CARD_SWIPE",' + ledgerRef + '!M:M)', '=B7/76.5', "Verified expenses & card swipes", "", "", ""],
    ["Net Savings (All-Time)", '=B6-B7', '=B8/76.5', "Net surplus retained", "", "", ""],
    ["Total Accounts Balance (Live)", '=IFERROR(SUM(Accounts_Live!E2:E100),0)', '=IFERROR(SUM(Accounts_Live!F2:F100),0)', "Sum across synced Accounts_Live", "", "", ""],
    ["Estimated Khums Liability", '=IF(Khums!A1="Year",SUM(Khums!G2:G20),IFERROR(Khums!B12,0))', "=B10/76.5", "Remaining Sharia wealth purification due", "", "", ""],
    ["Active Loans & Monthly Sponsorships", '=IF(Loans!A1="Counterparty",SUMIFS(Loans!G2:G100,Loans!C2:C100,"LENT_RECEIVABLE"),IFERROR(Loans!D6,0))+IF(Sponsorships!A1="Beneficiary / Student",SUMIFS(Sponsorships!E2:E200,Sponsorships!H2:H200,"ACTIVE"),IFERROR(SUM(Sponsorships!D4:D25),0))', "=B11/76.5", "Qard-e-Hasana + active student stipends", "", "", ""],
    ["", "", "", "", "", "", ""],
    ["LIVE ACCOUNTS & LIQUIDITY MATRIX (SYNCED FROM ACCOUNTS_LIVE)", "", "", "", "", "", ""],
    ["Account Name", "Type", "Currency", "Balance", "PKR Equiv", "AED Equiv", "Custodial"],
    ['=IFERROR(Accounts_Live!A2,"Run Push All in App")', '=IFERROR(Accounts_Live!B2,"")', '=IFERROR(Accounts_Live!C2,"")', '=IFERROR(Accounts_Live!D2,"")', '=IFERROR(Accounts_Live!E2,"")', '=IFERROR(Accounts_Live!F2,"")', '=IFERROR(Accounts_Live!G2,"")'],
    ['=IFERROR(Accounts_Live!A3,"")', '=IFERROR(Accounts_Live!B3,"")', '=IFERROR(Accounts_Live!C3,"")', '=IFERROR(Accounts_Live!D3,"")', '=IFERROR(Accounts_Live!E3,"")', '=IFERROR(Accounts_Live!F3,"")', '=IFERROR(Accounts_Live!G3,"")'],
    ['=IFERROR(Accounts_Live!A4,"")', '=IFERROR(Accounts_Live!B4,"")', '=IFERROR(Accounts_Live!C4,"")', '=IFERROR(Accounts_Live!D4,"")', '=IFERROR(Accounts_Live!E4,"")', '=IFERROR(Accounts_Live!F4,"")', '=IFERROR(Accounts_Live!G4,"")'],
    ['=IFERROR(Accounts_Live!A5,"")', '=IFERROR(Accounts_Live!B5,"")', '=IFERROR(Accounts_Live!C5,"")', '=IFERROR(Accounts_Live!D5,"")', '=IFERROR(Accounts_Live!E5,"")', '=IFERROR(Accounts_Live!F5,"")', '=IFERROR(Accounts_Live!G5,"")'],
    ['=IFERROR(Accounts_Live!A6,"")', '=IFERROR(Accounts_Live!B6,"")', '=IFERROR(Accounts_Live!C6,"")', '=IFERROR(Accounts_Live!D6,"")', '=IFERROR(Accounts_Live!E6,"")', '=IFERROR(Accounts_Live!F6,"")', '=IFERROR(Accounts_Live!G6,"")'],
    ['=IFERROR(Accounts_Live!A7,"")', '=IFERROR(Accounts_Live!B7,"")', '=IFERROR(Accounts_Live!C7,"")', '=IFERROR(Accounts_Live!D7,"")', '=IFERROR(Accounts_Live!E7,"")', '=IFERROR(Accounts_Live!F7,"")', '=IFERROR(Accounts_Live!G7,"")'],
    ['=IFERROR(Accounts_Live!A8,"")', '=IFERROR(Accounts_Live!B8,"")', '=IFERROR(Accounts_Live!C8,"")', '=IFERROR(Accounts_Live!D8,"")', '=IFERROR(Accounts_Live!E8,"")', '=IFERROR(Accounts_Live!F8,"")', '=IFERROR(Accounts_Live!G8,"")'],
    ['=IFERROR(Accounts_Live!A9,"")', '=IFERROR(Accounts_Live!B9,"")', '=IFERROR(Accounts_Live!C9,"")', '=IFERROR(Accounts_Live!D9,"")', '=IFERROR(Accounts_Live!E9,"")', '=IFERROR(Accounts_Live!F9,"")', '=IFERROR(Accounts_Live!G9,"")'],
    ["", "", "", "", "", "", ""],
    ["CATEGORY EXPENSE BREAKDOWN", "", "", "", "", "", ""],
    ["Category", "Total Spent (PKR)", "Entries", "% of Outflows", "", "", ""]
  ];

  var categories = ["Grocery","Food & Dining","Bills & Utilities","Transport & Fuel","Household & Family","Education","Health & Medical","Rent & Housing","Donation & Welfare","Khums","Loans & Debt","Bank & Fees","Travel","Misc / Others"];
  for (var c = 0; c < categories.length; c++) {
    var rowNum = 26 + c;
    data.push([
      categories[c],
      '=SUMIFS(' + ledgerRef + '!M:M,' + ledgerRef + '!C:C,"' + categories[c] + '",' + ledgerRef + '!B:B,"EXPENSE")+SUMIFS(' + ledgerRef + '!M:M,' + ledgerRef + '!C:C,"' + categories[c] + '",' + ledgerRef + '!B:B,"CREDIT_CARD_SWIPE")',
      '=COUNTIF(' + ledgerRef + '!C:C, "' + categories[c] + '")',
      '=IF(B$7>0, B' + rowNum + '/B$7, 0)',
      "", "", ""
    ]);
  }

  sh.getRange(1, 1, data.length, 7).setValues(data);
  sh.setColumnWidth(1, 240);
  sh.setColumnWidth(2, 165);
  sh.setColumnWidth(3, 145);
  sh.setColumnWidth(4, 240);
  sh.setColumnWidth(5, 145);
  sh.setColumnWidth(6, 135);
  sh.setColumnWidth(7, 110);

  // Pearl Canvas Background + ADCB Emerald Headers
  sh.getRange(1, 1, data.length, 7).setBackground("#F6F8FB").setFontColor("#0F172A").setVerticalAlignment("middle");
  sh.getRange("A1:G1").setFontSize(14).setFontWeight("bold").setBackground("#064E3B").setFontColor("#FFFFFF");
  sh.setRowHeight(1, 38);
  sh.getRange("A2:G2").setFontSize(9).setFontStyle("italic").setBackground("#0B3B3C").setFontColor("#A7F3D0");
  sh.setRowHeight(2, 24);

  sh.getRange("A4:D4").setFontSize(10).setFontWeight("bold").setBackground("#065F46").setFontColor("#FFFFFF");
  sh.getRange("A5:D5").setFontWeight("bold").setBackground("#E2E8F0").setFontColor("#0F172A");
  sh.getRange("A6:D11").setBackground("#FFFFFF").setBorder(true, true, true, true, true, true, "#E2E8F0", SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange("A13:G13").setFontSize(10).setFontWeight("bold").setBackground("#065F46").setFontColor("#FFFFFF");
  sh.getRange("A14:G14").setFontWeight("bold").setBackground("#E2E8F0").setFontColor("#0F172A");
  sh.getRange("A15:G22").setBackground("#FFFFFF").setBorder(true, true, true, true, true, true, "#E2E8F0", SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange("A24:D24").setFontSize(10).setFontWeight("bold").setBackground("#065F46").setFontColor("#FFFFFF");
  sh.getRange("A25:D25").setFontWeight("bold").setBackground("#E2E8F0").setFontColor("#0F172A");
  sh.getRange("A26:D39").setBackground("#FFFFFF").setBorder(true, true, true, true, true, true, "#E2E8F0", SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange("B6:C11").setNumberFormat('#,##0.00').setFontWeight("bold");
  sh.getRange("D15:F22").setNumberFormat('#,##0.00');
  sh.getRange("B26:B39").setNumberFormat('#,##0.00');
  sh.getRange("D26:D39").setNumberFormat('0.0%');

  // Embedded Native Banking Charts on Columns I+
  try {
    var catChart = sh.newChart()
      .setChartType(Charts.ChartType.PIE)
      .addRange(sh.getRange("A25:B39"))
      .setOption("title", "Spending Breakdown by Category (PKR)")
      .setOption("pieHole", 0.45)
      .setOption("backgroundColor", "#FFFFFF")
      .setOption("colors", ["#059669", "#0D9488", "#0284C7", "#6366F1", "#D97706", "#E11D48", "#8B5CF6"])
      .setPosition(4, 9, 0, 0)
      .setOption("width", 460)
      .setOption("height", 280)
      .build();
    sh.insertChart(catChart);

    var moSheet = ss.getSheetByName("Monthly_Summary");
    if (moSheet && moSheet.getLastRow() >= 2) {
      var maxMoRows = Math.min(moSheet.getLastRow(), 13);
      var cashChart = sh.newChart()
        .setChartType(Charts.ChartType.COLUMN)
        .addRange(moSheet.getRange(1, 1, maxMoRows, 3))
        .setOption("title", "Monthly Inflow vs Outflow (PKR)")
        .setOption("backgroundColor", "#FFFFFF")
        .setOption("colors", ["#059669", "#E11D48"])
        .setPosition(20, 9, 0, 0)
        .setOption("width", 460)
        .setOption("height", 280)
        .build();
      sh.insertChart(cashChart);
    }
  } catch (e) {}
}

/**
 * Applies ADCB Banking Styling + Conditional Formatting Pills onto the Ledger Sheet
 */
function styleLedgerSheet(sheet, lastRow) {
  if (!sheet) return;
  var rCount = Math.max(lastRow, sheet.getLastRow(), 1);
  sheet.getRange(1, 1, 1, 17)
    .setBackground('#064E3B')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setFontSize(10);
  sheet.setRowHeight(1, 36);
  sheet.setFrozenRows(1);

  if (rCount >= 2) {
    sheet.getRange(2, 10, rCount - 1, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right');
    sheet.getRange(2, 12, rCount - 1, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right');
    sheet.getRange(2, 13, rCount - 1, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right');
    sheet.getRange(2, 1, rCount - 1, 1).setHorizontalAlignment('center');
    sheet.getRange(2, 11, rCount - 1, 1).setHorizontalAlignment('center');
    sheet.getRange(2, 14, rCount - 1, 1).setHorizontalAlignment('center');
    sheet.getRange(2, 15, rCount - 1, 1).setHorizontalAlignment('center');
    sheet.setRowHeights(2, rCount - 1, 26);

    try {
      var bandings = sheet.getRange(2, 1, rCount - 1, 17).getBandings();
      for (var b = 0; b < bandings.length; b++) bandings[b].remove();
      sheet.getRange(2, 1, rCount - 1, 17)
        .applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY)
        .setFirstRowColor("#FFFFFF")
        .setSecondRowColor("#F8FAFC");
    } catch (e) {}

    // Conditional Color Pills for Type (Col B)
    try {
      var typeRange = sheet.getRange(2, 2, Math.max(rCount - 1, 100), 1);
      var rules = [
        SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("INCOME").setBackground("#DCFCE7").setFontColor("#047857").setBold(true).setRanges([typeRange]).build(),
        SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("EXPENSE").setBackground("#FFE4E6").setFontColor("#BE123C").setBold(true).setRanges([typeRange]).build(),
        SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("CREDIT_CARD_SWIPE").setBackground("#FFE4E6").setFontColor("#BE123C").setBold(true).setRanges([typeRange]).build(),
        SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("TRANSFER").setBackground("#ECFEFF").setFontColor("#0E7490").setBold(true).setRanges([typeRange]).build(),
        SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("CREDIT_CARD_PAYMENT").setBackground("#ECFEFF").setFontColor("#0E7490").setBold(true).setRanges([typeRange]).build()
      ];
      sheet.setConditionalFormatRules(rules);
    } catch (e) {}
  }
}

/**
 * Tab 3: Modern Expense Ledger (17-Column Schema, Filter-Safe Row 1 Header)
 */
function modernizeExpenseLedger(ss) {
  var sheet = getLedgerSheet(ss);
  if (!sheet) return;

  try {
    var existingFilter = sheet.getFilter();
    if (existingFilter) existingFilter.remove();
  } catch(e) {}

  var lastRow = sheet.getLastRow();
  if (lastRow < 1) lastRow = 1;

  if (lastRow >= 2) {
    var r1Val = String(sheet.getRange(1, 1).getValue() || '').trim().toLowerCase();
    var r2Val = String(sheet.getRange(2, 1).getValue() || '').trim().toLowerCase();
    var r3Val = lastRow >= 3 ? String(sheet.getRange(3, 1).getValue() || '').trim().toLowerCase() : '';

    if (r3Val === 'date' && (r1Val.indexOf('ledger') !== -1 || r1Val.indexOf('expense') !== -1 || r2Val.indexOf('total') !== -1)) {
      sheet.deleteRows(1, 2);
      lastRow = sheet.getLastRow();
    } else if (r2Val === 'date' && (r1Val.indexOf('ledger') !== -1 || r1Val.indexOf('expense') !== -1)) {
      sheet.deleteRow(1);
      lastRow = sheet.getLastRow();
    }
  }

  var headers = [
    ["Date", "Type", "Category", "Sub-Category", "Paid To / Source", "Sub-Beneficiary", "Channel", "Source Account", "Destination Account", "Amount", "Currency", "Destination Amount", "PKR Equiv", "Billing Month", "Khums", "Notes", "Tx ID"]
  ];
  sheet.getRange(1, 1, 1, 17).setValues(headers);

  var colWidths = [115, 160, 145, 140, 220, 180, 150, 180, 180, 125, 90, 140, 135, 120, 80, 240, 200];
  for (var c = 0; c < colWidths.length; c++) {
    sheet.setColumnWidth(c + 1, colWidths[c]);
  }

  styleLedgerSheet(sheet, lastRow);

  try {
    sheet.getRange(1, 1, Math.max(lastRow, 2), 17).createFilter();
  } catch(e) {}
}

/**
 * Tab 4: Modern Sponsorships Tab
 */
function buildModernSponsorshipsTab(ss) {
  var sh = ss.getSheetByName('Sponsorships');
  if (!sh) sh = ss.insertSheet('Sponsorships');
  sh.clear();
  try {
    var oldBand = sh.getBandings();
    for (var ob = 0; ob < oldBand.length; ob++) oldBand[ob].remove();
  } catch (e) {}

  var data = [
    ["MONTHLY RECURRING SPONSORSHIPS & EDUCATION STIPENDS ROSTER", "", "", "", "", "", "", "", ""],
    ["Active recurring commitments for students, schools, transport van fees, and welfare stipends", "", "", "", "", "", "", "", ""],
    ["Beneficiary / Student", "Coordinator / In-Charge", "Category", "Monthly (PKR)", "Default Account", "Phone", "Payment Channel", "Status", "Notes"],
    ["Green Island School", "Green Island Administration", "School", 12525, "Al Habib - Rs", "", "Direct Bank Transfer", "ACTIVE", "Monthly School Fee"],
    ["Asghar Bhai Van", "Asghar Bhai", "Van", 3500, "Al Habib - Rs", "03001234567", "Cash / Transfer", "ACTIVE", "School Transport Van"],
    ["Muhammadi Welfare Trust", "MWT Office", "Donation", 25000, "Al Habib - Rs", "", "Direct Bank Transfer", "ACTIVE", "Monthly General Welfare Donation"],
    ["Maulana Lutf Latif", "Maulana Lutf Latif", "Donation", 9000, "Al Habib - Rs", "", "Direct Bank Transfer", "ACTIVE", "Monthly Religious Stipend"],
    ["Bais Ali", "Maulana Qalbe Ali", "School", 2700, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Hussain Mehdi", "Maulana Qalbe Ali", "School", 2700, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Saiqa", "Maulana Qalbe Ali", "School", 2000, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Shaneela", "Maulana Qalbe Ali", "School", 2000, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Amir Hussain s/o Nasir", "Maulana Qalbe Ali", "School", 2950, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Muhammad Shoaib", "Maulana Qalbe Ali", "School", 2850, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Raees Hassan s/o Sarfaraz", "Maulana Qalbe Ali", "School", 2800, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Sanullah s/o Asghar Ali", "Maulana Qalbe Ali", "School", 2500, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Kumail Abbas s/o Rustam", "Maulana Qalbe Ali", "School", 2100, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Lubna d/o Shokat Ali", "Maulana Qalbe Ali", "School", 2700, "Al Habib - Rs", "03165777490", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Zehra Batool D/O Hidayat", "Zaibun Nisa", "School", 2800, "Al Habib - Rs", "03185262577", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Seema Batool", "Zaibun Nisa", "School", 5000, "Al Habib - Rs", "03185262577", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Shahzaiv Ali Riaz", "Fatima Fatima", "School", 4826, "Al Habib - Rs", "03488553550", "Easypaisa", "ACTIVE", "Monthly Student Sponsorship"],
    ["Rashmia Talib Shah", "Khatoon Khatoon", "School", 3850, "Al Habib - Rs", "03120976573", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship (incl. winter charges)"],
    ["Hasnain Talib Shah", "Khatoon Khatoon", "School", 2850, "Al Habib - Rs", "03120976573", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"],
    ["Saqib Ali Talib Shah", "Khatoon Khatoon", "School", 3650, "Al Habib - Rs", "03120976573", "Direct Bank Transfer", "ACTIVE", "Monthly Student Sponsorship"]
  ];

  sh.getRange(1, 1, data.length, 9).setValues(data);

  var widths = [220, 220, 120, 130, 150, 130, 180, 100, 280];
  for (var w = 0; w < widths.length; w++) {
    sh.setColumnWidth(w + 1, widths[w]);
  }

  sh.getRange("A1:I1").setFontSize(13).setFontWeight("bold").setBackground("#064E3B").setFontColor("#FFFFFF");
  sh.getRange("A2:I2").setFontSize(9).setFontStyle("italic").setBackground("#0B3B3C").setFontColor("#A7F3D0");
  sh.getRange("A3:I3").setFontSize(10).setFontWeight("bold").setBackground("#065F46").setFontColor("#FFFFFF");
  sh.setRowHeight(3, 30);

  sh.getRange(4, 4, data.length - 3, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right');
  sh.getRange(4, 6, data.length - 3, 1).setHorizontalAlignment('center');
  sh.getRange(4, 8, data.length - 3, 1).setHorizontalAlignment('center');

  try {
    sh.getRange(4, 1, data.length - 3, 9)
      .applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY)
      .setFirstRowColor("#FFFFFF")
      .setSecondRowColor("#F8FAFC");
  } catch(e) {}
}

/**
 * Tab 5: Modern Loans (Qard-e-Hasana) Tab
 */
function buildModernLoansTab(ss) {
  var sh = ss.getSheetByName('Loans');
  if (!sh) sh = ss.insertSheet('Loans');
  sh.clear();

  var data = [
    ["QARD-E-HASANA & LOAN RECEIVABLES LEDGER", "", "", "", "", "", "", ""],
    ["Interest-free personal loans extended, repayment tracking, and Islamic bad-debt exemptions", "", "", "", "", "", "", ""],
    ["Borrower / Recipient", "Relationship", "Original Principal (PKR)", "Current Outstanding (PKR)", "Disbursement Date", "Expected Repayment", "Status", "Notes"],
    ["Asad Chachu", "Uncle / Family", 328369, 328369, "2024-05-10", "Periodic", "ACTIVE", "Marriage loan; Khums exempt until recovered"],
    ["", "", "", "", "", "", "", ""],
    ["Total Active Loans Receivable (PKR):", "", "", "=SUM(D4:D5)", "", "", "", ""]
  ];

  sh.getRange(1, 1, data.length, 8).setValues(data);

  var widths = [180, 160, 200, 210, 150, 160, 110, 300];
  for (var w = 0; w < widths.length; w++) {
    sh.setColumnWidth(w + 1, widths[w]);
  }

  sh.getRange("A1:H1").setFontSize(13).setFontWeight("bold").setBackground("#064E3B").setFontColor("#FFFFFF");
  sh.getRange("A2:H2").setFontSize(9).setFontStyle("italic").setBackground("#0B3B3C").setFontColor("#A7F3D0");
  sh.getRange("A3:H3").setFontSize(10).setFontWeight("bold").setBackground("#065F46").setFontColor("#FFFFFF");
  sh.setRowHeight(3, 30);

  sh.getRange("C4:D6").setNumberFormat('#,##0.00').setHorizontalAlignment('right');
  sh.getRange("A6:D6").setFontWeight("bold");
}

/**
 * Tab 6: Modern Khums Purification Tab
 */
function buildModernKhumsTab(ss) {
  var sh = ss.getSheetByName('Khums');
  if (!sh) sh = ss.insertSheet('Khums');
  sh.clear();

  var data = [
    ["SHARIA KHUMS PURIFICATION AUDIT & SURPLUS CALCULATION", "", "", ""],
    ["Annual wealth purification as of November 30 (Sistani/Khamenei Fiqh Standards)", "", "", ""],
    ["", "", "", ""],
    ["Line Item Description", "Valuation (PKR)", "Classification", "Notes / Sharia Fiqh Basis"],
    ["Gross Liquid Bank & Cash Balances", 10850000, "Asset", "Al Habib, SCB, Nayapay, ADCB AED, Wise USD"],
    ["Less: Wife Cash Amanat (Custodial)", -545000, "Deduction", "Not owner property; strictly Khums exempt"],
    ["Less: Unrecovered Qard-e-Hasana Loans", -328369, "Deduction", "Asad Chachu loan; taxable only upon receipt"],
    ["Net Personal Working Capital", "=SUM(B5:B7)", "Subtotal", "Subject to year-end threshold"],
    ["Less: Baseline Exempt Capital (Prior Year Paid)", -6713262, "Deduction", "Capital on which Khums was already paid previously"],
    ["Net Taxable Surplus for the Year", "=B8+B9", "Taxable Base", "Annual savings surplus above living expenses"],
    ["", "", "", ""],
    ["Total Khums Obligation (20% of Surplus)", "=B10*0.20", "Total Khums", "Gross Islamic Wealth Tax Due"],
    ["Sahm-e-Imam Portion (50%)", "=B12*0.50", "Disbursement", "Religious institutions & authorized Marja permits"],
    ["Sahm-e-Sadat Portion (50%)", "=B12*0.50", "Disbursement", "Needy Hashimite/Sadat welfare directly"]
  ];

  sh.getRange(1, 1, data.length, 4).setValues(data);

  sh.setColumnWidth(1, 350);
  sh.setColumnWidth(2, 180);
  sh.setColumnWidth(3, 160);
  sh.setColumnWidth(4, 380);

  sh.getRange("A1:D1").setFontSize(13).setFontWeight("bold").setBackground("#064E3B").setFontColor("#FFFFFF");
  sh.getRange("A2:D2").setFontSize(9).setFontStyle("italic").setBackground("#0B3B3C").setFontColor("#A7F3D0");
  sh.getRange("A4:D4").setFontSize(10).setFontWeight("bold").setBackground("#065F46").setFontColor("#FFFFFF");
  sh.setRowHeight(4, 30);

  sh.getRange("B5:B14").setNumberFormat('#,##0.00').setHorizontalAlignment('right');
  sh.getRange("A12:D12").setFontWeight("bold").setBackground("#ECFDF5");
}

/**
 * Tab 7: DropdownLists
 */
function buildModernDropdownListsTab(ss) {
  var sh = ss.getSheetByName('DropdownLists');
  if (!sh) sh = ss.insertSheet('DropdownLists');
  sh.clear();

  var defaultCats = ["Bill Payment","Children","Donation","Education","Grocery","Health / Medicine","Jhone","Misc","Mobile","Rohia","School","Van","Wife"];
  var defaultAccs = ["ADCB - AED","Al Habib - Rs","Cash in Wallet","HBL","Nayapay","PKR","SCB","Wise - USD"];
  var defaultCurs = ["AED","GBP","PKR","USD"];
  var defaultSubs = ["Aiza d/o Shokat Ali","Amir Hussain s/o Nasir Hussain","August","Azra Batool  D/O Hidayat Ali","Bais Ali","Hussain Mehdi","Kumail Abbas s/o Rustam Ali","Lubna d/o Shokat Ali","Maulana's","Muhammad Shoaib s/o Ali Madad","Raees Hassan s/o Sarfaraz Ali","Saiqa","Sanullah s/o Asghar Ali","Shaneela","Zehra Batool D/O Hidayat Ali"];
  var defaultChans = ["Direct Bank Transfer","Cash","Credit Card","Easypaisa","JazzCash","Nayapay","Online Banking"];

  var headers = [["Category", "Account", "Currency", "Sub-Beneficiary (Student)", "Payment Channel"]];
  sh.getRange(1, 1, 1, 5).setValues(headers).setFontWeight("bold").setBackground("#064E3B").setFontColor("#FFFFFF");

  var maxLen = Math.max(defaultCats.length, defaultAccs.length, defaultCurs.length, defaultSubs.length, defaultChans.length);
  var rows = [];
  for (var i = 0; i < maxLen; i++) {
    rows.push([
      defaultCats[i] || "",
      defaultAccs[i] || "",
      defaultCurs[i] || "",
      defaultSubs[i] || "",
      defaultChans[i] || ""
    ]);
  }
  sh.getRange(2, 1, rows.length, 5).setValues(rows);

  var widths = [180, 180, 110, 240, 180];
  for (var w = 0; w < widths.length; w++) {
    sh.setColumnWidth(w + 1, widths[w]);
  }
}

/**
 * Reorders tabs into pristine sequence
 */
function reorderTabs(ss) {
  var order = ["Summary", "Overview", "Accounts_Live", "Monthly_Summary", "Budgets_Live", "Transactions", "Expense", "Sponsorships", "Loans", "Khums", "DropdownLists"];
  var targetPos = 1;
  for (var i = 0; i < order.length; i++) {
    var sh = ss.getSheetByName(order[i]);
    if (sh) {
      try {
        ss.setActiveSheet(sh);
        ss.moveActiveSheet(targetPos);
        targetPos++;
      } catch (e) {}
    }
  }
}

/**
 * Sets modern ADCB Emerald / Pearl tab colors
 */
function applyModernTabColors(ss) {
  var colors = {
    'Summary': '#059669',         // ADCB Emerald
    'Overview': '#0D9488',        // Teal
    'Accounts_Live': '#064E3B',   // Deep Emerald
    'Monthly_Summary': '#0284C7', // Sky Blue
    'Budgets_Live': '#D97706',    // Amber
    'Transactions': '#334155',    // Slate
    'Expense': '#475569',         // Slate
    'Sponsorships': '#7C3AED',    // Purple
    'Loans': '#B45309',           // Gold
    'Khums': '#0F766E',           // Dark Teal
    'DropdownLists': '#64748B'    // Gray
  };

  for (var name in colors) {
    var sh = ss.getSheetByName(name);
    if (sh) {
      try { sh.setTabColor(colors[name]); } catch(e) {}
    }
  }
}

/**
 * Sets up dynamic dropdowns and auto-filters
 */
function setupDropdownsAndFilters() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var expenseSheet = getLedgerSheet(ss);
  var listSheet = ss.getSheetByName('DropdownLists');
  if (!expenseSheet || !listSheet) return;

  var maxR = Math.max(expenseSheet.getMaxRows(), 2);
  var lastRow = Math.min(Math.max(expenseSheet.getLastRow() + 50, 200), maxR);
  if (lastRow < 2) return;

  // Category -> Col C
  expenseSheet.getRange(2, 3, lastRow - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(listSheet.getRange("A2:A")).setAllowInvalid(true).build()
  );
  // Sub-Beneficiary -> Col F
  expenseSheet.getRange(2, 6, lastRow - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(listSheet.getRange("D2:D")).setAllowInvalid(true).build()
  );
  // Channel -> Col G
  expenseSheet.getRange(2, 7, lastRow - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(listSheet.getRange("E2:E")).setAllowInvalid(true).build()
  );
  // Source Account -> Col H
  expenseSheet.getRange(2, 8, lastRow - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(listSheet.getRange("B2:B")).setAllowInvalid(true).build()
  );
  // Destination Account -> Col I
  expenseSheet.getRange(2, 9, lastRow - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(listSheet.getRange("B2:B")).setAllowInvalid(true).build()
  );
  // Currency -> Col K
  expenseSheet.getRange(2, 11, lastRow - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(listSheet.getRange("C2:C")).setAllowInvalid(true).build()
  );

  expenseSheet.setFrozenRows(1);
  try {
    if (!expenseSheet.getFilter()) {
      expenseSheet.getRange(1, 1, Math.min(Math.max(expenseSheet.getLastRow(), 2), maxR), 17).createFilter();
    }
  } catch(e) {}
}

/**
 * Dynamic Missing Item Auto-Adder (17-Col Schema)
 */
function onEdit(e) {
  if (!e || !e.range) return;
  var range = e.range;
  var sheet = range.getSheet();
  var sName = sheet.getName();
  if (sName !== 'Expense' && sName !== 'Transactions') return;

  var col = range.getColumn();
  var val = String(e.value || '').trim();
  if (!val || range.getRow() <= 1) return;

  var ss = e.source || SpreadsheetApp.getActiveSpreadsheet();
  var listSheet = ss.getSheetByName('DropdownLists');
  if (!listSheet) return;

  var listCol = 0;
  if (col === 3) listCol = 1;                   // Category -> DropdownLists Col A
  else if (col === 8 || col === 9) listCol = 2; // Source/Dest Account -> DropdownLists Col B
  else if (col === 11) listCol = 3;             // Currency -> DropdownLists Col C
  else if (col === 6) listCol = 4;              // Sub-Beneficiary -> DropdownLists Col D
  else if (col === 7) listCol = 5;              // Channel -> DropdownLists Col E

  if (listCol > 0) {
    var lastR = Math.max(listSheet.getLastRow(), 1);
    var rawVals = listSheet.getRange(2, listCol, lastR, 1).getValues().flat();
    var vals = rawVals.map(function(item) {
      return String(item || '').trim().toLowerCase();
    });
    if (vals.indexOf(val.toLowerCase()) === -1) {
      var lastColRow = 1;
      for (var idx = rawVals.length - 1; idx >= 0; idx--) {
        if (String(rawVals[idx] || '').trim() !== '') {
          lastColRow = idx + 2;
          break;
        }
      }
      listSheet.getRange(lastColRow + 1, listCol).setValue(val);
    }
  }
}

/**
 * 2-Way Sync: Pull from Google Sheet into Sada Hisab
 */
function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getLedgerSheet(ss);
  var data = sheet.getDataRange().getValues();
  
  return ContentService.createTextOutput(JSON.stringify({
    status: "success",
    rows: data,
    timestamp: new Date().toISOString()
  })).setMimeType(ContentService.MimeType.JSON);
}

/**
 * 2-Way Sync: Push new transaction from Sada Hisab into Google Sheet
 */
function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getLedgerSheet(ss);
    
    if ((payload.action === "ADD_TRANSACTION" || payload.action === "UPSERT_TRANSACTION") && payload.row) {
      var data = sheet.getDataRange().getValues();
      var hdr0 = data.length > 0 ? data[0].map(function(h) { return String(h).trim().toLowerCase(); }) : [];
      var idCol = hdr0.indexOf("tx id");
      var updated = false;
      if (idCol >= 0 && payload.txId) {
        for (var r = 1; r < data.length; r++) {
          if (String(data[r][idCol]).trim() === String(payload.txId).trim()) {
            sheet.getRange(r + 1, 1, 1, payload.row.length).setValues([payload.row]);
            updated = true;
            break;
          }
        }
      }
      if (!updated) sheet.appendRow(payload.row);
    } else if (payload.action === "DELETE_TRANSACTION" && payload.txId) {
      var targetSheets = [sheet];
      var txSheet = ss.getSheetByName("Transactions");
      if (txSheet && txSheet.getName() !== sheet.getName()) targetSheets.push(txSheet);
      for (var ts = 0; ts < targetSheets.length; ts++) {
        var curSheet = targetSheets[ts];
        var delData = curSheet.getDataRange().getValues();
        if (delData.length === 0) continue;
        var hdr = delData[0].map(function(h) { return String(h).trim().toLowerCase(); });
        var delIdCol = hdr.indexOf("tx id");
        var delDateCol = hdr.indexOf("date");
        var delAmtCol = hdr.indexOf("amount");
        var delCurCol = hdr.indexOf("currency");
        var deletedAnyInSheet = false;
        if (delIdCol >= 0) {
          for (var dr = delData.length - 1; dr >= 1; dr--) {
            if (String(delData[dr][delIdCol]).trim() === String(payload.txId).trim()) {
              curSheet.deleteRow(dr + 1);
              deletedAnyInSheet = true;
            }
          }
        }
        if (!deletedAnyInSheet && payload.date && payload.amount !== undefined && payload.currency && delDateCol >= 0 && delAmtCol >= 0 && delCurCol >= 0) {
          var targetAmt = Number(payload.amount);
          var targetCur = String(payload.currency).trim().toUpperCase();
          var targetDate = String(payload.date).trim().slice(0, 10);
          for (var dr2 = delData.length - 1; dr2 >= 1; dr2--) {
            var rDate = delData[dr2][delDateCol] instanceof Date
              ? Utilities.formatDate(delData[dr2][delDateCol], Session.getScriptTimeZone(), "yyyy-MM-dd")
              : String(delData[dr2][delDateCol]).trim().slice(0, 10);
            var rAmt = parseFloat(String(delData[dr2][delAmtCol]).replace(/[^0-9.-]/g, ""));
            var rCur = String(delData[dr2][delCurCol]).trim().toUpperCase();
            if (rDate === targetDate && !isNaN(rAmt) && Math.abs(rAmt - targetAmt) < 0.01 && rCur === targetCur) {
              curSheet.deleteRow(dr2 + 1);
              break;
            }
          }
        }
      }
    } else if (payload.action === "APPEND_ROWS" && payload.rows) {
      for (var i = 0; i < payload.rows.length; i++) {
        sheet.appendRow(payload.rows[i]);
      }
    } else if (payload.action === "SYNC_SNAPSHOT" && payload.rows) {
      if (payload.headers && payload.headers.length > 0) {
        sheet.clearContents();
        sheet.appendRow(payload.headers);
      }
      if (payload.rows.length > 0) {
        sheet.getRange(2, 1, payload.rows.length, payload.rows[0].length).setValues(payload.rows);
      }
      styleLedgerSheet(sheet, payload.rows.length + 1);

      if (payload.accountRows && payload.accountRows.length > 0) {
        var accSheet = ss.getSheetByName("Accounts_Live") || ss.insertSheet("Accounts_Live");
        accSheet.clearContents();
        accSheet.getRange(1, 1, payload.accountRows.length, payload.accountRows[0].length).setValues(payload.accountRows);
        accSheet.getRange(1, 1, 1, payload.accountRows[0].length)
          .setBackground("#064E3B")
          .setFontColor("#FFFFFF")
          .setFontWeight("bold");
        accSheet.setFrozenRows(1);
        if (payload.accountRows.length >= 2) {
          accSheet.getRange(2, 4, payload.accountRows.length - 1, Math.min(3, payload.accountRows[0].length - 3)).setNumberFormat('#,##0.00');
        }
      }
      if (payload.monthlySummaryRows && payload.monthlySummaryRows.length > 0) {
        var moSheet = ss.getSheetByName("Monthly_Summary") || ss.insertSheet("Monthly_Summary");
        moSheet.clearContents();
        moSheet.getRange(1, 1, payload.monthlySummaryRows.length, payload.monthlySummaryRows[0].length).setValues(payload.monthlySummaryRows);
        moSheet.getRange(1, 1, 1, payload.monthlySummaryRows[0].length)
          .setBackground("#065F46")
          .setFontColor("#FFFFFF")
          .setFontWeight("bold");
        moSheet.setFrozenRows(1);
        if (payload.monthlySummaryRows.length >= 2) {
          moSheet.getRange(2, 2, payload.monthlySummaryRows.length - 1, 3).setNumberFormat('#,##0');
          if (payload.monthlySummaryRows[0].length >= 5) {
            moSheet.getRange(2, 5, payload.monthlySummaryRows.length - 1, 1).setNumberFormat('0.0%');
          }
          if (payload.monthlySummaryRows[0].length >= 8) {
            moSheet.getRange(2, 6, payload.monthlySummaryRows.length - 1, 3).setNumberFormat('#,##0.00');
          }
        }
      }
      if (payload.budgetRows && payload.budgetRows.length > 0) {
        var budSheet = ss.getSheetByName("Budgets_Live") || ss.insertSheet("Budgets_Live");
        budSheet.clearContents();
        budSheet.getRange(1, 1, payload.budgetRows.length, payload.budgetRows[0].length).setValues(payload.budgetRows);
        budSheet.getRange(1, 1, 1, payload.budgetRows[0].length)
          .setBackground("#0D9488")
          .setFontColor("#FFFFFF")
          .setFontWeight("bold");
        budSheet.setFrozenRows(1);
        if (payload.budgetRows.length >= 2) {
          budSheet.getRange(2, 2, payload.budgetRows.length - 1, 3).setNumberFormat('#,##0');
          budSheet.getRange(2, 5, payload.budgetRows.length - 1, 1).setNumberFormat('0.0%');
        }
      }
      if (payload.sponsorshipRows && payload.sponsorshipRows.length > 0) {
        var spSheet = ss.getSheetByName("Sponsorships") || ss.insertSheet("Sponsorships");
        spSheet.clearContents();
        try {
          var sb = spSheet.getBandings();
          for (var si = 0; si < sb.length; si++) sb[si].remove();
        } catch (e) {}
        spSheet.getRange(1, 1, payload.sponsorshipRows.length, payload.sponsorshipRows[0].length).setValues(payload.sponsorshipRows);
        spSheet.getRange(1, 1, 1, payload.sponsorshipRows[0].length).setBackground("#064E3B").setFontColor("#FFFFFF").setFontWeight("bold");
        spSheet.setFrozenRows(1);
        if (payload.sponsorshipRows.length >= 2) {
          spSheet.getRange(2, 3, payload.sponsorshipRows.length - 1, 1).setNumberFormat('#,##0.00');
          spSheet.getRange(2, 5, payload.sponsorshipRows.length - 1, 1).setNumberFormat('#,##0.00');
        }
      }
      if (payload.breakdownRows && payload.breakdownRows.length > 0) {
        var bdSheet = ss.getSheetByName("Breakdowns") || ss.insertSheet("Breakdowns");
        bdSheet.clearContents();
        bdSheet.getRange(1, 1, payload.breakdownRows.length, payload.breakdownRows[0].length).setValues(payload.breakdownRows);
        bdSheet.getRange(1, 1, 1, payload.breakdownRows[0].length).setBackground("#4C1D95").setFontColor("#FFFFFF").setFontWeight("bold");
        bdSheet.setFrozenRows(1);
        if (payload.breakdownRows.length >= 2) {
          bdSheet.getRange(2, 10, payload.breakdownRows.length - 1, 1).setNumberFormat('#,##0.00');
        }
      }
      if (payload.loanRows && payload.loanRows.length > 0) {
        var lnSheet = ss.getSheetByName("Loans") || ss.insertSheet("Loans");
        lnSheet.clearContents();
        lnSheet.getRange(1, 1, payload.loanRows.length, payload.loanRows[0].length).setValues(payload.loanRows);
        lnSheet.getRange(1, 1, 1, payload.loanRows[0].length).setBackground("#064E3B").setFontColor("#FFFFFF").setFontWeight("bold");
        lnSheet.setFrozenRows(1);
        if (payload.loanRows.length >= 2) {
          lnSheet.getRange(2, 4, payload.loanRows.length - 1, 2).setNumberFormat('#,##0.00');
          lnSheet.getRange(2, 7, payload.loanRows.length - 1, 1).setNumberFormat('#,##0.00');
        }
      }
      if (payload.khumsRows && payload.khumsRows.length > 0) {
        var khSheet = ss.getSheetByName("Khums") || ss.insertSheet("Khums");
        khSheet.clearContents();
        khSheet.getRange(1, 1, payload.khumsRows.length, payload.khumsRows[0].length).setValues(payload.khumsRows);
        khSheet.getRange(1, 1, 1, payload.khumsRows[0].length).setBackground("#064E3B").setFontColor("#FFFFFF").setFontWeight("bold");
        khSheet.setFrozenRows(1);
        if (payload.khumsRows.length >= 2) {
          khSheet.getRange(2, 3, payload.khumsRows.length - 1, 5).setNumberFormat('#,##0.00');
        }
      }
      try {
        buildModernSummaryTab(ss);
        reorderTabs(ss);
        applyModernTabColors(ss);
      } catch (e) {}
    }
    
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      message: "Row appended successfully."
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      error: err.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  }
}`;
}

/**
 * Pull latest transactions from Google Sheet using published CSV or GViz endpoint or Apps Script Web App
 */
export async function pullFromGoogleSheet(sheetName: string = 'Expense'): Promise<{
  success: boolean;
  importedCount: number;
  updatedCount?: number;
  deletedCount?: number;
  duplicateCount: number;
  message: string;
}> {
  const config = getGoogleSheetConfig();
  if (config.isExplicitlyUnlinked) {
    return { success: false, importedCount: 0, updatedCount: 0, deletedCount: 0, duplicateCount: 0, message: 'No Google Sheet linked yet.' };
  }
  const sheetId = config.sheetId || DEFAULT_SHEET_ID;
  saveGoogleSheetConfig({ syncStatus: 'SYNCING' });

  let csvText = '';

  // 0. If user has an active Google OAuth token in this session, read via Sheets REST API
  const oauthToken = getCachedSheetsAccessToken();
  if (oauthToken && sheetId) {
    try {
      const apiRows = await pullRowsViaSheetsRestApi(oauthToken, sheetId, sheetName);
      if (apiRows.length > 0) {
        return await processGoogleSheetRows(apiRows);
      }
    } catch (e) {
      console.warn('OAuth Sheets API read failed, falling back...', e);
    }
  }

  // 1. If user has configured an Apps Script Web App URL, query it directly
  if (config.appsScriptWebAppUrl && config.appsScriptWebAppUrl.trim().length > 0) {
    try {
      const res = await fetch(`${config.appsScriptWebAppUrl}?sheet=${encodeURIComponent(sheetName)}`);
      if (res.ok) {
        const json = await res.json();
        if (json.rows && Array.isArray(json.rows)) {
          return await processGoogleSheetRows(json.rows);
        }
      }
    } catch (e) {
      console.warn('Apps script fetch failed, falling back to GViz/CSV...', e);
    }
  }

  // 2. Query Google Visualization / CSV endpoint
  const candidateUrls = [
    `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`,
    `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&sheet=${encodeURIComponent(sheetName)}`
  ];

  let fetched = false;
  for (const url of candidateUrls) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const text = await res.text();
        if (!text.includes('<!DOCTYPE html>') && text.includes(',')) {
          csvText = text;
          fetched = true;
          break;
        }
      }
    } catch {}
  }

  if (!fetched || !csvText) {
    const errMsg = `Google Sheet is private. Open the Google Sheet > File > Share > "Publish to web" (CSV), or paste the Apps Script Web App URL in settings.`;
    saveGoogleSheetConfig({
      syncStatus: 'ERROR',
      lastSyncMessage: errMsg
    });
    return {
      success: false,
      importedCount: 0,
      updatedCount: 0,
      deletedCount: 0,
      duplicateCount: 0,
      message: errMsg
    };
  }

  const rows = parseCSVToArray(csvText);
  return await processGoogleSheetRows(rows);
}

/**
 * Collects Tx IDs currently waiting in the offline outbox so Sheet pulls never overwrite unsent local edits.
 */
function getPendingOutboxTxIds(): Set<string> {
  const ids = new Set<string>();
  try {
    if (typeof localStorage === 'undefined') return ids;
    const raw = localStorage.getItem(SHEET_OUTBOX_KEY);
    if (!raw) return ids;
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && typeof item.txId === 'string' && item.txId.trim()) {
          ids.add(item.txId.trim());
        }
      }
    }
  } catch {}
  return ids;
}

/**
 * Process parsed Google Sheet rows with intelligent dynamic header detection, 2-way Tx ID updates/deletions, and insert into IndexedDB
 */
export async function processGoogleSheetRows(rows: any[][]): Promise<{
  success: boolean;
  importedCount: number;
  updatedCount: number;
  deletedCount: number;
  duplicateCount: number;
  message: string;
}> {
  const cleanRows = rows.filter(r => r && Array.isArray(r) && r.some(c => String(c ?? '').trim().length > 0));

  if (cleanRows.length < 2) {
    return {
      success: true,
      importedCount: 0,
      updatedCount: 0,
      deletedCount: 0,
      duplicateCount: 0,
      message: 'Connected to Google Sheet successfully! The sheet is currently fresh or has only headers.'
    };
  }

  // Scan first 6 rows to locate true header row
  let headerRowIdx = -1;
  const colMap = {
    date: -1,
    time: -1,
    type: -1,
    billingMonth: -1,
    category: -1,
    subCategory: -1,
    subBeneficiary: -1,
    merchant: -1,
    amount: -1,
    receiptAmount: -1,
    currency: -1,
    pkrAmount: -1,
    account: -1,
    destAccount: -1,
    destAmount: -1,
    channel: -1,
    phone: -1,
    multiplierNote: -1,
    notes: -1,
    khums: -1,
    txId: -1,
    status: -1,
    fxLocked: -1
  };

  for (let r = 0; r < Math.min(cleanRows.length, 6); r++) {
    const row = cleanRows[r].map(c => String(c || '').trim().toLowerCase());
    const dateIdx = row.findIndex(c => c === 'date' || c === 'last updated' || c.includes('date'));
    const amtIdx = row.findIndex(c => c === 'amount' || c === 'amount (conv)');
    const catIdx = row.findIndex(c => c === 'category');

    if (dateIdx !== -1 && (amtIdx !== -1 || catIdx !== -1)) {
      headerRowIdx = r;
      colMap.date = dateIdx;
      colMap.time = row.findIndex(c => c === 'time' || c === 'tx time' || c === 'transaction time');
      colMap.type = row.findIndex(c => c === 'type');
      colMap.billingMonth = row.findIndex(c => c === 'billing month' || c === 'month');
      colMap.category = catIdx;
      colMap.subCategory = row.findIndex(c => c === 'sub-category');
      colMap.subBeneficiary = row.findIndex(c => c.includes('beneficiary') || c.includes('student'));
      colMap.merchant = row.findIndex(c => c === 'paid to / source' || c.includes('spent at') || c.includes('merchant') || c === 'desc.' || c.includes('description'));
      colMap.amount = amtIdx !== -1 ? amtIdx : 6;
      colMap.receiptAmount = row.findIndex(c => c === 'slip amount' || c === 'receipt amount' || c === 'slip');
      colMap.currency = row.findIndex(c => c === 'currency');
      colMap.pkrAmount = row.findIndex(c => c.includes('pkr') || c.includes('conv'));
      const srcIdx = row.findIndex(c => c === 'source account');
      colMap.account = srcIdx !== -1 ? srcIdx : row.findIndex(c => c.includes('account') || c.includes('income source') || c.includes('source'));
      colMap.destAccount = row.findIndex(c => c === 'destination account' || c === 'to account');
      colMap.destAmount = row.findIndex(c => c === 'destination amount');
      colMap.channel = row.findIndex(c => c === 'channel' || c.includes('channel') || c.includes('payment'));
      colMap.phone = row.findIndex(c => c.includes('phone') || c.includes('mobile'));
      colMap.multiplierNote = row.findIndex(c => c.includes('multiplier'));
      colMap.notes = row.findIndex(c => c.includes('note') || c.includes('comment') || c.includes('desc'));
      colMap.khums = row.findIndex(c => c === 'khums');
      colMap.txId = row.findIndex(c => c === 'tx id' || c === 'txid');
      colMap.status = row.findIndex(c => c === 'status' || c === 'deleted');
      colMap.fxLocked = row.findIndex(c => c === 'fx locked' || c === 'fxlocked');
      break;
    }
  }

  // Fallback defaults for standard 14-column ledger
  if (headerRowIdx === -1) {
    headerRowIdx = 0;
    colMap.date = 0;
    colMap.billingMonth = 1;
    colMap.category = 2;
    colMap.subCategory = 3;
    colMap.subBeneficiary = 4;
    colMap.merchant = 5;
    colMap.amount = 6;
    colMap.currency = 7;
    colMap.pkrAmount = 8;
    colMap.account = 9;
    colMap.channel = 10;
    colMap.phone = 11;
    colMap.multiplierNote = 12;
    colMap.notes = 13;
  }

  const existingTx = await db.transactions.toArray();
  const existingById = new Map<string, Transaction>();
  for (const t of existingTx) existingById.set(t.id, t);
  const deletedRows = await db.deleted_transactions.toArray();
  const deletedTxIds = new Set<string>(deletedRows.map(d => d.originalTxId));
  const deletedFingerprints = new Set<string>(deletedRows.map(d => d.fingerprint));
  const deletedLooseFingerprints = new Set<string>(
    deletedRows.map(
      d => `${d.transaction?.date || ''}|${Number(d.transaction?.amount || 0).toFixed(2)}|${d.transaction?.currency || ''}`
    )
  );
  const pendingOutboxTxIds = getPendingOutboxTxIds();
  const accounts = await db.accounts.toArray();
  let importedCount = 0;
  let updatedCount = 0;
  let deletedCount = 0;
  let duplicateCount = 0;

  for (let i = headerRowIdx + 1; i < cleanRows.length; i++) {
    const row = cleanRows[i];
    if (!row || row.length === 0) continue;

    const rawDateStr = colMap.date !== -1 && row[colMap.date] !== undefined ? String(row[colMap.date]).trim() : '';
    if (!rawDateStr || rawDateStr === '-' || rawDateStr === '?' || rawDateStr.toLowerCase().includes('total') || rawDateStr.toLowerCase().includes('ledger')) {
      continue;
    }

    // Clean date (Apps Script serializes Sheet Date cells as UTC ISO timestamps like 2026-11-30T20:00:00.000Z for Dec 1 +04:00)
    let date = rawDateStr;
    if (date.includes('T')) {
      const parsedDt = new Date(date);
      date = !isNaN(parsedDt.getTime()) ? getLocalISODate(parsedDt) : date.split('T')[0];
    }

    // Clean amount
    const rawAmtVal = colMap.amount !== -1 && row[colMap.amount] !== undefined ? row[colMap.amount] : 0;
    let amount = 0;
    if (typeof rawAmtVal === 'number') {
      amount = Math.abs(rawAmtVal);
    } else {
      const parsedNum = parseFloat(String(rawAmtVal).replace(/[^0-9.-]/g, ''));
      amount = isNaN(parsedNum) ? 0 : Math.abs(parsedNum);
    }

    if (amount === 0) continue;

    // Currency
    let currency: Currency = 'PKR';
    if (colMap.currency !== -1 && row[colMap.currency]) {
      const cStr = String(row[colMap.currency]).trim().toUpperCase();
      if (cStr.includes('AED')) currency = 'AED';
      else if (cStr.includes('USD')) currency = 'USD';
      else if (cStr.includes('GBP')) currency = 'GBP';
      else if (/^[A-Z]{3}$/.test(cStr)) currency = cStr;
    }

    const rawType = colMap.type !== -1 && row[colMap.type] ? String(row[colMap.type]).trim().toUpperCase() : 'EXPENSE';
    const txType: TransactionType = (
      ['EXPENSE', 'INCOME', 'TRANSFER', 'CREDIT_CARD_SWIPE', 'CREDIT_CARD_PAYMENT'].includes(rawType)
        ? rawType
        : 'EXPENSE'
    ) as TransactionType;

    // Category, Sub-Category & Merchant
    const category = colMap.category !== -1 && row[colMap.category] ? String(row[colMap.category]).trim() : 'Misc';
    const subCategory = colMap.subCategory !== -1 && row[colMap.subCategory] ? String(row[colMap.subCategory]).trim() : '';
    const subBeneficiary = colMap.subBeneficiary !== -1 && row[colMap.subBeneficiary] ? String(row[colMap.subBeneficiary]).trim() : '';
    const merchant = colMap.merchant !== -1 && row[colMap.merchant] ? String(row[colMap.merchant]).trim() : (subBeneficiary || category);
    const rawBilling = colMap.billingMonth !== -1 && row[colMap.billingMonth] ? String(row[colMap.billingMonth]).trim() : '';
    let billingMonth = date.substring(0, 7);
    if (rawBilling) {
      if (rawBilling.includes('T')) {
        const parsedBm = new Date(rawBilling);
        billingMonth = !isNaN(parsedBm.getTime()) ? getLocalISODate(parsedBm).slice(0, 7) : rawBilling.slice(0, 7);
      } else {
        billingMonth = rawBilling;
      }
    }
    const paymentChannel = colMap.channel !== -1 && row[colMap.channel] ? String(row[colMap.channel]).trim() : 'Direct Bank Transfer';
    const phone = colMap.phone !== -1 && row[colMap.phone] ? String(row[colMap.phone]).trim() : '';
    const notes = colMap.notes !== -1 && row[colMap.notes] ? String(row[colMap.notes]).trim() : '';
    const rawAccountName = colMap.account !== -1 && row[colMap.account] ? String(row[colMap.account]).trim() : 'Al Habib - Rs';
    const rawDestAccountName = colMap.destAccount !== -1 && row[colMap.destAccount] ? String(row[colMap.destAccount]).trim() : '';
    const rawDestAmt = colMap.destAmount !== -1 && row[colMap.destAmount] !== '' && row[colMap.destAmount] !== undefined
      ? parseFloat(String(row[colMap.destAmount]).replace(/[^0-9.-]/g, ''))
      : NaN;
    const destinationAmount = !isNaN(rawDestAmt) && rawDestAmt > 0 ? rawDestAmt : undefined;
    const khumsFlag = colMap.khums !== -1 && String(row[colMap.khums] || '').trim().toLowerCase() === 'yes';
    const rawTimeStr = colMap.time !== -1 && row[colMap.time] !== undefined ? String(row[colMap.time]).trim() : '';
    const txTimeMatch = rawTimeStr.match(/^(\d{1,2}):(\d{2})/);
    const transactionTime = txTimeMatch
      ? `${txTimeMatch[1].padStart(2, '0')}:${txTimeMatch[2]}`
      : undefined;
    const rawSlipAmt =
      colMap.receiptAmount !== -1 && row[colMap.receiptAmount] !== '' && row[colMap.receiptAmount] !== undefined
        ? parseFloat(String(row[colMap.receiptAmount]).replace(/[^0-9.-]/g, ''))
        : NaN;
    const receiptAmount = !isNaN(rawSlipAmt) && rawSlipAmt > 0 ? Math.round(rawSlipAmt * 100) / 100 : undefined;
    const tipOrExtraAmount =
      receiptAmount !== undefined ? Math.round((amount - receiptAmount) * 100) / 100 : undefined;
    const rowTxId = colMap.txId !== -1 && row[colMap.txId] ? String(row[colMap.txId]).trim() : '';
    const rawStatus = colMap.status !== -1 && row[colMap.status] !== undefined ? String(row[colMap.status]).trim().toLowerCase() : '';
    const isMarkedDeleted =
      rawStatus === 'deleted' ||
      rawStatus === 'delete' ||
      rawStatus === 'yes' ||
      rawStatus === 'true' ||
      notes.trim().toUpperCase().startsWith('[DELETED]');

    // Safe Sheet -> App deletion: only delete when explicitly marked Deleted/DELETED and not pending in local outbox
    if (isMarkedDeleted) {
      if (rowTxId && existingById.has(rowTxId) && !pendingOutboxTxIds.has(rowTxId)) {
        await db.transactions.delete(rowTxId);
        existingById.delete(rowTxId);
        deletedCount++;
      }
      continue;
    }

    // Conflict guard: do not overwrite locally edited/queued Tx ID until outbox flushes
    if (rowTxId && pendingOutboxTxIds.has(rowTxId)) {
      duplicateCount++;
      continue;
    }

    const accountId = mapAccountNameToId(rawAccountName, accounts, currency);
    const destAccountId = rawDestAccountName ? mapAccountNameToId(rawDestAccountName, accounts, currency) : undefined;

    // Tombstone guard: never resurrect locally deleted transactions on refresh/pull
    const rowFingerprint = buildTransactionFingerprint({
      date,
      amount,
      currency,
      type: txType,
      sourceAccountId: txType === 'INCOME' ? undefined : accountId,
      destinationAccountId: txType === 'INCOME' ? accountId : destAccountId
    });
    const looseFingerprint = `${date}|${Number(amount).toFixed(2)}|${currency}`;
    if (
      (rowTxId && deletedTxIds.has(rowTxId)) ||
      deletedFingerprints.has(rowFingerprint) ||
      deletedLooseFingerprints.has(looseFingerprint)
    ) {
      duplicateCount++;
      continue;
    }

    if (rowTxId && existingById.has(rowTxId)) {
      const existing = existingById.get(rowTxId)!;
      const hasDiff =
        existing.date !== date ||
        existing.type !== txType ||
        Math.abs((existing.amount || 0) - amount) > 0.005 ||
        existing.currency !== currency ||
        (existing.category || '') !== category ||
        (existing.subCategory || '') !== subCategory ||
        (existing.merchantOrRecipient || '') !== merchant ||
        (existing.subBeneficiary || '') !== subBeneficiary ||
        (existing.paymentChannel || '') !== paymentChannel ||
        (existing.billingMonth || '') !== billingMonth ||
        (existing.description || '') !== notes ||
        Boolean(existing.isKhumsPayment) !== khumsFlag ||
        (transactionTime !== undefined && (existing.transactionTime || '') !== transactionTime) ||
        (receiptAmount !== undefined && Math.abs((existing.receiptAmount ?? 0) - receiptAmount) > 0.005) ||
        (destinationAmount !== undefined && Math.abs((existing.destinationAmount ?? existing.amount) - destinationAmount) > 0.005);

      if (hasDiff) {
        const fxLockedCell = colMap.fxLocked !== -1 ? String(row[colMap.fxLocked] || '').trim().toLowerCase() : '';
        const rowFxLocked = fxLockedCell === 'yes' || fxLockedCell === 'true' || fxLockedCell === 'locked';
        const rowPKR =
          colMap.pkrAmount !== -1 && row[colMap.pkrAmount] !== '' && row[colMap.pkrAmount] !== undefined
            ? parseFloat(String(row[colMap.pkrAmount]).replace(/[^0-9.-]/g, ''))
            : NaN;
        const converted = await convertToPKR(amount, currency);
        const finalPKR = rowFxLocked && !isNaN(rowPKR) && rowPKR > 0 ? rowPKR : converted.amountPKR;
        const finalFxRate = rowFxLocked && !isNaN(rowPKR) && rowPKR > 0 && amount > 0 ? rowPKR / amount : converted.fxRate;
        await db.transactions.update(existing.id, {
          date,
          transactionTime: transactionTime ?? existing.transactionTime,
          type: txType,
          amount,
          currency,
          convertedAmountPKR: finalPKR,
          fxRateUsed: finalFxRate,
          fxLocked: rowFxLocked || existing.fxLocked || undefined,
          category,
          subCategory: subCategory || undefined,
          subBeneficiary: subBeneficiary || undefined,
          merchantOrRecipient: merchant || undefined,
          paymentChannel: paymentChannel || undefined,
          billingMonth,
          description: notes || undefined,
          sourceAccountId: txType === 'INCOME' ? undefined : accountId,
          destinationAccountId: txType === 'INCOME' ? accountId : destAccountId,
          destinationAmount,
          receiptAmount: receiptAmount ?? existing.receiptAmount,
          tipOrExtraAmount: tipOrExtraAmount ?? existing.tipOrExtraAmount,
          isKhumsPayment: khumsFlag || undefined
        });
        updatedCount++;
      } else {
        duplicateCount++;
      }
      continue;
    }

    // Deduplication check for rows without Tx ID
    const exactMatch = await checkExactDuplicate(date, amount, currency, accountId, merchant);
    if (exactMatch) {
      duplicateCount++;
      continue;
    }

    const fuzzyMatch = await checkFuzzyDuplicate(date, amount, currency);
    if (fuzzyMatch) {
      duplicateCount++;
      continue;
    }

    const fxLockedCell = colMap.fxLocked !== -1 ? String(row[colMap.fxLocked] || '').trim().toLowerCase() : '';
    const rowFxLocked = fxLockedCell === 'yes' || fxLockedCell === 'true' || fxLockedCell === 'locked';
    const rowPKR =
      colMap.pkrAmount !== -1 && row[colMap.pkrAmount] !== '' && row[colMap.pkrAmount] !== undefined
        ? parseFloat(String(row[colMap.pkrAmount]).replace(/[^0-9.-]/g, ''))
        : NaN;
    const converted = await convertToPKR(amount, currency);
    const finalPKR = rowFxLocked && !isNaN(rowPKR) && rowPKR > 0 ? rowPKR : converted.amountPKR;
    const finalFxRate = rowFxLocked && !isNaN(rowPKR) && rowPKR > 0 && amount > 0 ? rowPKR / amount : converted.fxRate;

    const tx: Transaction = {
      id: rowTxId || `gsheet-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 6)}`,
      date,
      transactionTime,
      billingMonth,
      type: txType,
      amount,
      currency,
      convertedAmountPKR: finalPKR,
      fxRateUsed: finalFxRate,
      fxLocked: rowFxLocked || undefined,
      category,
      subCategory: subCategory || subBeneficiary || undefined,
      subBeneficiary: subBeneficiary || undefined,
      merchantOrRecipient: merchant,
      sourceAccountId: txType === 'INCOME' ? undefined : accountId,
      destinationAccountId: txType === 'INCOME' ? accountId : destAccountId,
      destinationAmount,
      sourceChannel: 'EXCEL',
      paymentChannel,
      beneficiaryPhone: phone,
      description: notes || `Synced from Google Sheet (${merchant})`,
      receiptAmount,
      tipOrExtraAmount,
      isKhumsPayment: khumsFlag || undefined,
      status: 'CONFIRMED'
    };

    const guard = validateTransactionSafeguard(tx, existingTx, accounts, {
      enforceBaselineCutoff: true
    });
    if (!guard.allow) {
      pushAppNotification({
        kind: 'SAFEGUARD_FLAG',
        title: 'Sheet Pull Safeguard Blocked Row',
        detail: guard.blockReason || `Blocked row ${tx.merchantOrRecipient || tx.category}`,
        severity: 'warning'
      });
      duplicateCount++;
      continue;
    }
    if (guard.warnings.length > 0) {
      pushAppNotification({
        kind: 'SAFEGUARD_FLAG',
        title: `Sheet Pull Flagged: ${tx.merchantOrRecipient || tx.category}`,
        detail: guard.warnings.join(' • '),
        severity: 'warning'
      });
    }

    await db.transactions.add(tx);
    existingTx.push(tx);
    existingById.set(tx.id, tx);
    importedCount++;
  }

  if (importedCount > 0 || updatedCount > 0 || deletedCount > 0) {
    await recalculateAllAccountBalances();
    pushAppNotification({
      kind: 'SHEET_PULL',
      title: 'Google Sheet Pull Complete',
      detail: `${importedCount} imported, ${updatedCount} updated, ${deletedCount} deleted (${duplicateCount} skipped).`,
      severity: 'info'
    });
  }

  saveGoogleSheetConfig({
    lastSyncTimestamp: new Date().toISOString(),
    syncStatus: 'SUCCESS',
    lastSyncMessage: `Synced Sheet: ${importedCount} imported, ${updatedCount} updated, ${deletedCount} deleted (${duplicateCount} unchanged).`
  });

  return {
    success: true,
    importedCount,
    updatedCount,
    deletedCount,
    duplicateCount,
    message: `Synced Sheet: ${importedCount} imported, ${updatedCount} updated, ${deletedCount} deleted (${duplicateCount} unchanged).`
  };
}

function mapAccountNameToId(name: string, accounts: Account[], currency: Currency): string {
  const norm = name.toLowerCase().trim();
  const stripped = norm.replace(/\s*\([a-z]{3}\)\s*$/i, '').trim();

  const exactMatch = accounts.find(
    a => a.name.toLowerCase() === norm || a.name.toLowerCase() === stripped || a.id.toLowerCase() === norm
  );
  if (exactMatch) return exactMatch.id;

  if (norm.includes('mashriq') || norm.includes('mashreq')) {
    if (norm.includes('card')) return 'mashriq-card-aed';
    if (norm.includes('aed') && !norm.includes('rs')) return 'mashriq-aed';
    return 'mashriq-rs-pkr';
  }
  if (norm.includes('e islamic') || norm.includes('emirates islamic') || norm.includes('switch')) {
    if (norm.includes('amazon')) return 'e-islamic-amazon-aed';
    if (norm.includes('cashback') && !norm.includes('switch')) return 'e-islamic-cashback-aed';
    return 'e-islamic-aed';
  }
  if (norm.includes('habib')) return 'al-habib-pkr';
  if (norm.includes('nayapay')) return 'nayapay-pkr';
  if (norm.includes('scb') || norm.includes('standard chartered')) return 'scb-pkr';
  if (norm.includes('wallet') || norm.includes('cash')) return 'cash-pkr';
  if (norm.includes('adcb')) {
    if (norm.includes('lulu')) return 'adcb-lulu-credit-card-aed';
    if (norm.includes('touch') && norm.includes('card')) return 'adcb-touch-point-credit-card-aed';
    if (norm.includes('touch')) return 'adcb-touch-points-aed';
    return 'adcb-aed';
  }
  if (norm.includes('wise')) return 'wise-usd';
  if (norm.includes('hbl')) return 'hbl-pkr';

  const curMatch = accounts.find(a => a.currency === currency);
  return curMatch ? curMatch.id : 'al-habib-pkr';
}

/**
 * Simple CSV parser helper
 */
export function parseCSVToArray(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
  return lines.map(line => {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        inQuotes = !inQuotes;
      } else if (c === ',' && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += c;
      }
    }
    result.push(cur.trim());
    return result;
  });
}

/**
 * Import account balances directly from an exported Google Sheet `Totals` tab CSV.
 * Deduplicates identical rows (e.g. duplicate Paypal / Shares rows) and updates balances.
 */
export async function importTotalsCsvText(csvText: string): Promise<{ updatedCount: number; skippedDuplicates: number }> {
  const rows = parseCSVToArray(csvText);
  const headerIdx = rows.findIndex(r =>
    r.some(c => c.toLowerCase().includes('income') && c.toLowerCase().includes('destination')) &&
    r.some(c => c.toLowerCase() === 'currency')
  );
  if (headerIdx === -1) {
    throw new Error('Could not find "Income Destination" and "Currency" columns in CSV.');
  }

  const header = rows[headerIdx].map(c => c.toLowerCase());
  const nameCol = header.findIndex(c => c.includes('destination'));
  const curCol = header.findIndex(c => c === 'currency');
  const actualCol = header.findIndex(c => c.includes('total (actual)'));

  const accounts = await db.accounts.toArray();
  const seen = new Set<string>();
  let updatedCount = 0;
  let skippedDuplicates = 0;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    const rawName = (row[nameCol] || '').replace(/\s+/g, ' ').trim();
    if (!rawName) continue;
    const rawCur = (row[curCol] || 'PKR').trim().toUpperCase();
    const rawVal = (row[actualCol] || '0').replace(/,/g, '');
    const match = rawVal.match(/-?[0-9]+(?:\.[0-9]+)?/);
    const balance = match ? parseFloat(match[0]) : 0;

    const dedupeKey = `${rawName.toLowerCase()}|${rawCur}|${balance}`;
    if (seen.has(dedupeKey)) {
      skippedDuplicates++;
      continue;
    }
    seen.add(dedupeKey);

    const existing = accounts.find(
      a => a.name.toLowerCase() === rawName.toLowerCase() && a.currency.toUpperCase() === rawCur
    );
    if (existing) {
      await db.accounts.update(existing.id, {
        initialBalance: balance,
        currentBalance: balance,
        updatedAt: new Date().toISOString()
      });
      updatedCount++;
    } else {
      const lower = rawName.toLowerCase();
      const isLoan = lower.includes('loan') || (row[0] || '').toLowerCase().includes('loan');
      const isCard = lower.includes('credit card');
      const isCustodial = lower.includes('wife');
      await db.accounts.add({
        id: `${lower.replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${rawCur.toLowerCase()}-${Date.now().toString(36)}`,
        name: rawName,
        type: isLoan ? 'LOAN_RECEIVABLE' : isCard ? 'CREDIT_CARD' : isCustodial ? 'CUSTODIAL' : 'BANK',
        currency: rawCur,
        initialBalance: balance,
        currentBalance: balance,
        isCustodial,
        isKhumsExempt: isCustodial || isCard,
        country: rawCur === 'PKR' ? 'PK' : rawCur === 'AED' ? 'AE' : 'INTL',
        subAccountName: isLoan ? rawName.replace(/\bloan\b/i, '').trim() : undefined,
        counterpartyType: isLoan ? 'PERSON' : undefined,
        updatedAt: new Date().toISOString(),
        notes: 'Imported from Totals CSV'
      });
      updatedCount++;
    }
  }

  await recalculateAllAccountBalances();
  return { updatedCount, skippedDuplicates };
}

const SHEET_OUTBOX_KEY = 'sada_hisab_sheet_outbox_v1';

export const ORGANIZED_SHEET_HEADERS = [
  'Date',
  'Type',
  'Category',
  'Sub-Category',
  'Paid To / Source',
  'Sub-Beneficiary',
  'Channel',
  'Source Account',
  'Destination Account',
  'Amount',
  'Currency',
  'Destination Amount',
  'PKR Equiv',
  'Billing Month',
  'Khums',
  'Notes',
  'Tx ID',
  'Time',
  'Slip Amount',
  'FX Locked'
];

export function buildSheetRowForTransaction(
  tx: Transaction,
  accountMap: Map<string, string>
): (string | number)[] {
  const srcName = tx.sourceAccountId ? accountMap.get(tx.sourceAccountId) || tx.sourceAccountId : '';
  const dstName = tx.destinationAccountId ? accountMap.get(tx.destinationAccountId) || tx.destinationAccountId : '';
  return [
    tx.date || '',
    tx.type,
    tx.category || '',
    tx.subCategory || '',
    tx.merchantOrRecipient || '',
    tx.subBeneficiary || '',
    tx.paymentChannel || '',
    srcName,
    dstName,
    Number(tx.amount || 0),
    tx.currency || 'PKR',
    tx.destinationAmount !== undefined ? Number(tx.destinationAmount) : '',
    Math.round(Number(tx.convertedAmountPKR || 0) * 100) / 100,
    tx.billingMonth || (tx.date ? tx.date.slice(0, 7) : ''),
    tx.isKhumsPayment || (tx.category || '').toLowerCase() === 'khums' ? 'Yes' : 'No',
    tx.description || tx.itemizedList || '',
    tx.id,
    tx.transactionTime || '',
    tx.receiptAmount !== undefined ? Number(tx.receiptAmount) : '',
    tx.fxLocked ? 'Yes' : 'No'
  ];
}

export async function backupVaultViaAppsScript(
  jsonPayload: string,
  fileName = `SadaHisab_Vault_${new Date().toISOString().slice(0, 10)}.json`
): Promise<{ success: boolean; error?: string }> {
  const config = getGoogleSheetConfig();
  if (config.isExplicitlyUnlinked) {
    return { success: false, error: 'Google Sheet is unlinked.' };
  }
  const url = config.appsScriptWebAppUrl || DEFAULT_APPS_SCRIPT_URL;
  if (!url) {
    return { success: false, error: 'No Apps Script URL configured.' };
  }
  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'backupVault',
        fileName,
        payload: jsonPayload
      })
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Apps Script Drive backup failed.' };
  }
}

function enqueueSheetOutbox(payload: Record<string, unknown>) {
  try {
    const raw = localStorage.getItem(SHEET_OUTBOX_KEY);
    const list: Record<string, unknown>[] = raw ? JSON.parse(raw) : [];
    list.push(payload);
    localStorage.setItem(SHEET_OUTBOX_KEY, JSON.stringify(list.slice(-200)));
  } catch {}
}

export function getSheetOutboxCount(): number {
  try {
    const raw = localStorage.getItem(SHEET_OUTBOX_KEY);
    if (!raw) return 0;
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

export async function flushSheetOutbox(): Promise<{ flushed: number; remaining: number }> {
  const config = getGoogleSheetConfig();
  if (config.isExplicitlyUnlinked) return { flushed: 0, remaining: getSheetOutboxCount() };
  const url = config.appsScriptWebAppUrl || DEFAULT_APPS_SCRIPT_URL;
  if (!url) return { flushed: 0, remaining: getSheetOutboxCount() };
  let list: Record<string, unknown>[] = [];
  try {
    const raw = localStorage.getItem(SHEET_OUTBOX_KEY);
    list = raw ? JSON.parse(raw) : [];
  } catch {
    list = [];
  }
  if (!Array.isArray(list) || list.length === 0) return { flushed: 0, remaining: 0 };

  let flushed = 0;
  const remaining: Record<string, unknown>[] = [];
  for (let i = 0; i < list.length; i++) {
    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(list[i])
      });
      flushed++;
    } catch {
      remaining.push(...list.slice(i));
      break;
    }
  }
  try {
    if (remaining.length === 0) localStorage.removeItem(SHEET_OUTBOX_KEY);
    else localStorage.setItem(SHEET_OUTBOX_KEY, JSON.stringify(remaining));
  } catch {}
  if (flushed > 0) {
    saveGoogleSheetConfig({
      lastSyncTimestamp: new Date().toISOString(),
      syncStatus: 'SUCCESS',
      lastSyncMessage: `Flushed ${flushed} queued sheet update(s)`
    });
  }
  return { flushed, remaining: remaining.length };
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    flushSheetOutbox().catch(() => {});
  });
}

let lastAutoPullAt = 0;

export async function autoSyncGoogleSheetInBackground(force = false): Promise<{
  changed: boolean;
  importedCount: number;
  updatedCount: number;
  deletedCount: number;
}> {
  const now = Date.now();
  if (!force && now - lastAutoPullAt < 60_000) {
    return { changed: false, importedCount: 0, updatedCount: 0, deletedCount: 0 };
  }
  lastAutoPullAt = now;
  try {
    await flushSheetOutbox();
    const res = await pullFromGoogleSheet('Expense');
    const changed = (res.importedCount || 0) > 0 || (res.updatedCount || 0) > 0 || (res.deletedCount || 0) > 0;
    return {
      changed,
      importedCount: res.importedCount || 0,
      updatedCount: res.updatedCount || 0,
      deletedCount: res.deletedCount || 0
    };
  } catch {
    return { changed: false, importedCount: 0, updatedCount: 0, deletedCount: 0 };
  }
}

export async function pushTransactionToGoogleSheet(
  tx: Transaction,
  action: 'ADD' | 'UPDATE' | 'DELETE' = 'ADD'
): Promise<{ ok: boolean; queued?: boolean }> {
  const config = getGoogleSheetConfig();
  if (config.isExplicitlyUnlinked) return { ok: false };
  const url = config.appsScriptWebAppUrl || DEFAULT_APPS_SCRIPT_URL;
  if (!url) return { ok: false };

  const accounts = await db.accounts.toArray();
  const pushGuard = validateTransactionSafeguard(tx, [], accounts, { enforceBaselineCutoff: false });
  if (pushGuard.warnings.length > 0) {
    pushAppNotification({
      kind: 'SAFEGUARD_FLAG',
      title: `Sheet Push Flagged: ${tx.merchantOrRecipient || tx.category}`,
      detail: pushGuard.warnings.join(' • '),
      severity: 'warning'
    });
  }
  const accMap = new Map<string, string>();
  for (const a of accounts) accMap.set(a.id, `${a.name} (${a.currency})`);

  const payload =
    action === 'DELETE'
      ? {
          action: 'DELETE_TRANSACTION',
          txId: tx.id,
          date: tx.date,
          amount: tx.amount,
          currency: tx.currency,
          fingerprint: buildTransactionFingerprint(tx)
        }
      : {
          action: action === 'UPDATE' ? 'UPSERT_TRANSACTION' : 'ADD_TRANSACTION',
          txId: tx.id,
          row: buildSheetRowForTransaction(tx, accMap)
        };

  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    saveGoogleSheetConfig({
      lastSyncTimestamp: new Date().toISOString(),
      syncStatus: 'SUCCESS',
      lastSyncMessage: `Auto-synced ${action.toLowerCase()} (${tx.category})`
    });
    pushAppNotification({
      kind: 'SHEET_PUSH',
      title: `Sheet ${action === 'DELETE' ? 'Delete' : action === 'UPDATE' ? 'Update' : 'Push'}: ${tx.merchantOrRecipient || tx.category}`,
      detail: `${tx.amount} ${tx.currency} synced to Google Sheet`,
      severity: 'info'
    });
    return { ok: true };
  } catch {
    enqueueSheetOutbox(payload);
    return { ok: false, queued: true };
  }
}

async function buildSnapshotPayloads() {
  const [accounts, transactions, fxRates, categoryBudgets, rosterItems, loans, khumsSnapshots] = await Promise.all([
    db.accounts.toArray(),
    db.transactions.toArray(),
    db.fx_rates.toArray(),
    loadCategoryBudgets().catch(() => ({} as Record<string, number>)),
    db.roster_items.toArray(),
    db.loans.toArray(),
    db.khums_snapshots.toArray()
  ]);
  const accMap = new Map<string, string>();
  for (const a of accounts) accMap.set(a.id, `${a.name} (${a.currency})`);

  const sorted = [...transactions].sort(compareTransactionsDateTimeDesc);
  const rows = sorted.map(tx => buildSheetRowForTransaction(tx, accMap));

  const accountRows: any[][] = [
    ['Account Name', 'Type', 'Currency', 'Current Balance', 'PKR Equivalent', 'AED Equivalent', 'Custodial'],
    ...[...accounts]
      .sort((a, b) => {
        const bPkr = (b.currentBalance || 0) * getSyncFXRate(b.currency, fxRates);
        const aPkr = (a.currentBalance || 0) * getSyncFXRate(a.currency, fxRates);
        return bPkr - aPkr;
      })
      .map(a => {
        const bal = Number((a.currentBalance || 0).toFixed(2));
        const pkr = bal * getSyncFXRate(a.currency, fxRates);
        const aed = convertCurrencySync(pkr, 'PKR', 'AED', fxRates);
        return [
          a.name,
          a.type,
          a.currency,
          bal,
          Number(pkr.toFixed(2)),
          Number(aed.toFixed(2)),
          a.isCustodial ? 'Yes' : 'No'
        ];
      })
  ];

  const monthTotals = new Map<string, { inflow: number; outflow: number }>();
  const currentMonth = getLocalYearMonth();
  const currentMonthSpentByCat = new Map<string, number>();

  for (const tx of transactions) {
    if (!tx.date) continue;
    const m = tx.date.slice(0, 7);
    const cur = monthTotals.get(m) || { inflow: 0, outflow: 0 };
    const pkr = tx.convertedAmountPKR || tx.amount || 0;
    if (tx.type === 'INCOME') cur.inflow += pkr;
    else if (tx.type === 'EXPENSE' || tx.type === 'CREDIT_CARD_SWIPE') {
      cur.outflow += pkr;
      if (m === currentMonth) {
        const cat = tx.category || 'Uncategorized';
        currentMonthSpentByCat.set(cat, (currentMonthSpentByCat.get(cat) || 0) + pkr);
      }
    }
    monthTotals.set(m, cur);
  }

  const monthlySummaryRows: any[][] = [
    ['Month', 'Inflow (PKR)', 'Outflow (PKR)', 'Net Savings (PKR)', 'Savings Rate', 'Inflow (AED)', 'Outflow (AED)', 'Net (AED)'],
    ...[...monthTotals.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([m, v]) => {
        const net = v.inflow - v.outflow;
        const rate = v.inflow > 0 ? Number((net / v.inflow).toFixed(4)) : 0;
        const inAed = convertCurrencySync(v.inflow, 'PKR', 'AED', fxRates);
        const outAed = convertCurrencySync(v.outflow, 'PKR', 'AED', fxRates);
        return [
          m,
          Math.round(v.inflow),
          Math.round(v.outflow),
          Math.round(net),
          rate,
          Number(inAed.toFixed(2)),
          Number(outAed.toFixed(2)),
          Number((inAed - outAed).toFixed(2))
        ];
      })
  ];

  const allCats = new Set<string>([
    ...Object.keys(categoryBudgets || {}),
    ...Array.from(currentMonthSpentByCat.keys())
  ]);
  const budgetRows: any[][] = [
    ['Category', 'Monthly Budget (PKR)', 'Spent This Month (PKR)', 'Remaining (PKR)', 'Used %', 'Status'],
    ...[...allCats]
      .filter(c => (categoryBudgets[c] || 0) > 0 || (currentMonthSpentByCat.get(c) || 0) > 0)
      .sort((a, b) => (currentMonthSpentByCat.get(b) || 0) - (currentMonthSpentByCat.get(a) || 0))
      .map(cat => {
        const limit = Math.round(categoryBudgets[cat] || 0);
        const spent = Math.round(currentMonthSpentByCat.get(cat) || 0);
        const rem = limit > 0 ? limit - spent : 0;
        const pct = limit > 0 ? Number((spent / limit).toFixed(4)) : 0;
        const status = limit <= 0 ? 'NO BUDGET' : pct >= 1 ? 'OVER BUDGET' : pct >= 0.8 ? 'NEAR LIMIT' : 'ON TRACK';
        return [cat, limit, spent, rem, pct, status];
      })
  ];

  const sponsorshipRows: any[][] = [
    ['Beneficiary / Student', 'Category', 'Monthly Amount', 'Currency', 'PKR Equivalent', 'Phone', 'WhatsApp', 'Payment Channel', 'Status', 'Notes'],
    ...[...rosterItems]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(r => [
        r.name,
        r.category,
        Number((r.defaultAmount || 0).toFixed(2)),
        r.currency,
        Math.round((r.defaultAmount || 0) * getSyncFXRate(r.currency, fxRates)),
        r.beneficiaryPhone || '',
        r.whatsappNumber || '',
        r.paymentChannel || '',
        r.isActive ? 'ACTIVE' : 'PAUSED',
        r.notes || ''
      ])
  ];

  const coordinatorGroups = await db.coordinator_groups.toArray();
  const breakdownRows: any[][] = [
    ['Recipient Account', 'Phone', 'WhatsApp', 'Bank / Wallet', 'Student / Fee Item', 'Father Name', 'School / College', 'Class', 'Roll / GR No', 'Amount (PKR)', 'Month Status', 'Online Pay / 1Bill', 'Notes']
  ];
  for (const g of [...coordinatorGroups].sort((a, b) => a.coordinatorName.localeCompare(b.coordinatorName))) {
    for (const sub of g.subItems || []) {
      const mState = sub.monthlyStatus?.[currentMonth];
      breakdownRows.push([
        g.coordinatorName,
        g.phone || '',
        g.whatsappNumber || '',
        g.bankOrWalletName || g.paymentChannel || '',
        sub.studentName,
        sub.fatherName || '',
        sub.schoolName || '',
        sub.className || '',
        sub.rollOrGrNo || '',
        Number((mState?.amount ?? sub.defaultAmount ?? 0).toFixed(2)),
        mState?.status || 'PENDING',
        sub.onlinePayAccount || sub.invoiceId || '',
        sub.notes || ''
      ]);
    }
  }

  const loanRows: any[][] = [
    ['Counterparty', 'Relationship', 'Type', 'Original Amount', 'Remaining Amount', 'Currency', 'Remaining (PKR)', 'Lent Date', 'Due Date', 'Recoverable', 'Notes'],
    ...[...loans]
      .sort((a, b) => (b.lentDate || '').localeCompare(a.lentDate || ''))
      .map(l => [
        l.counterpartyName,
        l.relationship || '',
        l.type,
        Number((l.originalAmount || 0).toFixed(2)),
        Number((l.remainingAmount || 0).toFixed(2)),
        l.currency,
        Math.round((l.remainingAmount || 0) * getSyncFXRate(l.currency, fxRates)),
        l.lentDate || '',
        l.dueDate || '',
        l.isRecoverable ? 'Yes' : 'No',
        l.notes || ''
      ])
  ];

  const khumsRows: any[][] = [
    ['Year', 'Cutoff Date', 'Total Savings (PKR)', 'Taxable Surplus (PKR)', 'Total Payable (PKR)', 'Paid (PKR)', 'Remaining (PKR)', 'Status'],
    ...[...khumsSnapshots]
      .sort((a, b) => b.year - a.year)
      .map(k => {
        const payable = Math.round(getKhumsPayablePKR(k));
        const rem = Math.round(getKhumsRemainingPKR(k));
        const paid = Math.max(0, payable - rem);
        return [
          k.year,
          k.cutoffDate || `${k.year}-11-30`,
          Math.round(k.totalSavingsPKR || 0),
          Math.round(k.netKhumsableAmountPKR || 0),
          payable,
          paid,
          rem,
          rem <= 0 ? 'PAID' : 'DUE'
        ];
      })
  ];

  return { rows, accountRows, monthlySummaryRows, budgetRows, sponsorshipRows, breakdownRows, loanRows, khumsRows };
}

/**
 * 1-Click OAuth Google Sheet Create + Sync (no Apps Script copy-paste required).
 */
export async function syncViaGoogleOAuth(options?: {
  clientId?: string;
  createIfMissing?: boolean;
}): Promise<{
  success: boolean;
  sheetId?: string;
  sheetUrl?: string;
  count: number;
  message: string;
}> {
  const clientId = (options?.clientId || getSavedGoogleOAuthClientId()).trim();
  if (!clientId) {
    return {
      success: false,
      count: 0,
      message: 'Enter a Google OAuth Client ID first (or use Apps Script Web App link).'
    };
  }

  try {
    const token = await requestGSheetsToken(clientId);
    const config = getGoogleSheetConfig();
    let targetSheetId = config.isExplicitlyUnlinked ? '' : config.sheetId;
    let targetSheetUrl = config.isExplicitlyUnlinked ? '' : config.sheetUrl;

    if (!targetSheetId || options?.createIfMissing) {
      const created = await createSadaHisabGoogleSheet(token);
      targetSheetId = created.sheetId;
      targetSheetUrl = created.sheetUrl;
    }

    const {
    rows,
    accountRows,
    monthlySummaryRows,
    budgetRows,
    sponsorshipRows,
    breakdownRows,
    loanRows,
    khumsRows
  } = await buildSnapshotPayloads();
    await syncTabsViaSheetsRestApi(token, targetSheetId, {
      transactions: [ORGANIZED_SHEET_HEADERS, ...rows],
      accounts: accountRows,
      monthlySummary: monthlySummaryRows
    });

    try {
      localStorage.removeItem(SHEET_OUTBOX_KEY);
    } catch {}

    saveGoogleSheetConfig({
      isExplicitlyUnlinked: false,
      authMode: 'OAUTH',
      sheetId: targetSheetId,
      sheetUrl: targetSheetUrl,
      lastSyncTimestamp: new Date().toISOString(),
      syncStatus: 'SUCCESS',
      lastSyncMessage: `Synced ${rows.length} rows via Google OAuth`
    });

    return {
      success: true,
      sheetId: targetSheetId,
      sheetUrl: targetSheetUrl,
      count: rows.length,
      message: `Connected & synced ${rows.length} transactions (+ Accounts_Live & Monthly_Summary) directly via Google Sheets API!`
    };
  } catch (err: any) {
    return {
      success: false,
      count: 0,
      message: err?.message || 'Google OAuth sync failed.'
    };
  }
}

export async function pushAllToGoogleSheet(): Promise<{
  success: boolean;
  count: number;
  message: string;
}> {
  const config = getGoogleSheetConfig();
  if (config.isExplicitlyUnlinked) {
    return { success: false, count: 0, message: 'No Google Sheet linked yet.' };
  }

  const {
    rows,
    accountRows,
    monthlySummaryRows,
    budgetRows,
    sponsorshipRows,
    breakdownRows,
    loanRows,
    khumsRows
  } = await buildSnapshotPayloads();

  // Prefer active OAuth Sheets API token if present & configured in OAuth mode (or no Apps Script URL)
  const oauthToken = getCachedSheetsAccessToken();
  if (oauthToken && config.sheetId && (config.authMode === 'OAUTH' || !config.appsScriptWebAppUrl)) {
    try {
      await syncTabsViaSheetsRestApi(oauthToken, config.sheetId, {
        transactions: [ORGANIZED_SHEET_HEADERS, ...rows],
        accounts: accountRows,
        monthlySummary: monthlySummaryRows
      });
      try {
        localStorage.removeItem(SHEET_OUTBOX_KEY);
      } catch {}
      saveGoogleSheetConfig({
        lastSyncTimestamp: new Date().toISOString(),
        syncStatus: 'SUCCESS',
        lastSyncMessage: `Synced ${rows.length} rows via Google OAuth`
      });
      return {
        success: true,
        count: rows.length,
        message: `Synced ${rows.length} rows directly via Google Sheets API!`
      };
    } catch (err: any) {
      return {
        success: false,
        count: 0,
        message: `Sheets API push failed: ${err?.message || 'Network error'}`
      };
    }
  }

  const url = config.appsScriptWebAppUrl || DEFAULT_APPS_SCRIPT_URL;
  if (!url) {
    return { success: false, count: 0, message: 'No Apps Script Web App URL configured.' };
  }

  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'SYNC_SNAPSHOT',
        headers: ORGANIZED_SHEET_HEADERS,
        rows,
        accountRows,
        monthlySummaryRows,
        budgetRows,
        sponsorshipRows,
        breakdownRows,
        loanRows,
        khumsRows
      })
    });
    // Clear outbox after full snapshot sync
    try {
      localStorage.removeItem(SHEET_OUTBOX_KEY);
    } catch {}
    saveGoogleSheetConfig({
      lastSyncTimestamp: new Date().toISOString(),
      syncStatus: 'SUCCESS',
      lastSyncMessage: `Synced ${rows.length} organized rows to Google Sheet`
    });
    return {
      success: true,
      count: rows.length,
      message: `Pushed ${rows.length} organized transactions to your Google Sheet!`
    };
  } catch (err: any) {
    return {
      success: false,
      count: 0,
      message: `Push failed: ${err?.message || 'Network error'}`
    };
  }
}
