import { describe, expect, it } from 'vitest';
import type { BudgetStatus } from '@/lib/types';
import type { OutlookBill } from '@/features/analytics/recurring-outlook';
import { budgetCards, overlapCards, unusualCards, type CategoryMonth } from './insight-cards';
import { serviceGroup } from './service-groups';

const names = new Map([
  [1, 'Groceries'],
  [2, 'Dining'],
  [3, 'Shopping'],
  [4, 'Utilities'],
]);
const budget = (categoryId: number, budgetCents: number, spentCents: number, projectedCents = spentCents): BudgetStatus => ({
  categoryId,
  budgetCents,
  spentCents,
  remainingCents: budgetCents - spentCents,
  projectedCents,
  overBudget: spentCents > budgetCents,
  billCents: 0,
});
const b = (budgets: BudgetStatus[], today = '2026-11-20', spending: CategoryMonth[] = []) => budgetCards({ budgets, names, today, currency: 'USD', spending });

describe('budgetCards: over budget, or on pace to go over', () => {
  it('1. over by $5 (or 10% of a small budget) shows a card; less, or exactly at budget, does not', () => {
    // Day 6, before on-pace cards start, so only the over rule speaks.
    const d6 = '2026-11-06';
    expect(b([budget(1, 50000, 50500)], d6).map((t) => t.id)).toEqual(['over:1:2026-11']);
    expect(b([budget(1, 50000, 50499)], d6)).toEqual([]);
    expect(b([budget(1, 50000, 50000)], d6)).toEqual([]);
    // A $10 budget: 10% is $1, so $1 over shows.
    expect(b([budget(1, 1000, 1100)], d6)).toHaveLength(1);
    expect(b([budget(1, 1000, 1099)], d6)).toEqual([]);
  });

  it('the over card says how much, why, and offers to review the budget', () => {
    const [t] = b([budget(1, 50000, 58200)]);
    expect(t.tone).toBe('warn');
    expect(t.title).toBe('Groceries is $82 over budget');
    expect(t.why).toEqual(['Budget: $500 for November', 'Spent: $582 from Nov 1 to today']);
    expect(t.action).toEqual({ label: 'Review budget', to: 'category', categoryId: 1, month: '2026-11' });
  });

  it('2. a $0 budget never makes a card', () => {
    expect(b([budget(1, 0, 9000, 20000)])).toEqual([]);
  });

  it('3. on pace waits until day 7; over budget shows from day 1', () => {
    expect(b([budget(2, 40000, 10000)], '2026-11-06')).toEqual([]);
    expect(b([budget(2, 40000, 12000)], '2026-11-07').map((t) => t.id)).toEqual(['pace:2:2026-11']);
    expect(b([budget(1, 1000, 2000)], '2026-11-01').map((t) => t.id)).toEqual(['over:1:2026-11']);
  });

  it('the on-pace card gives the pace and the days gone', () => {
    const [t] = b([budget(2, 40000, 31000)]);
    expect(t.title).toBe('Dining is on pace to go over budget');
    expect(t.detail).toBe('$310 of $400 spent; at this pace about $465 by Nov 30.');
    expect(t.why).toContain('20 of 30 days gone');
  });

  it('4. an over-budget category gets the over card only', () => {
    expect(b([budget(1, 50000, 60000, 90000)]).map((t) => t.id)).toEqual(['over:1:2026-11']);
  });

  it('5. several over: one card each, biggest overrun first, then on-pace cards', () => {
    const ids = b([budget(1, 50000, 51000), budget(2, 40000, 30000), budget(3, 10000, 30000)]).map((t) => t.id);
    expect(ids).toEqual(['over:3:2026-11', 'over:1:2026-11', 'pace:2:2026-11']);
  });

  it('an overrun under a dollar shows its cents', () => {
    expect(b([budget(1, 500, 560)], '2026-11-06')[0].title).toBe('Groceries is $0.60 over budget');
  });

  it('bills count as paid, not at a daily pace: rent paid in full is not on pace to go over', () => {
    // Rent $2,200 of a $2,200 budget, all of it the bill: nothing more is coming.
    const rent = [{ categoryId: 4, month: '2026-11', cents: 220000, count: 1, billCents: 220000 }];
    expect(b([budget(4, 220000, 220000, 227600)], '2026-11-29', rent)).toEqual([]);
  });

  it('on pace projects only everyday spending: $100 of bills plus $100 everyday by day 10 is $400 by the 30th', () => {
    const mixed = [{ categoryId: 2, month: '2026-11', cents: 20000, count: 4, billCents: 10000 }];
    const [t] = b([budget(2, 35000, 20000, 60000)], '2026-11-10', mixed);
    expect(t.id).toBe('pace:2:2026-11');
    expect(t.detail).toBe('$200 of $350 spent; at this pace about $400 by Nov 30.');
    // The same with a $400 budget: on pace to land exactly on it, so no card.
    expect(b([budget(2, 40000, 20000, 60000)], '2026-11-10', mixed)).toEqual([]);
  });
});

const cats = [
  { id: 1, name: 'Groceries', kind: 'expense' as const, excluded: false },
  { id: 2, name: 'Dining', kind: 'expense' as const, excluded: false },
  { id: 3, name: 'Shopping', kind: 'expense' as const, excluded: false },
  { id: 4, name: 'Utilities', kind: 'expense' as const, excluded: false },
  { id: 9, name: 'Ignored', kind: 'expense' as const, excluded: true },
];
const row = (categoryId: number, month: string, cents: number, count = 3): CategoryMonth => ({ categoryId, month, cents, count, billCents: 0 });
const history = (categoryId: number, cents: number[], months = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']) =>
  cents.map((c, i) => row(categoryId, months[i], c)).filter((r) => r.cents > 0);
const u = (spending: CategoryMonth[], unwatched: number[] = []) =>
  unusualCards({ spending, categories: cats, unwatched: new Set(unwatched), currentMonth: '2026-11', currency: 'USD' });

describe('unusualCards: a category already above its usual whole month', () => {
  it('says how much, what is usual, and offers its transactions', () => {
    const [t] = u([...history(3, [28000, 31000, 30000, 33000, 31000, 35000]), row(3, '2026-11', 64000, 9)]);
    expect(t.id).toBe('unusual:3:2026-11');
    expect(t.title).toBe('Shopping is higher than usual');
    expect(t.detail).toBe('$640 so far this month; usually about $310 for a whole month.');
    expect(t.why).toEqual(['Last 6 months: May $280 · Jun $310 · Jul $300 · Aug $330 · Sep $310 · Oct $350', 'Usual (the middle month): $310', 'This month so far: $640 in 9 transactions']);
    expect(t.action).toEqual({ label: 'Show the 9 transactions', to: 'transactions', categoryId: 3, month: '2026-11' });
  });

  it('6. needs 3 months with spending: 2 is not enough', () => {
    expect(u([...history(3, [0, 0, 0, 0, 30000, 30000]), row(3, '2026-11', 90000)])).toEqual([]);
    expect(u([...history(3, [0, 0, 0, 30000, 30000, 30000]), row(3, '2026-11', 90000)])).toHaveLength(1);
  });

  it('7. months with nothing spent are left out of the middle month', () => {
    // Spent in 3 of the 6 months: $100, $300, $500. The middle is $300, not $0 or $100.
    const [t] = u([...history(2, [10000, 0, 30000, 0, 50000, 0]), row(2, '2026-11', 45000)]);
    expect(t.detail).toContain('usually about $300');
  });

  it('an even count of months uses the two middle ones', () => {
    const [t] = u([...history(2, [10000, 20000, 30000, 40000, 0, 0]), row(2, '2026-11', 50000)]);
    expect(t.detail).toContain('usually about $250');
  });

  it('8. needs at least 1.5 times and at least $50 more: just under either is no card', () => {
    const base = history(2, [20000, 20000, 20000]);
    expect(u([...base, row(2, '2026-11', 30000)])).toHaveLength(1); // 1.5x and +$100
    expect(u([...base, row(2, '2026-11', 29999)])).toEqual([]);
    const small = history(1, [2000, 2000, 2000]);
    expect(u([...small, row(1, '2026-11', 4500)])).toEqual([]); // 2.25x but only +$25
    const ten = history(1, [10000, 10000, 10000]);
    expect(u([...ten, row(1, '2026-11', 15000)])).toHaveLength(1); // 1.5x and exactly +$50
  });

  it('9. the current month never counts toward its own usual', () => {
    // Only Oct and Nov have spending: one complete month is not enough.
    expect(u([row(2, '2026-10', 10000), row(2, '2026-11', 90000)])).toEqual([]);
  });

  it('only the 6 months before this one count (older history is left out)', () => {
    const old = history(2, [90000, 90000, 90000], ['2025-01', '2025-02', '2025-03']);
    const recent = history(2, [10000, 10000, 10000], ['2026-08', '2026-09', '2026-10']);
    expect(u([...old, ...recent, row(2, '2026-11', 30000)])).toHaveLength(1);
  });

  it('17. needs and bills are watched too: Utilities at $280 against $120', () => {
    const [t] = u([...history(4, [12000, 12000, 12000, 12000, 12000, 12000]), row(4, '2026-11', 28000)]);
    expect(t.title).toBe('Utilities is higher than usual');
  });

  it('18. a category switched off never makes a card; an excluded one neither', () => {
    const spending = [...history(3, [10000, 10000, 10000]), row(3, '2026-11', 90000)];
    expect(u(spending, [3])).toEqual([]);
    expect(u([...history(9, [10000, 10000, 10000]), row(9, '2026-11', 90000)])).toEqual([]);
  });

  it('a category that already has a budget card gets no second card', () => {
    const spending = [...history(3, [10000, 10000, 10000]), row(3, '2026-11', 90000)];
    expect(unusualCards({ spending, categories: cats, unwatched: new Set(), currentMonth: '2026-11', currency: 'USD', skip: new Set([3]) })).toEqual([]);
  });

  it('the biggest jump comes first', () => {
    const ids = u([
      ...history(2, [10000, 10000, 10000]), row(2, '2026-11', 20000),
      ...history(3, [10000, 10000, 10000]), row(3, '2026-11', 50000),
    ]).map((t) => t.id);
    expect(ids).toEqual(['unusual:3:2026-11', 'unusual:2:2026-11']);
  });
});

const bill = (name: string, over: Partial<OutlookBill> = {}): OutlookBill => ({
  key: name, name, cadence: 'monthly', nextDate: '2026-12-01', dayOfMonth: 1, chargeCents: 1099, creditCents: 0, state: 'active', paidOn: null, ...over,
});
const o = (bills: OutlookBill[]) => overlapCards({ bills, currency: 'USD' });

describe('overlapCards: paying for two services that do the same job', () => {
  it('10. one music bill is no card; two are, with each yearly cost', () => {
    expect(o([bill('Spotify')])).toEqual([]);
    const [t] = o([bill('Spotify', { chargeCents: 1199 }), bill('Apple Music', { chargeCents: 1099 })]);
    expect(t.id).toBe('overlap:music');
    expect(t.title).toBe('You pay for 2 music services');
    expect(t.detail).toBe('Spotify and Apple Music, $276 a year together.');
    expect(t.why).toEqual(['Spotify: $144 a year', 'Apple Music: $132 a year']);
    expect(t.action).toEqual({ label: 'Review in Recurrings', to: 'recurrings' });
    expect(t.value).toBe(1199 * 12 + 1099 * 12);
  });

  it('10. paused, archived, not seen lately and fully credited bills do not count', () => {
    for (const state of ['paused', 'archived', 'stale'] as const) {
      expect(o([bill('Netflix'), bill('Hulu', { state })])).toEqual([]);
    }
    expect(o([bill('Netflix'), bill('Hulu', { creditCents: 1099 })])).toEqual([]);
  });

  it('three video services name all three', () => {
    const [t] = o([bill('Netflix'), bill('Hulu'), bill('Disney+')]);
    expect(t.title).toBe('You pay for 3 video streaming services');
    expect(t.detail).toMatch(/^Netflix, Hulu and Disney\+, /);
  });

  it('groups are separate: a music and a video bill are no card', () => {
    expect(o([bill('Spotify'), bill('Netflix')])).toEqual([]);
  });
});

describe('serviceGroup: which kind of service a bill is', () => {
  it('11. ignores case and statement prefixes', () => {
    expect(serviceGroup('SPOTIFY USA')).toBe('music');
    expect(serviceGroup('Apple.com/bill Apple Music')).toBe('music');
    expect(serviceGroup('APPLE.COM/BILL ICLOUD')).toBe('cloud');
    expect(serviceGroup('DISNEYPLUS')).toBe('video');
    expect(serviceGroup('Paramount+')).toBe('video');
  });

  it('11. matches whole words: "Max" is video, "Maxwell\'s Pizza" is not', () => {
    expect(serviceGroup('Max')).toBe('video');
    expect(serviceGroup('MAX.COM')).toBe('video');
    expect(serviceGroup("Maxwell's Pizza")).toBeNull();
    expect(serviceGroup('Spotifyx')).toBeNull();
  });

  it('YouTube Music is music, YouTube Premium is video', () => {
    expect(serviceGroup('YouTube Music')).toBe('music');
    expect(serviceGroup('YouTube Premium')).toBe('video');
  });
});

describe('budgetCards on a pay cycle (Month starts on the 15th)', () => {
  it('the month is Nov 15 – Dec 14: day 7 of 30, "from Nov 15", and bills as the status says', () => {
    // $120 spent of $200 by Nov 21, $60 of it a bill: 60 + 60 × 30 / 7 = $317 by Dec 14.
    const [card] = budgetCards({ budgets: [{ ...budget(1, 20000, 12000), billCents: 6000 }], names, today: '2026-11-21', currency: 'USD', startDay: 15 });
    expect(card.id).toBe('pace:1:2026-11');
    expect(card.detail).toBe('$120 of $200 spent; at this pace about $317 by Dec 14.');
    expect(card.why).toContain('Spent: $120 from Nov 15 to today');
    expect(card.why).toContain('7 of 30 days gone');
  });

  it('before day 7 of the cycle there is no pace card, whatever the calendar day', () => {
    // Day 18 of November would project 150 × 30 / 18 = $250; it's day 4 of the cycle.
    expect(budgetCards({ budgets: [budget(1, 20000, 15000)], names, today: '2026-11-18', currency: 'USD' })).toHaveLength(1);
    expect(budgetCards({ budgets: [budget(1, 20000, 15000)], names, today: '2026-11-18', currency: 'USD', startDay: 15 })).toEqual([]);
  });
});
