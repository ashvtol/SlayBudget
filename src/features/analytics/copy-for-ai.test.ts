import { afterEach, describe, expect, it } from 'vitest';
import type { Category, CategoryGroup, Recurring, Transaction } from '@/lib/types';
import { setFormatAmountsHidden } from '@/lib/format';
import { monthForAI } from './copy-for-ai';

const groups: CategoryGroup[] = [
  { id: 1, name: 'Food & Drink', emoji: '🍔', color: '#e8743b', sortOrder: 0 },
  { id: 2, name: 'Home', emoji: '🏠', color: '#4c85ee', sortOrder: 1 },
  { id: 3, name: 'Transfers', emoji: '🔁', color: '#617598', sortOrder: 2 },
];
const cat = (id: number, groupId: number, name: string, budgetCents: number | null, excluded = false): Category => ({
  id, groupId, name, emoji: null, color: null, budgetCents, excluded, kind: excluded ? 'transfer' : 'expense', sortOrder: id, archived: false,
});
const categories = [cat(10, 1, 'Groceries', 50000), cat(11, 1, 'Restaurants', 20000), cat(20, 2, 'Rent', 180000), cat(99, 3, 'Card Payment', null, true)];
let nextId = 1;
const tx = (postedOn: string, amountCents: number, categoryId: number | null, merchant = 'Shop', extra: Partial<Transaction> = {}): Transaction => ({
  id: nextId++, profileId: 1, sourceId: 1, postedOn, description: `${merchant.toUpperCase()} #1234 CARD 4321`, merchant, amountCents, currency: 'USD',
  categoryId, categoryLocked: false, reviewed: true, notes: 'private note', refundOf: null, txType: amountCents > 0 ? 'income' : 'regular', ...extra,
});
const rent: Recurring = {
  merchant: 'Landlord', categoryId: 20, typicalAmountCents: -180000, cadence: 'monthly', lastDate: '2026-10-01', nextDate: '2026-11-01', occurrences: 6,
  saved: { id: 7, name: 'Rent', pattern: 'Landlord', status: 'active' } as Recurring['saved'],
};

const txs = [
  // September
  tx('2026-09-03', -40000, 10, 'Trader Joes'),
  tx('2026-09-08', -5000, 11, 'Cafe'),
  tx('2026-09-01', -180000, 20, 'Landlord', { recurringId: 7 }),
  tx('2026-09-15', 500000, null, 'Employer'),
  // October
  tx('2026-10-01', -180000, 20, 'Landlord', { recurringId: 7 }),
  tx('2026-10-04', -30000, 10, 'Trader Joes'),
  tx('2026-10-11', -25000, 10, 'Trader Joes'),
  tx('2026-10-12', -15000, 11, 'Cafe'),
  tx('2026-10-20', -9000, 11, 'Cafe'),
  tx('2026-10-15', 600000, null, 'Employer'),
  tx('2026-10-21', -50000, 99, 'Card Payment'), // excluded
  // November, so far
  tx('2026-11-01', -180000, 20, 'Landlord', { recurringId: 7 }),
  tx('2026-11-03', -12000, 10, 'Trader Joes'),
];

const base = { startDay: 1, currency: 'USD', transactions: txs, categories, groups, recurring: [rent], spread: false };

afterEach(() => setFormatAmountsHidden(false));

describe('Copy for AI: a month as plain text for a chatbot', () => {
  it('last month: totals, categories against budget and September, bills, biggest changes, top merchants', () => {
    const text = monthForAI({ ...base, which: 'last', today: '2026-11-05' });
    expect(text).toContain('My spending for October 2026');
    expect(text).toContain('Amounts in USD');
    expect(text).toContain('Income: $6,000 · Spent: $2,590 · Net: +$3,410 (September: +$2,750)');
    expect(text).toContain('Budget: $2,500 · Left: −$90');
    expect(text).toContain('- Rent: $1,800 / $1,800 (same as September)');
    expect(text).toContain('- Groceries: $550 / $500 (+$150 vs September)');
    expect(text).toContain('- Restaurants: $240 / $200 (+$190 vs September)');
    expect(text).toContain('Bills: Rent $1,800.00 (paid Oct 1)');
    expect(text).toContain('Biggest changes vs September: Restaurants +$190, Groceries +$150');
    expect(text).toContain('Top merchants: Landlord $1,800 (1×), Trader Joes $550 (2×), Cafe $240 (2×)');
    expect(text).toContain('Questions you could ask:');
  });

  it('this month so far compares with the same days of last month, and says how far in it is', () => {
    const text = monthForAI({ ...base, which: 'this', today: '2026-11-05' });
    expect(text).toContain('My spending for November 2026, so far (Nov 1 - Nov 5)');
    expect(text).toContain('- Groceries: $120 / $500 (−$180 vs Oct 1 - Oct 5)');
  });

  it('merchants read as in the Transactions list, and the questions name the month', () => {
    const text = monthForAI({ ...base, transactions: [...txs, tx('2026-10-22', -2000, 11, 'wise us inc')], which: 'last', today: '2026-11-05' });
    expect(text).toContain('Wise Us Inc $20 (1×)');
    expect(text).toContain('What looks unusual in October?');
  });

  it('leaves out account numbers, raw statement text and notes', () => {
    const text = monthForAI({ ...base, which: 'last', today: '2026-11-05' });
    expect(text).not.toContain('4321');
    expect(text).not.toContain('#1234');
    expect(text).not.toContain('private note');
    expect(text).not.toContain('Card Payment');
  });

  it('has real amounts even while Hide amounts is on (that only hides the screen)', () => {
    setFormatAmountsHidden(true);
    const text = monthForAI({ ...base, which: 'last', today: '2026-11-05' });
    expect(text).not.toContain('•••');
    expect(text).toContain('Spent: $2,590');
  });

  it('an empty month says so instead of blank lines', () => {
    const text = monthForAI({ ...base, transactions: [], recurring: [], which: 'this', today: '2026-11-05' });
    expect(text).toBe('No spending or income in November 2026 yet.');
  });
});
