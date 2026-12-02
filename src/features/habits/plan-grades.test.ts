import { afterEach, describe, expect, it } from 'vitest';
import type { HabitMonth, HabitsData } from '@/lib/types';
import { setFormatAmountsHidden } from '@/lib/format';
import { levelOf, planGrades, type GradeInput } from './plan-grades';

afterEach(() => setFormatAmountsHidden(false));

/** `n` complete months before December 2026, each with this income, spending and essentials (dollars). */
function data(n: number, income: number, spend: number, essential: number): HabitsData {
  const months: HabitMonth[] = Array.from({ length: n }, (_, i) => {
    const m = 12 - n + i;
    const key = m >= 1 ? `2026-${String(m).padStart(2, '0')}` : `2025-${String(12 + m).padStart(2, '0')}`;
    return { month: key, incomeCents: income * 100, spendCents: spend * 100, essentialCents: essential * 100, toSavingsCents: 0 };
  });
  return { months, currentMonth: '2026-12', flexible: [] } as unknown as HabitsData;
}

const base = (over: Partial<GradeInput> = {}): GradeInput => ({
  data: data(12, 5900, 4838, 3540),
  cashCents: 630000,
  spendingCents: 5_000_000,
  otherCents: 100_000,
  currency: 'USD',
  today: '2026-12-01',
  ...over,
});
const byId = (input: GradeInput) => Object.fromEntries(planGrades(input).map((g) => [g.id, g]));

describe('levelOf: the thresholds, on both sides of every boundary', () => {
  it('savings rate: under 10 Weak, 10-14 Fair, 15-24 Good, 25+ Excellent', () => {
    expect([9, 10, 14, 15, 24, 25].map((v) => levelOf('savings', v))).toEqual(['weak', 'fair', 'fair', 'good', 'good', 'excellent']);
    expect(levelOf('savings', -12)).toBe('weak');
  });
  it('needs (lower is better): 50 or less Excellent, 51-60 Good, 61-75 Fair, over 75 Weak', () => {
    expect([50, 51, 60, 61, 75, 76].map((v) => levelOf('needs', v))).toEqual(['excellent', 'good', 'good', 'fair', 'fair', 'weak']);
  });
  it('emergency fund months: under 1 Weak, 1 to under 3 Fair, 3 to under 6 Good, 6+ Excellent', () => {
    expect([0, 0.99, 1, 2.99, 3, 5.99, 6].map((v) => levelOf('emergency', v))).toEqual(['weak', 'weak', 'fair', 'fair', 'good', 'good', 'excellent']);
  });
  it('categorized: under 80 Weak, 80-89 Fair, 90-97 Good, 98+ Excellent', () => {
    expect([79, 80, 89, 90, 97, 98].map((v) => levelOf('categorized', v))).toEqual(['weak', 'fair', 'fair', 'good', 'good', 'excellent']);
  });
});

describe('planGrades: each row says why and what the next level takes', () => {
  it('savings rate 18% is Good; Excellent at 25% is about $410 a month more', () => {
    const g = byId(base()).savings;
    expect([g.value, g.level]).toEqual(['18%', 'good']);
    expect(g.why).toBe('You keep 18% of what comes in, over the last 12 months.');
    expect(g.next).toBe('Excellent is 25% or more: about $410 a month more saved.');
  });

  it('needs 60% is Good; Excellent is 50% or less', () => {
    const g = byId(base()).needs;
    expect([g.value, g.level]).toEqual(['60%', 'good']);
    expect(g.why).toBe('Needs take 60% of income: $3,540 of $5,900 a month.');
    expect(g.next).toBe('Excellent is 50% or less: about $590 a month less on needs, or more income.');
  });

  it('emergency fund: cash over a month of essentials, and when saving as now gets to the next level', () => {
    const g = byId(base()).emergency;
    expect([g.value, g.level]).toEqual(['1.8 months', 'fair']);
    expect(g.why).toBe('$6,300 in checking and savings; a month of essentials is about $3,540.');
    // Good is 3 months ($10,620): $4,320 more, at the $1,062 a month you save now, 5 months: by May 2027.
    expect(g.next).toBe('Good is 3 months: $4,320 more. Saving $1,062 a month, as you do now, gets there by May 2027.');
  });

  it('categorized: the share of spending not in Other', () => {
    const g = byId(base()).categorized;
    expect([g.value, g.level]).toEqual(['98%', 'excellent']);
    expect(g.next).toBe('Keep it at 98% or more: categorize new charges as they come.');
    const weak = byId(base({ otherCents: 1_200_000 })).categorized;
    expect([weak.value, weak.level]).toEqual(['76%', 'weak']);
    expect(weak.why).toBe('$12,000 of $50,000 spent in the last 12 months is in Other.');
    expect(weak.next).toBe('Fair is 80% or more: categorize about $2,000 more.');
  });

  it('Excellent says how to keep it', () => {
    const g = byId(base({ data: data(12, 10000, 7000, 4000) })).savings;
    expect([g.value, g.level, g.next]).toEqual(['30%', 'excellent', 'Keep it at 25% or more.']);
  });

  it('the weakest comes first, then the table order; Not graded last', () => {
    expect(planGrades(base({ cashCents: null })).map((g) => g.id)).toEqual(['savings', 'needs', 'categorized', 'emergency']);
  });

  it('spending more than came in is Weak and says so', () => {
    const g = byId(base({ data: data(12, 4000, 4500, 3000) })).savings;
    expect([g.value, g.level]).toEqual(['-12%', 'weak']);
    expect(g.why).toBe('$500 a month more spent than came in, over the last 12 months.');
  });

  it('cash of $0 or less is Weak (0 months), not Not graded', () => {
    const g = byId(base({ cashCents: -20000 })).emergency;
    expect([g.value, g.level]).toEqual(['0 months', 'weak']);
  });
});

describe('Not graded, with what is missing', () => {
  it('under 3 complete months with income', () => {
    const g = byId(base({ data: data(2, 5900, 4838, 3540) }));
    for (const id of ['savings', 'needs', 'emergency'] as const) {
      expect(g[id].level).toBeNull();
      expect(g[id].missing).toBe('Needs 3 months of history with income.');
    }
  });
  it('no checking or savings balance and no cash asset', () => {
    const g = byId(base({ cashCents: null })).emergency;
    expect(g.level).toBeNull();
    expect(g.missing).toBe('Add your account balances in Net worth.');
  });
  it('no income', () => {
    const g = byId(base({ data: data(12, 0, 4000, 3000) })).savings;
    expect(g.missing).toBe('Needs income in your statements.');
  });
  it('no spending to categorize', () => {
    expect(byId(base({ spendingCents: 0, otherCents: 0 })).categorized.missing).toBe('Needs spending in your statements.');
  });
});

it('Hide amounts hides every amount in Why and Next', () => {
  setFormatAmountsHidden(true);
  const g = byId(base()).emergency;
  expect(g.why).not.toMatch(/\$\d/);
  expect(g.next).not.toMatch(/\$\d/);
  expect(g.why).toContain('•••');
});

describe('the inputs', () => {
  it('cash is checking and savings balances plus Cash assets; null with none of them', async () => {
    const { cashOf } = await import('./plan-grades');
    const acct = (accountType: 'checking' | 'savings' | 'card', displayCents: number | null) =>
      ({ sourceId: 1, name: 'x', accountType, profileId: 1, balance: displayCents == null ? null : { displayCents } }) as never;
    const asset = (kind: string, cents: number | null) => ({ id: 1, name: 'x', kind, profileId: null, cents, on: null }) as never;
    expect(cashOf({ accounts: [acct('checking', 250000), acct('savings', 400000), acct('card', -90000)], assets: [asset('cash', 50000), asset('home', 9_000_000)] } as never)).toBe(700000);
    expect(cashOf({ accounts: [acct('card', -90000), acct('checking', null)], assets: [asset('home', 1)] } as never)).toBeNull();
  });

  it("the last 12 complete months' spending and the part in Other or uncategorized; transfers, income and excluded categories don't count", async () => {
    const { spendingOf } = await import('./plan-grades');
    const cats = [
      { id: 1, name: 'Groceries', excluded: false },
      { id: 2, name: 'Other', excluded: false, isOther: true },
      { id: 3, name: 'Card Payment', excluded: true },
    ] as never;
    const t = (postedOn: string, amountCents: number, categoryId: number | null, txType = 'regular') => ({ postedOn, amountCents, categoryId, txType }) as never;
    const rows = [
      t('2025-11-30', -9999, 1), // before the 12 months
      t('2025-12-01', -10000, 1),
      t('2026-06-10', -2000, 2),
      t('2026-07-10', -1000, null),
      t('2026-08-10', -5000, 3),
      t('2026-09-10', -7000, null, 'transfer'),
      t('2026-10-10', 300000, null, 'income'),
      t('2026-12-01', -4000, 2), // this month, not complete
    ];
    expect(spendingOf(rows, cats, '2026-12')).toEqual({ spendingCents: 13000, otherCents: 3000 });
  });
});
