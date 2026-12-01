// Generated data for screen benchmarks (the web preview with ?bench=S|M|L): the sample data's accounts and categories,
// with a household's transactions at three sizes, the same rows every run for a given seed. The same shape as the Rust
// generator (crates/core/src/bench_data.rs), not byte-identical: screens time the app's own code, not Rust.

import type { MemoryIpcSeed } from './ipc';
import type { NewRecurring, Transaction } from './types';
import { sampleSeed } from './sample-data';

export type BenchSize = 'S' | 'M' | 'L';
export const BENCH_COUNT: Record<BenchSize, number> = { S: 2000, M: 20000, L: 100000 };
const PER_DAY: Record<BenchSize, number> = { S: 4, M: 8, L: 10 };

/** xorshift32: the same seed, the same numbers. */
function rng(seed: number) {
  let x = (seed * 2654435761) >>> 0 || 1;
  return (n: number) => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x % Math.max(1, n);
  };
}

const FIRST = ['BLUE', 'GOLDEN', 'CITY', 'NORTH', 'SUNSET', 'GREEN', 'LUCKY', 'URBAN', 'HARBOR', 'MAPLE', 'PIONEER', 'SILVER', 'OCEAN', 'RIVER', 'SUMMIT', 'CEDAR', 'BRIGHT', 'ROYAL', 'CORNER', 'PRIME', 'METRO', 'FRESH', 'OLD TOWN', 'LAKE', 'STAR', 'PACIFIC', 'HILLTOP', 'MAIN ST', 'UNION', 'PARK'];
const KIND: [string, string, number][] = [
  ['CAFE', 'Coffee', 650],
  ['MARKET', 'Groceries', 6500],
  ['KITCHEN', 'Restaurants', 3800],
  ['OUTFITTERS', 'Shopping', 8500],
  ['FUEL', 'Gas', 5200],
  ['PHARMACY', 'Personal Care', 2400],
];
const CITIES = ['SEATTLE WA', 'BELLEVUE WA', 'PORTLAND OR', 'SAN JOSE CA', 'AUSTIN TX', 'BROOKLYN NY'];
const BILLS: [string, number, string][] = [
  ['NETFLIX.COM', 1799, 'Streaming'], ['SPOTIFY USA', 1199, 'Music'], ['HULU', 1899, 'Streaming'], ['APPLE.COM/BILL ICLOUD', 299, 'Subscriptions'],
  ['YOUTUBE PREMIUM', 1399, 'Streaming'], ['GEICO AUTO', 32790, 'Car Insurance'], ['COMCAST XFINITY', 8999, 'Internet'], ['T-MOBILE', 9000, 'Phone'],
  ['PUGET SOUND ENERGY', 11200, 'Electric'], ['CITY OF SEATTLE UTIL', 7400, 'Electric'], ['EQUINOX', 26500, 'Gym'], ['PLANET FITNESS', 2499, 'Gym'],
  ['NYTIMES DIGITAL', 1700, 'Subscriptions'], ['ADOBE CREATIVE CLD', 5999, 'Subscriptions'], ['DROPBOX PLUS', 1199, 'Subscriptions'], ['AUDIBLE', 1495, 'Subscriptions'],
  ['PELOTON APP', 2400, 'Gym'], ['LEMONADE RENTERS', 1800, 'Rent'], ['DOORDASH DASHPASS', 999, 'Subscriptions'], ['AMAZON PRIME', 1499, 'Subscriptions'],
  ['CLAUDE.AI SUBSCRIPTION', 2000, 'Subscriptions'], ['GITHUB COPILOT', 1000, 'Subscriptions'], ['CHATGPT PLUS', 2000, 'Subscriptions'], ['ZOOM.US', 1599, 'Subscriptions'],
  ['DUOLINGO PLUS', 1299, 'Subscriptions'],
];

/** The sample data's accounts and categories with `size` generated transactions. */
export function benchSeed(size: BenchSize, seed = 42): MemoryIpcSeed {
  const base = sampleSeed(new Date(2026, 10, 28));
  const categories = base.categories ?? [];
  const byName = (name: string) => categories.find((c) => c.name === name)?.id ?? categories.find((c) => c.kind === 'expense' && !c.excluded)?.id ?? null;
  const income = categories.find((c) => c.kind === 'income')?.id ?? null;
  const [card, card2, checking, brokerage] = (base.sources ?? []).map((s) => s.id);
  const random = rng(seed);
  const merchants = Array.from({ length: FIRST.length * KIND.length }, (_, i) => {
    const [kind, category, typical] = KIND[i % KIND.length];
    return { name: `${FIRST[Math.floor(i / KIND.length) % FIRST.length]} ${kind}`, categoryId: byName(category), typical };
  });

  const total = BENCH_COUNT[size];
  const days = Math.max(60, Math.floor(total / (PER_DAY[size] + 1)));
  const last = Date.UTC(2026, 10, 28);
  const out: Transaction[] = [];
  const add = (postedOn: string, sourceId: number, description: string, amountCents: number, categoryId: number | null, txType: Transaction['txType'], merchant = description.toLowerCase()) => {
    if (out.length >= total) return false;
    out.push({ id: out.length + 1, profileId: 1, sourceId, postedOn, description, merchant, amountCents, currency: 'USD', categoryId, categoryLocked: false, reviewed: out.length % 7 !== 0, notes: null, refundOf: null, txType });
    return true;
  };
  // Bills that aren't monthly (set-aside), as the Rust bench data has: car insurance once a year from a month in, a
  // laptop paid off monthly from the first 6th.
  const renewal = new Date(last - (days - 30) * 86_400_000);
  let firstLaptop: string | null = null;
  let cardSpent = 0;
  for (let d = days; d >= 0 && out.length < total; d--) {
    const date = new Date(last - d * 86_400_000);
    const day = date.toISOString().slice(0, 10);
    const dom = date.getUTCDate();
    if (date.getUTCMonth() === renewal.getUTCMonth() && dom === renewal.getUTCDate()) add(day, checking, 'GEICO AUTO INSURANCE', -60_000, byName('Insurance'), 'regular');
    if (dom === 6) {
      firstLaptop ??= day;
      add(day, card, 'AFFIRM INC PAYMENT', -10_000, byName(''), 'regular');
    }
    BILLS.forEach(([name, cents, category], i) => {
      if (dom !== 1 + ((i * 7) % 28)) return;
      if (add(day, i % 3 === 0 ? checking : card, name, -cents, byName(category), 'regular') && i % 3 !== 0) cardSpent += cents;
    });
    if ((days - d) % 14 === 3) add(day, checking, 'ACME CORP PAYROLL', 412_500, income, 'income');
    if (dom === 25 && cardSpent > 0) {
      add(day, checking, 'VISA CARD PAYMENT', -cardSpent, null, 'transfer');
      add(day, card, 'PAYMENT THANK YOU', cardSpent, null, 'transfer');
      cardSpent = 0;
    }
    const today = random(PER_DAY[size] * 2 + 1);
    for (let k = 0; k < today; k++) {
      const m = merchants[random(merchants.length)];
      const cents = Math.floor(m.typical / 2) + random(m.typical);
      if (!add(day, card, `${m.name} ${CITIES[random(CITIES.length)]}`, -cents, m.categoryId, 'regular', m.name.toLowerCase())) break;
      cardSpent += cents;
    }
  }
  while (out.length < total) {
    const m = merchants[random(merchants.length)];
    add('2026-11-28', card, `${m.name} EXTRA`, -(Math.floor(m.typical / 2) + random(m.typical)), m.categoryId, 'regular', m.name.toLowerCase());
  }
  const bill = (name: string, pattern: string, cents: number, frequency: NewRecurring['frequency'], dayOfMonth: number | null, more: Partial<NewRecurring> = {}): NewRecurring => ({
    name, categoryId: null, matchKind: 'contains', pattern, minCents: Math.trunc((cents * 8) / 10), maxCents: Math.trunc((cents * 12) / 10), frequency, dayOfMonth, ...more,
  });
  const bills = [
    bill('Car insurance', 'geico auto insurance', 60_000, 'yearly', renewal.getUTCDate()),
    bill('Laptop', 'affirm inc payment', 10_000, 'monthly', 6, { firstDue: firstLaptop, endsOn: '2027-08-06' }),
    bill('IRS', 'irs usataxpymt', 120_000, 'once', null, { dueOn: '2027-04-15', saveFrom: '2026-11-01' }),
  ];
  // Net worth, as bench_data.rs: balances a year back (history rolls through a year of rows), a home, and the laptop
  // as a loan its bill pays.
  const yearAgo = '2025-11-28';
  const netWorth = {
    setBalances: [
      { id: 1, sourceId: checking, cents: 850_000, on: yearAgo },
      { id: 2, sourceId: card2, cents: -60_000, on: yearAgo },
      { id: 3, sourceId: card, cents: -140_000, on: yearAgo },
    ],
    assets: [{ id: 4, name: 'Home', kind: 'home' as const, profileId: null, values: [{ cents: 42_000_000, on: yearAgo }] }],
    debts: [{ id: 5, name: 'Laptop', kind: 'personal' as const, profileId: null, aprBp: 1_200, paymentCents: 10_000, paidBy: null, paidByBill: 'Laptop', balances: [{ cents: 120_000, on: yearAgo }] }],
    goals: [],
    // A brokerage account: a positions file at each month's end for a year, 200 holdings each.
    snapshots: Array.from({ length: 12 }, (_, m) => {
      const asOf = new Date(Date.UTC(2025, 11 + m, 0)).toISOString().slice(0, 10);
      const holdings = Array.from({ length: 200 }, (_, h) => ({
        symbol: `SYM${h}`, description: `HOLDING ${h}`, kind: 'ticker' as const, quantityMicros: (1 + (h % 50)) * 1_000_000,
        priceMicros: (10 + (h % 300) + m) * 1_000_000, valueCents: (1 + (h % 50)) * (10 + (h % 300) + m) * 100, costCents: (1 + (h % 50)) * (10 + (h % 300)) * 100,
      }));
      return { id: 100 + m, sourceId: brokerage, asOf, importId: null, totalCents: holdings.reduce((t, x) => t + x.valueCents, 0), costCents: null, opening: false, fromStatement: false, holdings };
    }),
  };
  return { ...base, bills, transactions: out, imports: [], duplicateFlags: [], netWorth };
}
