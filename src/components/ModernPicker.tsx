import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export interface ModernPickerOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface ModernPickerProps {
  value: string;
  options: ModernPickerOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  title?: string;
  allowAddNew?: boolean;
  addNewLabel?: string;
  onAddNew?: (newLabel: string) => Promise<void> | void;
  actionLabel?: string;
  onActionClick?: () => void;
  className?: string;
  ariaLabel?: string;
}

export const ModernPicker: React.FC<ModernPickerProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  title = 'Select Option',
  allowAddNew = false,
  addNewLabel = 'Add New',
  onAddNew,
  actionLabel,
  onActionClick,
  className = '',
  ariaLabel
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [newText, setNewText] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const selectedOption = useMemo(
    () => options.find(o => o.value === value),
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      o =>
        o.label.toLowerCase().includes(q) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(q))
    );
  }, [options, search]);

  const handleCreate = async (labelToCreate: string) => {
    const clean = labelToCreate.trim();
    if (!clean || !onAddNew) return;
    setIsSaving(true);
    try {
      await onAddNew(clean);
      onChange(clean);
      setNewText('');
      setSearch('');
      setIsOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel || title}
        onClick={() => {
          setSearch('');
          setIsOpen(true);
        }}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 bg-slate-950 border border-slate-800 hover:border-emerald-500/60 rounded-xl text-xs text-white text-left transition ${className}`}
      >
        <span className="truncate font-medium">
          {selectedOption ? selectedOption.label : value || placeholder}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
      </button>

      {isOpen && (
        <div
          className="sada-modal-overlay"
          onClick={e => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div className="sada-modal-card bg-slate-900 border border-slate-700/80 rounded-2xl max-w-md w-full p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h4 className="text-sm font-bold text-white">{title}</h4>
              <button
                type="button"
                aria-label="Close picker"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search..."
                className="w-full pl-8 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1 pr-0.5">
              {filtered.map(opt => {
                const active = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs transition text-left ${
                      active
                        ? 'bg-emerald-600/20 border border-emerald-500/60 text-emerald-200 font-bold'
                        : 'bg-slate-950/60 hover:bg-slate-800 border border-transparent text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{opt.label}</div>
                      {opt.subtitle && (
                        <div className="text-[10px] text-slate-400 truncate">{opt.subtitle}</div>
                      )}
                    </div>
                    {active && <Check className="h-4 w-4 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}

              {filtered.length === 0 && search.trim() && allowAddNew && onAddNew && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleCreate(search)}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add &quot;{search.trim()}&quot;</span>
                </button>
              )}

              {filtered.length === 0 && (!allowAddNew || !search.trim()) && (
                <div className="py-6 text-center text-xs text-slate-500">
                  No matching options.
                </div>
              )}
            </div>

            {actionLabel && onActionClick && (
              <div className="pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onActionClick();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 text-xs font-bold transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{actionLabel}</span>
                </button>
              </div>
            )}

            {allowAddNew && onAddNew && (
              <div className="pt-2 border-t border-slate-800 flex items-center gap-2">
                <input
                  type="text"
                  value={newText}
                  onChange={e => setNewText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleCreate(newText);
                    }
                  }}
                  placeholder={`${addNewLabel}...`}
                  className="flex-1 px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  disabled={isSaving || !newText.trim()}
                  onClick={() => void handleCreate(newText)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-bold transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
