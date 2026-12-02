// Insight cards: things that need attention this month (a budget gone over or about to, a category far above its
// usual, two services doing the same job), each with the facts behind it ("why") and one next step. Pure functions over
// loaded data; they join the money-habit tips in buildTips.

import { cycleOf, cycleRange } from '@/lib/cycle';
import type { BudgetPlan, BudgetStatus, Category, CategoryMonth, Transaction } from '@/lib/types';
import { budgetsForMonth } from '@/lib/budget-plan';
import { formatMoney, formatWholeMoney } from '@/lib/format';
import { yearlyCostCents, type OutlookBill } from '@/features/analytics/recurring-outlook';
import type { Tip, TipAction } from './habits-model';
import { GROUP_LABEL, serviceGroup, type ServiceGroup } from './service-groups';

export type { CategoryMonth };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1];
const shortMonth = (ym: string) => monthName(ym).slice(0, 3);
/** Whole dollars, except an amount under a dollar keeps its cents ("$0.01", not "$0"). */
const amount = (cents: number, currency: string) => (Math.abs(cents) < 100 ? formatMoney(cents, currency) : formatWholeMoney(cents, currency));
/** "A", "A and B", "A, B and C". */
const listNames = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** The month `n` months before `ym`. */
function monthsBefore(ym: string, n: number): string {
  const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** The day "on pace" starts: before it, a few early purchases would make any month look heavy. */
export const PACE_FROM_DAY = 7;

/** How far over a budget is worth a card: $5, or 10% of a budget under $50 ("$0.97 over" is a price change, not a
 *  warning; $4 over a $10 budget is). */
const worthIt = (overCents: number, budgetCents: number) => overCents >= Math.min(500, Math.ceil(budgetCents / 10));

/** Where a category is headed by month end: its bill charges as they are (paid once a month), and only its everyday
 *  spending at the month's daily pace. The same rule as the "on pace" notification. */
export function paceCents(spentCents: number, billCents: number, day: number, daysInMonth: number): number {
  const billed = Math.min(Math.max(0, billCents), spentCents);
  return billed + Math.trunc(((spentCents - billed) * daysInMonth) / day);
}

/** Cards for budgets this month: over budget (from day 1), or on pace to go over (from day 7), when the overrun is worth
 *  it. Over cards come first, biggest overrun first, then on-pace cards by how far over they're headed. A category
 *  without a budget gets none. `spending` gives this month's bill charges per category. */
export function budgetCards(input: {
  budgets: BudgetStatus[];
  names: Map<number, string>;
  today: string;
  currency: string;
  spending?: CategoryMonth[];
  startDay?: number;
  /** For covering an overrun: each category's previous 2 complete months (most recent first), its usual month (for
   *  room before day 7), and the categories that roll leftovers over. */
  cover?: { past?: Map<number, { budgetCents: number; spentCents: number }[]>; usual?: Map<number, number>; rollovers?: Set<number> };
}): Tip[] {
  const { budgets, names, today, currency } = input;
  // This month, or this pay cycle with "Month starts on" (named by the month it starts in).
  const startDay = input.startDay ?? 1;
  const ym = cycleOf(today, startDay);
  const cycle = cycleRange(ym, startDay);
  const day = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${cycle.first}T00:00:00Z`)) / 86_400_000) + 1;
  const short = (d: string) => `${shortMonth(d.slice(0, 7))} ${Number(d.slice(8, 10))}`;
  // What bills charged this month: the month's spending on calendar months (as before), the status on a pay cycle.
  const calendar = new Map((input.spending ?? []).filter((r) => r.month === today.slice(0, 7)).map((r) => [r.categoryId, r.billCents]));
  const billedOf = (s: BudgetStatus) => (startDay === 1 ? (calendar.get(s.categoryId) ?? s.billCents ?? 0) : (s.billCents ?? 0));
  const $ = (c: number) => amount(c, currency);
  const over: { by: number; tip: Tip }[] = [];
  const pace: { by: number; tip: Tip }[] = [];
  for (const b of budgets) {
    if (b.budgetCents <= 0) continue;
    const name = names.get(b.categoryId) ?? 'A category';
    const action = { label: 'Review budget', to: 'category' as const, categoryId: b.categoryId, month: ym };
    const facts = [`Budget: ${$(b.budgetCents)} for ${monthName(ym)}`, `Spent: ${$(b.spentCents)} from ${short(cycle.first)} to today`];
    const projected = paceCents(b.spentCents, billedOf(b), day, cycle.days);
    if (b.spentCents > b.budgetCents) {
      const by = b.spentCents - b.budgetCents;
      if (!worthIt(by, b.budgetCents)) continue;
      const line = (s: BudgetStatus): CoverLine => ({ categoryId: s.categoryId, budgetCents: s.budgetCents, spentCents: s.spentCents, paceCents: paceCents(s.spentCents, billedOf(s), day, cycle.days), usualCents: input.cover?.usual?.get(s.categoryId) });
      const others = budgets.filter((o) => o.categoryId !== b.categoryId && o.budgetCents > 0).map(line);
      const c = coverFor({ over: line(b), overCents: by, others, past: input.cover?.past?.get(b.categoryId) ?? [], day });
      const budgetOf = new Map(budgets.map((o) => [o.categoryId, o.budgetCents]));
      const nameOf = (id: number) => names.get(id) ?? 'A category';
      const take = (from: number, label: string): TipAction => ({
        label,
        to: 'cover',
        changes: [
          { categoryId: b.categoryId, amountCents: b.budgetCents + by },
          { categoryId: from, amountCents: (budgetOf.get(from) ?? 0) - by },
        ],
        scope: 'thisMonth',
        month: ym,
        undoLabel: `Cover ${name} from ${nameOf(from)}`,
        done: `Took ${$(by)} from ${nameOf(from)} for ${name}.`,
      });
      const savings: TipAction = { label: 'Cover from savings', to: 'cover', changes: [{ categoryId: b.categoryId, amountCents: b.spentCents }], scope: 'thisMonth', month: ym, undoLabel: `Cover ${name} from savings`, done: `${name} is covered from savings for ${monthName(ym)}.` };
      const raise: TipAction | null = c.raise
        ? { label: `Set the budget to ${$(c.raise.toCents)}`, to: 'cover', changes: [{ categoryId: b.categoryId, amountCents: c.raise.toCents }], scope: 'fromNowOn', month: ym, undoLabel: `Set ${name} Budget to ${$(c.raise.toCents)}`, done: `${name}'s budget is ${$(c.raise.toCents)} from now on.` }
        : null;
      const p = c.primary;
      const detail =
        p.kind === 'raise'
          ? `It has gone over ${p.overMonths} of the last 3 months. You usually spend about ${$(p.toCents)}.`
          : p.kind === 'take'
            ? `${nameOf(p.fromCategoryId)} can spare ${$(p.roomCents)} this month.`
            : `No other budget has ${$(by)} left this month.`;
      const main = p.kind === 'raise' ? raise! : p.kind === 'take' ? take(p.fromCategoryId, `Take ${$(by)} from ${nameOf(p.fromCategoryId)}`) : savings;
      const next = monthsBefore(ym, -1);
      const why = [
        ...facts,
        ...(p.kind === 'take' ? [`Only budgets change, for ${monthName(ym)}: ${name} ${$(b.budgetCents + by)}, ${nameOf(p.fromCategoryId)} ${$((budgetOf.get(p.fromCategoryId) ?? 0) - by)}. No money moves.`] : []),
        ...(p.kind === 'raise'
          ? (() => {
              const past = input.cover?.past?.get(b.categoryId) ?? [];
              const wasOver = (m: { budgetCents: number; spentCents: number }) => m.budgetCents > 0 && m.spentCents > m.budgetCents && worthIt(m.spentCents - m.budgetCents, m.budgetCents);
              const months = past.map((m, i) => `${shortMonth(monthsBefore(ym, i + 1))} ${$(m.spentCents)}${wasOver(m) ? ' (over)' : ''}`).reverse();
              const pace = line(b).paceCents;
              const now = day >= PACE_FROM_DAY && pace > b.spentCents ? `about ${$(pace)} by ${short(cycle.last)}` : `${$(b.spentCents)} so far`;
              return [
                `Last 3 months: ${[...months, `${shortMonth(ym)} ${now} (over)`].join(' · ')}`,
                `Usual (the middle month), rounded up to $10: ${$(p.toCents)}. From now on, no money moves.`,
              ];
            })()
          : []),
        ...(p.kind === 'savings' ? [`This raises ${monthName(ym)}'s ${name} budget to ${$(b.spentCents)}. Move ${$(by)} from savings in your bank if you need to.`] : []),
        ...(input.cover?.rollovers?.has(b.categoryId) ? [`${name} rolls over: covering it now means nothing carries into ${monthName(next)}.`] : []),
      ];
      const otherWays = [...(raise ? [raise] : []), ...c.donors.map((d) => take(d.categoryId, `Take from ${nameOf(d.categoryId)} · can spare ${$(d.roomCents)}`)), savings, action];
      over.push({
        by,
        tip: { id: `over:${b.categoryId}:${ym}`, tone: 'info', title: `${name} is ${$(by)} over this month`, detail, value: by, why, action: main, otherWays },
      });
    } else if (day >= PACE_FROM_DAY && projected > b.budgetCents && worthIt(projected - b.budgetCents, b.budgetCents)) {
      const end = short(cycle.last);
      pace.push({
        by: projected - b.budgetCents,
        tip: {
          id: `pace:${b.categoryId}:${ym}`,
          tone: 'warn',
          title: `${name} is on pace to go over budget`,
          detail: `${$(b.spentCents)} of ${$(b.budgetCents)} spent; at this pace about ${$(projected)} by ${end}.`,
          value: projected,
          why: [...facts, `${day} of ${cycle.days} days gone`, `At this pace: about ${$(projected)} by ${end}`],
          action,
        },
      });
    }
  }
  const byOverrun = (a: { by: number }, z: { by: number }) => z.by - a.by;
  return [...over.sort(byOverrun), ...pace.sort(byOverrun)].map((x) => x.tip);
}

/** A budget this month, for working out a cover: what it's heading to (`paceCents`, from day 7) or, earlier in the
 *  month, its usual month (`usualCents`, the middle of its recent months). */
export interface CoverLine {
  categoryId: number;
  budgetCents: number;
  spentCents: number;
  paceCents: number;
  usualCents?: number;
}

/** How to cover an overrun: take it from another budget, cover it from savings, or (over again) raise the budget. */
export type Cover = { kind: 'take'; fromCategoryId: number; roomCents: number } | { kind: 'savings' } | { kind: 'raise'; toCents: number; overMonths: number };

/** What a budget can give this month without going over itself: its budget less where it's heading (its pace from
 *  day 7, its usual month before then), never less than what's spent. */
function roomCents(l: CoverLine, day: number): number {
  const heading = day >= PACE_FROM_DAY ? l.paceCents : (l.usualCents ?? 0);
  return l.budgetCents - Math.max(l.spentCents, heading);
}

/** How to cover an overrun this month. The budget with the most room first (every one that can cover it in `donors`),
 *  else savings; when the category also went over in one of the previous 2 complete months (`past`), raise its budget
 *  to the middle of those 3 months (this one where it's heading), rounded up to $10, if that's above the budget. */
export function coverFor(input: { over: CoverLine; overCents: number; others: CoverLine[]; past: { budgetCents: number; spentCents: number }[]; day: number }): {
  primary: Cover;
  donors: { categoryId: number; roomCents: number }[];
  raise?: { toCents: number; overMonths: number };
} {
  const { over, overCents, others, past, day } = input;
  const donors = others
    .map((l) => ({ categoryId: l.categoryId, roomCents: roomCents(l, day) }))
    .filter((d) => d.roomCents >= overCents)
    .sort((a, z) => z.roomCents - a.roomCents);
  const overBefore = past.filter((m) => m.budgetCents > 0 && m.spentCents > m.budgetCents && worthIt(m.spentCents - m.budgetCents, m.budgetCents)).length;
  const now = day >= PACE_FROM_DAY ? Math.max(over.spentCents, over.paceCents) : over.spentCents;
  const toCents = Math.ceil(median([...past.map((m) => m.spentCents), now]) / 1000) * 1000;
  const raise = overBefore > 0 && toCents > over.budgetCents ? { toCents, overMonths: overBefore + 1 } : undefined;
  const primary: Cover = raise ? { kind: 'raise', ...raise } : donors.length ? { kind: 'take', fromCategoryId: donors[0].categoryId, roomCents: donors[0].roomCents } : { kind: 'savings' };
  return { primary, donors, ...(raise && { raise }) };
}

/** What covering an overrun needs from past months: each category's previous 2 months (most recent first) with that
 *  month's budget and spending, its usual month (the middle of its last 6 complete months, from 3), and the categories
 *  that roll over. On a pay cycle, past spending is summed from transactions by cycle. */
export function coverHistory(input: {
  plan: BudgetPlan;
  categories: Category[];
  spending: CategoryMonth[];
  /** This month (or pay cycle), 'YYYY-MM'. */
  month: string;
  startDay: number;
  rows: Pick<Transaction, 'postedOn' | 'amountCents' | 'categoryId' | 'txType'>[];
}) {
  const { plan, categories, spending, month, startDay, rows } = input;
  const months = [monthsBefore(month, 1), monthsBefore(month, 2)];
  const spentIn = new Map<string, number>();
  if (startDay === 1) for (const r of spending) spentIn.set(`${r.categoryId}:${r.month}`, r.cents);
  else
    for (const m of months) {
      const { first, last } = cycleRange(m, startDay);
      for (const r of rows) {
        if (r.txType !== 'regular' || r.categoryId == null || r.postedOn < first || r.postedOn > last) continue;
        const key = `${r.categoryId}:${m}`;
        spentIn.set(key, (spentIn.get(key) ?? 0) - r.amountCents);
      }
    }
  const budgetsIn = months.map((m) => new Map(budgetsForMonth(plan, categories, m).categories.map((c) => [c.id, c.budgetCents ?? 0])));
  const past = new Map<number, { budgetCents: number; spentCents: number }[]>();
  const usual = new Map<number, number>();
  for (const c of categories) {
    past.set(c.id, months.map((m, i) => ({ budgetCents: budgetsIn[i].get(c.id) ?? 0, spentCents: spentIn.get(`${c.id}:${m}`) ?? 0 })));
    const recent = spending
      .filter((r) => r.categoryId === c.id && r.month < month && r.month >= monthsBefore(month, USUAL_MONTHS) && r.cents > 0)
      .map((r) => r.cents);
    if (recent.length >= USUAL_MIN) usual.set(c.id, median(recent));
  }
  return { past, usual, rollovers: new Set(plan.rollovers.map((r) => r.categoryId)) };
}

/** How many complete months before this one count toward "usual", and how many of them need spending. */
const USUAL_MONTHS = 6;
const USUAL_MIN = 3;

/** The middle of the amounts; for an even count, halfway between the two middle ones. */
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** A watched spending category already above its usual whole month: the median of the months it had spending in among
 *  the last 6 complete ones (at least 3 needed), by at least 50% and at least $50. Biggest jump first. */
export function unusualCards(input: {
  spending: CategoryMonth[];
  categories: Pick<Category, 'id' | 'name' | 'kind' | 'excluded'>[];
  unwatched: Set<number>;
  currentMonth: string;
  currency: string;
  /** Categories that already have a card (a budget one): one card per category. */
  skip?: Set<number>;
}): Tip[] {
  const { spending, categories, unwatched, currentMonth: ym, currency } = input;
  const $ = (c: number) => amount(c, currency);
  const window = Array.from({ length: USUAL_MONTHS }, (_, i) => monthsBefore(ym, USUAL_MONTHS - i));
  const out: { jump: number; tip: Tip }[] = [];
  for (const c of categories) {
    if (c.kind !== 'expense' || c.excluded || unwatched.has(c.id) || input.skip?.has(c.id)) continue;
    const mine = spending.filter((r) => r.categoryId === c.id);
    const now = mine.find((r) => r.month === ym);
    const past = window.map((m) => mine.find((r) => r.month === m)).filter((r): r is CategoryMonth => !!r && r.cents > 0);
    if (!now || past.length < USUAL_MIN) continue;
    const usual = median(past.map((r) => r.cents));
    if (now.cents * 2 < usual * 3 || now.cents < usual + 5000) continue;
    out.push({
      jump: now.cents - usual,
      tip: {
        id: `unusual:${c.id}:${ym}`,
        tone: 'warn',
        title: `${c.name} is higher than usual`,
        detail: `${$(now.cents)} so far this month; usually about ${$(usual)} for a whole month.`,
        value: now.cents,
        why: [
          `Last ${USUAL_MONTHS} months: ${window.map((m) => `${shortMonth(m)} ${$(mine.find((r) => r.month === m)?.cents ?? 0)}`).join(' · ')}`,
          `Usual (the middle month): ${$(usual)}`,
          `This month so far: ${$(now.cents)} in ${now.count} ${now.count === 1 ? 'transaction' : 'transactions'}`,
        ],
        action: { label: `Show the ${now.count} ${now.count === 1 ? 'transaction' : 'transactions'}`, to: 'transactions', categoryId: c.id, month: ym },
        watch: { categoryId: c.id, name: c.name },
      },
    });
  }
  return out.sort((a, z) => z.jump - a.jump).map((x) => x.tip);
}

/** Two or more active bills that cost something (after credits) in the same kind of service. Costliest group first. */
export function overlapCards(input: { bills: OutlookBill[]; currency: string }): Tip[] {
  const $ = (c: number) => amount(c, input.currency);
  const groups = new Map<ServiceGroup, { name: string; yearly: number }[]>();
  for (const b of input.bills) {
    if (b.state !== 'active') continue;
    const yearly = yearlyCostCents(b);
    const group = serviceGroup(b.name);
    if (yearly <= 0 || !group) continue;
    groups.set(group, [...(groups.get(group) ?? []), { name: b.name, yearly }]);
  }
  const out: Tip[] = [];
  for (const [group, bills] of groups) {
    if (bills.length < 2) continue;
    const total = bills.reduce((s, b) => s + b.yearly, 0);
    out.push({
      id: `overlap:${group}`,
      tone: 'warn',
      title: `You pay for ${bills.length} ${GROUP_LABEL[group]} services`,
      detail: `${listNames(bills.map((b) => b.name))}, ${$(total)} a year together.`,
      value: total,
      why: bills.map((b) => `${b.name}: ${$(b.yearly)} a year`),
      action: { label: 'Review in Recurrings', to: 'recurrings' },
    });
  }
  return out.sort((a, z) => z.value - a.value);
}
