// Left to plan: your take-home for the month, minus budgets, minus the bills no budget covers, minus what you save.
// Pure, from data Categories already loads.

import type { budgetsForMonth } from '@/lib/budget-plan';
import type { Recurring } from '@/lib/types';
import { PER_YEAR } from './recurring-outlook';
import { inCycles, isEnded, isSpread, monthlyShareCents, setAsideBill } from './set-aside';

export type MonthBudgets = ReturnType<typeof budgetsForMonth>;

/** The month's budgets: counting expense categories, plus each shared group budget once (for a group with a counting
 *  category). The same total Free to spend uses. */
export function budgetTotalCents(month: MonthBudgets): number {
  const counting = month.categories.filter((c) => !c.excluded && !c.archived && c.kind === 'expense');
  const shared = [...month.groupBudgets].filter(([gid]) => counting.some((c) => c.groupId === gid)).reduce((s, [, v]) => s + v, 0);
  return counting.reduce((s, c) => s + (c.budgetCents ?? 0), 0) + shared;
}

/** Saved, active bills whose category has no budget this month (or no category): monthly and faster at a month of
 *  their cost after credits, spread bills at their set-aside share. A bill in a budgeted category is covered there; one
 *  in an excluded or transfer category (a card payment) isn't spending. */
export function billsOutsideBudgets(recurring: Recurring[], month: MonthBudgets, monthKey: string, today: string, startDay = 1): { cents: number; ids: number[] } {
  const budgeted = new Set(month.categories.filter((c) => c.budgetCents != null || month.sharedGroups.has(c.groupId)).map((c) => c.id));
  // A card payment or a transfer isn't spending (the card's purchases count through budgets).
  const notSpending = new Set(month.categories.filter((c) => c.excluded || c.kind !== 'expense').map((c) => c.id));
  let cents = 0;
  const ids: number[] = [];
  for (const r of recurring) {
    const b = setAsideBill(r);
    if (!b || b.status !== 'active' || isEnded(b, today)) continue;
    const categoryId = r.saved?.categoryId ?? r.categoryId;
    if (categoryId != null && (budgeted.has(categoryId) || notSpending.has(categoryId))) continue;
    const monthly = isSpread(b.cadence) ? monthlyShareCents(inCycles(b, startDay), monthKey) : Math.round((b.chargeCents * PER_YEAR[b.cadence]) / 12);
    if (monthly <= 0) continue;
    cents += monthly;
    ids.push(r.saved!.id);
  }
  return { cents, ids };
}

/** Your Money habits savings target of your take-home, rounded to $10, but never more than budgets and bills leave
 *  (`leftCents`), so taking the suggestion never over-plans. None when nothing is left. */
export function savingsSuggestion(targetPct: number | null, takeHomeCents: number | null, leftCents: number): number | null {
  if (targetPct == null || takeHomeCents == null || takeHomeCents <= 0 || leftCents <= 0) return null;
  return Math.min(Math.round((takeHomeCents * targetPct) / 100 / 1000) * 1000, leftCents);
}

export const leftToPlan = (p: { takeHomeCents: number; budgetsCents: number; billsCents: number; savingsCents: number }) =>
  p.takeHomeCents - p.budgetsCents - p.billsCents - p.savingsCents;

/** Within 50¢ is all planned. */
export const planState = (left: number): 'left' | 'planned' | 'over' => (Math.abs(left) < 50 ? 'planned' : left > 0 ? 'left' : 'over');
