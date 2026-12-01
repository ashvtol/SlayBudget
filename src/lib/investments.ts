// Investments for the in-memory IPC (tests and the browser preview): mirrors crates/core/src/investments.rs, checked by
// the shared fixture (crates/core/tests/fixtures/investments.json).

import { accountsOf, investmentOn, isInvestment, type NetWorthData } from './net-worth-memory';
import { emptyPriceStore, valueOn, type PricedHolding } from './prices';
import type { AccountValue, AllocationSlice, AssetType, CombinedHolding, Holding, HoldingChange, HoldingDetail, Investments, InvestmentsPoint, Mover, SavedSnapshot } from './types';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** How holdings combine: by symbol, cash together, otherwise by description. */
export function keyOf(h: Holding): string {
  if (h.symbol) return h.symbol.toUpperCase();
  return h.kind === 'cash' ? 'cash' : `desc:${h.description}`;
}

/** A holding's type: the price source's when it's known, else the file's. */
function typeOf(h: Holding, kind: string | null): AssetType {
  if (h.kind === 'cash' || kind === 'MONEYMARKET') return 'cash';
  if (h.kind === 'crypto' || kind === 'CRYPTOCURRENCY') return 'crypto';
  if (h.kind === 'option') return 'options';
  if (kind === 'EQUITY') return 'stocks';
  if (kind === 'ETF') return 'etfs';
  if (kind === 'MUTUALFUND' || (h.kind === 'fund' && kind == null)) return 'funds';
  if (h.kind === 'ticker' && kind == null) return 'stocks_etfs';
  return 'other';
}

const investmentAccounts = (data: NetWorthData, profile: number | null) => accountsOf(data, profile).filter((s) => isInvestment(data, s.id));

const latestSnapshot = (data: NetWorthData, sourceId: number, day: string) =>
  data.store.snapshots
    .filter((x) => x.sourceId === sourceId && x.asOf <= day)
    .sort((a, b) => cmp(a.asOf, b.asOf) || a.id - b.id)
    .pop();

/** The three biggest gainers and losers by percent of the day before (see investments.rs). */
export function movers(rows: { key: string; changeCents: number | null; valueCents: number }[]): [Mover[], Mover[]] {
  const all: Mover[] = [];
  for (const r of rows) {
    if (r.changeCents == null || r.changeCents === 0) continue;
    const base = r.valueCents - r.changeCents;
    if (base <= 0) continue;
    all.push({ key: r.key, changeCents: r.changeCents, valueCents: r.valueCents, changeBp: Math.trunc((r.changeCents * 10_000) / base) });
  }
  const gainers = all
    .filter((m) => m.changeBp > 0)
    .sort((a, b) => b.changeBp - a.changeBp || b.valueCents - a.valueCents || cmp(a.key, b.key))
    .slice(0, 3);
  const losers = all
    .filter((m) => m.changeBp < 0)
    .sort((a, b) => a.changeBp - b.changeBp || b.valueCents - a.valueCents || cmp(a.key, b.key))
    .slice(0, 3);
  return [gainers, losers];
}

function add(rows: CombinedHolding[], p: PricedHolding, assetType: AssetType, part: CombinedHolding['accounts'][number], change: number | null) {
  const key = keyOf(p);
  let r = rows.find((x) => x.key === key);
  if (!r) {
    r = { key, symbol: p.symbol.toUpperCase(), description: p.description, assetType, quantityMicros: 0, priceMicros: p.priceMicros, priceOn: p.priceOn, changeCents: null, valueCents: 0, costCents: 0, costUnknown: 0, accounts: [] };
    rows.push(r);
  }
  r.quantityMicros = r.quantityMicros != null && part.quantityMicros != null ? r.quantityMicros + part.quantityMicros : null;
  r.valueCents += part.valueCents;
  if (part.costCents == null) {
    r.costCents = null;
    r.costUnknown += 1;
  } else if (r.costCents != null) r.costCents += part.costCents;
  if (change != null) r.changeCents = (r.changeCents ?? 0) + change;
  if (p.priceOn != null && (r.priceOn == null || p.priceOn >= r.priceOn)) {
    r.priceOn = p.priceOn;
    r.priceMicros = p.priceMicros;
    r.description = p.description;
  }
  r.accounts.push(part);
}

/** Every investment account in view on `day`. */
export function investmentsSummary(data: NetWorthData, profile: number | null, day: string): Investments {
  const accounts = investmentAccounts(data, profile);
  const store = data.prices ?? emptyPriceStore();
  const rows: CombinedHolding[] = [];
  const accountValues: AccountValue[] = [];
  let total = 0;
  let dayChange: number | null = null;
  let pricedOn: string | null = null;
  let asOf: string | null = null;
  for (const s of accounts) {
    const snap = latestSnapshot(data, s.id, day);
    if (!snap) continue;
    const v = valueOn(snap, day, store, data.pricesOn ?? false);
    const disp = (c: number) => data.toDisplay(c, s.currency, day);
    const value = disp(v.totalCents);
    total += value;
    const change = v.dayChangeCents == null ? null : disp(v.dayChangeCents);
    if (change != null) dayChange = (dayChange ?? 0) + change;
    accountValues.push({ sourceId: s.id, name: s.name, asOf: v.asOf, valueCents: value, dayChangeCents: change, pricedOn: v.pricedOn });
    if (v.pricedOn != null && (pricedOn == null || v.pricedOn > pricedOn)) pricedOn = v.pricedOn;
    if (asOf == null || v.asOf > asOf) asOf = v.asOf;
    for (const p of v.holdings) {
      const kind = store.symbols.find((x) => x.symbol === p.symbol)?.kind ?? null;
      const part = { sourceId: s.id, name: s.name, asOf: v.asOf, quantityMicros: p.quantityMicros, valueCents: disp(p.valueCents), costCents: p.costCents == null ? null : disp(p.costCents) };
      add(rows, p, typeOf(p, kind), part, p.changeCents == null ? null : disp(p.changeCents));
    }
  }
  rows.sort((a, b) => Number(a.assetType === 'cash') - Number(b.assetType === 'cash') || b.valueCents - a.valueCents || cmp(a.key, b.key));
  const byType = new Map<AssetType, number>();
  for (const r of rows) byType.set(r.assetType, (byType.get(r.assetType) ?? 0) + r.valueCents);
  const positive = [...byType.values()].filter((v) => v > 0).reduce((a, b) => a + b, 0);
  const allocation: AllocationSlice[] = [...byType.entries()]
    .map(([assetType, valueCents]) => ({ assetType, valueCents, shareBp: valueCents > 0 && positive > 0 ? Math.trunc((valueCents * 10_000) / positive) : 0 }))
    .sort((a, b) => b.valueCents - a.valueCents || cmp(a.assetType, b.assetType));
  accountValues.sort((a, b) => b.valueCents - a.valueCents || cmp(a.name, b.name) || a.sourceId - b.sourceId);
  const [gainers, losers] = movers(rows);
  return { accounts: accounts.length, accountValues, totalCents: total, dayChangeCents: dayChange, pricedOn, asOf, allocation, holdings: rows, gainers, losers };
}

const addDays = (day: string, n: number) => {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** The total every `stepDays` from `from` to `to` (and on `to`), as Net worth's history counts it. */
export function investmentsHistory(data: NetWorthData, profile: number | null, from: string, to: string, stepDays: number): InvestmentsPoint[] {
  const accounts = investmentAccounts(data, profile);
  const totalOn = (day: string) => accounts.reduce((t, s) => t + (investmentOn(data, s.id, day)?.displayCents ?? 0), 0);
  const out: InvestmentsPoint[] = [];
  for (let day = from; day < to; day = addDays(day, Math.max(1, stepDays))) out.push({ on: day, cents: totalOn(day) });
  out.push({ on: to, cents: totalOn(to) });
  return out;
}

function held(holdings: Holding[], key: string): [number | null, number] | null {
  const mine = holdings.filter((h) => keyOf(h) === key);
  if (!mine.length) return null;
  const qty = mine.every((h) => h.quantityMicros != null) ? mine.reduce((t, h) => t + (h.quantityMicros ?? 0), 0) : null;
  return [qty, mine.reduce((t, h) => t + h.valueCents, 0)];
}

/** A holding (by its key) on `day`: its combined row, its stored closes and what changed since each previous file. */
export function holdingDetail(data: NetWorthData, profile: number | null, key: string, day: string): HoldingDetail | null {
  const holding = investmentsSummary(data, profile, day).holdings.find((r) => r.key === key) ?? null;
  const closes =
    key === 'cash' || key.startsWith('desc:')
      ? []
      : (data.prices ?? emptyPriceStore()).prices
          .filter((p) => p.symbol === key && p.day <= day)
          .sort((a, b) => cmp(a.day, b.day))
          .map((p) => ({ day: p.day, closeMicros: p.closeMicros }));
  const changes: HoldingChange[] = [];
  for (const s of investmentAccounts(data, profile)) {
    const files: SavedSnapshot[] = data.store.snapshots
      .filter((x) => x.sourceId === s.id && !x.opening && x.asOf <= day)
      .sort((a, b) => cmp(a.asOf, b.asOf) || a.id - b.id);
    if (files.length < 2) continue;
    const [previous, latest] = files.slice(-2);
    const now = held(latest.holdings, key);
    const then = held(previous.holdings, key);
    let c: Pick<HoldingChange, 'change' | 'quantityDeltaMicros' | 'previousValueCents'>;
    if (now && then && now[0] != null && then[0] != null && now[0] !== then[0])
      c = { change: now[0] > then[0] ? 'more' : 'fewer', quantityDeltaMicros: now[0] - then[0], previousValueCents: null };
    else if (now && !then) c = { change: 'new', quantityDeltaMicros: now[0], previousValueCents: null };
    else if (!now && then) c = { change: 'sold', quantityDeltaMicros: then[0] == null ? null : -then[0], previousValueCents: data.toDisplay(then[1], s.currency, previous.asOf) };
    else continue;
    changes.push({ sourceId: s.id, name: s.name, ...c, since: previous.asOf });
  }
  if (!holding && !changes.length) return null;
  return { holding, closes, changes };
}
