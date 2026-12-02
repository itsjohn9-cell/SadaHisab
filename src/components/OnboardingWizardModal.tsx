import React, { useState } from 'react';
import {
  Sparkles,
  Landmark,
  FileSpreadsheet,
  ExternalLink,
  Copy,
  Check,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  SlidersHorizontal
} from 'lucide-react';
import { DisplayCurrency } from '../types';
import { completePublicOnboarding } from '../db/db';
import {
  getAppsScriptSnippet,
  saveGoogleSheetConfig,
  pullFromGoogleSheet,
  pushAllToGoogleSheet
} from '../services/googleSheetSync';
import { setFeatureEnabled, OptionalFeatureKey } from '../services/featureFlags';

interface OnboardingWizardModalProps {
  isOpen: boolean;
  onComplete: (primaryCurrency: DisplayCurrency) => Promise<void> | void;
}

export const OnboardingWizardModal: React.FC<OnboardingWizardModalProps> = ({
  isOpen,
  onComplete
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [currency, setCurrency] = useState<DisplayCurrency>('AED');
  const [starterMode, setStarterMode] = useState<'UAE_STARTER' | 'PK_STARTER' | 'GLOBAL_STARTER' | 'BLANK'>('UAE_STARTER');
  const [moduleToggles, setModuleToggles] = useState<Record<'khums' | 'sponsorships' | 'loans' | 'kemati', boolean>>({
    khums: true,
    sponsorships: true,
    loans: true,
    kemati: true
  });
  const [sheetMode, setSheetMode] = useState<'create' | 'attach' | 'skip'>('create');
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [webAppUrlInput, setWebAppUrlInput] = useState('');
  const [copiedScript, setCopiedScript] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);

  if (!isOpen) return null;

  const extractSheetId = (val: string) => {
    const trimmed = val.trim();
    const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : trimmed;
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(getAppsScriptSnippet());
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {}
  };

  const handleFinish = async (modeOverride?: 'OWNER_BASELINE') => {
    setIsFinishing(true);
    try {
      if (modeOverride === 'OWNER_BASELINE') {
        await completePublicOnboarding({ mode: 'OWNER_BASELINE' });
        await onComplete('PKR');
        return;
      }

      await completePublicOnboarding({ mode: starterMode, primaryCurrency: currency });

      (Object.keys(moduleToggles) as Array<keyof typeof moduleToggles>).forEach(k => {
        setFeatureEnabled(k as OptionalFeatureKey, moduleToggles[k]);
      });

      if (sheetMode !== 'skip' && (sheetUrlInput.trim() || webAppUrlInput.trim())) {
        const sid = extractSheetId(sheetUrlInput);
        saveGoogleSheetConfig({
          isExplicitlyUnlinked: false,
          sheetId: sid || undefined,
          sheetUrl: sid ? `https://docs.google.com/spreadsheets/d/${sid}/edit` : undefined,
          appsScriptWebAppUrl: webAppUrlInput.trim() || undefined
        });
        if (webAppUrlInput.trim()) {
          await pushAllToGoogleSheet().catch(() => {});
          await pullFromGoogleSheet('Transactions').catch(() => {});
        }
      } else {
        // Clear any hardcoded personal sheet defaults for brand-new public users who skip
        saveGoogleSheetConfig({
          isExplicitlyUnlinked: true,
          sheetId: '',
          sheetUrl: '',
          appsScriptWebAppUrl: '',
          syncStatus: 'IDLE',
          lastSyncMessage: 'No Google Sheet linked yet'
        });
      }

      await onComplete(currency);
    } finally {
      setIsFinishing(false);
    }
  };

  return (
    <div className="sada-sheet-overlay">
      <div className="sada-sheet-card bg-slate-900 border border-slate-800 max-w-xl p-5 sm:p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Welcome to Sada Hisab v2.0</h2>
              <p className="text-xs text-slate-400">Step {step} of 3 • Private, Local-First Financial Ledger</p>
            </div>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
            100% On-Device
          </span>
        </div>

        {/* Step 1: Currency & Starter Accounts */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-slate-300 block mb-2">1. Choose Primary Display Currency</label>
              <div className="grid grid-cols-3 gap-2">
                {(['AED', 'PKR', 'USD'] as DisplayCurrency[]).map(cur => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setCurrency(cur)}
                    className={`py-2.5 rounded-xl border text-xs font-bold transition ${
                      currency === cur
                        ? 'bg-emerald-600 text-white border-emerald-500 shadow-md'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-300 block mb-2">2. Starter Accounts Template</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  { id: 'UAE_STARTER', title: 'UAE Starter', desc: 'Main Bank (AED), Cash, Credit Card' },
                  { id: 'PK_STARTER', title: 'Pakistan Starter', desc: 'Main Bank (PKR), Easypaisa/NayaPay, Cash' },
                  { id: 'GLOBAL_STARTER', title: 'Global Starter', desc: `Main Bank & Cash (${currency})` },
                  { id: 'BLANK', title: 'Start Blank (0 Accounts)', desc: 'Create your own accounts manually' }
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStarterMode(opt.id as any)}
                    className={`p-3 rounded-xl border text-left transition ${
                      starterMode === opt.id
                        ? 'bg-emerald-950/50 border-emerald-500 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold flex items-center space-x-1.5">
                      <Landmark className="h-3.5 w-3.5 text-emerald-400" />
                      <span>{opt.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={isFinishing}
                onClick={() => void handleFinish('OWNER_BASELINE')}
                className="text-[11px] text-slate-400 hover:text-cyan-300 underline"
              >
                Load Full Owner Ledger / Demo Profile
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-md"
              >
                <span>Next: Modules</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Modules (All Enabled by Default, Disable Anytime in Settings) */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center space-x-2 text-xs text-slate-300">
              <SlidersHorizontal className="h-4 w-4 text-cyan-400" />
              <span>All power modules are enabled by default — you can turn any off now or later in Settings.</span>
            </div>
            <div className="space-y-2">
              {[
                { key: 'khums', title: 'Khums Calculator & Cycle Tracker', desc: 'Annual asset/liability Khums calculation & payment tracking' },
                { key: 'sponsorships', title: 'Sponsorships & Coordinator Splits', desc: 'Recurring welfare & student fee tracking' },
                { key: 'loans', title: 'Loans & Qard-e-Hasana Ledger', desc: 'Track money lent & borrowed with repayments' },
                { key: 'kemati', title: 'Kemati / Committee Tracker', desc: 'Monthly committee payouts & locked savings' }
              ].map(m => {
                const k = m.key as keyof typeof moduleToggles;
                return (
                  <label
                    key={m.key}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer"
                  >
                    <div className="pr-3">
                      <div className="text-xs font-bold text-white">{m.title}</div>
                      <div className="text-[11px] text-slate-400">{m.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={moduleToggles[k]}
                      onChange={e => setModuleToggles(prev => ({ ...prev, [k]: e.target.checked }))}
                      className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-emerald-500"
                    />
                  </label>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center space-x-1 px-3 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-md"
              >
                <span>Next: Google Sheet Sync</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Attach or Create Google Sheet */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSheetMode('create')}
                className={`p-2.5 rounded-xl border transition ${
                  sheetMode === 'create'
                    ? 'bg-emerald-950/60 border-emerald-500 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                Create New Sheet
              </button>
              <button
                type="button"
                onClick={() => setSheetMode('attach')}
                className={`p-2.5 rounded-xl border transition ${
                  sheetMode === 'attach'
                    ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                Attach Existing
              </button>
              <button
                type="button"
                onClick={() => setSheetMode('skip')}
                className={`p-2.5 rounded-xl border transition ${
                  sheetMode === 'skip'
                    ? 'bg-slate-800 border-slate-600 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                Skip for Now
              </button>
            </div>

            {sheetMode === 'create' && (
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
                <div className="font-bold text-white flex items-center space-x-1.5">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                  <span>Create Your Own 2-Way Google Sheet</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300">
                  <li>Click <strong>Open New Google Sheet</strong> below.</li>
                  <li>In the sheet, open <strong>Extensions &rarr; Apps Script</strong> and paste our sync script.</li>
                  <li>Click <strong>Deploy &rarr; Web App</strong> (Anyone) and paste both URLs below.</li>
                </ol>
                <div className="flex flex-wrap gap-2">
                  <a
                    href="https://sheets.new"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open New Google Sheet</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyScript()}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 rounded-lg text-xs font-semibold"
                  >
                    {copiedScript ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedScript ? 'Apps Script Copied!' : 'Copy Apps Script'}</span>
                  </button>
                </div>
              </div>
            )}

            {sheetMode !== 'skip' && (
              <div className="space-y-2.5 text-xs">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Google Sheet URL or ID</label>
                  <input
                    type="text"
                    value={sheetUrlInput}
                    onChange={e => setSheetUrlInput(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Apps Script Web App URL (/exec)</label>
                  <input
                    type="text"
                    value={webAppUrlInput}
                    onChange={e => setWebAppUrlInput(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs"
                  />
                </div>
              </div>
            )}

            {sheetMode === 'skip' && (
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 flex items-center space-x-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>You can attach or create a Google Sheet anytime under <strong>Backup &amp; Sync</strong>.</span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center space-x-1 px-3 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
              <button
                type="button"
                disabled={isFinishing}
                onClick={() => void handleFinish()}
                className="inline-flex items-center space-x-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-md"
              >
                <span>{isFinishing ? 'Setting up...' : 'Launch Sada Hisab v2.0'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
