import { budgetTotalCents } from './plan';
import { incomeOf, isRegular, spendOf } from '@/lib/tx-type';
// Everything the Copilot-style dashboard shows, computed from this month's and
// last month's transactions. Pure so it can be tested without the UI.

import type { BudgetPlan, Category, CategoryGroup, Recurring, Transaction } from '@/lib/types';
import { budgetsForMonth } from '@/lib/budget-plan';
import { dueCharges, stillDue } from '@/lib/recurring-due';
import { catchUpCents, inCycles, isSpread, monthlyShareCents, setAsideBill } from './set-aside';
import { cycleOf, cycleRange } from '@/lib/cycle';
import { displayName } from './recurrings-model';

/** A bill that isn't monthly, as Free to spend sets it aside this month. */
export interface SetAsideItem {
  name: string;
  /** Its share this month. */
  cents: number;
  /** The part of a charge that came early and wasn't set aside before it. */
  catchUpCents: number;
  /** When it's due next (YYYY-MM-DD). */
  due: string;
}

/** A bill in this month's total: what it adds and its date (charged, or due). */
export interface BillItem {
  name: string;
  cents: number;
  on: string;
}

export interface TopChild {
  category: Category;
  spentCents: number;
  budgetCents: number | null;
}

export interface TopGroup {
  group: CategoryGroup;
  spentCents: number;
  budgetCents: number | null;
  children: TopChild[];
}

export interface DashboardModel {
  /**
   * Copilot's "Free to spend": this month's recurring bills (paid or still due) are set aside, and
   * `daily` is the cumulative spend outside them, measured against what's left of the budget.
   */
  month: {
    spentCents: number;
    budgetCents: number;
    leftCents: number;
    daily: number[];
    daysInMonth: number;
    /** The month's first day (the 1st, or payday with "Month starts on"). */
    firstDay: string;
    billsCents: number;
    freeBudgetCents: number;
    freeLeftCents: number;
    /** Bills that aren't monthly, spread: what each sets aside this month, biggest first (empty when not spread). */
    setAside: SetAsideItem[];
    /** Bills already charged this month (by their latest charge), and those still due before it ends (by due date). */
    paidBills: BillItem[];
    dueBills: BillItem[];
  };
  net: { incomeCents: number; spendCents: number; netCents: number; previousNetCents: number; previousLabel: string };
  topCategories: TopGroup[];
  upcoming: Recurring[];
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function buildDashboard(input: {
  transactions: Transaction[];
  categories: Category[];
  groups: CategoryGroup[];
  recurring: Recurring[];
  today: string;
  /** Month overrides and shared group budgets; absent means defaults only. */
  plan?: BudgetPlan;
  /** "Spread bills that aren't monthly over the year": their shares are set aside instead of their charges. */
  spread?: boolean;
  /** "Month starts on": the month runs from this day to the day before it next month. 1 (the default) is the
   *  calendar month. */
  startDay?: number;
}): DashboardModel {
  const { transactions, groups, recurring, today } = input;
  const startDay = input.startDay ?? 1;
  const thisMonthKey = cycleOf(today, startDay);
  const { first: monthStart, last: monthEnd, days: daysInMonth } = cycleRange(thisMonthKey, startDay);
  const dayIndex = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${monthStart}T00:00:00Z`)) / 86_400_000);
  const dayOfMonth = dayIndex(today) + 1;
  const month = budgetsForMonth(input.plan ?? { months: [], groups: [], rollovers: [] }, input.categories, thisMonthKey);
  const categories = month.categories;

  const excluded = new Set(categories.filter((c) => c.excluded).map((c) => c.id));
  const counted = transactions.filter((t) => t.categoryId == null || !excluded.has(t.categoryId));
  const thisMonth = counted.filter((t) => t.postedOn >= monthStart && t.postedOn <= today);

  // Bills that aren't monthly (active ones), when spread: each sets aside its share, and a charge that came early
  // catches up, instead of the charge counting in the month it lands.
  const spreadBills = input.spread
    ? recurring.flatMap((r) => {
        const b = setAsideBill(r);
        return b && b.status === 'active' && isSpread(b.cadence) ? [{ r, b, c: inCycles(b, startDay), id: r.saved!.id }] : [];
      })
    : [];
  const spreadIds = new Set(spreadBills.map((x) => x.id));
  // What each spread bill really charged this month, after its credit.
  const chargedOf = (id: number) => {
    const spent = thisMonth.filter((t) => t.recurringId === id).reduce((s, t) => s + spendOf(t), 0);
    return spent > 0 ? Math.max(0, spent - (recurring.find((r) => r.saved?.id === id)?.creditCents ?? 0)) : undefined;
  };
  const setAside: SetAsideItem[] = spreadBills
    .map(({ r, b, c, id }) => ({ name: displayName(r), cents: monthlyShareCents(c, thisMonthKey), catchUpCents: catchUpCents(c, thisMonthKey, chargedOf(id)), due: b.dueOn ?? r.nextDate }))
    .filter((i) => i.cents + i.catchUpCents > 0)
    .sort((a, b) => b.cents + b.catchUpCents - (a.cents + a.catchUpCents) || a.name.localeCompare(b.name));

  // Monthly spending: cumulative money out per day, leaving out recurring bills.
  const perDay = new Array<number>(dayOfMonth).fill(0);
  let income = 0;
  let paidBills = 0;
  let spreadPaid = 0;
  for (const t of thisMonth) {
    if (t.recurringId != null && spreadIds.has(t.recurringId)) spreadPaid += spendOf(t);
    else if (t.recurringId != null) paidBills += spendOf(t);
    else perDay[dayIndex(t.postedOn)] += spendOf(t);
    income += incomeOf(t);
  }
  // Each bill behind the total: paid this month (by its transactions) and still due before the month ends.
  const paidList = new Map<number, BillItem>();
  for (const t of thisMonth) {
    if (t.recurringId == null || spreadIds.has(t.recurringId)) continue;
    const r = recurring.find((x) => x.saved?.id === t.recurringId);
    const item = paidList.get(t.recurringId) ?? { name: r ? displayName(r) : t.merchant, cents: 0, on: t.postedOn };
    item.cents += spendOf(t);
    if (t.postedOn > item.on) item.on = t.postedOn;
    paidList.set(t.recurringId, item);
  }
  const dueList: BillItem[] = recurring
    .filter((r) => r.saved?.status !== 'paused' && r.saved?.status !== 'archived' && !(r.saved && spreadIds.has(r.saved.id)))
    .map((r) => ({ name: displayName(r), cents: dueCharges(r, today, monthEnd) * Math.abs(r.typicalAmountCents), on: r.nextDate }))
    .filter((b) => b.cents > 0)
    .sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name));
  const dueBills = dueList.reduce((s, b) => s + b.cents, 0);
  const billsCents = paidBills + dueBills + setAside.reduce((s, i) => s + i.cents + i.catchUpCents, 0);
  const daily: number[] = [];
  perDay.reduce((acc, v) => {
    daily.push(acc + v);
    return acc + v;
  }, 0);
  const flexibleSpent = daily[daily.length - 1] ?? 0;
  // Money really spent: a spread bill's charge counts as spent, whatever is set aside for it.
  const spentCents = flexibleSpent + paidBills + spreadPaid;
  const counting = categories.filter((c) => !c.excluded && !c.archived && c.kind === 'expense');
  const budgetCents = budgetTotalCents(month);

  // Net vs the same days of last month (of the previous cycle, on a pay cycle).
  const [ky, km] = thisMonthKey.split('-').map(Number);
  const prevRange = cycleRange(km === 1 ? `${ky - 1}-12` : `${ky}-${pad(km - 1)}`, startDay);
  const prevStart = prevRange.first;
  const prevEnd = [addDays(prevStart, dayOfMonth - 1), prevRange.last].sort()[0];
  const previousNetCents = counted
    .filter((t) => t.postedOn >= prevStart && t.postedOn <= prevEnd)
    .reduce((s, t) => s + t.amountCents, 0);
  const short = (day: string) => `${SHORT_MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

  // Top categories: this month's spend by group, with budgeted categories kept even at zero.
  const spentBy = new Map<number, number>();
  for (const t of thisMonth) {
    if (isRegular(t) && t.categoryId != null) spentBy.set(t.categoryId, (spentBy.get(t.categoryId) ?? 0) + spendOf(t));
  }
  const topCategories: TopGroup[] = [];
  for (const group of groups) {
    const children = counting
      .filter((c) => c.groupId === group.id)
      .map((category) => ({ category, spentCents: spentBy.get(category.id) ?? 0, budgetCents: category.budgetCents }))
      .filter((c) => c.spentCents > 0 || (c.budgetCents ?? 0) > 0)
      .sort((a, b) => b.spentCents - a.spentCents);
    if (children.length === 0) continue;
    const budgets = children.filter((c) => c.budgetCents != null);
    topCategories.push({
      group,
      spentCents: children.reduce((s, c) => s + c.spentCents, 0),
      budgetCents: month.sharedGroups.has(group.id) ? (month.groupBudgets.get(group.id) ?? null) : budgets.length ? budgets.reduce((s, c) => s + (c.budgetCents as number), 0) : null,
      children,
    });
  }
  topCategories.sort((a, b) => b.spentCents - a.spentCents || a.group.sortOrder - b.group.sortOrder);

  const horizon = addDays(today, 14);
  const upcoming = recurring
    .filter((r) => r.categoryId == null || !excluded.has(r.categoryId))
    .filter((r) => stillDue(r) && r.nextDate >= today && r.nextDate <= horizon)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate));

  return {
    month: {
      spentCents,
      budgetCents,
      leftCents: budgetCents - spentCents,
      daily,
      daysInMonth,
      firstDay: monthStart,
      billsCents,
      freeBudgetCents: Math.max(0, budgetCents - billsCents),
      freeLeftCents: Math.max(0, budgetCents - billsCents) - flexibleSpent,
      setAside,
      paidBills: [...paidList.values()].filter((b) => b.cents !== 0).sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name)),
      dueBills: dueList,
    },
    net: {
      incomeCents: income,
      spendCents: spentCents,
      netCents: income - spentCents,
      previousNetCents,
      previousLabel: `${short(prevStart)} - ${short(prevEnd)}, ${prevEnd.slice(0, 4)}`,
    },
    topCategories,
    upcoming,
  };
}

/** "Bills $430 this month, including $50 set aside for Car insurance (due Mar)": why Free to spend sets aside what it
 *  does, naming the biggest spread bill and counting the others; null when nothing is spread. */
export function billsLine(items: SetAsideItem[], today: string, fmt: (cents: number) => string): string | null {
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => b.cents + b.catchUpCents - (a.cents + a.catchUpCents));
  const top = sorted[0];
  const shares = items.reduce((s, i) => s + i.cents, 0);
  const others = items.length - 1;
  let line = `Bills include ${fmt(shares)} set aside for ${top.name} (due ${dueLabel(top.due, today)})`;
  if (others > 0) line += ` and ${others} other${others === 1 ? '' : 's'}`;
  const catching = items.filter((i) => i.catchUpCents > 0);
  const caught = catching.reduce((s, i) => s + i.catchUpCents, 0);
  if (catching.length === 1) line += ` and ${fmt(caught)} not yet set aside for ${catching[0] === top ? 'it' : catching[0].name}`;
  else if (catching.length > 1) line += ` and ${fmt(caught)} not yet set aside`;
  return `${line}.`;
}

/** How "left" adds up: "$4,687 budgeted − $2,912 bills − $47 spent" (spent: outside bills). */
export function spendingSum(
  m: { budgetCents: number; billsCents: number; freeBudgetCents: number; freeLeftCents: number },
  fmt: (cents: number) => string,
): string {
  const spent = m.freeBudgetCents - m.freeLeftCents;
  if (m.billsCents > m.budgetCents) return `Bills (${fmt(m.billsCents)}) are more than the ${fmt(m.budgetCents)} budgeted · ${fmt(spent)} spent`;
  return [`${fmt(m.budgetCents)} budgeted`, m.billsCents > 0 ? `${fmt(m.billsCents)} bills` : '', `${fmt(spent)} spent`].filter(Boolean).join(' − ');
}

/** "Mar", or "Feb 2028" when it's more than a year away. */
export function dueLabel(due: string, today: string): string {
  const mon = SHORT_MONTHS[Number(due.slice(5, 7)) - 1];
  const yearOn = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  return due > yearOn ? `${mon} ${due.slice(0, 4)}` : mon;
}
