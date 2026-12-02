/**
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
    
    if (payload.action === "ADD_TRANSACTION" && payload.row) {
      sheet.appendRow(payload.row);
    } else if (payload.action === "UPSERT_TRANSACTION" && payload.row && payload.txId) {
      var data = sheet.getDataRange().getValues();
      var idCol = data.length > 0 ? data[0].indexOf("Tx ID") : -1;
      var updated = false;
      if (idCol >= 0) {
        for (var r = 1; r < data.length; r++) {
          if (String(data[r][idCol]) === String(payload.txId)) {
            sheet.getRange(r + 1, 1, 1, payload.row.length).setValues([payload.row]);
            updated = true;
            break;
          }
        }
      }
      if (!updated) sheet.appendRow(payload.row);
    } else if (payload.action === "DELETE_TRANSACTION" && payload.txId) {
      var delData = sheet.getDataRange().getValues();
      var delIdCol = delData.length > 0 ? delData[0].indexOf("Tx ID") : -1;
      if (delIdCol >= 0) {
        for (var dr = delData.length - 1; dr >= 1; dr--) {
          if (String(delData[dr][delIdCol]) === String(payload.txId)) {
            sheet.deleteRow(dr + 1);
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
}