// Daily prices in the in-memory IPC: valuing an account's latest snapshot at stored closes, as
// crates/core/src/prices.rs does (checked on crates/core/tests/fixtures/prices_valuation.json).

import type { Holding, SavedSnapshot } from './types';

export interface PriceStore {
  prices: { symbol: string; day: string; closeMicros: number }[];
  symbols: { symbol: string; kind: string | null; currency?: string | null }[];
}
export interface PricedHolding extends Holding {
  priceOn: string | null;
  changeCents: number | null;
}
export interface Priced {
  snapshotId: number;
  asOf: string;
  pricedOn: string | null;
  totalCents: number;
  costCents: number | null;
  dayChangeCents: number | null;
  opening: boolean;
  fromStatement: boolean;
  holdings: PricedHolding[];
  unpriced: string[];
}

export const emptyPriceStore = (): PriceStore => ({ prices: [], symbols: [] });

/** Cents of a quantity (millionths) at a price (millionths), rounded half away from zero. */
export function valueCents(qty: number, price: number): number {
  const v = BigInt(qty) * BigInt(price);
  const half = 5_000_000_000n;
  return Number((v + (v >= 0n ? half : -half)) / 10_000_000_000n);
}

const isCusip = (s: string) => s.length === 9 && /^[A-Za-z0-9]+$/.test(s) && /\d/.test(s);
/** Whether a holding can be priced by its symbol. */
export const priceable = (h: Holding) =>
  (h.kind === 'ticker' || h.kind === 'crypto' || (h.kind === 'fund' && !isCusip(h.symbol))) &&
  /^[A-Za-z0-9.-]+$/.test(h.symbol) &&
  !h.symbol.startsWith('-') &&
  h.quantityMicros != null;

function close(store: PriceStore, symbol: string, day: string, before: boolean): [string, number] | null {
  let best: { day: string; closeMicros: number } | null = null;
  for (const p of store.prices) {
    if (p.symbol !== symbol || (before ? p.day >= day : p.day > day)) continue;
    if (!best || p.day > best.day) best = p;
  }
  return best ? [best.day, best.closeMicros] : null;
}

/** A snapshot valued on `day`: at the latest close since its date when prices are on, else its file values. */
export function valueOn(snap: SavedSnapshot, day: string, store: PriceStore, enabled: boolean): Priced {
  const on = enabled && day > snap.asOf;
  const kindOf = (s: string) => store.symbols.find((x) => x.symbol === s)?.kind ?? null;
  const asked = (s: string) => store.symbols.some((x) => x.symbol === s);
  const unpriced: string[] = [];
  const holdings: PricedHolding[] = snap.holdings.map((h0) => {
    const p: PricedHolding = { ...h0, priceOn: null, changeCents: null };
    if (p.kind !== 'cash' && kindOf(p.symbol) === 'MONEYMARKET') p.kind = 'cash';
    if (!on || !priceable(p)) return p;
    const qty = p.quantityMicros ?? 0;
    // A price in another currency (London's pence) isn't dollars: the file's value stays.
    const currency = store.symbols.find((x) => x.symbol === p.symbol)?.currency;
    const c = currency && currency !== 'USD' ? null : close(store, p.symbol, day, false);
    if (c && c[0] >= snap.asOf) {
      p.valueCents = valueCents(qty, c[1]);
      p.priceMicros = c[1];
      p.description = p.description.split(' · price from ')[0];
      p.priceOn = c[0];
      const prev = close(store, p.symbol, c[0], true);
      p.changeCents = prev ? p.valueCents - valueCents(qty, prev[1]) : null;
    } else if (!c && asked(p.symbol) && !unpriced.includes(p.symbol)) unpriced.push(p.symbol);
    return p;
  });
  const dates = holdings.map((h) => h.priceOn).filter((d): d is string => d != null).sort();
  const changes = holdings.map((h) => h.changeCents).filter((c): c is number => c != null);
  return {
    snapshotId: snap.id,
    asOf: snap.asOf,
    pricedOn: dates[dates.length - 1] ?? null,
    totalCents: holdings.length ? holdings.reduce((t, h) => t + h.valueCents, 0) : snap.totalCents,
    costCents: snap.costCents,
    dayChangeCents: changes.length ? changes.reduce((a, b) => a + b, 0) : null,
    opening: snap.opening,
    fromStatement: snap.fromStatement,
    holdings,
    unpriced,
  };
}
