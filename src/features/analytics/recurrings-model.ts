// Everything the Copilot-style Recurrings screen shows: this month vs future
// bills, what is left to pay, and per-bill rules, timeline and history.

import type { PriceCheck, Recurring, Transaction } from '@/lib/types';
import { cleanMerchant } from '@/lib/merchant';
import { countsOn } from '@/lib/analytics';
import { pairAcrossBills, suggestPayback, type PaybackSuggestion } from '@/features/recurrings/bill-credits';
import { trendFrom, type SpendTrend } from './spend-trend';
import { buildOutlook, type Outlook, type OutlookBill } from './recurring-outlook';
import { isEnded, isSpread, monthlyShareCents, paymentsLeft, savedByNowCents, setAsideBill } from './set-aside';

export type MonthState = 'paid' | 'missed' | 'upcoming' | 'none';

export interface RecurringItem {
  /** Stable key: the saved bill's id, or the merchant for a detected one. */
  key: string;
  recurring: Recurring;
  /** The charge date this month (paid or expected), or the next date for future bills. */
  date: string;
  paid: boolean;
  charges: Transaction[];
  rules: { name: string; minCents: number; maxCents: number; cadence: string; day: number | null };
  timeline: { month: string; state: MonthState }[];
  years: { year: number; spendCents: number; avgChargeCents: number; creditedCents: number }[];
  lastSourceId: number | null;
  /** Credits that paid charges back: charge id to credit (bills "paid back by" a credit). */
  credits: Map<number, Transaction>;
  /** Whether its latest charge came back in full, in part, or not at all (null: not paid back). */
  credited: 'full' | 'partial' | null;
  /** Due after the newest statement from its account: not seen yet because it isn't imported yet. */
  waiting: boolean;
  /** Not seen yet: its account's statements go past the due day (and the days a charge takes to post) without it. */
  late: boolean;
  /** How far the statements from its account go (YYYY-MM-DD). */
  statementsTo: string;
  /** A bill that isn't monthly: what it sets aside this month and about what should be saved toward it by now. */
  setAside: { shareCents: number; savedByNowCents: number } | null;
  /** Payments still to come through its end date ("· 9 left"); null for a bill with no end. */
  left: number | null;
  /** Past its last payment (or a one-time bill past its due date). */
  ended: boolean;
  /** A saved bill none of whose charges has come in yet. */
  notChargedYet: boolean;
}

export type RecurringTrend = SpendTrend;

export interface RecurringsModel {
  summary: { leftToPayCents: number; paidCents: number };
  /** What bills cost, after credits: each of the last 12 months, and this month and year against the last. */
  trend: RecurringTrend;
  thisMonth: RecurringItem[];
  future: RecurringItem[];
  /** Expected before this month but never charged: stopped, or the data ends early. */
  stale: RecurringItem[];
  paused: RecurringItem[];
  archived: RecurringItem[];
  /** The newest transaction's day when the statements end before this month began (import newer ones), else null. */
  statementsEndOn: string | null;
  /** The next 30 days of bills and what they all cost a month and a year, after credits, and what bills that aren't
   *  monthly set aside each month. */
  outlook: Outlook & { setAsideCents: number };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CADENCE: Record<Recurring['cadence'], string> = {
  weekly: 'every week',
  biweekly: 'every 2 weeks',
  monthly: 'every month',
  quarterly: 'every quarter',
  yearly: 'every year',
  biennial: 'every 2 years',
  triennial: 'every 3 years',
  quadrennial: 'every 4 years',
  once: 'once',
};
const pad = (n: number) => String(n).padStart(2, '0');

/** A bill's display name: the user's name, or (for automatically named bills, whose name is
 *  just the merchant key) the cleaned merchant ("wsdot goodtogo" shows as "Good To Go"). */
export function displayName(r: Recurring): string {
  const s = r.saved;
  if (!s) return cleanMerchant(r.merchant);
  return s.name.trim().toLowerCase() === s.pattern.trim().toLowerCase() ? cleanMerchant(r.merchant) : s.name;
}

/** "Nov 1st", "Nov 22nd". */
export function ordinalDay(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  const teen = d % 100 >= 11 && d % 100 <= 13;
  const suffix = teen ? 'th' : d % 10 === 1 ? 'st' : d % 10 === 2 ? 'nd' : d % 10 === 3 ? 'rd' : 'th';
  return `${MONTHS[m - 1]} ${d}${suffix}`;
}

export function buildRecurrings(input: {
  recurring: Recurring[];
  transactions: Transaction[];
  today: string;
  /** Categories excluded from totals (card payments, transfers): not bills. */
  excludedCategoryIds?: Set<number>;
}): RecurringsModel {
  const { transactions, today } = input;
  const excluded = input.excludedCategoryIds ?? new Set<number>();
  const recurring = input.recurring.filter((r) => r.categoryId == null || !excluded.has(r.categoryId));
  const [y, m] = today.split('-').map(Number);
  const thisMonthKey = `${y}-${pad(m)}`;
  const frequent = (r: Recurring) => r.cadence === 'weekly' || r.cadence === 'biweekly' || r.cadence === 'monthly';

  const chargesOf = (r: Recurring) =>
    transactions
      .filter((t) => (r.saved ? t.recurringId === r.saved.id : t.merchant === r.merchant) && t.amountCents < 0 && t.postedOn <= today)
      .sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.id - a.id);
  // Credits are paired across every bill at once, so one shared by several bills counts for one charge only.
  const paidBack = pairAcrossBills(
    recurring.flatMap((r) => (r.saved?.paidBackBy?.length ? [{ id: r.saved.id, names: r.saved.paidBackBy, charges: chargesOf(r) }] : [])),
    transactions.filter((t) => t.amountCents > 0 && t.postedOn <= today),
  );

  // How far each account's statements go: a bill due after that can't have been seen yet.
  const seenUpTo = new Map<number, string>();
  let newest: string | null = null;
  for (const t of transactions) {
    if (t.postedOn > today) continue;
    if ((seenUpTo.get(t.sourceId) ?? '') < t.postedOn) seenUpTo.set(t.sourceId, t.postedOn);
    if (newest == null || newest < t.postedOn) newest = t.postedOn;
  }
  // Charges post a few days after their due date.
  const POSTING_DAYS = 3;
  const plusDays = (day: string, n: number) => {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  const allItems: RecurringItem[] = recurring.map((r) => {
    const charges = chargesOf(r);
    // A charge counts in the month it's for: rent paid Oct 31 for November is November's.
    const paidThisMonth = charges.find((t) => countsOn(t).startsWith(thisMonthKey));
    const credits = new Map(charges.flatMap((c) => (paidBack.has(c.id) ? [[c.id, paidBack.get(c.id)!] as const] : [])));
    const backOn = (t: Transaction) => credits.get(t.id)?.amountCents ?? 0;
    const latestBack = charges[0] ? backOn(charges[0]) : 0;
    const credited: RecurringItem['credited'] =
      credits.size === 0 ? null : latestBack >= -(charges[0]?.amountCents ?? 0) ? 'full' : latestBack > 0 ? 'partial' : null;
    const months = new Set(charges.map((t) => countsOn(t).slice(0, 7)));
    const firstMonth = charges.length ? countsOn(charges[charges.length - 1]).slice(0, 7) : null;
    const lastMonth = charges.length ? countsOn(charges[0]).slice(0, 7) : null;
    // Stopped: expected before this month and never charged since.
    const stopped = !paidThisMonth && r.nextDate < `${thisMonthKey}-01`;

    const timeline = Array.from({ length: 12 }, (_, i) => {
      const month = `${y}-${pad(i + 1)}`;
      let state: MonthState = 'none';
      if (months.has(month)) state = 'paid';
      else if (stopped) {
        // Only gaps inside the span it was active count as missed.
        if (frequent(r) && firstMonth != null && lastMonth != null && month > firstMonth && month < lastMonth) state = 'missed';
      } else if (frequent(r) && month >= thisMonthKey) state = 'upcoming';
      else if (!frequent(r) && r.nextDate.startsWith(month)) state = 'upcoming';
      else if (frequent(r) && firstMonth != null && month > firstMonth) state = 'missed';
      return { month, state };
    });

    const years = [y, y - 1].map((year) => {
      const inYear = charges.filter((t) => countsOn(t).startsWith(String(year)));
      const spendCents = inYear.reduce((s, t) => s - t.amountCents, 0);
      const creditedCents = inYear.reduce((s, t) => s + backOn(t), 0);
      return { year, spendCents, avgChargeCents: inYear.length ? Math.round(spendCents / inYear.length) : 0, creditedCents };
    });

    const date = paidThisMonth?.postedOn ?? r.nextDate;
    const coveredTo = (charges[0] ? seenUpTo.get(charges[0].sourceId) : undefined) ?? newest ?? today;
    const waiting = paidThisMonth == null && plusDays(date, POSTING_DAYS) > coveredTo;

    // Set-aside, from the bill's own credit (paired across bills, as everywhere on this screen).
    const sa = setAsideBill(r);
    const b = sa && { ...sa, chargeCents: Math.max(0, Math.abs(r.typicalAmountCents) - latestBack) };
    const ended = b != null && isEnded(b, today);
    const setAside =
      b && b.status === 'active' && !ended && isSpread(b.cadence)
        ? { shareCents: monthlyShareCents(b, thisMonthKey), savedByNowCents: savedByNowCents(b, today) }
        : null;

    return {
      key: r.saved ? String(r.saved.id) : r.merchant,
      recurring: r,
      setAside: setAside && (setAside.shareCents > 0 || setAside.savedByNowCents > 0) ? setAside : null,
      left: b ? paymentsLeft(b) : null,
      ended,
      notChargedYet: r.saved != null && charges.length === 0 && !ended,
      date,
      paid: paidThisMonth != null,
      charges,
      rules: r.saved
        ? { name: displayName(r), minCents: r.saved.minCents, maxCents: r.saved.maxCents, cadence: CADENCE[r.saved.frequency], day: r.saved.dayOfMonth }
        : {
            name: cleanMerchant(r.merchant),
            minCents: Math.round(r.typicalAmountCents / 1.2),
            maxCents: Math.round(r.typicalAmountCents * 1.2),
            cadence: CADENCE[r.cadence],
            day: null,
          },
      timeline,
      years,
      lastSourceId: charges[0]?.sourceId ?? null,
      credits,
      credited,
      waiting,
      late: paidThisMonth == null && !waiting,
      statementsTo: coveredTo,
    };
  });

  const byDate = (a: RecurringItem, b: RecurringItem) => a.date.localeCompare(b.date) || a.recurring.merchant.localeCompare(b.recurring.merchant);
  const statusOf = (i: RecurringItem) => i.recurring.saved?.status ?? 'active';
  const paused = allItems.filter((i) => statusOf(i) === 'paused').sort(byDate);
  const archived = allItems.filter((i) => statusOf(i) === 'archived').sort((a, b) => a.rules.name.localeCompare(b.rules.name));
  const items = allItems.filter((i) => statusOf(i) === 'active');
  // This month: paid this month, due this month, or due earlier but after the newest statement (not imported yet).
  const monthStart = `${thisMonthKey}-01`;
  const thisMonth = items
    .filter((i) => i.paid || i.date.startsWith(thisMonthKey) || (i.waiting && i.date < monthStart))
    .sort(byDate);
  const stale = items
    .filter((i) => !thisMonth.includes(i) && i.date < `${thisMonthKey}-01`)
    .sort((a, b) => b.recurring.lastDate.localeCompare(a.recurring.lastDate) || a.recurring.merchant.localeCompare(b.recurring.merchant));
  const future = items.filter((i) => !thisMonth.includes(i) && !stale.includes(i)).sort(byDate);

  // What each charge cost after its credit, by day, across every bill (archived ones too, for the months they ran).
  const paid: { day: string; cents: number }[] = allItems.flatMap((i) =>
    i.charges.map((c) => ({ day: countsOn(c), cents: -c.amountCents - (i.credits.get(c.id)?.amountCents ?? 0) })),
  );
  // Your first transaction: last year isn't compared, nor averaged, before it.
  const historyStart = transactions.reduce<string | null>((first, t) => (first == null || t.postedOn < first ? t.postedOn : first), null);
  const trend = trendFrom(paid, today, historyStart);

  // The outlook: active bills, each at its usual charge less the credit paired with its latest charge. A late bill's
  // overdue charge is before today, so only its next one is drawn.
  const outlookBills: OutlookBill[] = allItems.map((i) => {
    const status = statusOf(i);
    const latest = i.charges[0];
    return {
      key: i.key,
      name: i.rules.name,
      cadence: i.recurring.cadence,
      nextDate: i.recurring.nextDate,
      dayOfMonth: i.rules.day,
      chargeCents: i.recurring.typicalAmountCents,
      creditCents: latest ? (i.credits.get(latest.id)?.amountCents ?? 0) : 0,
      // Ended bills, and a one-time bill once paid, aren't due again.
      state: status !== 'active' ? status : stale.includes(i) || i.ended || (i.recurring.cadence === 'once' && i.charges.length > 0) ? 'stale' : 'active',
      paidOn: i.paid ? i.date : null,
    };
  });
  const outlook = { ...buildOutlook(outlookBills, today), setAsideCents: items.reduce((s, i) => s + (i.setAside?.shareCents ?? 0), 0) };

  return {
    trend,
    outlook,
    summary: {
      // A bill that comes back in full costs nothing; what came back comes off what you paid.
      leftToPayCents: thisMonth.filter((i) => !i.paid && i.credited !== 'full').reduce((s, i) => s + i.recurring.typicalAmountCents, 0),
      paidCents: thisMonth
        .filter((i) => i.paid)
        .reduce((s, i) => s - (i.charges[0]?.amountCents ?? 0) - (i.charges[0] ? (i.credits.get(i.charges[0].id)?.amountCents ?? 0) : 0), 0),
    },
    thisMonth,
    future,
    stale,
    paused,
    archived,
    statementsEndOn: newest != null && newest < monthStart ? newest : null,
  };
}

/** Look-alike pairs joined into groups: three copies of one bill are one suggestion, not three. Each group lists its
 *  bills oldest first (pairs come older first), with the pairs that made it. */
export function groupLookAlikes(pairs: [number, number][]): { ids: number[]; pairs: [number, number][] }[] {
  const groupOf = new Map<number, { ids: number[]; pairs: [number, number][] }>();
  const groups: { ids: number[]; pairs: [number, number][] }[] = [];
  for (const [a, b] of pairs) {
    let g = groupOf.get(a) ?? groupOf.get(b);
    const h = groupOf.get(b);
    if (!g) {
      g = { ids: [], pairs: [] };
      groups.push(g);
    } else if (h && h !== g) {
      for (const id of h.ids) {
        g.ids.push(id);
        groupOf.set(id, g);
      }
      g.pairs.push(...h.pairs);
      groups.splice(groups.indexOf(h), 1);
    }
    for (const id of [a, b]) {
      if (!groupOf.has(id) || groupOf.get(id) !== g) {
        if (!g.ids.includes(id)) g.ids.push(id);
        groupOf.set(id, g);
      }
    }
    g.pairs.push([a, b]);
  }
  return groups;
}

/** What Recurrings' To review asks: look-alike bills to merge (one question per group), "Do they pay it back?" for bills
 *  whose charges keep getting matching credits, and "New price?" for charges waiting on their bill. The Dashboard counts
 *  the same, so the two never disagree. */
export interface ReviewItems {
  lookAlikes: number;
  paybacks: ({ item: RecurringItem; id: number } & PaybackSuggestion)[];
  asks: { check: PriceCheck; item: RecurringItem }[];
}

export function reviewItems(
  model: RecurringsModel,
  src: { recurring: Recurring[]; transactions: Transaction[]; lookAlikes: [number, number][]; checks: PriceCheck[] },
): ReviewItems {
  const all = [...model.thisMonth, ...model.future, ...model.stale, ...model.paused, ...model.archived];
  const paybacks = all.flatMap((i) => {
    const s = i.recurring.saved;
    if (!s || s.paidBackBy != null || s.status === 'archived') return [];
    const hit = suggestPayback(i.charges, src.transactions);
    return hit ? [{ item: i, id: s.id, ...hit }] : [];
  });
  const lookAlikes = groupLookAlikes(src.lookAlikes).filter((g) => g.ids.every((id) => src.recurring.some((r) => r.saved?.id === id))).length;
  const asks = src.checks.flatMap((c) => {
    const item = all.find((i) => i.recurring.saved?.id === c.recurringId);
    return item ? [{ check: c, item }] : [];
  });
  return { lookAlikes, paybacks, asks };
}

export const reviewCount = (r: ReviewItems) => r.lookAlikes + r.paybacks.length + r.asks.length;
