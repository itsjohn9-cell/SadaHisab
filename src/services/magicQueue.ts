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
}

const STAGED_INBOX_STORAGE_KEY = 'SADA_HISAB_STAGED_INBOX_V1';
const DISMISSED_FINGERPRINTS_KEY = 'SADA_HISAB_DISMISSED_SMS_FP_V1';
export const STAGED_QUEUE_EVENT = 'sadacash-staged-queue-changed';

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
  const seen = new Set(existing.map(makeFingerprint));
  const dismissed = loadDismissedFingerprints();
  const added: StagedInboxItem[] = [];
  const blocked: ParsedSMSResult[] = [];

  for (const res of parsedList) {
    if (res.isOTPBlocked) {
      blocked.push(res);
      continue;
    }
    const fp = makeFingerprint(res);
    if (seen.has(fp) || dismissed.has(fp)) continue;
    seen.add(fp);

    added.push({
      ...res,
      id: `staged-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      source,
      capturedAt: new Date().toISOString(),
      packageName
    });
  }

  const allStaged = added.length > 0 ? saveStagedInbox([...added, ...existing]) : existing;
  return { added, blocked, allStaged };
}

export function updateStagedInboxItem(
  id: string,
  patch: Partial<StagedInboxItem>
): StagedInboxItem[] {
  const updated = loadStagedInbox().map(item => (item.id === id ? { ...item, ...patch } : item));
  return saveStagedInbox(updated);
}

export function removeStagedInboxItem(id: string): StagedInboxItem[] {
  const current = loadStagedInbox();
  const target = current.find(item => item.id === id);
  if (target) {
    rememberDismissedFingerprints([makeFingerprint(target)]);
  }
  const updated = current.filter(item => item.id !== id);
  return saveStagedInbox(updated);
}

export function clearStagedInbox(): StagedInboxItem[] {
  const current = loadStagedInbox();
  rememberDismissedFingerprints(current.map(makeFingerprint));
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
