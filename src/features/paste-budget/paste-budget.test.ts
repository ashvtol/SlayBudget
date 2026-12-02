import { describe, expect, it } from 'vitest';
import type { Category, CategoryGroup, Recurring } from '@/lib/types';
import { parseLines, propose, type ProposeContext } from './paste-budget';

const read = (text: string) => parseLines(text, 'USD').map((l) => [l.name, l.cents, l.cadence, l.status]);

describe('parseLines: the formats it reads', () => {
  it('a name and an amount, either way round, with or without $ and commas', () => {
    expect(read('Rent 1200\nRent: $1,200\nRent - 1200.00\n1200 rent\nGroceries 1.2k\nCoffee $45.50')).toEqual([
      ['Rent', 120000, 'monthly', 'ok'],
      ['Rent', 120000, 'monthly', 'ok'],
      ['Rent', 120000, 'monthly', 'ok'],
      ['rent', 120000, 'monthly', 'ok'],
      ['Groceries', 120000, 'monthly', 'ok'],
      ['Coffee', 4550, 'monthly', 'ok'],
    ]);
  });

  it('how often: per month, a year, a week, every 2 weeks, every 3 months', () => {
    expect(read('Groceries 450/mo\nGroceries 450 a month\nCar insurance 600 yearly\nCar insurance 600/yr\nCar insurance 600 a year\nCar insurance 600 annually\nGym 30 weekly\nGym 30/wk\nGym 60 every 2 weeks\nGym 60 biweekly\nProperty tax 2400 quarterly\nProperty tax 2400 every 3 months')).toEqual([
      ['Groceries', 45000, 'monthly', 'ok'],
      ['Groceries', 45000, 'monthly', 'ok'],
      ['Car insurance', 60000, 'yearly', 'ok'],
      ['Car insurance', 60000, 'yearly', 'ok'],
      ['Car insurance', 60000, 'yearly', 'ok'],
      ['Car insurance', 60000, 'yearly', 'ok'],
      ['Gym', 3000, 'weekly', 'ok'],
      ['Gym', 3000, 'weekly', 'ok'],
      ['Gym', 6000, 'biweekly', 'ok'],
      ['Gym', 6000, 'biweekly', 'ok'],
      ['Property tax', 240000, 'quarterly', 'ok'],
      ['Property tax', 240000, 'quarterly', 'ok'],
    ]);
  });

  it('one per line, or separated by commas or semicolons (a comma inside $1,200 is part of the number); spreadsheet columns', () => {
    expect(read('Rent 1,200, Groceries 450; Gym 30\nNetflix\t15.49')).toEqual([
      ['Rent', 120000, 'monthly', 'ok'],
      ['Groceries', 45000, 'monthly', 'ok'],
      ['Gym', 3000, 'monthly', 'ok'],
      ['Netflix', 1549, 'monthly', 'ok'],
    ]);
  });

  it("a line it can't read is kept as Couldn't read; a total is left out; another currency is flagged; empty lines go", () => {
    const lines = parseLines('buy a car someday\n\nTotal 3,450\nHoliday €500\n   \n450', 'USD');
    expect(lines.map((l) => [l.text, l.status])).toEqual([
      ['buy a car someday', 'unreadable'],
      ['Total 3,450', 'total'],
      ['Holiday €500', 'other-currency'],
      ['450', 'unreadable'],
    ]);
  });

  it('a symbol or code that is your currency is fine', () => {
    expect(read('Rent USD 1200\nRent $1200')).toEqual([
      ['Rent', 120000, 'monthly', 'ok'],
      ['Rent', 120000, 'monthly', 'ok'],
    ]);
  });

  it('200 lines', () => {
    expect(parseLines(Array.from({ length: 200 }, (_, i) => `Item ${i} ${i + 1}`).join('\n'), 'USD')).toHaveLength(200);
  });
});

// ---------- matching ----------

const groups: CategoryGroup[] = [
  { id: 1, name: 'Food & Drink', emoji: '🍔', color: '#e8743b', sortOrder: 0 },
  { id: 2, name: 'Auto', emoji: '🚗', color: '#4c85ee', sortOrder: 1 },
  { id: 3, name: 'Other', emoji: '•', color: '#888888', sortOrder: 2 },
];
const cat = (id: number, groupId: number, name: string, budgetCents: number | null = null): Category => ({
  id, groupId, name, emoji: null, color: null, budgetCents, excluded: false, kind: 'expense', sortOrder: id, archived: false,
});
const categories = [cat(10, 1, 'Groceries', 40000), cat(11, 1, 'Pets'), cat(12, 1, 'Food and Drink Out'), cat(20, 2, 'Car Insurance'), cat(21, 2, 'Fuel')];
const netflix = { merchant: 'netflix', categoryId: null, typicalAmountCents: -1799, cadence: 'monthly', lastDate: '2026-11-15', nextDate: '2026-12-15', occurrences: 6, saved: { id: 7, name: 'Netflix', pattern: 'netflix', status: 'active' } } as unknown as Recurring;
const ctx: ProposeContext = { categories, groups, bills: [netflix], sharedGroups: new Set() };
const plan = (text: string) => propose(parseLines(text, 'USD'), ctx);

describe('propose: what each line becomes', () => {
  it('your category by name, case and punctuation aside; says what the budget was', () => {
    const [p] = plan('groceries 450');
    expect(p).toMatchObject({ asBill: false, categoryId: 10, newCategory: null, found: 'yours', wasCents: 40000 });
  });

  it('a close name: singular or plural, "&" or "and", a category name inside the line', () => {
    expect(plan('Pet 60')[0]).toMatchObject({ categoryId: 11, found: 'close' });
    expect(plan('Food & Drink Out 300')[0]).toMatchObject({ categoryId: 12 });
    expect(plan('Fuel for the car 120')[0]).toMatchObject({ categoryId: 21, found: 'close' });
  });

  it('nothing matches: a new category with a template emoji and a suggested group (a similar category, else Other)', () => {
    const [gym] = plan('Gym 30');
    expect(gym).toMatchObject({ categoryId: null, found: 'new', newCategory: { groupId: 3, emoji: '💪' } });
    const [tires] = plan('Car tires 50');
    expect(tires.newCategory).toMatchObject({ groupId: 2, emoji: null }); // "Car" is in Car Insurance's group
  });

  it('a bill: not monthly, matches your bill, or a known subscription; otherwise a budget', () => {
    const [insurance, mine, spotify, groceries] = plan('Car insurance 600 yearly\nNetflix 15.49\nSpotify 11.99\nGroceries 450');
    expect(insurance).toMatchObject({ asBill: true, categoryId: 20, billId: null });
    expect(mine).toMatchObject({ asBill: true, billId: 7, wasCents: 1799 });
    expect(spotify).toMatchObject({ asBill: true, billId: null });
    expect(groceries).toMatchObject({ asBill: false });
  });

  it('a budget in a shared group budget says it adds to the group', () => {
    const [p] = propose(parseLines('Groceries 450', 'USD'), { ...ctx, sharedGroups: new Set([1]) });
    expect(p).toMatchObject({ categoryId: 10, sharedGroup: 'Food & Drink' });
  });

  it("only readable lines are ticked; Couldn't read, totals and another currency are unticked", () => {
    expect(plan('Rent 1200\nbuy a car someday\nTotal 1200\nHoliday €500').map((p) => p.ticked)).toEqual([true, false, false, false]);
  });
});
