import { afterEach, describe, expect, it } from 'vitest';
import type { Category, Transaction } from '@/lib/types';
import { setFormatAmountsHidden } from '@/lib/format';
import { paceCents } from '@/features/habits/insight-cards';
import { projectMonth, projectedSpend, projectionLine, usualEveryday } from './month-projection';

afterEach(() => setFormatAmountsHidden(false));

/** Cumulative everyday spending: `perDay` each day for `days` days. */
const cumulative = (days: number, perDay: number) => Array.from({ length: days }, (_, i) => (i + 1) * perDay);

describe('projectMonth: spent so far + bills still due + everyday spending for the days left', () => {
  it("from day 7, this month's pace: $300 everyday by day 10 of 30 is $900, plus $2,200 of bills = $3,100", () => {
    const p = projectMonth({ daily: cumulative(10, 3000), daysInMonth: 30, billsCents: 220000, usualEverydayCents: 50000 })!;
    expect([p.endCents, p.everydayEndCents, p.from]).toEqual([310000, 90000, 'pace']);
    // The everyday part is the insight card's rule.
    expect(p.everydayEndCents).toBe(paceCents(30000, 0, 10, 30));
  });

  it('days 1 to 6 use your usual month, spread over the days left; day 7 switches to the pace', () => {
    const early = projectMonth({ daily: cumulative(6, 1000), daysInMonth: 30, billsCents: 0, usualEverydayCents: 60000 })!;
    expect([early.from, early.everydayEndCents]).toEqual(['usual', 6000 + 48000]); // $60 so far + 24/30 of $600
    expect(projectMonth({ daily: cumulative(7, 1000), daysInMonth: 30, billsCents: 0, usualEverydayCents: 60000 })!.from).toBe('pace');
  });

  it('days 1 to 6 without a usual month (under 3 months of history): no estimate', () => {
    expect(projectMonth({ daily: cumulative(3, 1000), daysInMonth: 30, billsCents: 0, usualEverydayCents: null })).toBeNull();
  });

  it('the path runs from today to the last day, ending at the estimate', () => {
    const p = projectMonth({ daily: cumulative(10, 3000), daysInMonth: 30, billsCents: 0, usualEverydayCents: null })!;
    expect(p.path).toHaveLength(21); // today (day 10) through day 30
    expect(p.path[0]).toBe(30000);
    expect(p.path.at(-1)).toBe(90000);
  });
});

describe('projectionLine: the words under the sum, in color and words', () => {
  const fmt = (c: number) => `$${Math.round(c / 100).toLocaleString('en-US')}`;
  const p = (endCents: number, from: 'pace' | 'usual' = 'pace') => ({ endCents, everydayEndCents: 0, from, path: [] });
  it('under: green; within 5% of the budget: amber; over: red', () => {
    expect(projectionLine(p(445000), 468700, fmt)).toEqual({ text: 'On track to end around $4,450 · about $237 under budget', tone: 'pos' });
    expect(projectionLine(p(460000), 468700, fmt)).toEqual({ text: 'On track to end around $4,600 · about $87 under budget', tone: 'warn' });
    expect(projectionLine(p(500000), 468700, fmt)).toEqual({ text: 'On track to end around $5,000 · about $313 over budget', tone: 'neg' });
  });
  it('no budget; and days 1 to 6 say what it is based on', () => {
    expect(projectionLine(p(445000), 0, fmt)).toEqual({ text: 'On track to spend around $4,450 this month', tone: 'muted' });
    expect(projectionLine(p(445000, 'usual'), 468700, fmt).text).toBe('On track to end around $4,450 · about $237 under budget, based on your usual month');
  });
});

describe('usualEveryday: the middle of your last 6 complete months, everyday spending only', () => {
  const cats: Category[] = [{ id: 1, groupId: 1, name: 'Food', emoji: null, color: null, budgetCents: null, excluded: false, kind: 'expense', sortOrder: 0, archived: false },
    { id: 9, groupId: 1, name: 'Card Payment', emoji: null, color: null, budgetCents: null, excluded: true, kind: 'transfer', sortOrder: 1, archived: false }];
  let id = 1;
  const tx = (postedOn: string, cents: number, extra: Partial<Transaction> = {}): Transaction => ({
    id: id++, profileId: 1, sourceId: 1, postedOn, description: 'X', merchant: 'x', amountCents: -cents, currency: 'USD', categoryId: 1,
    categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'regular', ...extra,
  });
  it('leaves out bills, excluded categories, income and this month; needs 3 complete months', () => {
    const rows = [
      tx('2026-06-10', 40000), tx('2026-07-10', 50000), tx('2026-08-10', 60000), tx('2026-09-10', 70000), tx('2026-10-10', 80000), tx('2026-11-10', 90000),
      tx('2026-05-10', 999999), // seven months back: out
      tx('2026-11-01', 150000, { recurringId: 4 }), // a bill
      tx('2026-11-02', 50000, { categoryId: 9 }), // excluded
      tx('2026-11-03', -300000, { txType: 'income' }),
      tx('2026-12-01', 5000), // this month
    ];
    expect(usualEveryday(rows, cats, '2026-12', 1)).toBe(65000); // median of 400, 500, 600, 700, 800, 900
    expect(usualEveryday(rows.filter((t) => t.postedOn >= '2026-10-01'), cats, '2026-12', 1)).toBeNull(); // 2 months
  });

  it('per category: a trip in two of six months counts nothing toward a usual month; food every month counts its middle month', () => {
    const travel = { ...cats[0], id: 2, name: 'Travel' };
    const months = ['06', '07', '08', '09', '10', '11'];
    const rows = [
      ...months.map((m, i) => tx(`2026-${m}-10`, 40000 + i * 10000)), // food: 400..900, middle 650
      tx('2026-07-05', 419000, { categoryId: 2 }), // a trip
      tx('2026-09-05', 250000, { categoryId: 2 }), // and another
    ];
    // Monthly totals would put the middle at about $3,150; per category it's food's $650 and travel's $0.
    expect(usualEveryday(rows, [...cats, travel], '2026-12', 1)).toBe(65000);
  });
});

it('Hide amounts hides the amounts in the words', () => {
  setFormatAmountsHidden(true);
  const { text } = projectionLine({ endCents: 445000, everydayEndCents: 0, from: 'pace', path: [] }, 468700);
  expect(text).not.toMatch(/\$\d/);
});

describe('projectedSpend: Cash flow\'s current month, in real money', () => {
  it('spent so far + bills still due + the rest of the everyday estimate (a bill set aside counts its charge, not its share)', () => {
    const p = projectMonth({ daily: cumulative(10, 3000), daysInMonth: 30, billsCents: 220000, usualEverydayCents: null })!;
    const month = { spentCents: 230000, dueBills: [{ name: 'Gym', cents: 5000, on: '2026-11-20' }, { name: 'Phone', cents: 15000, on: '2026-11-25' }] };
    // $2,300 spent + $200 due + ($900 - $300) everyday to come.
    expect(projectedSpend(month, p)).toBe(230000 + 20000 + 60000);
  });
});

