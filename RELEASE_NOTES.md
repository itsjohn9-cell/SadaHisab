v2.4.0 (1-Click Google OAuth Sheets, Speed Optimization & Full E2E):
- Added direct Google Sheets REST API support (create & sync Transactions, Accounts_Live, Monthly_Summary via Google OAuth without needing Apps Script copy-paste).
- Split vendor chunks (React, Recharts, XLSX, Lucide, Dexie) and lazy-loaded secondary tabs (Bills & Ledger, Khums, More Settings, Inbox, Reminders, Healer) for faster cold startup on mobile.
- Expanded Playwright E2E regression suite covering Light Mode contrast, Theme switcher, Transfer modal, Account Detail Sheet, CSV Statement downloads, and Reports.
