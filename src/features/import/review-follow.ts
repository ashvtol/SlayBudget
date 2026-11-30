// In the import review, a category you set on one row follows to the file's other rows from the same merchant, as
// changing a transaction's category does on Transactions: you see it before importing, not after.

import type { PreviewRow } from '@/lib/types';

/** The category each row you didn't set follows: from your choices for the same merchant, money in or out alike, the
 *  one closest in amount (two prices of one merchant can be two things, like AppleCare and iCloud). Place to category. */
export function followCategories(rows: PreviewRow[], chosen: Map<number, number>): Map<number, number> {
  const byPlace = new Map(rows.map((r) => [r.place, r]));
  const key = (r: PreviewRow) => `${r.merchant}|${r.amountCents > 0 ? 'in' : 'out'}`;
  const choices = new Map<string, { cents: number; categoryId: number }[]>();
  for (const [place, categoryId] of chosen) {
    const r = byPlace.get(place);
    if (!r) continue;
    const list = choices.get(key(r)) ?? [];
    list.push({ cents: Math.abs(r.amountCents), categoryId });
    choices.set(key(r), list);
  }
  const out = new Map<number, number>();
  for (const r of rows) {
    if (chosen.has(r.place)) continue;
    const list = choices.get(key(r));
    if (!list) continue;
    const cents = Math.abs(r.amountCents);
    // Closest in amount; on a tie, the choice made last.
    const best = list.reduce((a, b) => (Math.abs(b.cents - cents) <= Math.abs(a.cents - cents) ? b : a));
    out.set(r.place, best.categoryId);
  }
  return out;
}
