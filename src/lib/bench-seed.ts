// Generated data for screen benchmarks (the web preview with ?bench=S|M|L): the sample data's accounts and categories,
// with a household's transactions at three sizes, the same rows every run for a given seed. The same shape as the Rust
// generator (crates/core/src/bench_data.rs), not byte-identical: screens time the app's own code, not Rust.

import type { MemoryIpcSeed } from './ipc';
import type { Transaction } from './types';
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
  const [card, , checking] = (base.sources ?? []).map((s) => s.id);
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
  let cardSpent = 0;
  for (let d = days; d >= 0 && out.length < total; d--) {
    const date = new Date(last - d * 86_400_000);
    const day = date.toISOString().slice(0, 10);
    const dom = date.getUTCDate();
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
  return { ...base, transactions: out, imports: [], duplicateFlags: [] };
}
