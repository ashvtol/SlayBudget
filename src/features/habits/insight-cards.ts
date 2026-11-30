// Insight cards: things that need attention this month (a budget gone over or about to, a category far above its
// usual, two services doing the same job), each with the facts behind it ("why") and one next step. Pure functions over
// loaded data; they join the money-habit tips in buildTips.

import { cycleOf, cycleRange } from '@/lib/cycle';
import type { BudgetStatus, Category, CategoryMonth } from '@/lib/types';
import { formatMoney, formatWholeMoney } from '@/lib/format';
import { yearlyCostCents, type OutlookBill } from '@/features/analytics/recurring-outlook';
import type { Tip } from './habits-model';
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
export function budgetCards(input: { budgets: BudgetStatus[]; names: Map<number, string>; today: string; currency: string; spending?: CategoryMonth[]; startDay?: number }): Tip[] {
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
      over.push({
        by,
        tip: { id: `over:${b.categoryId}:${ym}`, tone: 'warn', title: `${name} is ${$(by)} over budget`, detail: `${$(b.spentCents)} spent of ${$(b.budgetCents)} for ${monthName(ym)}.`, value: by, why: facts, action },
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
