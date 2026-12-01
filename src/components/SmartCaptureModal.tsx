import React from 'react';
import { Camera, ClipboardPaste, Mic, BellRing, Sparkles, X } from 'lucide-react';

interface SmartCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPhotoOCR: () => void;
  onSelectSmartText: () => void;
  onSelectVoice: () => void;
  onSelectMagicInbox: () => void;
  stagedInboxCount?: number;
}

export const SmartCaptureModal: React.FC<SmartCaptureModalProps> = ({
  isOpen,
  onClose,
  onSelectPhotoOCR,
  onSelectSmartText,
  onSelectVoice,
  onSelectMagicInbox,
  stagedInboxCount = 0
}) => {
  if (!isOpen) return null;

  return (
    <div className="sada-sheet-overlay" onClick={onClose}>
      <div
        className="sada-sheet-card bg-slate-900 border border-slate-800 max-w-lg p-5 sm:p-6 shadow-2xl space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto sm:hidden" />
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Smart Capture Hub</h3>
              <p className="text-xs text-slate-400">Scan receipts, parse multi-line text, speak, or review SMS</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectPhotoOCR();
            }}
            className="p-4 rounded-2xl bg-slate-950 hover:bg-slate-800/80 border border-teal-700/50 text-left space-y-1.5 transition"
          >
            <div className="h-9 w-9 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center">
              <Camera className="h-5 w-5" />
            </div>
            <div className="text-sm font-bold text-white">Photo / Receipt / PDF</div>
            <div className="text-[11px] text-slate-400">Take a picture or upload bill/statement &amp; edit before saving</div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectSmartText();
            }}
            className="p-4 rounded-2xl bg-slate-950 hover:bg-slate-800/80 border border-cyan-700/50 text-left space-y-1.5 transition"
          >
            <div className="h-9 w-9 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center">
              <ClipboardPaste className="h-5 w-5" />
            </div>
            <div className="text-sm font-bold text-white">Smart Text (1 or More)</div>
            <div className="text-[11px] text-slate-400">Type or paste 1 or multiple lines/SMS — Ledger suggests entries</div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectVoice();
            }}
            className="p-4 rounded-2xl bg-slate-950 hover:bg-slate-800/80 border border-rose-700/40 text-left space-y-1.5 transition"
          >
            <div className="h-9 w-9 rounded-xl bg-rose-500/20 text-rose-300 flex items-center justify-center">
              <Mic className="h-5 w-5" />
            </div>
            <div className="text-sm font-bold text-white">Voice Expense Logger</div>
            <div className="text-[11px] text-slate-400">Speak transactions hands-free in any currency</div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectMagicInbox();
            }}
            className="p-4 rounded-2xl bg-slate-950 hover:bg-slate-800/80 border border-emerald-700/40 text-left space-y-1.5 transition relative"
          >
            <div className="flex items-center justify-between">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
                <BellRing className="h-5 w-5" />
              </div>
              {stagedInboxCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950">
                  {stagedInboxCount} pending
                </span>
              )}
            </div>
            <div className="text-sm font-bold text-white">Auto SMS Inbox</div>
            <div className="text-[11px] text-slate-400">Review captured bank alerts, CC Pay &amp; Transfers</div>
          </button>
        </div>
      </div>
    </div>
  );
};
