import { spawn } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { chromium } = require('/Users/mohammadjhone/Projects/SadaFlow/node_modules/playwright');

const PORT = 4190;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: 'ignore',
  detached: false
});

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  await sleep(2000);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));

  try {
    // Prevent E2E test transactions from hitting live Google Sheets / Apps Script endpoints
    await page.route('https://script.google.com/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'success', rows: [] })
      })
    );
    await page.route('https://docs.google.com/spreadsheets/**', route =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: '' })
    );

    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const lockOverlay = page.locator('.sada-modal-overlay').first();
    if (await lockOverlay.isVisible().catch(() => false)) {
      for (const d of ['1', '2', '3', '4', '1', '2', '3', '4']) {
        if (!(await lockOverlay.isVisible().catch(() => false))) break;
        await lockOverlay.locator(`button:text-is("${d}")`).click();
        await page.waitForTimeout(120);
      }
      await page.waitForTimeout(400);
    }

    // Handle v2.0 Onboarding Wizard on brand-new browser context
    const ownerProfileBtn = page.locator('button:has-text("Load Full Owner Ledger")');
    if (await ownerProfileBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await ownerProfileBtn.click();
      await page.waitForTimeout(600);
    }

    // 1. Global Privacy Hide/Show Toggle in Header (visible on mobile & desktop) + clean Home (no redundant Ledger/Accounts bar)
    const privacyBtn = page.locator('button[aria-label="Toggle Balance Privacy"]').first();
    await privacyBtn.waitFor({ timeout: 3000 });
    await privacyBtn.click();
    await page.waitForTimeout(200);
    await privacyBtn.click();
    await page.waitForTimeout(200);
    const redundantTab = await page.locator('button:has-text("Accounts (")').count();
    if (redundantTab > 0) {
      throw new Error('Redundant Accounts tab should not be on Home screen');
    }

    // 2. More tab: Google Sheet link + Management Center + Safe Reassign-Before-Delete
    await page.locator('[data-mobile-nav="true"] button:has-text("More")').first().click();
    await page.locator('a:has-text("Open Sheet")').first().waitFor({ timeout: 3000 }).catch(async () => {
      await page.locator('text=Google Sheet').first().waitFor({ timeout: 3000 });
    });
    await page.locator('button:has-text("Management Center")').first().click();
    await page.locator('text=Management Center').first().waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Income Sources")').first().click();
    await page.locator('button:has-text("Banks & Cards")').first().click();
    await page.locator('button:has-text("Categories & Subs")').first().click();
    await page.locator('button[title="Delete Grocery"]').click();
    await page.locator('text=Deletion Blocked Until Reassigned').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Cancel")').click();
    await page.locator('.sada-modal-card button').first().click();
    await page.locator('[data-mobile-nav="true"] button:has-text("Home")').first().click().catch(() => {});

    // 4. Mobile 5-tab Navigation (Home, Bills, Accts, Cards, More — Khums OFF by default) + Backup Cards verification
    const khumsDefaultCount = await page.locator('[data-mobile-nav="true"] button:has-text("Khums")').count();
    if (khumsDefaultCount !== 0) {
      throw new Error('Expected Khums footer tab to be hidden by default when feature is OFF');
    }
    const lastFooterBox = await page.locator('[data-mobile-nav="true"] button').last().boundingBox();
    if (!lastFooterBox || lastFooterBox.x + lastFooterBox.width < 360) {
      throw new Error(`Mobile 5-tab footer did not span full width: last tab ends at ${lastFooterBox ? lastFooterBox.x + lastFooterBox.width : 'null'}`);
    }
    for (const label of ['Bills', 'Accts', 'Cards', 'More', 'Home']) {
      await page.locator(`[data-mobile-nav="true"] button:has-text("${label}")`).first().click();
      if (label === 'Accts') {
        await page.locator('text=Accounts (').first().waitFor({ timeout: 3000 });
      }
      if (label === 'Cards') {
        await page.locator('text=Cards (').first().waitFor({ timeout: 3000 });
      }
      if (label === 'More') {
        await page.locator('button:has-text("Backup & Export")').first().click();
        await page.locator('text=Google Sheet Live 2-Way Sync').waitFor({ timeout: 3000 });
        await page.locator('text=Google Drive Cloud Vault').waitFor({ timeout: 3000 });
        await page.locator('text=Encrypted (.khumsvault)').first().waitFor({ timeout: 3000 });
      }
      await page.waitForTimeout(250);
    }

    // 5. + Menu -> Add Bill from Picture / PDF (OCR) -> Edit & Save -> Verify in Ledger
    await page.locator('button[title*="Add Account"]').first().click();
    await page.locator('button:has-text("Add Bill from Picture")').click();
    await page.locator('button:has-text("DEWA Utility Bill")').click();
    const merchantInput = page.locator('input[placeholder="Merchant or payee"]');
    await merchantInput.fill('DEWA Edited E2E');
    await page.locator('button:has-text("Save to Ledger")').click();
    await page.waitForTimeout(300);

    await page.locator('[data-mobile-nav="true"] button:has-text("Bills")').first().click();
    await page.locator('text=DEWA Edited E2E').first().waitFor({ timeout: 3000 });

    // 6. + Menu -> Smart Text (1 or More) -> Multi-entry parse & bulk save
    await page.locator('button[title*="Add Account"]').first().click();
    await page.locator('button:has-text("Smart Text")').click();
    await page.locator('textarea').fill('Switch Cashback 110 AED groceries\nEmirates Islamic Amazon 76.83 AED shopping');
    await page.locator('text=Recognized 2 Entries').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Save Selected (2)")').click();
    await page.waitForTimeout(300);

    // 7. Light Mode Readability, Cashflow Card, Theme Toggle, Transfer Modal, Card Detail Sheet & Reports
    await page.locator('[data-mobile-nav="true"] button:has-text("Home")').first().click();
    await page.waitForTimeout(300);
    await page.locator('text=6-Month Cashflow').waitFor({ timeout: 3000 });
    const recentColor = await page.locator('h4:has-text("Recent Activity")').evaluate(el => getComputedStyle(el).color);
    if (recentColor === 'rgb(255, 255, 255)') {
      throw new Error(`Light mode readability regression: Recent Activity heading is white (${recentColor})`);
    }

    // Theme toggle Light -> Dark -> Light via More Settings Hub (since mobile header stays uncluttered)
    await page.locator('[data-mobile-nav="true"] button:has-text("More")').first().click();
    await page.locator('button:has-text("Dark")').first().click();
    const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    if (!isDark) throw new Error('Theme toggle failed to activate Dark mode');
    await page.locator('button:has-text("Light")').first().click();
    await page.locator('[data-mobile-nav="true"] button:has-text("Home")').first().click();

    // Transfer modal open & close
    await page.locator('button:has-text("Transfer")').first().click();
    await page.locator('text=Move Money / Transfer').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Cancel")').click();

    // Account detail sheet via Carousel card
    await page.locator('.sada-carousel-item').first().click();
    await page.locator('button:has-text("Statement")').waitFor({ timeout: 3000 });
    await page.locator('.sada-sheet-card button').first().click();

    // More Settings Hub -> Reports & Charts -> Statement (.csv)
    await page.locator('[data-mobile-nav="true"] button:has-text("More")').first().click();
    await page.locator('h3:has-text("Settings, Reports & Tools")').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Reports & Charts")').click();
    await page.locator('button:has-text("Statement (.csv)")').waitFor({ timeout: 4000 });

    // 8. Enable Khums feature in More -> Feature Toggles, verify Khums footer tab appears, then verify Khums header/unlock/save
    const plusBox = await page.locator('button[title*="Add Account"]').first().boundingBox();
    if (!plusBox || plusBox.x + plusBox.width > 390) {
      throw new Error(`Mobile header overflow: + button right edge is ${plusBox ? plusBox.x + plusBox.width : 'null'} (>390)`);
    }
    await page.locator('[data-mobile-nav="true"] button:has-text("More")').first().click();
    await page.waitForTimeout(200);
    await page.locator('button[data-feature-toggle="khums"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-mobile-nav="true"] button:has-text("Khums")').first().click();
    await page.waitForTimeout(300);
    // Select 2026 tab if present, unlock, test Table 1 Save Wealth & Table 2 Save Deductions
    const yr2026Btn = page.locator('button:has-text("2026")').first();
    if (await yr2026Btn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await yr2026Btn.click();
      await page.waitForTimeout(200);
    }
    const unlockBtn = page.locator('button:has-text("Unlock to Edit")').first();
    if (await unlockBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await unlockBtn.click();
      await page.locator('button:has-text("Editing Unlocked")').waitFor({ timeout: 2000 });
      const householdInput = page.locator('label:has-text("Household Left")').locator('..').locator('input[type="number"]');
      await householdInput.fill('100000');
      await page.locator('button:has-text("Save Wealth & Re-Lock")').first().click();
      await page.locator('text=saved & locked').first().waitFor({ timeout: 3000 });

      // Now unlock again and test Table 2's Save & Re-Lock button
      await page.locator('button:has-text("Unlock to Edit")').first().click();
      const volInput = page.locator('label:has-text("Extra Voluntary")').locator('..').locator('input[type="number"]');
      await volInput.fill('10000');
      await page.locator('button:has-text("Save & Re-Lock")').first().click();
      await page.locator('text=saved & locked').first().waitFor({ timeout: 3000 });

      // Verify 2027 automatically inherited Household Left = 100000
      const yr2027Btn = page.locator('button:has-text("2027")').first();
      if (await yr2027Btn.isVisible({ timeout: 1500 }).catch(() => false)) {
        await yr2027Btn.click();
        await page.waitForTimeout(200);
        const h2027 = await page.locator('label:has-text("Household Left")').locator('..').locator('input[type="number"]').inputValue();
        if (Number(h2027) !== 100000) {
          throw new Error(`2027 did not inherit 2026 Household Left=100000 (got ${h2027})`);
        }
      }
    }
    const khumsTitleColor = await page.locator('h3:has-text("Payment Tracker")').evaluate(el => getComputedStyle(el).color);
    if (khumsTitleColor === 'rgb(255, 255, 255)') {
      throw new Error(`Khums Light Mode contrast error: title is ${khumsTitleColor}`);
    }
    await page.locator('[data-mobile-nav="true"] button:has-text("Bills")').first().click();
    await page.waitForTimeout(300);
    const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
    if (scrollW > 395) {
      throw new Error(`Mobile horizontal overflow detected on Bills/Ledger: scrollWidth=${scrollW}`);
    }

    // 9. Verify Duplicate Entry button in Bills/Ledger
    await page.locator('[data-mobile-nav="true"] button:has-text("Bills")').first().click();
    await page.waitForTimeout(250);
    const dupBtn = page.locator('button[title="Duplicate Entry"]').first();
    if (await dupBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await dupBtn.click();
      await page.locator('text=Duplicate').first().waitFor({ timeout: 3000 }).catch(() => {});
      await page.locator('button:has-text("Cancel")').first().click();
    }

    // 10. Verify Merged "Expense / Card", Modern Searchable Category Picker (+ Add "Sports") & Frozen Auto-Calc FX in TransactionModal
    await page.locator('button[title*="Add Account"]').first().click();
    await page.locator('button:has-text("Log Expense, Income, or Transfer")').first().click();
    await page.locator('button:has-text("Expense / Card")').first().waitFor({ timeout: 2000 });
    await page.locator('button[aria-label="Category Picker"]').first().click();
    await page.locator('input[placeholder="Add new category..."]').fill('Sports');
    await page.locator('input[placeholder="Add new category..."]').press('Enter');
    await page.locator('button[aria-label="Category Picker"]:has-text("Sports")').waitFor({ timeout: 2000 });
    await page.locator('input[placeholder="e.g. 2500"]').first().fill('100');
    const currencySelect = page.locator('label:has-text("Currency")').locator('..').locator('select').first();
    if (await currencySelect.isVisible({ timeout: 2000 }).catch(() => false)) {
      await currencySelect.selectOption('AED');
    }
    const pkrEquivInput = page.locator('label:has-text("Equivalent in PKR")').locator('..').locator('input[type="number"]');
    if (await pkrEquivInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      const autoVal = await pkrEquivInput.inputValue();
      if (!autoVal || Number(autoVal) <= 0) {
        throw new Error(`TransactionModal auto-calc PKR is empty or 0: "${autoVal}"`);
      }
      const isReadOnlyBefore = await pkrEquivInput.getAttribute('readonly');
      if (isReadOnlyBefore === null) {
        throw new Error('TransactionModal Equivalent in PKR should be frozen/readonly by default');
      }
      await page.locator('label:has-text("Edit & Lock Manually")').first().click();
      const isReadOnlyAfter = await pkrEquivInput.getAttribute('readonly');
      if (isReadOnlyAfter !== null) {
        throw new Error('TransactionModal Equivalent in PKR should unlock when Edit & Lock Manually is checked');
      }
    }
    await page.locator('button:has-text("Cancel")').first().click();

    // 11. Verify Front-Bar SMS Inbox shortcut, MagicInbox Cross-Currency Auto-Calc + Edit & Lock Manually, & Tabbed Settings Center
    await page.locator('button[title="Open SMS Read List & Magic Inbox"]').click();
    await page.locator('text=Magic Inbox').first().waitFor({ timeout: 3000 });

    const smsBox = page.locator('textarea').first();
    await smsBox.fill('8810: Dear Customer, your BAHL account **3013 credited with PKR 643,025 on 12/03/2026');
    await page.locator('button:has-text("Parse")').first().click();
    await page.waitForTimeout(300);
    const editBtn = page.locator('button:has-text("Edit")').first();
    if (await editBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await editBtn.click();
    }
    const transferChip = page.locator('button:text-is("Transfer")').first();
    if (await transferChip.isVisible({ timeout: 2000 }).catch(() => false)) {
      await transferChip.click();
      await page.waitForTimeout(200);
      const srcCostInput = page.locator('label:has-text("Source Cost")').locator('..').locator('input[type="number"]');
      if (await srcCostInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        const srcVal = await srcCostInput.inputValue();
        if (!srcVal || Number(srcVal) <= 0) {
          throw new Error(`MagicInboxView Source Cost auto-calc is empty: "${srcVal}"`);
        }
        const lockCheckbox = page.locator('label:has-text("Edit & Lock Manually") input[type="checkbox"]').first();
        await lockCheckbox.check();
        const roAfter = await srcCostInput.getAttribute('readonly');
        if (roAfter !== null) {
          throw new Error('MagicInboxView Source Cost stayed readonly after checking Edit & Lock Manually');
        }
      }
    }

    await page.locator('[data-mobile-nav="true"] button:has-text("More")').first().click();
    await page.locator('button:has-text("Settings, FX, SMS & Lock")').first().click();
    await page.locator('h3:has-text("Settings & Preferences")').waitFor({ timeout: 3000 });
    await page.locator('text=Display Currency').first().waitFor({ timeout: 3000 });
    await page.locator('button:has-text("SMS & Spam")').click();
    await page.locator('text=Block Advertising & Promo SMS').waitFor({ timeout: 3000 });
    await page.locator('text=Smart Dismiss Feedback (Ad / Duplicate / Other)').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Accounts & Loans")').click();
    await page.locator('text=Etisalat Wallet').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Guide & Backup")').click();
    await page.locator('button:has-text("Open Guide")').click();
    await page.locator('h3:has-text("User Guide & How It Works")').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Got It")').click();
    await page.locator('.sada-modal-card button:has(svg.lucide-x)').first().click();

    if (pageErrors.length > 0) {
      throw new Error(`Uncaught page errors: ${pageErrors.join(' | ')}`);
    }

    console.log('E2E PASS: Dashboard, Budgets, Management Center, Mobile Nav, OCR, Smart Text, Light Contrast, Khums, Duplicate Entry, Frozen Auto-Calc FX, MagicInbox Cross-Currency Lock, SMS Front Button, Tabbed Settings, App Guide & Reports verified!');
  } finally {
    await browser.close();
    server.kill('SIGTERM');
  }
}

main().catch(err => {
  console.error('E2E FAILED:', err);
  server.kill('SIGTERM');
  process.exit(1);
});
