import { Account, ParsedSMSResult } from '../types';
import { platformBridge } from './platformBridge';
import { parseSMSMessage } from './smsParser';

export interface StagedInboxItem extends ParsedSMSResult {
  id: string;
  source: 'MANUAL_PASTE' | 'AUTO_NOTIFICATION';
  capturedAt: string;
  packageName?: string;
}

const STAGED_INBOX_STORAGE_KEY = 'SADA_HISAB_STAGED_INBOX_V1';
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
  return `${item.date}|${item.amount}|${item.rawText.trim().slice(0, 120).toLowerCase()}`;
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
  const added: StagedInboxItem[] = [];
  const blocked: ParsedSMSResult[] = [];

  for (const res of parsedList) {
    if (res.isOTPBlocked) {
      blocked.push(res);
      continue;
    }
    const fp = makeFingerprint(res);
    if (seen.has(fp)) continue;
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
  const updated = loadStagedInbox().filter(item => item.id !== id);
  return saveStagedInbox(updated);
}

export function clearStagedInbox(): StagedInboxItem[] {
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
