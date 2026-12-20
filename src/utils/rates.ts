/**
 * Exchange rates.
 * 1. A rate already saved for that day.
 * 2. Live reference rate from Frankfurter (api.frankfurter.dev, European Central Bank and other central banks).
 *    The request names only the two currencies and the date: no personal data.
 * 3. Offline: a built-in approximate rate, clearly labelled, for the person to check.
 */
import { db } from "../db/database";

export type RateSource = "saved" | "live" | "approx";
export interface RateResult { rate: number; source: RateSource; date: string }

/** Approximate value of 1 unit in US dollars (mid-2026). Used only offline, and labelled as approximate. */
const APPROX_USD: Record<string, number> = {
  USD: 1, EUR: 1.16, GBP: 1.35, CHF: 1.24, SEK: 0.105, NOK: 0.099, DKK: 0.156, ISK: 0.0081, PLN: 0.27, CZK: 0.047, HUF: 0.0029,
  RON: 0.23, BGN: 0.59, TRY: 0.024, JPY: 0.0068, CNY: 0.14, HKD: 0.128, TWD: 0.033, KRW: 0.00072, SGD: 0.78, MYR: 0.235,
  THB: 0.03, VND: 0.000038, IDR: 0.000061, PHP: 0.0175, INR: 0.0115, BDT: 0.0082, PKR: 0.0035, LKR: 0.0033, NPR: 0.0072,
  AUD: 0.66, NZD: 0.6, CAD: 0.73, MXN: 0.054, BRL: 0.18, ARS: 0.00085, CLP: 0.00106, COP: 0.00025, PEN: 0.28,
  ZAR: 0.056, EGP: 0.02, MAD: 0.11, KES: 0.0077, AED: 0.272, SAR: 0.267, QAR: 0.275, ILS: 0.29, JOD: 1.41,
};
export const SUPPORTED_CURRENCIES = Object.keys(APPROX_USD);

const today = () => new Date().toLocaleDateString("en-CA");

async function fetchJson(url: string, ms = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const pick = (json: unknown, quote: string): number | null => {
  if (!json || typeof json !== "object") return null;
  const data = json as Record<string, unknown>;
  const candidates = [data.rate, (data.rates as Record<string, unknown> | undefined)?.[quote], Array.isArray(json) ? (json[0] as Record<string, unknown>)?.rate : undefined];
  const value = candidates.map(Number).find((n) => Number.isFinite(n) && n > 0);
  return value ?? null;
};

async function fetchLive(base: string, quote: string, date: string): Promise<number | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const isToday = date >= today();
  const v2 = await fetchJson(`https://api.frankfurter.dev/v2/rate/${base}/${quote}${isToday ? "" : `?date=${date}`}`);
  const fromV2 = pick(v2, quote);
  if (fromV2) return fromV2;
  const v1 = await fetchJson(`https://api.frankfurter.dev/v1/${isToday ? "latest" : date}?base=${base}&symbols=${quote}`);
  return pick(v1, quote);
}

export async function getRate(base: string, quote: string, date = today(), options: { refresh?: boolean } = {}): Promise<RateResult | null> {
  if (base === quote) return { rate: 1, source: "saved", date };
  if (!options.refresh) {
    const saved = await db.exchangeRates.where("[base_currency+target_currency+date]").equals([base, quote, date]).first();
    if (saved && saved.source !== "mock") return { rate: saved.rate, source: saved.source === "manual" ? "saved" : "live", date };
  }
  const live = await fetchLive(base, quote, date);
  if (live) {
    const rate = Number(live.toPrecision(7));
    await db.exchangeRates.add({ id: crypto.randomUUID(), base_currency: base, target_currency: quote, rate, date, source: "live", created_at: new Date().toISOString() });
    return { rate, source: "live", date };
  }
  if (!APPROX_USD[base] || !APPROX_USD[quote]) return null;
  return { rate: Number((APPROX_USD[base] / APPROX_USD[quote]).toPrecision(6)), source: "approx", date };
}
