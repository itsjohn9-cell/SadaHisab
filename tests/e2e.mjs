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

    // 1. Direct Google Sheet link on Dashboard
    await page.locator('a:has-text("Google Sheet")').first().waitFor({ timeout: 3000 });

    // 2. Overview tabs + Category Budgets
    await page.locator('button:has-text("Accounts & Banks")').first().click();
    await page.locator('text=Accounts & Totals').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Income & Expense Tables")').first().click();
    await page.locator('th:text-is("Budget")').waitFor({ timeout: 3000 });
    await page.locator('button:text-is("Overview")').first().click();

    // 3. Management Center + Safe Reassign-Before-Delete
    await page.locator('button:has-text("Manage Center")').first().click();
    await page.locator('text=Management Center').first().waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Income Sources")').first().click();
    await page.locator('button:has-text("Banks & Cards")').first().click();
    await page.locator('button:has-text("Categories & Subs")').first().click();
    await page.locator('button[title="Delete Grocery"]').click();
    await page.locator('text=Deletion Blocked Until Reassigned').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Cancel")').click();
    await page.locator('.sada-modal-card button').first().click();

    // 4. Mobile 5-tab Navigation (Home, Bills, Khums, Backup, More)
    for (const label of ['Bills', 'Khums', 'Backup', 'More', 'Home']) {
      await page.locator(`[data-mobile-nav="true"] button:has-text("${label}")`).first().click();
      await page.waitForTimeout(250);
    }

    // 5. + Menu -> Add Bill from Picture / PDF (OCR) -> Edit & Save -> Verify in Ledger
    await page.locator('button[title*="Quick Add"]').click();
    await page.locator('button:has-text("Add Bill from Picture")').click();
    await page.locator('button:has-text("DEWA Utility Bill")').click();
    const merchantInput = page.locator('input[placeholder="Merchant or payee"]');
    await merchantInput.fill('DEWA Edited E2E');
    await page.locator('button:has-text("Save to Ledger")').click();
    await page.waitForTimeout(300);

    await page.locator('[data-mobile-nav="true"] button:has-text("Bills")').first().click();
    await page.locator('text=DEWA Edited E2E').first().waitFor({ timeout: 3000 });

    // 6. + Menu -> Smart Text (1 or More) -> Multi-entry parse & bulk save
    await page.locator('button[title*="Quick Add"]').click();
    await page.locator('button:has-text("Smart Text")').click();
    await page.locator('textarea').fill('Switch Cashback 110 AED groceries\nEmirates Islamic Amazon 76.83 AED shopping');
    await page.locator('text=Recognized 2 Entries').waitFor({ timeout: 3000 });
    await page.locator('button:has-text("Save Selected (2)")').click();
    await page.waitForTimeout(300);

    if (pageErrors.length > 0) {
      throw new Error(`Uncaught page errors: ${pageErrors.join(' | ')}`);
    }

    console.log('E2E PASS: Dashboard, Budgets, Management Center, Mobile Nav, OCR Edit/Save, Smart Text Multi-Save, and Ledger verified!');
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
