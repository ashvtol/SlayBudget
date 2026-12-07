// Net worth for the in-memory IPC (tests and the browser preview): mirrors crates/core/src/net_worth, checked by the
// shared fixture (crates/core/tests/fixtures/net_worth.json).

import { cycleOf, cycleRange } from './cycle';
import type { AccountBalance, AssetKind, DebtBalance, DebtDetails, Goal, InvestmentValue, NetWorth, NetWorthPoint, SavedSnapshot, Source, Transaction } from './types';
import { emptyPriceStore, valueOn as pricedOn, type PriceStore } from './prices';

export interface Dated {
  cents: number;
  on: string;
}
export interface NetWorthStore {
  setBalances: { id: number; sourceId: number; cents: number; on: string }[];
  assets: { id: number; name: string; kind: AssetKind; profileId: number | null; values: Dated[] }[];
  debts: ({ id: number; balances: Dated[] } & DebtDetails)[];
  goals: Goal[];
  /** Investment accounts' holdings snapshots (brokerage-import), with the import that saved each. */
  snapshots: (SavedSnapshot & { importId: number | null })[];
}
export interface NetWorthData {
  store: NetWorthStore;
  sources: Source[];
  /** Every transaction, in its account's currency (split parts aren't here: a split counts once). */
  transactions: Transaction[];
  /** Statements' closing balances (held positive, owed negative). */
  statements: { id: number; sourceId: number; cents: number; on: string }[];
  /** An amount in `currency` on `on`, in your display currency. */
  toDisplay(cents: number, currency: string, on: string): number;
  /** "Month starts on". */
  startDay: number;
  /** Daily closes (price-updates) and whether they're on. */
  prices?: PriceStore;
  pricesOn?: boolean;
}

export const emptyNetWorthStore = (): NetWorthStore => ({ setBalances: [], assets: [], debts: [], goals: [], snapshots: [] });

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const inView = (profile: number | null, owner: number | null) => profile == null || owner === profile;

/** A month's interest on `balance` at `aprBp` basis points a year, in whole cents. */
export const firstMonthInterest = (balance: number, aprBp: number) => Math.round((balance * aprBp) / 10_000 / 12);

/** Months to pay off `balance`; null when the payment doesn't cover the interest. */
export function payoffMonths(balance: number, aprBp: number, payment: number): number | null {
  if (balance <= 0) return 0;
  if (payment <= 0) return null;
  if (aprBp <= 0) return Math.ceil(balance / payment);
  const r = aprBp / 10_000 / 12;
  const covered = (r * balance) / payment;
  if (covered >= 1) return null;
  return Math.ceil(-Math.log(1 - covered) / Math.log(1 + r));
}

/** An account's balance on `day` (see balances.rs). */
export function accountBalance(data: NetWorthData, sourceId: number, day: string): AccountBalance | null {
  const source = data.sources.find((s) => s.id === sourceId);
  if (!source) return null;
  // Statements before set balances on the same day, so a set one wins; then by id.
  const anchors = [
    ...data.statements.filter((s) => s.sourceId === sourceId).map((s) => ({ on: s.on, set: false, cents: s.cents, id: s.id })),
    ...data.store.setBalances.filter((b) => b.sourceId === sourceId).map((b) => ({ on: b.on, set: true, cents: b.cents, id: b.id })),
  ].sort((a, b) => a.on.localeCompare(b.on) || Number(a.set) - Number(b.set) || a.id - b.id);
  const rows = data.transactions.filter((t) => t.sourceId === sourceId);
  const moved = (after: string, through: string) => {
    const r = rows.filter((t) => t.postedOn > after && t.postedOn <= through);
    return { sum: r.reduce((s, t) => s + t.amountCents, 0), n: r.length };
  };
  const before = [...anchors].reverse().find((a) => a.on <= day);
  let anchor: (typeof anchors)[number];
  let cents: number;
  let since = 0;
  if (before) {
    const m = moved(before.on, day);
    [anchor, cents, since] = [before, before.cents + m.sum, m.n];
  } else if (anchors.length > 0) {
    anchor = anchors[0];
    cents = anchor.cents - moved(day, anchor.on).sum;
  } else return null;
  return { sourceId, cents, currency: source.currency, displayCents: data.toDisplay(cents, source.currency, day), origin: anchor.set ? 'set' : 'statement', anchorOn: anchor.on, since };
}

/** What a loan owes on `day` (see loans.rs). */
export function debtBalance(data: NetWorthData, debt: NetWorthStore['debts'][number], day: string): DebtBalance | null {
  const anchor = [...debt.balances].filter((b) => b.on <= day).sort((a, b) => a.on.localeCompare(b.on)).pop();
  if (!anchor) return null;
  let cents = anchor.cents;
  let payments = 0;
  if (debt.paidBy != null) {
    const paid = data.transactions
      .filter((t) => t.recurringId === debt.paidBy && t.amountCents < 0 && t.postedOn > anchor.on && t.postedOn <= day)
      .sort((a, b) => a.postedOn.localeCompare(b.postedOn) || a.id - b.id);
    for (const t of paid) {
      const interest = debt.aprBp != null ? firstMonthInterest(cents, debt.aprBp) : 0;
      cents = Math.max(0, cents - (-t.amountCents - interest));
      payments += 1;
    }
  }
  return { cents, anchorOn: anchor.on, estimate: payments > 0, payments };
}

/** Whether an account holds investments (has any snapshot). */
export const isInvestment = (data: NetWorthData, sourceId: number) => (data.store.snapshots ?? []).some((x) => x.sourceId === sourceId);

/** An investment account's latest snapshot on or before `day`, in your display currency (see holdings.rs). */
export function investmentOn(data: NetWorthData, sourceId: number, day: string): InvestmentValue | null {
  const snap = (data.store.snapshots ?? [])
    .filter((x) => x.sourceId === sourceId && x.asOf <= day)
    .sort((a, b) => a.asOf.localeCompare(b.asOf) || a.id - b.id)
    .pop();
  if (!snap) return null;
  const currency = data.sources.find((x) => x.id === sourceId)?.currency ?? 'USD';
  const v = pricedOn(snap, day, data.prices ?? emptyPriceStore(), data.pricesOn ?? false);
  return { asOf: v.asOf, totalCents: v.totalCents, costCents: v.costCents, displayCents: data.toDisplay(v.totalCents, currency, day), fromStatement: v.fromStatement, opening: v.opening, snapshotId: v.snapshotId, pricedOn: v.pricedOn, dayChangeCents: v.dayChangeCents };
}

/** What an account is worth on a day: its latest snapshot, or its rolled balance; null when nothing tells it. */
function accountValue(data: NetWorthData, sourceId: number, day: string): number | null {
  if (isInvestment(data, sourceId)) return investmentOn(data, sourceId, day)?.displayCents ?? null;
  return accountBalance(data, sourceId, day)?.displayCents ?? null;
}

const valueOn = (values: Dated[], day: string) => [...values].sort((a, b) => a.on.localeCompare(b.on)).filter((v) => v.on <= day).pop() ?? null;
export const accountsOf = (data: NetWorthData, profile: number | null) =>
  data.sources.filter((s) => inView(profile, s.profileId)).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);

function totalsOn(data: NetWorthData, profile: number | null, day: string) {
  let assets = 0;
  let debts = 0;
  for (const s of accountsOf(data, profile)) {
    const v = accountValue(data, s.id, day);
    if (v == null) continue;
    if (v >= 0) assets += v;
    else debts -= v;
  }
  for (const a of data.store.assets) if (inView(profile, a.profileId)) assets += valueOn(a.values, day)?.cents ?? 0;
  for (const d of data.store.debts) if (inView(profile, d.profileId)) debts += debtBalance(data, d, day)?.cents ?? 0;
  return { assets, debts };
}

function owedOn(data: NetWorthData, profile: number | null, day: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of accountsOf(data, profile)) {
    const v = accountValue(data, s.id, day);
    if (v != null) out.set(`a${s.id}`, Math.max(0, -v));
  }
  for (const d of data.store.debts) {
    if (!inView(profile, d.profileId)) continue;
    const b = debtBalance(data, d, day);
    if (b) out.set(`d${d.id}`, b.cents);
  }
  return out;
}

/** Where you stand on `today` (see net_worth/mod.rs). */
export function netWorthSummary(data: NetWorthData, profile: number | null, today: string): NetWorth {
  const accounts = accountsOf(data, profile).map((s) => {
    const invests = isInvestment(data, s.id);
    return { sourceId: s.id, name: s.name, accountType: s.accountType ?? null, profileId: s.profileId, balance: invests ? null : accountBalance(data, s.id, today), investment: invests ? investmentOn(data, s.id, today) : null };
  });
  const assets = data.store.assets
    .filter((a) => inView(profile, a.profileId))
    .map((a) => {
      const v = valueOn(a.values, today);
      return { id: a.id, name: a.name, kind: a.kind, profileId: a.profileId, cents: v?.cents ?? null, on: v?.on ?? null };
    });
  const debts = data.store.debts
    .filter((d) => inView(profile, d.profileId))
    .map((d) => {
      const balance = debtBalance(data, d, today);
      const owed = balance?.cents ?? 0;
      const payoff = d.paymentCents != null ? payoffMonths(owed, d.aprBp ?? 0, d.paymentCents) : null;
      const details = { name: d.name, kind: d.kind, profileId: d.profileId, aprBp: d.aprBp, paymentCents: d.paymentCents, paidBy: d.paidBy };
      return { id: d.id, ...details, balance, payoffMonths: payoff, monthInterestCents: d.aprBp != null ? firstMonthInterest(owed, d.aprBp) : null };
    });
  const { assets: assetsCents, debts: debtsCents } = totalsOn(data, profile, today);
  const first = cycleRange(cycleOf(today, data.startDay), data.startDay).first;
  const before = owedOn(data, profile, addDays(first, -1));
  const now = owedOn(data, profile, today);
  let paidDown = 0;
  for (const [k, then] of before) paidDown += then - (now.get(k) ?? then);
  return { accounts, assets, debts, missingBalances: accounts.filter((a) => a.balance == null && !isInvestment(data, a.sourceId)).length, assetsCents, debtsCents, paidDownCents: paidDown };
}

/** Every `stepDays` from `from`, and `to`. */
export function daysOf(from: string, to: string, stepDays: number): string[] {
  const days: string[] = [];
  for (let day = from; day < to; day = addDays(day, Math.max(1, stepDays))) days.push(day);
  days.push(to);
  return days;
}

/** Totals per day, each thing not known yet on a day counted at its first known value (an estimate), so a new account
 *  isn't growth. A day nothing at all is known stays empty (see net_worth::carried_back). */
export function carriedBack(days: string[], rows: (number | null)[][]): NetWorthPoint[] {
  const width = rows[0]?.length ?? 0;
  const first = Array.from({ length: width }, (_, i) => rows.find((r) => r[i] != null)?.[i] ?? null);
  return days.map((on, d) => {
    const row = rows[d];
    const known = row.some((v) => v != null);
    let assetsCents = 0;
    let debtsCents = 0;
    let estimated = false;
    row.forEach((v, i) => {
      let c = 0;
      if (v != null) c = v;
      else if (known && first[i] != null) {
        c = first[i];
        estimated = true;
      }
      if (c >= 0) assetsCents += c;
      else debtsCents -= c;
    });
    return { on, assetsCents, debtsCents, estimated };
  });
}

/** Assets and debts every `stepDays` from `from`, and on `to`. */
export function netWorthHistory(data: NetWorthData, profile: number | null, from: string, to: string, stepDays: number): NetWorthPoint[] {
  const days = daysOf(from, to, stepDays);
  const accounts = accountsOf(data, profile);
  const assets = data.store.assets.filter((a) => inView(profile, a.profileId));
  const debts = data.store.debts.filter((d) => inView(profile, d.profileId));
  const rows = days.map((day) => [
    ...accounts.map((s) => accountValue(data, s.id, day)),
    ...assets.map((a) => valueOn(a.values, day)?.cents ?? null),
    ...debts.map((d) => {
      const b = debtBalance(data, d, day);
      return b ? -b.cents : null;
    }),
  ]);
  return carriedBack(days, rows);
}
