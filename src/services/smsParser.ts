import { db, incrementBlockedOTPCounter } from '../db/db';
import { Account, Currency, TransactionType, ParsedSMSResult, MerchantRule } from '../types';
import { extractPakistaniPhone, extractPaymentChannel } from './excelHealer';
import { getLocalISODate } from '../utils/formatters';

// Strict OTP & credential patterns (always blocked)
const STRICT_OTP_REGEX =
  /\b(otp|one[- ]time(?:\s*password|\s*passcode)?|verification\s+code|security\s+code|auth\s+code|passcode|secret\s+code|cvv|mpin|tpin|is\s+your\s+(?:verification\s+)?code|code\s+is\s*\d{4,8}|use\s+(?:code|otp)\s+\d{4,8}|your\s+(?:pin|code)\s+is\s*\d+)\b/i;

const DO_NOT_SHARE_REGEX = /\bdo\s+not\s+share\b/i;
const COMPLETED_TX_VERB_REGEX =
  /\b(debited|credited|spent|purchased?|purchase\s+of|paid\s+to|transferred|withdrawn|used\s+for|charged)\b/i;

export function isOTPMessage(rawText: string): boolean {
  if (STRICT_OTP_REGEX.test(rawText)) return true;
  if (DO_NOT_SHARE_REGEX.test(rawText) && !COMPLETED_TX_VERB_REGEX.test(rawText)) return true;
  return false;
}

const PROMO_SPAM_REGEX =
  /\b(apply\s+now|pre[- ]?approved|limited[- ]?time\s+offer|exclusive\s+offer|special\s+offer|discount\s+up\s+to|up\s+to\s+\d+%\s+off|win\s+(?:a|an|up\s+to)|lucky\s+draw|unsubscribe|reply\s+stop|opt[- ]?out|t&c\s+apply|terms\s*(?:&|and)\s*conditions\s+apply|loan\s+offer|easy\s+installments?|zero\s+markup|upgrade\s+your\s+card|download\s+(?:the|our)\s+app|click\s+here|avail\s+now|get\s+up\s+to|cashback\s+offer|bonus\s+miles|flash\s+sale|mega\s+sale)\b/i;

const PROMO_URL_REGEX = /(?:https?:\/\/|bit\.ly\/|tinyurl\.com\/|wa\.me\/)/i;

export function isPromotionalOrSpamSMS(rawText: string): boolean {
  if (COMPLETED_TX_VERB_REGEX.test(rawText)) return false;
  if (PROMO_SPAM_REGEX.test(rawText)) return true;
  if (PROMO_URL_REGEX.test(rawText) && !/\b(?:bal(?:ance)?|avail(?:able)?\s*limit)\b/i.test(rawText)) {
    return true;
  }
  return false;
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12'
};

// Parse UAE/PK SMS dates reliably (prefers DD/MM/YYYY and DD-MMM-YY over US MM/DD)
export function parseSMSDate(text: string): string {
  const fallback = getLocalISODate();

  const isoMatch = text.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
      return `${y}-${mm}-${dd}`;
    }
  }

  const monMatch = text.match(/\b(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s/-]+(\d{2,4})\b/);
  if (monMatch) {
    const [, d, monRaw, yRaw] = monMatch;
    const mm = MONTH_MAP[monRaw.slice(0, 3).toLowerCase()];
    if (mm) {
      const year = yRaw.length === 2 ? `20${yRaw}` : yRaw;
      const dd = d.padStart(2, '0');
      return `${year}-${mm}-${dd}`;
    }
  }

  const dmyMatch = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
  if (dmyMatch) {
    const [, first, second, yRaw] = dmyMatch;
    const year = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    let day = Number(first);
    let month = Number(second);
    if (month > 12 && day <= 12) {
      // Unambiguous MM/DD fallback when middle > 12
      const tmp = day;
      day = month;
      month = tmp;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return fallback;
}

// Parse 12h/24h time from UAE/PK bank SMS (e.g. "14:32", "02:15:10 PM", "9:05 AM")
export function parseSMSTime(text: string): string | undefined {
  const m = text.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?\b/i);
  if (!m) return undefined;
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const ampm = m[3]?.toUpperCase();
  if (Number.isNaN(hh) || Number.isNaN(mm) || mm > 59) return undefined;
  if (ampm) {
    if (hh < 1 || hh > 12) return undefined;
    if (ampm === 'PM' && hh < 12) hh += 12;
    if (ampm === 'AM' && hh === 12) hh = 0;
  } else if (hh > 23) {
    return undefined;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function mapCurrencyToken(tokenLower: string): Currency {
  if (
    tokenLower.includes('aed') ||
    tokenLower.includes('dh') ||
    tokenLower.includes('dn') ||
    tokenLower.includes('dirham')
  ) {
    return 'AED';
  }
  if (tokenLower.includes('usd') || tokenLower.includes('$')) return 'USD';
  if (tokenLower.includes('gbp') || tokenLower.includes('£')) return 'GBP';
  if (tokenLower.includes('sar')) return 'SAR';
  if (tokenLower.includes('myr')) return 'MYR';
  if (tokenLower.includes('iqd')) return 'IQD';
  if (tokenLower.includes('eur') || tokenLower.includes('€')) return 'EUR';
  return 'PKR';
}

export function extractIdentifierLast4(text: string): {
  last4?: string;
  kind?: 'CARD' | 'BANK' | 'OTHER';
} {
  const cardPatterns = [
    /\b(?:card|cr\.?\s*card|debit\s+card|visa|mastercard)\b[^0-9\n]{0,24}(?:ending(?:\s+(?:with|in))?|no\.?|#|\*+|x+)?\s*(\d{4})\b/i,
    /\bending(?:\s+(?:with|in))?\s*[:#*\-x]*\s*(\d{4})\b/i
  ];
  for (const pat of cardPatterns) {
    const m = text.match(pat);
    if (m && m[1]) return { last4: m[1], kind: 'CARD' };
  }

  const isCreditTransfer = /(?:has\s+been\s+credited|credited\s+(?:to|with))/i.test(text);
  if (isCreditTransfer) {
    const toAccMatch = text.match(/Transferred\s+To\s+Account\s*:\s*[*x0-9\-]*?(\d{4})\b/i);
    if (toAccMatch && toAccMatch[1]) return { last4: toAccMatch[1], kind: 'BANK' };
  }

  const bankPatterns = [
    /\b(?:account|acct|a\/c|iban)\b\s*(?:no\.?|number|ending(?:\s+(?:with|in))?|[:#*\-])*\s*(?:[0-9*x\-]{0,24})(\d{4})\b/i,
    /\biban\b\s*[:#]?\s*[A-Z]{2}\d{2}[A-Z0-9*x\-]{4,24}(\d{4})\b/i
  ];
  for (const pat of bankPatterns) {
    const m = text.match(pat);
    if (m && m[1]) return { last4: m[1], kind: 'BANK' };
  }

  const maskedMatch = text.match(/(?:\*{2,4}|x{2,4})\s*(\d{4})\b/i);
  if (maskedMatch && maskedMatch[1]) {
    const lower = text.toLowerCase();
    const kind =
      lower.includes('account') || lower.includes('a/c') || lower.includes('iban')
        ? 'BANK'
        : 'CARD';
    return { last4: maskedMatch[1], kind };
  }

  return {};
}

export function extractCardLast4(text: string): string | undefined {
  return extractIdentifierLast4(text).last4;
}

function resolveValidAccountId(
  preferredId: string,
  currency: Currency,
  availableAccounts?: Account[]
): string {
  if (!availableAccounts || availableAccounts.length === 0) return preferredId;
  if (availableAccounts.some(a => a.id === preferredId)) return preferredId;
  const sameCurrency = availableAccounts.find(a => a.currency === currency);
  return sameCurrency?.id || availableAccounts[0]?.id || preferredId;
}

// Petrol / Fuel pattern: extracts Liters and Price per Liter (e.g. 45.2L @ 280 or 40.00 Litres at 285.5)
export function extractFuelDetails(text: string): { liters?: number; pricePerLiter?: number } | undefined {
  let liters: number | undefined;
  let pricePerLiter: number | undefined;

  // Match liters: e.g. "42.50 L", "35.2 Litres", "50 Ltr", "25.0L"
  const literMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:L|liters?|litres?|ltrs?)\b/i);
  if (literMatch) {
    liters = parseFloat(literMatch[1]);
  }

  // Match price per liter: e.g. "@ 280", "at 275.5", "rate 282", "Rs. 280/L"
  const priceMatch = text.match(/(?:@|at|rate|price|\/L)\s*(?:Rs\.?|PKR)?\s*(\d+(?:\.\d+)?)/i);
  if (priceMatch) {
    pricePerLiter = parseFloat(priceMatch[1]);
  }

  if (liters !== undefined || pricePerLiter !== undefined) {
    return { liters, pricePerLiter };
  }
  return undefined;
}

// Single SMS / notification parser with OTP Firewall
export async function parseSMSMessage(
  rawText: string,
  availableAccounts?: Account[]
): Promise<ParsedSMSResult> {
  const trimmed = rawText.trim();

  // 1. HARD OTP & PROMO/SPAM FIREWALL CHECK (First Line of Defense)
  if (isOTPMessage(trimmed) || isPromotionalOrSpamSMS(trimmed)) {
    // Instantly scrub from memory and increment security counter
    await incrementBlockedOTPCounter();
    return {
      rawText: isOTPMessage(trimmed) ? '[SCRUBBED BY OTP FIREWALL]' : '[BLOCKED PROMO / ADVERTISING SMS]',
      isOTPBlocked: true,
      blockedReason: 'OTP / Security verification code intercepted. Wiped from memory to prevent leakage.',
      date: getLocalISODate(),
      amount: 0,
      currency: 'PKR',
      direction: 'EXPENSE',
      merchantOrRecipient: 'BLOCKED OTP CREDENTIAL',
      category: 'Security Alert',
      confidence: 'HIGH',
      ruleApplied: 'OTP_SECURITY_FIREWALL'
    };
  }

  // Fetch active merchant adaptive rules from local database safely
  let merchantRules: MerchantRule[] = [];
  try {
    merchantRules = await db.merchant_rules.toArray();
  } catch {
    merchantRules = [];
  }

  let currency: Currency = 'PKR';
  let amount = 0;
  let direction: TransactionType = 'EXPENSE';
  let inferredAccountId = 'al-habib-pkr';
  let merchant = 'Unknown Merchant';
  let category = 'Misc / Others';
  let subCategory: string | undefined;
  let ruleApplied = 'Generic Heuristic';
  let confidence: 'HIGH' | 'MEDIUM' | 'LOW' = 'LOW';
  const txDate = parseSMSDate(trimmed);

  const lower = trimmed.toLowerCase();

  // Extract Available Limit (e.g. "Your available limit is AED 8,000.00", "Avail cr limit: PKR 250,000")
  let availableLimit: number | undefined;
  let availableLimitCurrency: Currency | undefined;
  const availLimitMatch = trimmed.match(
    /avail(?:able)?\.?\s*(?:cr\.?\s*)?limit\s*(?:is|:)?\s*([A-Za-z$£€]{1,7})?\s*([0-9][0-9,]*(?:\.[0-9]{1,3})?)(?:\s*([A-Za-z]{2,4}))?/i
  );
  if (availLimitMatch) {
    const parsedLimit = parseFloat(availLimitMatch[2].replace(/,/g, ''));
    if (Number.isFinite(parsedLimit) && parsedLimit >= 0) {
      availableLimit = Math.round(parsedLimit * 100) / 100;
      const curTok = (availLimitMatch[1] || availLimitMatch[3] || '').toLowerCase();
      if (curTok) availableLimitCurrency = mapCurrencyToken(curTok);
    }
  }

  // Strip available-limit / balance-remaining clauses so we extract the actual transaction/payment amount first
  const textWithoutAvailBalance = trimmed.replace(
    /(?:avail(?:able)?\.?\s*(?:cr\.?\s*)?(?:limit|bal(?:ance)?)\s*(?:is|:)?\s*(?:[A-Za-z$£€]{1,7}\s*)?[0-9][0-9,]*(?:\.[0-9]{1,3})?)/gi,
    ' '
  );

  // 2. Extract Amount & Currency
  // Matches: AED 365.87, Dhs. 250, Dirhams 150, AED: 250, PKR. 12,525, Rs: 1,500, $1,800, 365.87 AED, 250 Dhs
  const CURRENCY_TOKEN =
    '(?:AED\\.?|Dirhams?|Dhs\\.?|dh|dn|PKR\\.?|Rs\\.?|Rupees?|USD\\.?|\\$|GBP\\.?|£|SAR\\.?|MYR\\.?|IQD\\.?|EUR\\.?|€)';
  const amountPrefixMatch = textWithoutAvailBalance.match(
    new RegExp(`${CURRENCY_TOKEN}\\s*:?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,3})?)`, 'i')
  );
  const amountSuffixMatch = textWithoutAvailBalance.match(
    new RegExp(`([0-9][0-9,]*(?:\\.[0-9]{1,3})?)\\s*:?\\s*${CURRENCY_TOKEN}\\b`, 'i')
  );
  const amountKeywordFallback = textWithoutAvailBalance.match(
    /(?:amount(?:\s+of)?|charged|debited(?:\s+for)?|credited(?:\s+with)?|spent|paid|transferred|withdrawn|payment(?:\s+of)?)\s*(?:is|:)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i
  );

  const chosenAmountMatch = amountPrefixMatch || amountSuffixMatch || amountKeywordFallback;
  if (chosenAmountMatch) {
    const rawAmt = chosenAmountMatch[1].replace(/,/g, '');
    amount = Math.round((parseFloat(rawAmt) || 0) * 100) / 100;
    if (amountPrefixMatch || amountSuffixMatch) {
      currency = mapCurrencyToken(chosenAmountMatch[0].toLowerCase());
      confidence = amount > 0 ? 'MEDIUM' : 'LOW';
    }
  } else {
    // Still detect currency if "available limit is AED 8,000" appears
    const currencyOnlyMatch = trimmed.match(new RegExp(CURRENCY_TOKEN, 'i'));
    if (currencyOnlyMatch) {
      currency = mapCurrencyToken(currencyOnlyMatch[0].toLowerCase());
    }
  }

  // 3. Determine Direction (CC Payment, Income, Expense, Transfer)
  const isCreditCardPaymentMsg =
    (lower.includes('credit card') || lower.includes('cr.card') || lower.includes('card ending')) &&
    (lower.includes('payment') ||
      lower.includes('received through online') ||
      lower.includes('received via') ||
      lower.includes('towards your card'));

  if (isCreditCardPaymentMsg) {
    direction = 'CREDIT_CARD_PAYMENT';
    category = 'Credit Card Payment';
    const cardNumMatch = trimmed.match(/ending\s*(\d{4})/i);
    merchant = cardNumMatch ? `Credit Card Payment (*${cardNumMatch[1]})` : 'Credit Card Payment';
    confidence = 'HIGH';
    ruleApplied = 'CREDIT_CARD_PAYMENT_PARSER';
    if (currency === 'AED') inferredAccountId = 'adcb-lulu-credit-card-aed';
    else if (currency === 'PKR') inferredAccountId = 'credit-card-scb-pkr';
  } else if (
    lower.includes('credited') ||
    lower.includes('received') ||
    lower.includes('deposit') ||
    lower.includes('added to your') ||
    lower.includes('salary') ||
    lower.includes('refund')
  ) {
    direction = 'INCOME';
  } else if (
    lower.includes('transferred to') ||
    lower.includes('sent to') ||
    lower.includes('transfer:') ||
    lower.includes('ibft')
  ) {
    direction = 'TRANSFER';
  } else {
    direction = 'EXPENSE';
  }

  const extractAfterPreposition = (re: RegExp) => {
    const m = trimmed.match(re);
    return m && m[1] && m[1].trim().length > 2 ? m[1].trim() : null;
  };

  // 4. Multi-Bank Declarative Identification (mapped to real accounts in DEFAULT_ACCOUNTS)

  // UAE: ADCB
  if (lower.includes('adcb')) {
    confidence = 'HIGH';
    ruleApplied = 'UAE_ADCB_PARSER';
    currency = 'AED';
    if (lower.includes('cr.card') || lower.includes('credit card') || lower.includes('card ending')) {
      direction = 'CREDIT_CARD_SWIPE';
      inferredAccountId = lower.includes('touch')
        ? 'adcb-touch-point-credit-card-aed'
        : 'adcb-lulu-credit-card-aed';
    } else {
      inferredAccountId = 'adcb-aed';
    }
    const found = extractAfterPreposition(/(?:at|for|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\s+at|\s+ref|\.|\,|$)/i);
    if (found) merchant = found;
  }
  // UAE: ENBD / ENDB
  else if (lower.includes('emirates nbd') || lower.includes('enbd') || lower.includes('endb')) {
    confidence = 'HIGH';
    ruleApplied = 'UAE_ENBD_PARSER';
    currency = 'AED';
    inferredAccountId = lower.includes('share')
      ? lower.includes('cashback') || lower.includes('point')
        ? 'endb-share-cashback-aed'
        : 'endb-share-card-aed'
      : 'endb-main-aed';
    const found = extractAfterPreposition(/(?:at|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\.|\,|$)/i);
    if (found) merchant = found;
  }
  // UAE & PK: Mashreq / Mashriq
  else if (lower.includes('mashreq') || lower.includes('mashriq')) {
    confidence = 'HIGH';
    ruleApplied = 'MASHREQ_PARSER';
    if (lower.includes('card') || lower.includes('cr.card')) {
      direction = 'CREDIT_CARD_SWIPE';
      currency = 'AED';
      inferredAccountId = 'mashriq-card-aed';
    } else if (currency === 'PKR' || lower.includes('pkr') || lower.includes('rs')) {
      currency = 'PKR';
      inferredAccountId = 'mashriq-rs-pkr';
    } else {
      currency = 'AED';
      inferredAccountId = 'mashriq-aed';
    }
    const found = extractAfterPreposition(/(?:at|to|for)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\s+ref|\.|\,|$)/i);
    if (found) merchant = found;
  }
  // UAE: Emirates Islamic (including Switch Cashback & Amazon cards)
  else if (
    lower.includes('emirates islamic') ||
    lower.includes('e islamic') ||
    lower.includes('ei card') ||
    lower.includes('switch cashback')
  ) {
    confidence = 'HIGH';
    ruleApplied = 'UAE_EISLAMIC_PARSER';
    currency = 'AED';
    const hasAmazonAccount = !availableAccounts || availableAccounts.some(a => a.id === 'e-islamic-amazon-aed');
    if (lower.includes('amazon')) inferredAccountId = hasAmazonAccount ? 'e-islamic-amazon-aed' : 'e-islamic-aed';
    else if (lower.includes('switch')) inferredAccountId = 'e-islamic-aed';
    else if (lower.includes('cashback') && !lower.includes('card')) inferredAccountId = 'e-islamic-cashback-aed';
    else inferredAccountId = 'e-islamic-aed';
    if (lower.includes('card') || lower.includes('switch')) direction = 'CREDIT_CARD_SWIPE';
    const found = extractAfterPreposition(/(?:at|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\.|\,|$)/i);
    if (found) merchant = found;
  }
  // UAE: Al Hilal Bank
  else if (lower.includes('al hilal') || lower.includes('alhilal')) {
    confidence = 'HIGH';
    ruleApplied = 'UAE_AL_HILAL_PARSER';
    currency = 'AED';
    inferredAccountId = 'al-hilal-aed';
    const found = extractAfterPreposition(/(?:at|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\.|\,|$)/i);
    if (found) merchant = found;
  }
  // UAE: Salik & RTA
  else if (lower.includes('salik') || lower.includes('rta')) {
    confidence = 'HIGH';
    currency = 'AED';
    category = 'Transport';
    subCategory = lower.includes('salik') ? 'Toll Gate' : 'Public Parking';
    merchant = lower.includes('salik') ? 'Salik Toll Recharge' : 'RTA Dubai Parking';
    inferredAccountId = 'adcb-aed';
    ruleApplied = 'UAE_TRANSPORT_PARSER';
  }
  // Pakistan: Bank AL Habib
  else if (lower.includes('bank al habib') || lower.includes('al habib') || lower.includes('bahl')) {
    confidence = 'HIGH';
    ruleApplied = 'PK_AL_HABIB_PARSER';
    if (lower.includes('usd') || lower.includes('$')) {
      currency = 'USD';
      inferredAccountId = 'al-habib-usd';
    } else if (lower.includes('gbp') || lower.includes('£')) {
      currency = 'GBP';
      inferredAccountId = 'al-habib-gbp';
    } else {
      currency = 'PKR';
      inferredAccountId = 'al-habib-pkr';
    }
    const found =
      direction === 'INCOME'
        ? extractAfterPreposition(/(?:from|by)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\s+via|\s+ref|\.|$)/i)
        : extractAfterPreposition(/(?:paid\s+to|to|at)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\s+via|\s+ref|\.|$)/i);
    if (found) merchant = found;
  }
  // Pakistan: Standard Chartered (SCB)
  else if (lower.includes('standard chartered') || lower.includes('scb')) {
    confidence = 'HIGH';
    ruleApplied = 'PK_SCB_PARSER';
    currency = 'PKR';
    if (lower.includes('credit card') || lower.includes('cr.card') || lower.includes('card ending')) {
      direction = 'CREDIT_CARD_SWIPE';
      inferredAccountId = 'credit-card-scb-pkr';
    } else {
      inferredAccountId = 'scb-pkr';
    }
    const found = extractAfterPreposition(/(?:at|for|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\.|$)/i);
    if (found) merchant = found;
  }
  // Pakistan: HBL
  else if (lower.includes('hbl') || lower.includes('habib bank limited')) {
    confidence = 'HIGH';
    ruleApplied = 'PK_HBL_PARSER';
    currency = 'PKR';
    inferredAccountId = 'hbl-pkr';
    const found = extractAfterPreposition(/(?:to|at)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\.|$)/i);
    if (found) merchant = found;
  }
  // Pakistan: Easypaisa
  else if (lower.includes('easypaisa')) {
    confidence = 'HIGH';
    ruleApplied = 'PK_EASYPAISA_PARSER';
    currency = 'PKR';
    inferredAccountId = 'easypaisa-pkr';
    const found = extractAfterPreposition(/(?:sent to|paid to|to)\s+([A-Za-z0-9\s.&\-+()]+?)(?:\s+from|\s+on|\.|$)/i);
    if (found) merchant = found;
  }
  // Pakistan: JazzCash
  else if (lower.includes('jazzcash') || lower.includes('jazz cash')) {
    confidence = 'HIGH';
    ruleApplied = 'PK_JAZZCASH_PARSER';
    currency = 'PKR';
    inferredAccountId = 'jazzcash-pkr';
    const found = extractAfterPreposition(/(?:transferred to|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\.|\s+fee|\s+trans|\s+tid|$)/i);
    if (found) merchant = found;
  }
  // Global: Wise / PayPal / Payoneer
  else if (lower.includes('wise')) {
    confidence = 'HIGH';
    ruleApplied = 'INTL_WISE_PARSER';
    currency = 'USD';
    inferredAccountId = 'wise-usd';
    const found = extractAfterPreposition(/(?:from|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+on|\.|$)/i);
    if (found) merchant = found;
  } else if (lower.includes('paypal')) {
    confidence = 'HIGH';
    ruleApplied = 'INTL_PAYPAL_PARSER';
    currency = 'USD';
    inferredAccountId = 'paypal-usd';
    const found = extractAfterPreposition(/(?:from|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+via|\.|$)/i);
    if (found) merchant = found;
  } else if (lower.includes('payoneer')) {
    confidence = 'HIGH';
    ruleApplied = 'INTL_PAYONEER_PARSER';
    currency = 'USD';
    inferredAccountId = 'payoneer-usd';
    const found = extractAfterPreposition(/(?:from|to)\s+([A-Za-z0-9\s.&\-+]+?)(?:\s+has|\.|$)/i);
    if (found) merchant = found;
  } else if (currency === 'AED') {
    inferredAccountId = 'adcb-aed';
  } else if (currency === 'USD') {
    inferredAccountId = 'wise-usd';
  }

  // Extract Pakistani phone number if present
  const extractedPhone = extractPakistaniPhone(trimmed);
  const extractedChannel = extractPaymentChannel(trimmed);

  // Extract Fuel / Petrol Liters if present (PSO, Shell, ADNOC, ENOC, Emarat, EPPCO)
  const fuelDetails = extractFuelDetails(trimmed);
  if (
    fuelDetails ||
    lower.includes('pso') ||
    lower.includes('petrol') ||
    lower.includes('fuel') ||
    lower.includes('shell') ||
    lower.includes('adnoc') ||
    lower.includes('enoc') ||
    lower.includes('emarat')
  ) {
    category = 'Petrol';
    subCategory = 'Fuel';
    if (merchant === 'Unknown Merchant') {
      merchant = lower.includes('adnoc') ? 'ADNOC Station' : lower.includes('enoc') ? 'ENOC Station' : 'PSO Petrol Station';
    }
  } else if (lower.includes('lulu') || lower.includes('carrefour') || lower.includes('imtiaz') || lower.includes('grocery')) {
    category = 'Grocery';
  } else if (lower.includes('dewa') || lower.includes('etisalat') || lower.includes('du ') || lower.includes('stromfiber') || lower.includes('k-electric')) {
    category = 'Bill Payment';
  }

  // 5. Adaptive Rules Matching (Checks learned rules & workbook rules)
  for (const rule of merchantRules) {
    if (trimmed.toLowerCase().includes(rule.keyword.toLowerCase())) {
      category = rule.category;
      if (rule.subCategory) subCategory = rule.subCategory;
      if (rule.defaultAccountId) inferredAccountId = rule.defaultAccountId;
      if (merchant === 'Unknown Merchant') merchant = rule.keyword;
      ruleApplied = `ADAPTIVE_RULE: ${rule.keyword}`;
      confidence = 'HIGH';
      break;
    }
  }

  // Extract card or bank account last 4 digits (e.g. "Card ending 4805", "Account **2488", "****4805")
  const extractedSuffix = extractIdentifierLast4(trimmed);
  const cardLast4 = extractedSuffix.last4;
  let detectedSuffixKind: 'CARD' | 'BANK' | 'OTHER' | undefined = extractedSuffix.kind;
  let cardLast4Matched = false;
  let matchedCardName: string | undefined;

  if (cardLast4) {
    try {
      const mapping = await db.card_mappings.where('last4').equals(cardLast4).first();
      if (mapping) {
        inferredAccountId = mapping.accountId;
        cardLast4Matched = true;
        detectedSuffixKind = mapping.entryType || detectedSuffixKind || 'CARD';
        matchedCardName = mapping.holderLabel && mapping.holderLabel !== 'Primary'
          ? `${mapping.cardName} (${mapping.holderLabel})`
          : mapping.cardName;
        if (mapping.entryType !== 'BANK' && mapping.cardKind === 'CREDIT' && direction === 'EXPENSE') {
          direction = 'CREDIT_CARD_SWIPE';
        }
        confidence = 'HIGH';
        const prefixTag = mapping.entryType === 'BANK' ? 'BANK_LAST4_MATCH' : 'CARD_LAST4_MATCH';
        ruleApplied = `${prefixTag}: *${cardLast4} (${matchedCardName})`;
      }
    } catch {
      // Fallback to in-memory account matching if IndexedDB is unavailable
    }

    if (!cardLast4Matched && availableAccounts && availableAccounts.length > 0) {
      const matchedAcc = availableAccounts.find(
        a => a.cardLast4 && a.cardLast4.replace(/\D/g, '').slice(-4) === cardLast4
      );
      if (matchedAcc) {
        inferredAccountId = matchedAcc.id;
        cardLast4Matched = true;
        matchedCardName = matchedAcc.name;
        confidence = 'HIGH';
        ruleApplied = `CARD_LAST4_MATCH: *${cardLast4}`;
      }
    }
  }

  const isNewCardDetected = Boolean(cardLast4 && !cardLast4Matched);

  // Ensure inferredAccountId points to a real existing account when accounts are provided
  inferredAccountId = resolveValidAccountId(inferredAccountId, currency, availableAccounts);

  // Smart Loan Repayment auto-detection:
  // If an incoming/credited SMS mentions a counterparty matching a LOAN_RECEIVABLE account,
  // route as Loan Repayment (From: Loan Account -> To: Credited Bank Account).
  let destinationAccountId: string | undefined;
  if (direction === 'INCOME' && availableAccounts && availableAccounts.length > 0) {
    const lowerRaw = trimmed.toLowerCase();
    const stopWords = new Set(['loan', 'given', 'receivable', 'account', 'pkr', 'aed', 'usd', 'to', 'from']);
    const matchedLoanAcc = availableAccounts.find(acc => {
      if (acc.type !== 'LOAN_RECEIVABLE') return false;
      const tokens = `${acc.name || ''} ${acc.subAccountName || ''}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(tok => tok.length >= 3 && !stopWords.has(tok));
      return tokens.some(tok => new RegExp(`\\b${tok}\\b`, 'i').test(lowerRaw));
    });
    if (matchedLoanAcc) {
      destinationAccountId = inferredAccountId;
      inferredAccountId = matchedLoanAcc.id;
      direction = 'TRANSFER';
      category = 'Loan';
      subCategory = 'Loan Repayment';
      merchant = `Loan Repaid: ${matchedLoanAcc.name}`;
      ruleApplied = `LOAN_REPAYMENT_MATCH: ${matchedLoanAcc.name}`;
    }
  }

  // Fallback cleanup of merchant name
  if (merchant === 'Unknown Merchant' && trimmed.length > 0) {
    merchant = trimmed.slice(0, 45).replace(/\n+/g, ' ').trim();
  }

  const isKhumsPayment =
    category.toLowerCase() === 'khums' ||
    /\b(?:khums|sahm[\s-]?(?:e|al)?[\s-]?(?:imam|sadat))\b/i.test(trimmed);

  return {
    rawText: trimmed,
    isOTPBlocked: false,
    date: txDate,
    amount,
    currency,
    transactionTime: parseSMSTime(trimmed),
    direction,
    inferredAccountId,
    destinationAccountId,
    cardLast4,
    cardLast4Matched,
    matchedCardName,
    isNewCardDetected,
    detectedSuffixKind,
    availableLimit,
    availableLimitCurrency: availableLimitCurrency || currency,
    isKhumsPayment,
    merchantOrRecipient: merchant,
    category,
    subCategory,
    beneficiaryPhone: extractedPhone,
    paymentChannel: extractedChannel,
    confidence,
    fuelDetails,
    ruleApplied
  };
}

// Bulk SMS / Receipt Parser
export async function parseBulkSMSMessages(
  rawBlock: string,
  availableAccounts?: Account[]
): Promise<ParsedSMSResult[]> {
  if (!rawBlock || !rawBlock.trim()) return [];

  // Split messages by double newlines, ---, SMS headers, or individual lines when each line has an amount (freeform multi-entry notes)
  const rawLines = rawBlock.split('\n').map(l => l.trim()).filter(l => l.length > 3);
  const amountLineCount = rawLines.filter(l => /\d+(?:[.,]\d+)?/.test(l)).length;
  const looksLikeBankSms = /\b(?:Dear|Available|Avl\.?\s*Limit|Bal|Balance|OTP|Ref(?:erence)?\s*No|Thank you for using)\b/i.test(rawBlock);

  const rawChunks =
    rawLines.length > 1 && amountLineCount >= 2 && !looksLikeBankSms
      ? rawLines
      : rawBlock
          .split(/\n\s*\n|---|\n(?=\b(?:Dear|Your|Rs\.?|PKR\.?|AED\.?|Dhs\.?|Txn|SCB|ADCB|ENBD|Mashreq|Mashriq|HBL|Paid|You have|Purchase|Alert)\b)/i)
          .map(c => c.trim())
          .filter(c => c.length > 3);

  const chunksToParse = rawChunks.length > 0 ? rawChunks : [rawBlock.trim()];
  const results: ParsedSMSResult[] = [];
  for (const chunk of chunksToParse) {
    const parsed = await parseSMSMessage(chunk, availableAccounts);
    results.push(parsed);
  }

  return results;
}

