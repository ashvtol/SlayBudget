// Savings goals: how far along, and what a month gets you there by the date. Plain words, no scolding.

import { formatWholeMoney } from '@/lib/format';
import type { Goal } from '@/lib/types';

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

export interface GoalProgress {
  haveCents: number;
  /** 0 to 100, floored (100 only when reached). */
  pct: number;
  words: string;
  /** "$402 a month to reach it by Dec 2027", "$5,220 to go", "Reached", or null with no date. */
  pace: string | null;
  reached: boolean;
}

/** A goal's progress on `today`: what you have (the linked account's balance, or what you entered). */
export function goalProgress(goal: Goal, today: string, linkedBalanceCents: number | null, currency: string): GoalProgress {
  const $ = (c: number) => formatWholeMoney(c, currency);
  const haveCents = Math.max(0, goal.sourceId != null ? (linkedBalanceCents ?? 0) : (goal.haveCents ?? 0));
  const reached = haveCents >= goal.targetCents;
  const pct = reached ? 100 : Math.min(99, Math.floor((haveCents * 100) / goal.targetCents));
  const words = `${$(haveCents)} of ${$(goal.targetCents)} · ${pct}%`;
  const left = goal.targetCents - haveCents;
  let pace: string | null = null;
  if (reached) pace = 'Reached';
  else if (goal.byDate) {
    const months = monthIndex(goal.byDate) - monthIndex(today);
    const by = `${SHORT[Number(goal.byDate.slice(5, 7)) - 1]} ${goal.byDate.slice(0, 4)}`;
    pace = months > 0 ? `${$(Math.ceil(left / months / 100) * 100)} a month to reach it by ${by}` : `${$(left)} to go`;
  }
  return { haveCents, pct, words, pace, reached };
}

/** An emergency fund of 6 months of spending: the average of the last complete months given (up to 3), × 6, rounded
 *  to $100. None without a month of spending. */
export function emergencySuggestion(monthSpendCents: number[]): number | null {
  const last = monthSpendCents.slice(-3).filter((c) => c > 0);
  if (last.length === 0) return null;
  const avg = last.reduce((s, c) => s + c, 0) / last.length;
  return Math.round((avg * 6) / 10_000) * 10_000;
}
