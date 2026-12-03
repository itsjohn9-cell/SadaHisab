import { Account, ParsedSMSResult } from '../types';
import { platformBridge } from './platformBridge';
import { parseSMSMessage } from './smsParser';

export interface StagedInboxItem extends ParsedSMSResult {
  id: string;
  source: 'MANUAL_PASTE' | 'AUTO_NOTIFICATION';
  capturedAt: string;
  packageName?: string;
  destinationAccountId?: string;
  destinationAmount?: number;
  fxLocked?: boolean;
  manualPKR?: number;
}

const STAGED_INBOX_STORAGE_KEY = 'SADA_HISAB_STAGED_INBOX_V1';
const DISMISSED_FINGERPRINTS_KEY = 'SADA_HISAB_DISMISSED_SMS_FP_V1';
const DISMISSED_PATTERNS_KEY = 'SADA_HISAB_DISMISSED_SMS_PATTERNS_V1';
const DISMISSED_DUP_SIGS_KEY = 'SADA_HISAB_DISMISSED_DUP_SIGS_V1';
const SMS_PREFS_KEY = 'SADA_HISAB_SMS_PREFS_V1';
export const STAGED_QUEUE_EVENT = 'sadacash-staged-queue-changed';

export type DismissReason = 'AD_SPAM' | 'DUPLICATE' | 'OTHER';

export interface SMSInboxPreferences {
  blockPromoSpam: boolean;
  mergeDuplicates: boolean;
  smartDismissFeedback: boolean;
}

export function getSMSInboxPreferences(): SMSInboxPreferences {
  try {
    if (typeof localStorage === 'undefined') {
      return { blockPromoSpam: true, mergeDuplicates: true, smartDismissFeedback: true };
    }
    const raw = localStorage.getItem(SMS_PREFS_KEY);
    if (!raw) return { blockPromoSpam: true, mergeDuplicates: true, smartDismissFeedback: true };
    const parsed = JSON.parse(raw);
    return {
      blockPromoSpam: parsed?.blockPromoSpam !== false,
      mergeDuplicates: parsed?.mergeDuplicates !== false,
      smartDismissFeedback: parsed?.smartDismissFeedback !== false
    };
  } catch {
    return { blockPromoSpam: true, mergeDuplicates: true, smartDismissFeedback: true };
  }
}

export function saveSMSInboxPreferences(prefs: SMSInboxPreferences): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SMS_PREFS_KEY, JSON.stringify(prefs));
    }
  } catch {}
}

export function getDismissedPatternCount(): number {
  return Object.values(loadDismissedPatternCounts()).filter(c => c >= 2).length;
}

export function clearDismissedPatterns(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(DISMISSED_PATTERNS_KEY);
      localStorage.removeItem(DISMISSED_FINGERPRINTS_KEY);
      localStorage.removeItem(DISMISSED_DUP_SIGS_KEY);
    }
  } catch {}
}

function emitQueueChange(count: number) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STAGED_QUEUE_EVENT, { detail: { count } }));
  }
}

export function loadStagedInbox(): StagedInboxItem[] {
  try {
    const raw = localStorage.getItem(STAGED_INBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && typeof item.id === 'string' && !item.isOTPBlocked);
  } catch {
    return [];
  }
}

export function saveStagedInbox(items: StagedInboxItem[]): StagedInboxItem[] {
  const safe = items.filter(i => !i.isOTPBlocked);
  try {
    localStorage.setItem(STAGED_INBOX_STORAGE_KEY, JSON.stringify(safe));
  } catch (e) {
    console.warn('[MagicQueue] Failed to persist staged inbox:', e);
  }
  emitQueueChange(safe.length);
  return safe;
}

function makeFingerprint(item: Pick<ParsedSMSResult, 'rawText' | 'amount' | 'date'>): string {
  const normalizedRaw = (item.rawText || '').replace(/\s+/g, ' ').trim().slice(0, 120).toLowerCase();
  return `${item.date}|${item.amount}|${normalizedRaw}`;
}

function loadDismissedFingerprints(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(DISMISSED_FINGERPRINTS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter(x => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function rememberDismissedFingerprints(fps: string[]): void {
  if (fps.length === 0) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const set = loadDismissedFingerprints();
    for (const fp of fps) set.add(fp);
    const trimmed = Array.from(set).slice(-500);
    localStorage.setItem(DISMISSED_FINGERPRINTS_KEY, JSON.stringify(trimmed));
  } catch {}
}

function makeTemplateSignature(rawText: string): string {
  return (rawText || '')
    .toLowerCase()
    .replace(/\b\d+(?:[.,]\d+)?\b/g, '#')
    .replace(/[^a-z#\s:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
}

function loadDismissedPatternCounts(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(DISMISSED_PATTERNS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function rememberDismissedPatterns(rawTexts: string[], weight = 1): void {
  if (rawTexts.length === 0) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const counts = loadDismissedPatternCounts();
    for (const raw of rawTexts) {
      const sig = makeTemplateSignature(raw);
      if (sig.length >= 12) {
        counts[sig] = (counts[sig] || 0) + weight;
      }
    }
    const entries = Object.entries(counts).slice(-200);
    localStorage.setItem(DISMISSED_PATTERNS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

function makeDuplicateSignature(item: Pick<ParsedSMSResult, 'date' | 'currency' | 'amount'>): string {
  return `${item.date}|${item.currency}|${Number(item.amount || 0).toFixed(2)}`;
}

function loadDismissedDupSigs(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(DISMISSED_DUP_SIGS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter(x => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function rememberDismissedDupSig(sig: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const set = loadDismissedDupSigs();
    set.add(sig);
    localStorage.setItem(DISMISSED_DUP_SIGS_KEY, JSON.stringify(Array.from(set).slice(-300)));
  } catch {}
}

export function stageParsedResults(
  parsedList: ParsedSMSResult[],
  source: 'MANUAL_PASTE' | 'AUTO_NOTIFICATION',
  packageName?: string
): {
  added: StagedInboxItem[];
  blocked: ParsedSMSResult[];
  allStaged: StagedInboxItem[];
} {
  const existing = loadStagedInbox();
  const working = [...existing];
  const seen = new Set(working.map(makeFingerprint));
  const dismissed = loadDismissedFingerprints();
  const dismissedPatterns = loadDismissedPatternCounts();
  const dismissedDupSigs = loadDismissedDupSigs();
  const smsPrefs = getSMSInboxPreferences();
  const added: StagedInboxItem[] = [];
  const blocked: ParsedSMSResult[] = [];
  let mergedExisting = false;

  for (const res of parsedList) {
    if (res.isOTPBlocked) {
      if (!smsPrefs.blockPromoSpam && res.ruleApplied === 'PROMO_SPAM_BLOCKED') {
        // Allow through if user explicitly disabled promo filtering in Settings
      } else {
        blocked.push(res);
        continue;
      }
    }
    const fp = makeFingerprint(res);
    if (seen.has(fp) || dismissed.has(fp)) continue;

    // Learn from historical deletions: if user dismissed this SMS template 2+ times (or marked Ad/Spam), skip it
    const sig = makeTemplateSignature(res.rawText);
    if (sig && (dismissedPatterns[sig] || 0) >= 2) {
      blocked.push({ ...res, isOTPBlocked: true, ruleApplied: 'LEARNED_DISMISSED_PATTERN' });
      continue;
    }

    // Skip if user previously marked this date+currency+amount alert as Duplicate
    if (smsPrefs.mergeDuplicates && res.amount > 0 && dismissedDupSigs.has(makeDuplicateSignature(res))) {
      blocked.push({ ...res, isOTPBlocked: true, ruleApplied: 'DISMISSED_DUPLICATE_SKIPPED' });
      continue;
    }

    // Smart duplicate merge: same date, currency, and amount -> enrich existing entry instead of duplicating
    if (smsPrefs.mergeDuplicates && res.amount > 0) {
      const dupIdx = working.findIndex(
        item =>
          item.date === res.date &&
          item.currency === res.currency &&
          Math.abs((item.amount || 0) - res.amount) < 0.01
      );
      if (dupIdx >= 0) {
        const cur = working[dupIdx];
        const nextMerchant =
          (!cur.merchantOrRecipient || cur.merchantOrRecipient === 'Unknown Merchant') &&
          res.merchantOrRecipient &&
          res.merchantOrRecipient !== 'Unknown Merchant'
            ? res.merchantOrRecipient
            : cur.merchantOrRecipient;
        const mergedRaw =
          cur.rawText && res.rawText && !cur.rawText.includes(res.rawText.slice(0, 30))
            ? `${cur.rawText} | Merged: ${res.rawText}`
            : cur.rawText;
        working[dupIdx] = {
          ...cur,
          cardLast4: cur.cardLast4 || res.cardLast4,
          cardLast4Matched: cur.cardLast4Matched || res.cardLast4Matched,
          transactionTime: cur.transactionTime || res.transactionTime,
          availableLimit: cur.availableLimit ?? res.availableLimit,
          merchantOrRecipient: nextMerchant,
          beneficiaryPhone: cur.beneficiaryPhone || res.beneficiaryPhone,
          paymentChannel: cur.paymentChannel || res.paymentChannel,
          rawText: mergedRaw
        };
        mergedExisting = true;
        seen.add(fp);
        continue;
      }
    }

    seen.add(fp);
    const newItem: StagedInboxItem = {
      ...res,
      id: `staged-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      source,
      capturedAt: new Date().toISOString(),
      packageName
    };
    added.push(newItem);
    working.unshift(newItem);
  }

  const allStaged = added.length > 0 || mergedExisting ? saveStagedInbox(working) : existing;
  return { added, blocked, allStaged };
}

export function updateStagedInboxItem(
  id: string,
  patch: Partial<StagedInboxItem>
): StagedInboxItem[] {
  const updated = loadStagedInbox().map(item => (item.id === id ? { ...item, ...patch } : item));
  return saveStagedInbox(updated);
}

export function removeStagedInboxItem(id: string, reason: DismissReason = 'OTHER'): StagedInboxItem[] {
  const current = loadStagedInbox();
  const target = current.find(item => item.id === id);
  if (target) {
    rememberDismissedFingerprints([makeFingerprint(target)]);
    if (reason === 'AD_SPAM') {
      // Marking as Ad/Spam immediately reaches threshold (>= 2) to auto-block future matches
      rememberDismissedPatterns([target.rawText], 2);
    } else if (reason === 'DUPLICATE') {
      if (target.amount > 0) {
        rememberDismissedDupSig(makeDuplicateSignature(target));
      }
    } else {
      rememberDismissedPatterns([target.rawText], 1);
    }
  }
  const updated = current.filter(item => item.id !== id);
  return saveStagedInbox(updated);
}

export function clearStagedInbox(): StagedInboxItem[] {
  const current = loadStagedInbox();
  rememberDismissedFingerprints(current.map(makeFingerprint));
  rememberDismissedPatterns(current.map(i => i.rawText));
  return saveStagedInbox([]);
}

/**
 * Drains pending Android notifications from SharedPreferences into the persistent
 * local staging queue (never modifies ledger or account balances until confirmed).
 */
export async function drainNativeNotificationsToQueue(
  accounts: Account[]
): Promise<{ addedCount: number; blockedCount: number; totalStaged: number }> {
  const pending = platformBridge.consumePendingBankNotifications();
  if (pending.length === 0) {
    return { addedCount: 0, blockedCount: 0, totalStaged: loadStagedInbox().length };
  }

  let addedCount = 0;
  let blockedCount = 0;

  for (const item of pending) {
    const parsed = await parseSMSMessage(item.text, accounts);
    const { added, blocked } = stageParsedResults([parsed], 'AUTO_NOTIFICATION', item.packageName);
    addedCount += added.length;
    blockedCount += blocked.length;
  }

  return { addedCount, blockedCount, totalStaged: loadStagedInbox().length };
}
