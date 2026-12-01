import { describe, expect, it } from 'vitest';
import type { Category, CategoryGroup, Recurring, Transaction } from '@/lib/types';
import { billsLine, spendingSum, buildDashboard } from './dashboard-model';

const groups: CategoryGroup[] = [
  { id: 1, name: 'Food & Drink', emoji: '🍔', color: '#e8743b', sortOrder: 0 },
  { id: 2, name: 'Home', emoji: '🏠', color: '#4c85ee', sortOrder: 1 },
  { id: 3, name: 'Transfers', emoji: '🔁', color: '#617598', sortOrder: 2 },
];
const cat = (id: number, groupId: number, name: string, budgetCents: number | null, excluded = false): Category => ({
  id, groupId, name, emoji: null, color: null, budgetCents, excluded, kind: excluded ? 'transfer' : 'expense', sortOrder: id, archived: false,
});
const categories = [
  cat(10, 1, 'Groceries', 30000),
  cat(11, 1, 'Restaurants', 20000),
  cat(12, 1, 'Coffee', null),
  cat(20, 2, 'Rent', 220000),
  cat(99, 3, 'Card Payment', null, true),
];
let nextId = 1;
const tx = (postedOn: string, amountCents: number, categoryId: number | null): Transaction => ({
  id: nextId++, profileId: 1, sourceId: 1, postedOn, description: 'X', merchant: 'x', amountCents, currency: 'USD',
  categoryId, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: amountCents > 0 ? 'income' : 'regular',
});

const today = '2026-11-05';
const txs = [
  tx('2026-10-02', -300, 10), // previous period (Oct 1-5)
  tx('2026-10-30', -999, 10), // previous month, outside the comparison span
  tx('2026-11-01', -1000, 10),
  tx('2026-11-03', -500, 11),
  tx('2026-11-03', 9000, null), // income
  tx('2026-11-04', -200, 99), // excluded
  tx('2026-11-04', -50, 12), // no budget
  tx('2026-11-05', -70, null), // uncategorized spend
];
const recurring = (merchant: string, nextDate: string): Recurring => ({
  merchant, categoryId: null, typicalAmountCents: -1000, cadence: 'monthly', lastDate: '2026-10-01', nextDate, occurrences: 3,
});

describe('buildDashboard: monthly spending', () => {
  const d = buildDashboard({ transactions: txs, categories, groups, recurring: [], today });

  it('sums money out this month, skipping income, excluded categories and earlier months', () => {
    expect(d.month.spentCents).toBe(1620);
  });

  it('gives a cumulative spend for each day so far', () => {
    expect(d.month.daily).toEqual([1000, 1000, 1500, 1550, 1620]);
    expect(d.month.daysInMonth).toBe(30);
  });

  it('budget is the sum of budgets of counted categories; left is budget minus spent', () => {
    expect(d.month.budgetCents).toBe(270000);
    expect(d.month.leftCents).toBe(270000 - 1620);
  });
});

describe('buildDashboard: net this month', () => {
  const d = buildDashboard({ transactions: txs, categories, groups, recurring: [], today });

  it('nets income against spending this month', () => {
    expect(d.net).toMatchObject({ incomeCents: 9000, spendCents: 1620, netCents: 7380 });
  });

  it('compares with the same days of last month', () => {
    expect(d.net.previousNetCents).toBe(-300);
    expect(d.net.previousLabel).toBe('Oct 1 - Oct 5, 2026');
  });
});

describe('buildDashboard: top categories', () => {
  const d = buildDashboard({ transactions: txs, categories, groups, recurring: [], today });

  it('groups spend by category group, largest first, without excluded or uncategorized', () => {
    expect(d.topCategories.map((g) => g.group.name)).toEqual(['Food & Drink', 'Home']);
  });

  it('sums children into the group and keeps budgeted categories even with no spend', () => {
    const food = d.topCategories[0];
    expect(food.spentCents).toBe(1550);
    expect(food.budgetCents).toBe(50000);
    expect(food.children.map((c) => [c.category.name, c.spentCents])).toEqual([['Groceries', 1000], ['Restaurants', 500], ['Coffee', 50]]);
    const home = d.topCategories[1];
    expect(home.spentCents).toBe(0);
    expect(home.children.map((c) => c.category.name)).toEqual(['Rent']);
  });
});

describe('buildDashboard: next two weeks', () => {
  it('lists recurring charges due from today through 14 days out, soonest first', () => {
    const d = buildDashboard({
      transactions: [],
      categories,
      groups,
      recurring: [recurring('Netflix', '2026-11-15'), recurring('Rent', '2026-12-01'), recurring('Spotify', '2026-11-05'), recurring('Gym', '2026-11-19')],
      today,
    });
    expect(d.upcoming.map((r) => r.merchant)).toEqual(['Spotify', 'Netflix', 'Gym']);
  });
});

describe('buildDashboard: comparison period edges', () => {
  it('compares January with December of the previous year', () => {
    const d = buildDashboard({ transactions: [], categories, groups, recurring: [], today: '2026-01-10' });
    expect(d.net.previousLabel).toBe('Dec 1 - Dec 10, 2025');
  });
  it('clamps to the end of a shorter previous month', () => {
    const d = buildDashboard({ transactions: [], categories, groups, recurring: [], today: '2026-03-31' });
    expect(d.net.previousLabel).toBe('Feb 1 - Feb 28, 2026');
    expect(d.month.daily).toHaveLength(31);
  });
});

describe('buildDashboard: next two weeks skips excluded', () => {
  it('leaves out recurring charges in excluded categories', () => {
    const d = buildDashboard({
      transactions: [],
      categories,
      groups,
      recurring: [{ ...recurring('Amex Payment', '2026-11-10'), categoryId: 99 }, recurring('Netflix', '2026-11-15')],
      today,
    });
    expect(d.upcoming.map((r) => r.merchant)).toEqual(['Netflix']);
  });
});

describe('buildDashboard with a budget plan', () => {
  it("counts this month's overrides and a shared group budget once", () => {
    const plan = { months: [{ categoryId: 20, month: '2026-11', amountCents: 250000 }], groups: [{ groupId: 1, amountCents: 60000 }], rollovers: [] };
    const m = buildDashboard({ transactions: txs, categories, groups, recurring: [], today, plan });
    expect(m.month.budgetCents).toBe(250000 + 60000);
    const food = m.topCategories.find((g) => g.group.id === 1)!;
    expect(food.budgetCents).toBe(60000);
    expect(food.children.every((c) => c.budgetCents == null)).toBe(true);
  });
});

describe('buildDashboard free to spend (Copilot)', () => {
  const recurringRent = (nextDate: string): Recurring => ({
    merchant: 'landlord', name: 'Rent', cadence: 'monthly', typicalAmountCents: 220000, nextDate, lastDate: '2026-10-01', count: 3,
    categoryId: 20, saved: { id: 1, status: 'active', name: 'Rent', matchKind: 'merchant', pattern: 'landlord', minCents: 210000, maxCents: 230000, frequency: 'monthly', dayOfMonth: 1, categoryId: 20 },
  } as unknown as Recurring);

  it('sets this month\'s bills aside: paid ones and ones still due', () => {
    const paid = { ...tx('2026-11-01', -220000, 20), recurringId: 1 };
    const coffee = tx('2026-11-02', -1500, 12);
    const m = buildDashboard({ transactions: [paid, coffee], categories, groups, recurring: [], today, plan: undefined });
    // Budget 300 + 200 + 2200 = 2700; rent (paid, recurring) is set aside.
    expect(m.month.billsCents).toBe(220000);
    expect(m.month.freeBudgetCents).toBe(50000);
    expect(m.month.freeLeftCents).toBe(50000 - 1500);
    expect(m.month.daily.at(-1)).toBe(1500);

    const due = buildDashboard({ transactions: [coffee], categories, groups, recurring: [recurringRent('2026-11-20')], today, plan: undefined });
    expect(due.month.billsCents).toBe(220000);
    expect(due.month.freeLeftCents).toBe(50000 - 1500);
    // A bill due next month is not set aside.
    const later = buildDashboard({ transactions: [coffee], categories, groups, recurring: [recurringRent('2026-12-01')], today, plan: undefined });
    expect(later.month.billsCents).toBe(0);
  });
});

describe('buildDashboard weekly bills', () => {
  it('sets aside every weekly charge still due this month', () => {
    const weekly = { merchant: 'gym', name: 'Gym', cadence: 'weekly', typicalAmountCents: 1000, nextDate: '2026-11-08', lastDate: '2026-11-01', occurrences: 3, categoryId: 10, saved: { id: 9, status: 'active', name: 'Gym', pattern: 'gym' } } as unknown as Recurring;
    // Today Nov 5: due Nov 8, 15, 22, 29.
    const m = buildDashboard({ transactions: [], categories, groups, recurring: [weekly], today, plan: undefined });
    expect(m.month.billsCents).toBe(4000);
  });
});

describe('buildDashboard: bills that aren\'t monthly are spread (set-aside)', () => {
  // Today Nov 5, 2026. Budget 2,700 (300 + 200 + 2,200).
  const saved = (id: number, name: string, frequency: Recurring['cadence'], over: Record<string, unknown> = {}) => ({
    id, name, status: 'active', matchKind: 'merchant', pattern: `${name.toLowerCase()} 1234`, minCents: 0, maxCents: 1_000_000, frequency,
    dayOfMonth: 10, categoryId: null, createdOn: '2025-01-05', alsoMatches: [], paidBackBy: null, ...over,
  });
  const bill = (id: number, name: string, cadence: Recurring['cadence'], cents: number, over: Partial<Recurring> = {}, savedOver = {}): Recurring =>
    ({ merchant: name.toLowerCase(), categoryId: null, typicalAmountCents: cents, cadence, lastDate: '2026-03-10', nextDate: '2027-03-10', occurrences: 2,
      previousDate: '2025-03-10', creditCents: 0, saved: saved(id, name, cadence, savedOver), ...over }) as unknown as Recurring;
  const insurance = bill(1, 'Car insurance', 'yearly', 60000);
  const rentBill = bill(2, 'Rent', 'monthly', 220000, { lastDate: '2026-10-01', nextDate: '2026-11-01' }, { dayOfMonth: 1 });
  const rentPaid = { ...tx('2026-11-01', -220000, 20), recurringId: 2 };

  it('7. bills = the yearly bill\'s share + monthly bills paid and due', () => {
    const m = buildDashboard({ transactions: [rentPaid], categories, groups, recurring: [insurance, rentBill], today, spread: true });
    expect(m.month.billsCents).toBe(220000 + 5000);
    expect(m.month.setAside).toEqual([{ name: 'Car insurance', cents: 5000, catchUpCents: 0, due: '2027-03-10' }]);
  });

  it('the bills total breaks down into paid, still due and set aside, adding up to it', () => {
    const gym = bill(3, 'Gym', 'monthly', 4000, { lastDate: '2026-10-20', nextDate: '2026-11-20' }, { dayOfMonth: 20 });
    const m = buildDashboard({ transactions: [rentPaid], categories, groups, recurring: [insurance, rentBill, gym], today, spread: true });
    expect(m.month.paidBills).toEqual([{ name: 'Rent', cents: 220000, on: '2026-11-01' }]);
    expect(m.month.dueBills).toEqual([{ name: 'Gym', cents: 4000, on: '2026-11-20' }]);
    const sum = [...m.month.paidBills, ...m.month.dueBills].reduce((s, b) => s + b.cents, 0) + m.month.setAside.reduce((s, i) => s + i.cents + i.catchUpCents, 0);
    expect(sum).toBe(m.month.billsCents);
  });

  it('7b. the month the yearly charge lands, only its share counts (no double count)', () => {
    const march = buildDashboard({
      transactions: [{ ...tx('2026-03-10', -60000, null), recurringId: 1 }],
      categories, groups, recurring: [insurance], today: '2026-03-20', spread: true,
    });
    expect(march.month.billsCents).toBe(5000);
    // Money really spent still counts as spent.
    expect(march.month.spentCents).toBe(60000);
    expect(march.month.daily.at(-1)).toBe(0);
  });

  it('8. a charge that lands early catches up the part not set aside', () => {
    const early = bill(1, 'Car insurance', 'yearly', 60000, { previousDate: null }, { createdOn: '2026-02-12' });
    const m = buildDashboard({ transactions: [{ ...tx('2026-03-10', -60000, null), recurringId: 1 }], categories, groups, recurring: [early], today: '2026-03-20', spread: true });
    expect(m.month.billsCents).toBe(5000 + 50000);
    expect(m.month.setAside[0]).toMatchObject({ cents: 5000, catchUpCents: 50000 });
  });

  it('3. a paused bill has no share: its charge this month counts in full', () => {
    const paused = bill(1, 'Car insurance', 'yearly', 60000, {}, { status: 'paused' });
    const m = buildDashboard({ transactions: [{ ...tx('2026-11-03', -60000, null), recurringId: 1 }], categories, groups, recurring: [paused], today, spread: true });
    expect(m.month.billsCents).toBe(60000);
    expect(m.month.setAside).toEqual([]);
  });

  it('a once bill sets aside its month\'s part', () => {
    const irs = bill(3, 'IRS', 'once', 120000, { occurrences: 0, previousDate: null, nextDate: '2027-04-15' }, { dueOn: '2027-04-15', saveFrom: '2026-11-01', dayOfMonth: null });
    const m = buildDashboard({ transactions: [], categories, groups, recurring: [irs], today, spread: true });
    expect(m.month.billsCents).toBe(20000);
  });

  it('9. switched off, Free to spend is today\'s figure', () => {
    const off = buildDashboard({ transactions: [rentPaid], categories, groups, recurring: [insurance, rentBill], today, spread: false });
    expect(off.month.billsCents).toBe(220000);
    expect(off.month.setAside).toEqual([]);
  });
});

describe('spendingSum: how what is left adds up', () => {
  const $ = (c: number) => `$${c / 100}`;
  it('budgeted, less bills, less what was spent outside them', () => {
    expect(spendingSum({ budgetCents: 75000, billsCents: 1800, freeBudgetCents: 73200, freeLeftCents: 53200 }, $)).toBe('$750 budgeted − $18 bills − $200 spent');
  });
  it('without bills, just what was spent', () => {
    expect(spendingSum({ budgetCents: 75000, billsCents: 0, freeBudgetCents: 75000, freeLeftCents: 55000 }, $)).toBe('$750 budgeted − $200 spent');
  });
  it('bills over the whole budget say so instead of a sum that does not add up', () => {
    expect(spendingSum({ budgetCents: 50000, billsCents: 60000, freeBudgetCents: 0, freeLeftCents: -2000 }, $)).toBe('Bills ($600) are more than the $500 budgeted · $20 spent');
  });
});

describe('billsLine: why Free to spend sets this much aside (10)', () => {
  const $ = (c: number) => `$${c / 100}`;
  const item = (name: string, cents: number, due: string, catchUpCents = 0) => ({ name, cents, catchUpCents, due });

  it('names one spread bill with its due month', () => {
    expect(billsLine([item('Car insurance', 5000, '2027-03-10')], '2026-11-05', $)).toBe('Bills include $50 set aside for Car insurance (due Mar).');
  });

  it('names the biggest and counts the others', () => {
    const items = [item('Domain', 1000, '2027-06-01'), item('Car insurance', 5000, '2027-03-10'), item('IRS', 20000, '2027-04-15')];
    expect(billsLine(items, '2026-11-05', $)).toBe('Bills include $260 set aside for IRS (due Apr) and 2 others.');
    expect(billsLine(items.slice(1), '2026-11-05', $)).toBe('Bills include $250 set aside for IRS (due Apr) and 1 other.');
  });

  it('says what a charge that came early adds', () => {
    expect(billsLine([item('Car insurance', 5000, '2027-03-10', 50000)], '2026-03-20', $)).toBe(
      'Bills include $50 set aside for Car insurance (due Mar) and $500 not yet set aside for it.',
    );
  });

  it('a due date more than a year out says the year', () => {
    expect(billsLine([item('Passport', 2000, '2028-02-01')], '2026-11-05', $)).toBe('Bills include $20 set aside for Passport (due Feb 2028).');
  });

  it('nothing spread, no line', () => {
    expect(billsLine([], '2026-11-05', $)).toBeNull();
  });
});

describe('buildDashboard: review fixes (set-aside)', () => {
  const saved = (id: number, name: string, frequency: Recurring['cadence'], over: Record<string, unknown> = {}) => ({
    id, name, status: 'active', matchKind: 'merchant', pattern: `${name.toLowerCase()} 1234`, minCents: 0, maxCents: 1_000_000, frequency,
    dayOfMonth: 15, categoryId: null, createdOn: '2025-01-05', alsoMatches: [], paidBackBy: null, ...over,
  });
  const bill = (id: number, name: string, cadence: Recurring['cadence'], cents: number, over: Partial<Recurring> = {}, savedOver = {}): Recurring =>
    ({ merchant: name.toLowerCase(), categoryId: null, typicalAmountCents: cents, cadence, lastDate: '2026-03-10', nextDate: '2027-03-10', occurrences: 2,
      previousDate: '2025-03-10', creditCents: 0, saved: saved(id, name, cadence, savedOver), ...over }) as unknown as Recurring;

  it('an installment past its last payment is not due again', () => {
    const laptop = bill(1, 'Laptop', 'monthly', 10000, { lastDate: '2026-10-15', nextDate: '2026-11-15', occurrences: 12 }, { endsOn: '2026-10-15' });
    for (const spread of [true, false]) {
      const m = buildDashboard({ transactions: [], categories, groups, recurring: [laptop], today, spread });
      expect(m.month.billsCents).toBe(0);
      expect(m.upcoming).toEqual([]);
    }
  });

  it('a one-time bill already paid is not due again (setting off)', () => {
    const irs = bill(2, 'IRS', 'once', 120000, { lastDate: '2026-10-20', nextDate: '2026-11-15', occurrences: 1 }, { dueOn: '2026-11-15', saveFrom: '2026-06-01', dayOfMonth: null });
    const m = buildDashboard({ transactions: [], categories, groups, recurring: [irs], today, spread: false });
    expect(m.month.billsCents).toBe(0);
    expect(m.upcoming).toEqual([]);
  });

  it('the catch-up comes from what was charged, so a price rise is never hidden', () => {
    // Usually $600, charged $700 a full year after the last: $50 share + the $100 more.
    const rose = bill(3, 'Car insurance', 'yearly', 60000, { lastDate: '2026-11-03', previousDate: '2025-11-03' });
    const m = buildDashboard({ transactions: [{ ...tx('2026-11-03', -70000, null), recurringId: 3 }], categories, groups, recurring: [rose], today, spread: true });
    expect(m.month.billsCents).toBe(5000 + 10000);
  });

  it('a full year of rounded shares leaves no catch-up of a few cents', () => {
    // $139 a year sets aside $11.58 a month: 12 of them are $138.96.
    const prime = bill(4, 'Amazon Prime', 'yearly', 13900, { lastDate: '2026-11-03', previousDate: '2025-11-03' });
    const m = buildDashboard({ transactions: [{ ...tx('2026-11-03', -13900, null), recurringId: 4 }], categories, groups, recurring: [prime], today, spread: true });
    expect(m.month.setAside).toEqual([{ name: 'Amazon Prime', cents: 1158, catchUpCents: 0, due: '2027-03-10' }]);
  });
});

describe('buildDashboard on a pay cycle (Month starts on the 15th)', () => {
  const T = '2026-11-20';
  const rentDue = (nextDate: string): Recurring => ({
    merchant: 'landlord', name: 'Rent', cadence: 'monthly', typicalAmountCents: 220000, nextDate, lastDate: '2026-11-01', count: 3,
    categoryId: 20, saved: { id: 1, status: 'active', name: 'Rent', matchKind: 'merchant', pattern: 'landlord', minCents: 210000, maxCents: 230000, frequency: 'monthly', dayOfMonth: 1, categoryId: 20 },
  } as unknown as Recurring);
  const rows = [
    tx('2026-10-14', -700, 10), // the September cycle
    tx('2026-10-16', -300, 10), // the October cycle, within its first 6 days
    tx('2026-10-25', -999, 10), // the October cycle, after its first 6 days
    tx('2026-11-10', -5000, 11), // the October cycle
    tx('2026-11-16', -3000, 11),
    tx('2026-11-20', -1000, 10),
    tx('2026-11-18', 9000, null),
  ];
  const d = buildDashboard({ transactions: rows, categories, groups, recurring: [], today: T, startDay: 15 });

  it('the month runs Nov 15 to Dec 14: spending counts from the 15th, day by day', () => {
    expect(d.month.daysInMonth).toBe(30);
    expect(d.month.daily).toEqual([0, 3000, 3000, 3000, 3000, 4000]);
    expect(d.month.spentCents).toBe(4000);
  });

  it('bills due run to Dec 14, so Rent on Dec 1 is still set aside', () => {
    const m = buildDashboard({ transactions: [], categories, groups, recurring: [rentDue('2026-12-01')], today: T, startDay: 15 });
    expect(m.month.billsCents).toBe(220000);
    const calendar = buildDashboard({ transactions: [], categories, groups, recurring: [rentDue('2026-12-01')], today: T });
    expect(calendar.month.billsCents).toBe(0);
  });

  it('net compares with the same days of the October cycle', () => {
    expect(d.net.incomeCents).toBe(9000);
    expect(d.net.previousNetCents).toBe(-300);
    expect(d.net.previousLabel).toBe('Oct 15 - Oct 20, 2026');
  });

  it('today on the start day is day 1, compared with the previous cycle\'s first day', () => {
    const first = buildDashboard({ transactions: [tx('2026-11-15', -100, 10), tx('2026-10-15', -40, 10), tx('2026-10-16', -50, 10)], categories, groups, recurring: [], today: '2026-11-15', startDay: 15 });
    expect(first.month.daily).toEqual([100]);
    expect(first.net.previousNetCents).toBe(-40);
    expect(first.net.previousLabel).toBe('Oct 15 - Oct 15, 2026');
  });

  it('a one-time bill due Dec 10 is due in the November cycle (its shares follow cycles)', () => {
    const saved = { id: 7, name: 'IRS', status: 'active', matchKind: 'merchant', pattern: 'irs', minCents: 0, maxCents: 1_000_000, frequency: 'once',
      dayOfMonth: null, categoryId: null, createdOn: '2026-10-20', alsoMatches: [], paidBackBy: null, dueOn: '2026-12-10', saveFrom: '2026-10-20' };
    const irs = { merchant: 'irs', categoryId: null, typicalAmountCents: -120000, cadence: 'once', lastDate: '2026-10-20', nextDate: '2026-12-10', occurrences: 0,
      previousDate: null, creditCents: 0, saved } as unknown as Recurring;
    // Saving from the October cycle to the November cycle: 2 months of $600. On calendar months it's Oct, Nov, Dec: $400.
    expect(buildDashboard({ transactions: [], categories, groups, recurring: [irs], today: T, spread: true, startDay: 15 }).month.setAside[0].cents).toBe(60000);
    expect(buildDashboard({ transactions: [], categories, groups, recurring: [irs], today: T, spread: true }).month.setAside[0].cents).toBe(40000);
  });
});
