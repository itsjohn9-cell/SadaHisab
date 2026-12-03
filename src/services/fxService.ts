import { db } from '../db/db';
import { Currency, FXRate, FXValuationMode, Transaction } from '../types';
import { DEFAULT_FX_RATES } from '../db/defaultData';

const EXTRA_FX_CACHE_KEY = 'sada_fx_all_pkr_map';

const FALLBACK_PKR_RATES: Record<string, number> = {
  PKR: 1.0,
  USD: 276.41,
  AED: 75.25,
  GBP: 360.48,
  SAR: 73.66,
  MYR: 66.99,
  IQD: 0.1824,
  KWD: 901.5,
  EUR: 291.2,
};

export function getFXValuationMode(): FXValuationMode {
  if (typeof localStorage === 'undefined') return 'CONSERVATIVE_SPREAD';
  return (localStorage.getItem('sada_fx_mode') as FXValuationMode) || 'CONSERVATIVE_SPREAD';
}

export function setFXValuationMode(mode: FXValuationMode): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem('sada_fx_mode', mode);
}

function getExtraRateMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(EXTRA_FX_CACHE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

export async function getAllFXRates(): Promise<FXRate[]> {
  const rates = await db.fx_rates.toArray();
  if (rates.length === 0) {
    return DEFAULT_FX_RATES;
  }
  return rates;
}

export function getSyncFXRate(
  currency: Currency,
  fxRates: FXRate[],
  modeOverride?: FXValuationMode
): number {
  const code = String(currency || 'PKR').toUpperCase();
  if (code === 'PKR') return 1.0;

  const mode = modeOverride || getFXValuationMode();
  const rateData = fxRates.find(r => r.currency === code) || DEFAULT_FX_RATES.find(r => r.currency === code);
  if (rateData) {
    if (mode === 'LIVE_MID_MARKET') return rateData.liveRate || rateData.effectiveRate;
    if (mode === 'FIXED_SNAPSHOT') return rateData.snapshotRate || rateData.effectiveRate;
    return rateData.effectiveRate;
  }

  const cached = getExtraRateMap();
  if (cached[code]) return cached[code];
  return FALLBACK_PKR_RATES[code] || 1.0;
}

export function convertCurrencySync(
  amount: number,
  fromCurrency: Currency,
  toCurrency: Currency,
  fxRates: FXRate[],
  modeOverride?: FXValuationMode
): number {
  const fromCode = String(fromCurrency || 'PKR').toUpperCase();
  const toCode = String(toCurrency || 'PKR').toUpperCase();
  if (fromCode === toCode) return Math.round(amount * 100) / 100;

  const fromPKR = getSyncFXRate(fromCode, fxRates, modeOverride);
  const toPKR = getSyncFXRate(toCode, fxRates, modeOverride);
  if (toPKR <= 0) return 0;
  return Math.round(((amount * fromPKR) / toPKR) * 100) / 100;
}

export async function getFXRateFor(currency: Currency, modeOverride?: FXValuationMode): Promise<number> {
  const code = String(currency || 'PKR').toUpperCase();
  if (code === 'PKR') return 1.0;
  const mode = modeOverride || getFXValuationMode();

  const rateRecord = await db.fx_rates.get(code);
  const rateData = rateRecord || DEFAULT_FX_RATES.find(r => r.currency === code);

  if (rateData) {
    if (mode === 'LIVE_MID_MARKET') {
      return rateData.liveRate || rateData.effectiveRate;
    }
    if (mode === 'FIXED_SNAPSHOT') {
      return rateData.snapshotRate || rateData.effectiveRate;
    }
    return rateData.effectiveRate;
  }

  const cached = getExtraRateMap();
  if (cached[code]) return cached[code];
  return FALLBACK_PKR_RATES[code] || 1.0;
}

export async function convertToPKR(
  amount: number,
  currency: Currency,
  modeOverride?: FXValuationMode
): Promise<{ amountPKR: number; fxRate: number }> {
  const code = String(currency || 'PKR').toUpperCase();
  if (code === 'PKR') {
    return { amountPKR: amount, fxRate: 1.0 };
  }
  const rate = await getFXRateFor(code, modeOverride);
  return {
    amountPKR: Math.round(amount * rate * 100) / 100,
    fxRate: rate
  };
}

export async function convertBetweenCurrencies(
  amount: number,
  fromCurrency: Currency,
  toCurrency: Currency,
  modeOverride?: FXValuationMode
): Promise<{ convertedAmount: number; rate: number }> {
  const fromCode = String(fromCurrency || 'PKR').toUpperCase();
  const toCode = String(toCurrency || 'PKR').toUpperCase();
  if (fromCode === toCode) return { convertedAmount: amount, rate: 1.0 };
  const fromRate = await getFXRateFor(fromCode, modeOverride);
  const toRate = await getFXRateFor(toCode, modeOverride);
  const crossRate = toRate > 0 ? fromRate / toRate : 1.0;
  return {
    convertedAmount: Math.round(amount * crossRate * 100) / 100,
    rate: Math.round(crossRate * 10000) / 10000
  };
}

export async function convertPKRToAED(amountPKR: number, modeOverride?: FXValuationMode): Promise<number> {
  const aedRate = await getFXRateFor('AED', modeOverride);
  if (aedRate <= 0) return 0;
  return Math.round((amountPKR / aedRate) * 100) / 100;
}

export async function updateSnapshotRate(currency: Currency, snapshotRate: number): Promise<void> {
  const record = await db.fx_rates.get(currency);
  if (record) {
    await db.fx_rates.update(currency, { snapshotRate });
  }
}

export function getSupportedEntryCurrencies(): string[] {
  const extra = Object.keys(getExtraRateMap());
  const base = ['PKR', 'AED', 'USD', 'GBP', 'SAR', 'MYR', 'IQD', 'KWD', 'EUR'];
  return Array.from(new Set([...base, ...extra])).sort((a, b) => {
    const idxA = base.indexOf(a);
    const idxB = base.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });
}

export async function fetchLiveFXRates(): Promise<{ success: boolean; message: string; rates?: FXRate[] }> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD');
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: Failed to reach FX API`);
    }

    const data = await res.json();
    if (!data || !data.rates || !data.rates.PKR) {
      throw new Error('Invalid FX API response structure');
    }

    const pkrPerUSD = data.rates.PKR;

    // Cache all world currencies in PKR so user can convert/add in any currency
    const allPkrMap: Record<string, number> = { PKR: 1.0 };
    for (const [code, perUsd] of Object.entries(data.rates as Record<string, number>)) {
      if (typeof perUsd === 'number' && perUsd > 0) {
        allPkrMap[code] = Math.round((pkrPerUSD / perUsd) * 10000) / 10000;
      }
    }
    localStorage.setItem(EXTRA_FX_CACHE_KEY, JSON.stringify(allPkrMap));

    const currenciesToUpdate: Array<{ currency: Currency; defaultSpread: number; defaultSnapshot: number }> = [
      { currency: 'USD', defaultSpread: -1.0, defaultSnapshot: 278.0 },
      { currency: 'AED', defaultSpread: -1.0, defaultSnapshot: 75.5 },
      { currency: 'SAR', defaultSpread: -1.0, defaultSnapshot: 74.0 },
      { currency: 'GBP', defaultSpread: -1.0, defaultSnapshot: 360.0 },
      { currency: 'MYR', defaultSpread: -0.5, defaultSnapshot: 67.0 },
      { currency: 'IQD', defaultSpread: -0.002, defaultSnapshot: 0.18 },
      { currency: 'KWD', defaultSpread: -1.0, defaultSnapshot: 901.5 },
      { currency: 'EUR', defaultSpread: -1.0, defaultSnapshot: 291.2 }
    ];

    const updatedRates: FXRate[] = [];

    for (const item of currenciesToUpdate) {
      const curRateAgainstUSD = data.rates[item.currency];
      if (curRateAgainstUSD) {
        const liveRatePKR = pkrPerUSD / curRateAgainstUSD;
        const roundedLive = Math.round(liveRatePKR * 10000) / 10000;
        const effective = Math.round((roundedLive + item.defaultSpread) * 10000) / 10000;

        const existing = await db.fx_rates.get(item.currency);
        const snapshot = existing?.snapshotRate || item.defaultSnapshot;

        const record: FXRate = {
          currency: item.currency,
          baseCurrency: 'PKR',
          liveRate: roundedLive,
          spreadAdjustment: item.defaultSpread,
          effectiveRate: effective,
          snapshotRate: snapshot,
          updatedAt: new Date().toISOString()
        };

        await db.fx_rates.put(record);
        updatedRates.push(record);
      }
    }

    await db.fx_rates.put({
      currency: 'PKR',
      baseCurrency: 'PKR',
      liveRate: 1.0,
      spreadAdjustment: 0,
      effectiveRate: 1.0,
      snapshotRate: 1.0,
      updatedAt: new Date().toISOString()
    });

    return {
      success: true,
      message: 'Updated live FX rates across all currencies.',
      rates: updatedRates
    };
  } catch (err: any) {
    console.warn('Live FX fetch failed or offline, falling back to cached/default rates:', err);
    return {
      success: false,
      message: `Offline/Error: Using cached sheet rates. Details: ${err.message}`
    };
  }
}

/**
 * Returns the effective PKR value of a transaction:
 * - Native PKR transactions return `tx.amount`.
 * - Manually locked conversions (`tx.fxLocked && tx.convertedAmountPKR > 0`) keep their saved PKR value.
 * - Unlocked auto-converted transactions dynamically use current live `fxRates`.
 */
export function getEffectiveTransactionPKR(
  tx: Pick<Transaction, 'amount' | 'currency' | 'convertedAmountPKR' | 'fxLocked'>,
  fxRates: FXRate[]
): number {
  const amt = Number(tx.amount || 0);
  if (tx.currency === 'PKR') return amt;
  if (tx.fxLocked && Number(tx.convertedAmountPKR || 0) > 0) {
    return Number(tx.convertedAmountPKR);
  }
  if (fxRates && fxRates.length > 0 && amt > 0) {
    return convertCurrencySync(amt, tx.currency, 'PKR', fxRates);
  }
  return Number(tx.convertedAmountPKR || 0);
}

/**
 * Converts a transaction into `displayCurrency`:
 * - If `tx.currency === displayCurrency`, returns exact `tx.amount`.
 * - Otherwise converts via `getEffectiveTransactionPKR` (preserving manual PKR lock).
 */
export function getEffectiveTransactionInDisplayCurrency(
  tx: Pick<Transaction, 'amount' | 'currency' | 'convertedAmountPKR' | 'fxLocked'>,
  displayCurrency: Currency,
  fxRates: FXRate[]
): number {
  const amt = Number(tx.amount || 0);
  if (tx.currency === displayCurrency) return amt;
  const pkr = getEffectiveTransactionPKR(tx, fxRates);
  return displayCurrency === 'PKR' ? pkr : convertCurrencySync(pkr, 'PKR', displayCurrency, fxRates);
}
