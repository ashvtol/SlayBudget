import { describe, expect, it } from 'vitest';
import { budgetsForMonth } from '@/lib/budget-plan';
import type { BudgetPlan, Category, CategoryGroup, Recurring } from '@/lib/types';
import { buildDashboard } from './dashboard-model';
import { billsOutsideBudgets, budgetTotalCents, leftToPlan, planState, savingsSuggestion } from './plan';

const groups: CategoryGroup[] = [
  { id: 1, name: 'Food & Drink', emoji: '🍔', color: '#e8743b', sortOrder: 0 },
  { id: 2, name: 'Home', emoji: '🏠', color: '#4c85ee', sortOrder: 1 },
  { id: 3, name: 'Fun', emoji: '🎉', color: '#aa66ee', sortOrder: 2 },
];
const cat = (id: number, groupId: number, name: string, budgetCents: number | null, kind: Category['kind'] = 'expense'): Category => ({
  id, groupId, name, emoji: null, color: null, budgetCents, excluded: false, kind, sortOrder: id, archived: false,
});
const categories = [
  cat(10, 1, 'Groceries', 30000),
  cat(11, 1, 'Restaurants', 20000),
  cat(20, 2, 'Rent', 220000),
  cat(30, 3, 'Streaming', null),
  cat(31, 3, 'Games', null),
  cat(90, 2, 'Paycheck', null, 'income'),
  { ...cat(95, 2, 'Card Payment', null, 'transfer'), excluded: true },
];
const noPlan: BudgetPlan = { months: [], groups: [], rollovers: [] };
const TODAY = '2026-11-20';

const saved = (id: number, name: string, frequency: Recurring['cadence'], over: Record<string, unknown> = {}) => ({
  id, name, status: 'active', matchKind: 'merchant', pattern: name.toLowerCase(), minCents: 0, maxCents: 1_000_000, frequency,
  dayOfMonth: 10, categoryId: null, createdOn: '2025-01-05', alsoMatches: [], paidBackBy: null, ...over,
});
const bill = (id: number, name: string, cadence: Recurring['cadence'], cents: number, categoryId: number | null, savedOver: Record<string, unknown> = {}, over: Partial<Recurring> = {}): Recurring =>
  ({ merchant: name.toLowerCase(), categoryId, typicalAmountCents: -cents, cadence, lastDate: '2026-10-10', nextDate: '2026-12-10', occurrences: 3,
    previousDate: '2026-09-10', creditCents: 0, saved: saved(id, name, cadence, { categoryId, ...savedOver }), ...over }) as unknown as Recurring;

describe('budgetTotalCents: the month\'s budgets, the same total Free to spend uses', () => {
  it('defaults, a month override and a shared group budget', () => {
    const plan: BudgetPlan = { months: [{ categoryId: 10, month: '2026-11', amountCents: 45000 }], groups: [{ groupId: 3, amountCents: 5000 }], rollovers: [] };
    const month = budgetsForMonth(plan, categories, '2026-11');
    // 450 + 200 + 2,200 + the Fun group's shared 50.
    expect(budgetTotalCents(month)).toBe(290000);
    const dash = buildDashboard({ transactions: [], categories, groups, recurring: [], today: TODAY, plan });
    expect(dash.month.budgetCents).toBe(budgetTotalCents(month));
  });
});

describe('billsOutsideBudgets: bills no budget covers, a month of each', () => {
  const month = budgetsForMonth(noPlan, categories, '2026-11');

  it('a bill in a budgeted category is covered by its budget; one in an unbudgeted category or none counts', () => {
    const rent = bill(1, 'Rent', 'monthly', 220000, 20);
    const netflix = bill(2, 'Netflix', 'monthly', 1599, 30);
    const gym = bill(3, 'Gym', 'monthly', 4000, null);
    expect(billsOutsideBudgets([rent, netflix, gym], month, '2026-11', TODAY)).toEqual({ cents: 5599, ids: [2, 3] });
  });

  it('a monthly cost after credits: weekly × 52 / 12, a credit comes off', () => {
    const weekly = bill(4, 'Lessons', 'weekly', 3000, null);
    const credited = bill(5, 'Phone', 'monthly', 5000, null, {}, { creditCents: 2000 });
    expect(billsOutsideBudgets([weekly], month, '2026-11', TODAY).cents).toBe(13000);
    expect(billsOutsideBudgets([credited], month, '2026-11', TODAY).cents).toBe(3000);
  });

  it('a yearly $600 bill counts its $50 share; a once bill only in its saving months', () => {
    const yearly = bill(6, 'Car insurance', 'yearly', 60000, null, {}, { lastDate: '2026-03-10', nextDate: '2027-03-10', previousDate: '2025-03-10' });
    expect(billsOutsideBudgets([yearly], month, '2026-11', TODAY).cents).toBe(5000);
    const irs = bill(7, 'IRS', 'once', 120000, null, { dueOn: '2027-04-15', saveFrom: '2026-11-01' }, { occurrences: 0, nextDate: '2027-04-15' });
    expect(billsOutsideBudgets([irs], month, '2026-11', TODAY).cents).toBe(20000);
    expect(billsOutsideBudgets([irs], month, '2027-05', '2027-05-02').cents).toBe(0);
  });

  it('a card payment or any bill in an excluded or transfer category is not spending, so it never counts', () => {
    const amex = bill(12, 'Amex Payment', 'monthly', 178800, 95);
    expect(billsOutsideBudgets([amex], month, '2026-11', TODAY)).toEqual({ cents: 0, ids: [] });
  });

  it('a group with a shared budget covers its bills', () => {
    const shared = budgetsForMonth({ ...noPlan, groups: [{ groupId: 3, amountCents: 5000 }] }, categories, '2026-11');
    expect(billsOutsideBudgets([bill(2, 'Netflix', 'monthly', 1599, 30)], shared, '2026-11', TODAY).cents).toBe(0);
  });

  it('paused, archived and ended bills count nothing, and a suggestion isn\'t a bill', () => {
    const paused = bill(8, 'Paused', 'monthly', 1000, null, { status: 'paused' });
    const archived = bill(9, 'Archived', 'monthly', 1000, null, { status: 'archived' });
    const ended = bill(10, 'Laptop', 'monthly', 10000, null, { endsOn: '2026-10-01' });
    const suggestion = { ...bill(11, 'Maybe', 'monthly', 1000, null), saved: null } as Recurring;
    expect(billsOutsideBudgets([paused, archived, ended, suggestion], month, '2026-11', TODAY)).toEqual({ cents: 0, ids: [] });
  });
});

describe('savingsSuggestion: your Money habits target of your take-home', () => {
  it('30% of $7,900 is $2,370, rounded to $10', () => {
    expect(savingsSuggestion(30, 790000, 500000)).toBe(237000);
    expect(savingsSuggestion(15, 412345, 400000)).toBe(62000);
  });
  it('never more than what budgets and bills leave, so a suggestion never over-plans', () => {
    // 60% of $7,900 is $4,740, but budgets and bills leave $3,042.17: suggest exactly that (all planned).
    expect(savingsSuggestion(60, 790000, 304217)).toBe(304217);
  });
  it('none without a take-home or a target, or when nothing is left', () => {
    expect(savingsSuggestion(30, null, 100000)).toBeNull();
    expect(savingsSuggestion(null, 790000, 100000)).toBeNull();
    expect(savingsSuggestion(30, 790000, 0)).toBeNull();
    expect(savingsSuggestion(30, 790000, -5000)).toBeNull();
  });
});

describe('leftToPlan and planState', () => {
  it('take-home minus budgets, bills outside them and savings', () => {
    expect(leftToPlan({ takeHomeCents: 790000, budgetsCents: 468700, billsCents: 31000, savingsCents: 150000 })).toBe(140300);
  });
  it('within 50¢ is all planned; below is over', () => {
    expect(planState(140300)).toBe('left');
    expect(planState(49)).toBe('planned');
    expect(planState(-49)).toBe('planned');
    expect(planState(50)).toBe('left');
    expect(planState(-50)).toBe('over');
  });
});

describe('billsOutsideBudgets on a pay cycle', () => {
  it('a one-time bill due Dec 10 with the month starting on the 15th is due in the November cycle', () => {
    const month = budgetsForMonth(noPlan, categories, '2026-11');
    const irs = bill(7, 'IRS', 'once', 120000, null, { dueOn: '2026-12-10', saveFrom: '2026-10-20' }, { occurrences: 0, nextDate: '2026-12-10' });
    expect(billsOutsideBudgets([irs], month, '2026-11', TODAY, 15).cents).toBe(60000);
    expect(billsOutsideBudgets([irs], month, '2026-11', TODAY).cents).toBe(40000);
  });
});
