// Set-aside: a bill that charges less often than monthly (quarterly up to every 4 years, or once) is spread over the
// months before it, so Free to spend sets aside a share each month instead of taking the whole charge in one.
// Pure, from a bill's view, so the Dashboard and Recurrings compute the same numbers.

import type { Cadence, Recurring, RecurringStatus } from '@/lib/types';
import { cycleOf } from '@/lib/cycle';
import { occurrencesIn } from './recurring-outlook';

/** A bill as the set-aside maths sees it. Dates are YYYY-MM-DD, months YYYY-MM. */
export interface SetAsideBill {
  name: string;
  cadence: Cadence;
  /** One charge after its usual credit, positive cents. */
  chargeCents: number;
  /** Its latest charge, or null when it has never charged. */
  lastCharge: string | null;
  /** The charge before that, if any. */
  previousCharge: string | null;
  createdOn: string;
  saveFrom: string | null;
  dueOn: string | null;
  endsOn: string | null;
  nextDate: string;
  dayOfMonth: number | null;
  status: RecurringStatus;
}

/** Months between charges for the bills that are spread; weekly to monthly ones aren't. */
const SPREAD_MONTHS: Partial<Record<Cadence, number>> = { quarterly: 3, yearly: 12, biennial: 24, triennial: 36, quadrennial: 48 };

/** A month's (or a day's month's) place in time, so months can be counted by subtracting. */
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

/** Whether a bill is spread over the months before its charge. */
export const isSpread = (cadence: Cadence) => cadence === 'once' || SPREAD_MONTHS[cadence] != null;

/** `total` cents over `months` months in whole cents; the last month takes the remainder so they add up exactly. */
export function splitCents(total: number, months: number): number[] {
  const n = Math.max(1, months);
  const each = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? total - each * (n - 1) : each));
}

/** A once bill's saving months: from its start-saving month (or the month it was added) to its due month. */
function onceMonths(b: SetAsideBill): { start: number; due: number } | null {
  if (!b.dueOn) return null;
  const due = monthIndex(b.dueOn);
  return { start: Math.min(due, monthIndex(b.saveFrom ?? b.createdOn)), due };
}

/** A repeating spread bill's share: its yearly cost after credits ÷ 12. */
const repeatingShare = (b: SetAsideBill, months: number) => Math.round(Math.round((b.chargeCents * 12) / months) / 12);

/** What a bill sets aside in `month`: 0 for monthly or faster bills and for paused, archived or ended ones. */
export function monthlyShareCents(b: SetAsideBill, month: string): number {
  if (b.status !== 'active') return 0;
  const i = monthIndex(month);
  if (b.cadence === 'once') {
    const span = onceMonths(b);
    if (!span || i < span.start || i > span.due) return 0;
    // Paid early: nothing more to set aside after the month it was paid.
    if (b.lastCharge && monthIndex(b.lastCharge) < i) return 0;
    return splitCents(b.chargeCents, span.due - span.start + 1)[i - span.start];
  }
  const months = SPREAD_MONTHS[b.cadence];
  if (!months) return 0;
  if (b.endsOn && i > monthIndex(b.endsOn)) return 0;
  return repeatingShare(b, months);
}

/** The shares of all `bills` in `month`. */
export function setAsideTotalCents(bills: SetAsideBill[], month: string): number {
  return bills.reduce((s, b) => s + monthlyShareCents(b, month), 0);
}

/** What should be saved toward the next charge by `today`: the shares since the last charge (or since saving started),
 *  counting this month, never more than one charge. "Should", because the app can't see your savings. */
export function savedByNowCents(b: SetAsideBill, today: string): number {
  const i = monthIndex(today);
  if (b.cadence === 'once') {
    const span = onceMonths(b);
    if (!span || b.lastCharge || b.status !== 'active') return 0;
    let sum = 0;
    for (let k = span.start; k <= Math.min(i, span.due); k++) sum += splitCents(b.chargeCents, span.due - span.start + 1)[k - span.start];
    return Math.min(b.chargeCents, sum);
  }
  const share = monthlyShareCents(b, today.slice(0, 7));
  if (share === 0) return 0;
  const months = b.lastCharge ? i - monthIndex(b.lastCharge) : i - monthIndex(b.saveFrom ?? b.createdOn) + 1;
  return Math.min(b.chargeCents, share * Math.max(0, months));
}

/** In the month a spread bill charges, the part of the charge not set aside before it (counting this month's share):
 *  a charge that lands early catches up, so the shares and the catch-up add up to the charge. Never below 0. */
export function catchUpCents(b: SetAsideBill, month: string, chargedCents?: number): number {
  if (b.status !== 'active' || !b.lastCharge || monthIndex(b.lastCharge) !== monthIndex(month)) return 0;
  // What was really charged (after credit) when known, so a price rise is never hidden; else its usual charge.
  const charged = chargedCents ?? b.chargeCents;
  const i = monthIndex(month);
  if (b.cadence === 'once') {
    const span = onceMonths(b);
    if (!span) return 0;
    const parts = splitCents(b.chargeCents, span.due - span.start + 1);
    const counted = parts.slice(0, Math.max(0, Math.min(i, span.due) - span.start + 1)).reduce((s, c) => s + c, 0);
    return Math.max(0, charged - counted);
  }
  const months = SPREAD_MONTHS[b.cadence];
  if (!months) return 0;
  // A full cycle since the previous charge: the shares covered the usual charge (rounding aside); only a rise is left.
  if (b.previousCharge && i - monthIndex(b.previousCharge) >= months) return Math.max(0, charged - b.chargeCents);
  const from = b.previousCharge ? monthIndex(b.previousCharge) + 1 : monthIndex(b.saveFrom ?? b.createdOn);
  return Math.max(0, charged - repeatingShare(b, months) * Math.max(0, i - from + 1));
}

/** Ended: a once bill after its due date (paid or not), a repeating one after its last payment. Computed, so moving
 *  the date later undoes it. */
export function isEnded(b: SetAsideBill, today: string): boolean {
  if (b.cadence === 'once') return b.dueOn != null && today > b.dueOn;
  return b.endsOn != null && today > b.endsOn;
}

/** Payments still to come through the end date ("· 9 left"), or null for a bill with no end. */
export function paymentsLeft(b: SetAsideBill): number | null {
  if (b.cadence === 'once' || !b.endsOn) return null;
  return occurrencesIn({ cadence: b.cadence, nextDate: b.nextDate, dayOfMonth: b.dayOfMonth }, b.nextDate, b.endsOn).length;
}

/** A saved bill's view as the maths sees it; null for a detected suggestion (not a bill). */
export function setAsideBill(r: Recurring): SetAsideBill | null {
  const s = r.saved;
  if (!s) return null;
  return {
    name: s.name,
    cadence: s.frequency,
    chargeCents: Math.max(0, Math.abs(r.typicalAmountCents) - (r.creditCents ?? 0)),
    lastCharge: r.occurrences > 0 ? r.lastDate : null,
    previousCharge: r.previousDate ?? null,
    createdOn: s.createdOn,
    saveFrom: s.saveFrom ?? null,
    dueOn: s.dueOn ?? null,
    endsOn: s.endsOn ?? null,
    nextDate: r.nextDate,
    dayOfMonth: s.dayOfMonth,
    status: s.status,
  };
}

/** The bill with each date moved to the first of its pay-cycle month, so the month maths above counts in cycles
 *  ("Month starts on" the 15th: a bill due Dec 10 is due in the November cycle). The 1st changes nothing. */
export function inCycles(b: SetAsideBill, startDay: number): SetAsideBill {
  if (startDay <= 1) return b;
  const move = (d: string | null) => (d == null ? null : `${cycleOf(d, startDay)}-01`);
  return { ...b, lastCharge: move(b.lastCharge), previousCharge: move(b.previousCharge), createdOn: move(b.createdOn)!, saveFrom: move(b.saveFrom), dueOn: move(b.dueOn), endsOn: move(b.endsOn) };
}
