export type OptionalFeatureKey =
  | 'khums'
  | 'sponsorships'
  | 'kemati'
  | 'sms_paste'
  | 'magic_inbox'
  | 'bill_scanner'
  | 'voice_logger'
  | 'coordinators'
  | 'loans'
  | 'reports'
  | 'reconcile'
  | 'healer'
  | 'reminders'
  | 'studio';

export interface FeatureMeta {
  key: OptionalFeatureKey;
  label: string;
  description: string;
  defaultEnabled: boolean;
}

export interface FeatureStateRecord {
  enabled: boolean;
  lastUsedAt: string | null;
  dismissedNudgeAt?: string | null;
}

export type FeatureRegistryState = Record<OptionalFeatureKey, FeatureStateRecord>;

const STORAGE_KEY = 'sada_hisab_feature_flags_v1';
const KHUMS_DEFAULT_OFF_MIGRATION_KEY = 'sada_hisab_khums_off_2026_cleared_v1';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const OPTIONAL_FEATURES: FeatureMeta[] = [
  {
    key: 'khums',
    label: 'Khums Menu, Calculator & Payment Checkmark',
    description: 'Shows the Khums tab in the footer and Khums payment checkmarks in transaction & SMS forms.',
    defaultEnabled: false
  },
  {
    key: 'sponsorships',
    label: 'Sponsorships & Monthly Welfare',
    description: 'Recurring student & family sponsorships with coordinator auto-splitting.',
    defaultEnabled: true
  },
  {
    key: 'kemati',
    label: 'Kemati / Committee Savings',
    description: 'Track monthly committee payouts and locked savings.',
    defaultEnabled: true
  },
  {
    key: 'sms_paste',
    label: 'Smart Text / SMS Paste',
    description: 'Type or paste 1 or multiple expenses/bank SMS to auto-fill transactions.',
    defaultEnabled: true
  },
  {
    key: 'magic_inbox',
    label: 'Auto Bank SMS & Notification Inbox',
    description: 'Auto-read Android banking notifications & bulk SMS alerts (OTP firewall active).',
    defaultEnabled: true
  },
  {
    key: 'bill_scanner',
    label: 'Bill & PDF Scanner (OCR)',
    description: 'Scan paper receipts, screenshots, or PDF bank statements on-device.',
    defaultEnabled: true
  },
  {
    key: 'voice_logger',
    label: 'Voice Note Logger',
    description: 'Speak expenses hands-free instead of typing.',
    defaultEnabled: true
  },
  {
    key: 'coordinators',
    label: 'Coordinator Groups',
    description: 'Auto-split student sponsorships across coordinator groups.',
    defaultEnabled: true
  },
  {
    key: 'reminders',
    label: 'Planned Schedules',
    description: 'Calendar reminders and due-day alerts for bills.',
    defaultEnabled: true
  },
  {
    key: 'reports',
    label: 'Advanced Reports',
    description: 'Donation % analytics and multi-month breakdowns.',
    defaultEnabled: true
  },
  {
    key: 'loans',
    label: 'Standalone Loans Ledger',
    description: 'Track separate loans outside the Totals sheet.',
    defaultEnabled: false
  },
  {
    key: 'reconcile',
    label: 'Reconcile & Audit',
    description: 'Compare recalculated balances against legacy Excel row 66.',
    defaultEnabled: false
  },
  {
    key: 'healer',
    label: 'Excel Healer Queue',
    description: 'Review imported rows flagged as NEEDS_REVIEW.',
    defaultEnabled: true
  },
  {
    key: 'studio',
    label: 'No-Code Studio',
    description: 'Custom SMS parser regex rules and custom asset classes.',
    defaultEnabled: false
  }
];

function buildDefaultState(): FeatureRegistryState {
  const now = new Date().toISOString();
  const state = {} as FeatureRegistryState;
  for (const f of OPTIONAL_FEATURES) {
    state[f.key] = {
      enabled: f.defaultEnabled,
      lastUsedAt: f.defaultEnabled ? now : null
    };
  }
  return state;
}

export function getFeatureRegistryState(): FeatureRegistryState {
  const defaults = buildDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const merged: FeatureRegistryState = raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
    if (!localStorage.getItem(KHUMS_DEFAULT_OFF_MIGRATION_KEY)) {
      merged.khums = {
        ...merged.khums,
        enabled: false
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      localStorage.setItem(KHUMS_DEFAULT_OFF_MIGRATION_KEY, '1');
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveFeatureRegistryState(state: FeatureRegistryState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function setFeatureEnabled(key: OptionalFeatureKey, enabled: boolean): FeatureRegistryState {
  const current = getFeatureRegistryState();
  const next: FeatureRegistryState = {
    ...current,
    [key]: {
      ...current[key],
      enabled,
      lastUsedAt: enabled ? current[key]?.lastUsedAt || new Date().toISOString() : current[key]?.lastUsedAt || null
    }
  };
  saveFeatureRegistryState(next);
  return next;
}

export function markFeatureUsed(key: OptionalFeatureKey): FeatureRegistryState {
  const current = getFeatureRegistryState();
  const next: FeatureRegistryState = {
    ...current,
    [key]: {
      ...current[key],
      lastUsedAt: new Date().toISOString()
    }
  };
  saveFeatureRegistryState(next);
  return next;
}

export function dismissUnusedNudge(key: OptionalFeatureKey): FeatureRegistryState {
  const current = getFeatureRegistryState();
  const next: FeatureRegistryState = {
    ...current,
    [key]: {
      ...current[key],
      dismissedNudgeAt: new Date().toISOString()
    }
  };
  saveFeatureRegistryState(next);
  return next;
}

export function getUnusedEnabledFeatures(state: FeatureRegistryState): FeatureMeta[] {
  const now = Date.now();
  return OPTIONAL_FEATURES.filter(meta => {
    const rec = state[meta.key];
    if (!rec?.enabled) return false;
    if (!rec.lastUsedAt) return false;
    const age = now - new Date(rec.lastUsedAt).getTime();
    if (age < THIRTY_DAYS_MS) return false;
    if (rec.dismissedNudgeAt) {
      const sinceDismiss = now - new Date(rec.dismissedNudgeAt).getTime();
      if (sinceDismiss < THIRTY_DAYS_MS) return false;
    }
    return true;
  });
}
