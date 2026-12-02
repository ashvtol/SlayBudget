// Projected month-end (spec/SPEC-projected-month-end.md): where this month is heading. Spent so far + bills still due +
// everyday spending for the days left. Everyday spending runs at this month's daily pace from day 7, the same rule as
// the "on pace to go over budget" card (`paceCents`); on days 1 to 6, at your usual month.

import type { Category, Transaction } from '@/lib/types';
import { formatWholeMoney } from '@/lib/format';
import { cycleOf, cycleRange } from '@/lib/cycle';
import { isRegular, spendOf } from '@/lib/tx-type';
import { displayCurrency } from '@/features/currency/currency-store';
import { PACE_FROM_DAY, paceCents } from '@/features/habits/insight-cards';

export interface MonthProjection {
  /** Where the month is heading: bills (paid, due and set aside) + everyday spending at the month's end. */
  endCents: number;
  /** Everyday spending (not bills) at the month's end: what the chart's line heads to. */
  everydayEndCents: number;
  /** This month's pace (day 7 on), or your usual month (days 1 to 6). */
  from: 'pace' | 'usual';
  /** The estimate's cumulative everyday spending from today to the month's last day (today first). */
  path: number[];
}

/** Below this share of the budget left at the end, the words turn amber. */
const CLOSE_SHARE = 0.05;

export function projectMonth(input: {
  /** Cumulative everyday spending through each day so far (the Dashboard's line). */
  daily: number[];
  daysInMonth: number;
  /** This month's bills: charged, still due, and the shares set aside (the Dashboard's bills total). */
  billsCents: number;
  /** Your usual month's everyday spending (`usualEveryday`), or null with under 3 months of history. */
  usualEverydayCents: number | null;
}): MonthProjection | null {
  const { daily, daysInMonth, billsCents } = input;
  const day = daily.length;
  if (day === 0) return null;
  const spent = daily[day - 1];
  let everydayEndCents: number;
  let from: MonthProjection['from'];
  if (day >= PACE_FROM_DAY) {
    everydayEndCents = paceCents(spent, 0, day, daysInMonth);
    from = 'pace';
  } else if (input.usualEverydayCents != null) {
    everydayEndCents = spent + Math.round((input.usualEverydayCents * (daysInMonth - day)) / daysInMonth);
    from = 'usual';
  } else return null;
  const steps = daysInMonth - day;
  const path = Array.from({ length: steps + 1 }, (_, i) => Math.round(spent + ((everydayEndCents - spent) * i) / Math.max(1, steps)));
  return { endCents: billsCents + everydayEndCents, everydayEndCents, from, path };
}

/** Cash flow's current month in real money: spent so far + bills still due + the rest of the everyday estimate. (The
 *  Dashboard counts a bill spread over the year by its share; Cash flow shows money as it moves, so by its charge.) */
export function projectedSpend(month: { spentCents: number; dueBills: { cents: number }[] }, p: MonthProjection): number {
  const due = month.dueBills.reduce((sum, b) => sum + b.cents, 0);
  return month.spentCents + due + (p.everydayEndCents - p.path[0]);
}

/** "On track to end around $4,450 · about $237 under budget": green under, amber within 5%, red over. */
export function projectionLine(
  p: MonthProjection,
  budgetCents: number,
  fmt: (cents: number) => string = (c) => formatWholeMoney(c, displayCurrency()),
): { text: string; tone: 'pos' | 'warn' | 'neg' | 'muted' } {
  const based = p.from === 'usual' ? ', based on your usual month' : '';
  if (budgetCents <= 0) return { text: `On track to spend around ${fmt(p.endCents)} this month${based}`, tone: 'muted' };
  const left = budgetCents - p.endCents;
  const tone = left < 0 ? 'neg' : left <= budgetCents * CLOSE_SHARE ? 'warn' : 'pos';
  return { text: `On track to end around ${fmt(p.endCents)} · about ${fmt(Math.abs(left))} ${left < 0 ? 'over' : 'under'} budget${based}`, tone };
}

/** Your usual month's everyday spending (not bills): each category's middle month over your last 6 complete months,
 *  added up, so a trip or a wedding in two of six months counts nothing toward a usual month; null with fewer than 3
 *  months of spending. */
export function usualEveryday(transactions: Transaction[], categories: Category[], currentMonth: string, startDay: number): number | null {
  const excluded = new Set(categories.filter((c) => c.excluded).map((c) => c.id));
  const first = cycleRange(shift(currentMonth, -6), startDay).first;
  const end = cycleRange(currentMonth, startDay).first;
  const byCategory = new Map<string, Map<string, number>>();
  const months = new Map<string, number>();
  for (const t of transactions) {
    if (t.postedOn < first || t.postedOn >= end || !isRegular(t) || t.recurringId != null) continue;
    if (t.categoryId != null && excluded.has(t.categoryId)) continue;
    const month = cycleOf(t.postedOn, startDay);
    const cat = String(t.categoryId ?? 'none');
    const per = byCategory.get(cat) ?? new Map<string, number>();
    per.set(month, (per.get(month) ?? 0) + spendOf(t));
    byCategory.set(cat, per);
    months.set(month, (months.get(month) ?? 0) + spendOf(t));
  }
  const history = [...months].filter(([, cents]) => cents > 0).map(([m]) => m);
  if (history.length < 3) return null;
  let total = 0;
  for (const per of byCategory.values()) total += median(history.map((m) => per.get(m) ?? 0));
  return Math.round(total);
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length / 2;
  return s.length % 2 ? s[Math.floor(mid)] : (s[mid - 1] + s[mid]) / 2;
}

function shift(key: string, months: number): string {
  const [y, m] = key.split('-').map(Number);
  const n = y * 12 + (m - 1) + months;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
}
