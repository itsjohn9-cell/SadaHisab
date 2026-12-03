import React from 'react';
import { X, BookOpen, Copy, ArrowLeftRight, HandCoins, MessageSquareText, Landmark, Scale, RefreshCw } from 'lucide-react';

interface AppGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  focusSection?: 'ALL' | 'LOANS' | 'TRANSFERS' | 'SMS' | 'ACCOUNTS' | 'KHUMS';
}

export const AppGuideModal: React.FC<AppGuideModalProps> = ({
  isOpen,
  onClose,
  focusSection = 'ALL'
}) => {
  if (!isOpen) return null;

  const sections = [
    {
      id: 'DUPLICATE',
      icon: Copy,
      color: 'text-emerald-400',
      title: '1. Duplicate Any Transaction',
      body: 'In Activity / Ledger, tap the Copy icon next to Edit on any transaction. It opens a new entry pre-filled with the same account, category, merchant, and amount using today’s date & time.'
    },
    {
      id: 'TRANSFERS',
      icon: ArrowLeftRight,
      color: 'text-cyan-400',
      title: '2. Cross-Currency Transfers (Dual Amount)',
      body: 'When Source and Destination accounts use different currencies (e.g., ADCB AED → Al Habib PKR), you can edit BOTH Source Cost (AED) and Destination Credit (PKR) directly. Manual edits are locked so your exact bank rate is preserved.'
    },
    {
      id: 'LOANS',
      icon: HandCoins,
      color: 'text-amber-400',
      title: '3. Give Loan & Loan Repaid',
      body: 'Both use main category "Loan" with sub-category "Loan Given" or "Loan Repayment" and optional Person/Beneficiary. Giving a loan subtracts from your Bank & Spendable Liquid Cash while keeping it in Net Worth as a Loan Receivable. Leave Person blank to use "General Loan".'
    },
    {
      id: 'SMS',
      icon: MessageSquareText,
      color: 'text-indigo-400',
      title: '4. SMS Inbox, Smart Dismiss & Duplicate Merge',
      body: 'Tap the SMS button in the top bar anytime. Promotional/advertising SMS and OTPs are auto-blocked; duplicate alerts for the same date, currency, and amount merge into one entry. With Smart Dismiss Feedback ON, deleting lets you tag Ad/Spam, Duplicate, or Other to auto-block repeats.'
    },
    {
      id: 'ACCOUNTS',
      icon: Landmark,
      color: 'text-purple-400',
      title: '5. Banks & Cards [CC] vs Beneficiaries vs Channels',
      body: 'Banks & Cards (including Debit Cards & Wallets like Etisalat e& money) hold your actual balances and are sorted A–Z with [CC] marking Credit Cards. Beneficiaries are people or merchants you pay/lend to. Payment Channels track how money moved (Raast, IBFT, Apple Pay).'
    },
    {
      id: 'KHUMS',
      icon: Scale,
      color: 'text-pink-400',
      title: '6. Khums Multi-Currency & Live vs Manual FX',
      body: 'When logging Khums in another currency (e.g., GBP), you can edit the converted PKR amount directly. Any manually edited conversion is marked "Manual Lock" (fxLocked) so future Live FX updates never overwrite it; unlocked entries follow live FX rates.'
    },
    {
      id: 'BACKUP',
      icon: RefreshCw,
      color: 'text-emerald-400',
      title: '7. Google Sheet 2-Way Sync vs Google Drive Cloud Vault',
      body: 'Google Sheet Sync keeps a live spreadsheet updated (including FX Locked flags, Khums, and Loans) and can be linked in Backup → Configure / Link Sheet. Google Drive Cloud Vault saves full .json snapshots (including learned SMS rules) for 1-Tap Restore using a Google OAuth Client ID. Local .khumsvault and .json exports work offline anytime.'
    }
  ];

  return (
    <div className="sada-modal-overlay">
      <div className="sada-modal-card bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-bold text-white">Sada Hisab — User Guide &amp; How It Works</h3>
              <p className="text-[11px] text-slate-400">Quick reference for accounts, transfers, loans, SMS inbox, and FX locks</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[65dvh] overflow-y-auto space-y-3 pr-1">
          {sections.map(sec => {
            const Icon = sec.icon;
            const highlighted = focusSection !== 'ALL' && sec.id === focusSection;
            return (
              <div
                key={sec.id}
                className={`p-3.5 rounded-xl border space-y-1.5 ${
                  highlighted
                    ? 'bg-emerald-950/30 border-emerald-500/60'
                    : 'bg-slate-950/70 border-slate-800'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Icon className={`h-4 w-4 ${sec.color}`} />
                  <span>{sec.title}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{sec.body}</p>
              </div>
            );
          })}

          <div className="p-3 rounded-xl bg-cyan-950/20 border border-cyan-800/40 flex items-start gap-2.5 text-xs text-cyan-200">
            <RefreshCw className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
            <span>
              <strong>Tip:</strong> You can also add any missing Bank, Debit Card, Credit Card, or Wallet directly from any Account dropdown (<em>"+ Add New Account / Card / Wallet..."</em>) or inside <strong>Management Center → Banks &amp; Cards</strong>.
            </span>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
