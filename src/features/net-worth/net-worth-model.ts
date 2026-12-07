// The Net worth page's groups and words, from the core's NetWorth (crates/core/src/net_worth).

import { formatWholeMoney } from '@/lib/format';
import type { AccountBalance, AssetKind, DebtLine, InvestmentValue, NetWorth } from '@/lib/types';

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (day: string) => `${SHORT[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

export type LineKind = 'account' | 'asset' | 'debt';
export interface Line {
  key: string;
  kind: LineKind;
  id: number;
  name: string;
  /** Positive: what it's worth, or what it owes. */
  cents: number;
}
export interface Group {
  name: string;
  cents: number;
  lines: Line[];
}

const ASSET_GROUP: Record<AssetKind, string> = { home: 'Property', vehicle: 'Vehicles', cash: 'Cash', investments: 'Investments', metals: 'Other', other: 'Other' };

function grouped(lines: (Line & { group: string })[]): Group[] {
  const by = new Map<string, Line[]>();
  for (const { group, ...line } of lines) by.set(group, [...(by.get(group) ?? []), line]);
  return [...by.entries()]
    .map(([name, ls]) => ({ name, cents: ls.reduce((s, l) => s + l.cents, 0), lines: [...ls].sort((a, b) => b.cents - a.cents) }))
    .sort((a, b) => b.cents - a.cents);
}

/** Assets and debts in groups, biggest first; accounts nothing tells the balance of are listed apart. */
export function groups(nw: NetWorth): { assets: Group[]; debts: Group[]; missing: { sourceId: number; name: string }[] } {
  const assets: (Line & { group: string })[] = [];
  const debts: (Line & { group: string })[] = [];
  for (const a of nw.accounts) {
    if (a.investment) {
      assets.push({ key: `a${a.sourceId}`, kind: 'account', id: a.sourceId, name: a.name, cents: a.investment.displayCents, group: 'Investments' });
      continue;
    }
    if (!a.balance) continue;
    const line = { key: `a${a.sourceId}`, kind: 'account' as const, id: a.sourceId, name: a.name };
    if (a.balance.displayCents >= 0) assets.push({ ...line, cents: a.balance.displayCents, group: 'Cash' });
    else debts.push({ ...line, cents: -a.balance.displayCents, group: 'Cards' });
  }
  for (const a of nw.assets) {
    if (a.cents == null) continue;
    assets.push({ key: `s${a.id}`, kind: 'asset', id: a.id, name: a.name, cents: a.cents, group: ASSET_GROUP[a.kind] });
  }
  for (const d of nw.debts) {
    if (!d.balance) continue;
    debts.push({ key: `d${d.id}`, kind: 'debt', id: d.id, name: d.name, cents: d.balance.cents, group: 'Loans' });
  }
  return { assets: grouped(assets), debts: grouped(debts), missing: nw.accounts.filter((a) => !a.balance && !a.investment).map((a) => ({ sourceId: a.sourceId, name: a.name })) };
}

/** "From your Nov 28 statement · + 6 transactions since", or "Set by you on Nov 3". */
export function balanceSourceLine(b: AccountBalance): string {
  const from = b.origin === 'statement' ? `From your ${short(b.anchorOn)} statement` : `Set by you on ${short(b.anchorOn)}`;
  return b.since > 0 ? `${from} · + ${b.since} transaction${b.since === 1 ? '' : 's'} since` : from;
}

export const assetSourceLine = (on: string) => `Value on ${short(on)}, ${on.slice(0, 4)}`;

/** A loan's two lines: where its balance comes from (or the estimate), and when it's paid off. */
export function debtLines(d: DebtLine, today: string, currency: string): [string, string | null] {
  const $ = (c: number) => formatWholeMoney(c, currency);
  const b = d.balance;
  const first = !b ? 'Add its balance' : b.estimate ? `about ${$(b.cents)}, after ${b.payments} payment${b.payments === 1 ? '' : 's'}` : `Set by you on ${short(b.anchorOn)}`;
  let second: string | null = null;
  if (d.payoffMonths != null && d.payoffMonths > 0) {
    const m = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 + d.payoffMonths;
    second = `Paid off in ${SHORT[m % 12]} ${Math.floor(m / 12)}`;
  } else if (d.payoffMonths == null && d.paymentCents != null && d.monthInterestCents != null && d.paymentCents <= d.monthInterestCents) {
    second = `${$(d.paymentCents)} doesn't cover the ${$(d.monthInterestCents)} interest`;
  }
  return [first, second];
}

/** Debts as a share of assets: a rule of thumb, green under 50%, orange to 80%, red above. Null without assets. */
export function ratioState(assetsCents: number, debtsCents: number): { pct: number; tone: 'pos' | 'warn' | 'neg'; words: string } | null {
  if (assetsCents <= 0) return null;
  const pct = Math.round((debtsCents * 100) / assetsCents);
  const words = debtsCents <= 0 ? 'No debts' : pct < 1 ? 'Debts are under 1% of assets' : `Debts are ${pct}% of assets`;
  return { pct, tone: pct < 50 ? 'pos' : pct <= 80 ? 'warn' : 'neg', words };
}

export function paidDownWords(cents: number, currency: string): string {
  if (cents > 0) return `Paid down ${formatWholeMoney(cents, currency)} this month`;
  if (cents < 0) return `Debts up ${formatWholeMoney(-cents, currency)} this month`;
  return 'Nothing paid down yet this month';
}

/** "From your Nov 30 positions file", "From your Oct 31 statement", or a statement's opening value. */
export function investmentSourceLine(v: InvestmentValue): string {
  if (v.opening) return `Opening value on ${short(v.asOf)}, from a statement`;
  if (v.pricedOn) return `Prices from ${short(v.pricedOn)} close · shares from your ${short(v.asOf)} ${v.fromStatement ? 'statement' : 'file'}`;
  return `From your ${short(v.asOf)} ${v.fromStatement ? 'statement' : 'positions file'}`;
}

/** A holding's gain over its cost: "+$600 (40%)", "-$300 (-1%)", or no cost basis. */
export function gainWords(valueCents: number, costCents: number | null, currency: string): { words: string; tone: 'pos' | 'neg' | 'muted' } {
  if (costCents == null) return { words: 'No cost basis in this file', tone: 'muted' };
  const gain = valueCents - costCents;
  const exact = costCents === 0 ? 0 : (gain * 100) / costCents;
  // Under 1% either way a whole percent reads "0%" or "-0%": show a decimal (at least 0.1).
  const pct = gain === 0 || exact === 0 ? '0' : Math.abs(exact) < 1 ? `${exact < 0 ? '-' : ''}${Math.max(0.1, Math.round(Math.abs(exact) * 10) / 10)}` : String(Math.round(exact));
  const sign = gain < 0 ? '-' : '+';
  return { words: `${sign}${formatWholeMoney(gain, currency)} (${pct}%)`, tone: gain < 0 ? 'neg' : 'pos' };
}

/** Each line's change since `then` (the start of the chart's range), in percent of what it was then. A line that had
 *  nothing then (or isn't there) has no change. Debts are what's owed, so a debt going down is negative. */
export function lineChanges(now: NetWorth, then: NetWorth): Map<string, number> {
  const before = new Map<string, number>();
  const g = groups(then);
  for (const grp of [...g.assets, ...g.debts]) for (const l of grp.lines) before.set(l.key, l.cents);
  const out = new Map<string, number>();
  const n = groups(now);
  for (const grp of [...n.assets, ...n.debts])
    for (const l of grp.lines) {
      const was = before.get(l.key);
      if (was != null && was > 0) out.set(l.key, ((l.cents - was) * 100) / was);
    }
  return out;
}

/** What's in `now` that wasn't known at the start of the range (`then`): the chart counts it at its first value before
 *  then, so it isn't growth. */
export function newSince(now: NetWorth, then: NetWorth): string[] {
  const known = new Set<string>();
  const g = groups(then);
  for (const grp of [...g.assets, ...g.debts]) for (const l of grp.lines) known.add(l.key);
  const n = groups(now);
  return [...n.assets, ...n.debts].flatMap((grp) => grp.lines).filter((l) => !known.has(l.key)).map((l) => l.name);
}

const listed = (names: string[]) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** "Fidelity is new since Oct 31, 2026, so it isn't counted as growth." */
export function newSinceWords(names: string[], since: string): string | null {
  if (!names.length) return null;
  return `${listed(names)} ${names.length === 1 ? 'is' : 'are'} new since ${short(since)}, ${since.slice(0, 4)}, so ${names.length === 1 ? "it isn't" : "they aren't"} counted as growth.`;
}

/** The dashed part of the chart, on hover. */
export const estimateNote = (names: string[]) =>
  names.length ? `Estimated: ${listed(names)} counted at ${names.length === 1 ? 'its' : 'their'} first value before ${names.length === 1 ? 'it was' : 'they were'} added` : 'Estimated';
