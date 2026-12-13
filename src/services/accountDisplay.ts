import { Account } from '../types';

/**
 * Formats an account name for dropdowns and lists, ensuring Credit Cards
 * always carry an explicit `[CC]` identifier when not already in the name.
 */
export function formatAccountDisplayName(acc: Pick<Account, 'name' | 'type'>): string {
  const rawName = (acc.name || '').trim();
  if (acc.type === 'CREDIT_CARD') {
    if (!/\bCC\b/i.test(rawName) && !/credit\s*card/i.test(rawName)) {
      return `${rawName} [CC]`;
    }
  } else if (acc.type === 'POINTS') {
    if (!/\bpoints\b/i.test(rawName)) {
      return `${rawName} [Points]`;
    }
  }
  return rawName;
}

/**
 * Excludes non-payment reward/points accounts from payment & card pickers so
 * accounts like "Emirates NBD Share Cashback" (POINTS) do not duplicate the
 * actual credit card ("Emirates NBD Share Visa Credit Card") in dropdowns.
 */
export function filterPaymentAccounts<T extends Pick<Account, 'type'>>(accounts: T[]): T[] {
  return accounts.filter(a => a.type !== 'POINTS');
}

/**
 * Sorts accounts alphabetically by display name (case-insensitive)
 * so related accounts from the same bank/source (e.g., ADCB Current, ADCB CC Lulu, ADCB Debit)
 * stay grouped together and easy to scan.
 */
export function sortAccountsAlphabetically<T extends Pick<Account, 'name' | 'type'>>(accounts: T[]): T[] {
  return [...accounts].sort((a, b) =>
    formatAccountDisplayName(a).localeCompare(formatAccountDisplayName(b), undefined, {
      sensitivity: 'base',
      numeric: true
    })
  );
}
