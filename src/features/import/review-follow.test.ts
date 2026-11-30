import { describe, expect, it } from 'vitest';
import type { PreviewRow } from '@/lib/types';
import { followCategories } from './review-follow';

const row = (place: number, merchant: string, amountCents: number, categoryId: number | null = null): PreviewRow => ({
  place, postedOn: '2026-11-01', description: merchant.toUpperCase(), merchant, amountCents, status: 'new', categoryId,
  categorySource: null, suggestedCategoryId: null, duplicateReason: null, duplicateOf: null,
});

// The Apple Card statement: transfers in, two Apple bills at two prices, an installment.
const rows = [
  row(0, 'ach deposit internet transfer', 24783, 7),
  row(1, 'apple.com/bill', -2157, 30),
  row(2, 'apple.com/bill', -99, 31),
  row(3, 'ach deposit internet transfer', 154360, 7),
  row(4, 'apple.com/bill', -2157),
  row(5, 'apple.com/bill', -99),
  row(6, 'apple.com/bill', -1657),
  row(7, 'ach deposit internet transfer', 24783, 12),
];

describe('followCategories: a category you set follows to the rows like it in the review', () => {
  it('the same merchant follows your choice, whatever the amount', () => {
    const chosen = new Map([[0, 50]]);
    const follow = followCategories(rows, chosen);
    expect(follow.get(3)).toBe(50);
    expect(follow.get(7)).toBe(50);
    expect(follow.has(0)).toBe(false); // the one you set is yours, not followed
    expect(follow.has(1)).toBe(false); // another merchant
  });

  it('two choices for one merchant: each row follows the one closest in amount', () => {
    const chosen = new Map([[1, 60], [2, 61]]); // $21.57 Insurance, $0.99 Productivity
    const follow = followCategories(rows, chosen);
    expect(follow.get(4)).toBe(60);
    expect(follow.get(5)).toBe(61);
    expect(follow.get(6)).toBe(60); // $16.57 is closer to $21.57
  });

  it('money in follows money in, and money out follows money out', () => {
    const mixed = [row(0, 'apple store', -31436), row(1, 'apple store', 31436), row(2, 'apple store', -5000)];
    const follow = followCategories(mixed, new Map([[0, 40]]));
    expect(follow.get(2)).toBe(40);
    expect(follow.has(1)).toBe(false);
  });

  it('nothing set, nothing follows', () => {
    expect(followCategories(rows, new Map()).size).toBe(0);
  });
});
