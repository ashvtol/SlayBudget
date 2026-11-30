import type { Cadence } from '@/lib/types';

/** A bill as the outlook sees it. */
export interface OutlookBill {
  key: string;
  name: string;
  cadence: Cadence;
  /** Its next due date (YYYY-MM-DD); may be in the past for a detected bill. */
  nextDate: string;
  /** The day of the month it's due, when known; else the day of `nextDate`. */
  dayOfMonth: number | null;
  /** Its usual charge, in cents (positive). */
  chargeCents: number;
  /** What usually comes back for it, in cents (positive), or 0. */
  creditCents: number;
  /** Only active bills are drawn: not paused, archived or not seen lately ("stale"). A late bill stays active: its
   *  overdue charge is before today, so only its next one appears. */
  state: 'active' | 'paused' | 'archived' | 'stale';
  /** The day this cycle's charge was paid, if it was: the outlook doesn't expect it again in the same cycle. */
  paidOn: string | null;
}

export interface OutlookDay {
  date: string;
  bills: { key: string; name: string; cents: number }[];
  totalCents: number;
}

export interface Outlook {
  /** Today and the 29 days after it. */
  days: OutlookDay[];
  /** Due in those 30 days, after credits. */
  dueCents: number;
  /** All active bills, a month and a year, after credits. */
  monthCents: number;
  yearCents: number;
  /** Each active bill's yearly cost, by key. */
  yearly: Map<string, number>;
  /** The bills it was built from (every state), for the overlapping-services card. */
  bills: OutlookBill[];
}

/** Charges a year for each cadence. */
export const PER_YEAR: Record<Cadence, number> = {
  weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, yearly: 1, biennial: 1 / 2, triennial: 1 / 3, quadrennial: 1 / 4,
  // A one-time bill isn't a yearly cost; it shows in "Set aside each month" instead.
  once: 0,
};

/** What one charge costs after its usual credit, never below $0. */
export const chargeAfterCredit = (bill: OutlookBill) => Math.max(0, bill.chargeCents - bill.creditCents);

/** What a bill costs a year after credits, in whole cents. */
export function yearlyCostCents(bill: OutlookBill): number {
  return Math.round(chargeAfterCredit(bill) * PER_YEAR[bill.cadence]);
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Months a cadence steps by; weekly and every-2-weeks step by days instead. */
const MONTHS: Partial<Record<Cadence, number>> = { monthly: 1, quarterly: 3, yearly: 12, biennial: 24, triennial: 36, quadrennial: 48 };
const DAYS: Partial<Record<Cadence, number>> = { weekly: 7, biweekly: 14 };

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** `months` after the month of `day`, on the due day `anchor` (or that month's last day when it's shorter). */
function addMonths(day: string, months: number, anchor: number): string {
  const [y, m] = day.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return iso(ny, nm, Math.min(anchor, lastDay(ny, nm)));
}

/** Each day a bill is expected from `from` through `to` (inclusive), stepping its cadence from its next due date (also
 *  from one in the past). A due day past a short month's end falls on its last day, and returns to the due day after. */
export function occurrencesIn(bill: Pick<OutlookBill, 'cadence' | 'nextDate' | 'dayOfMonth'>, from: string, to: string): string[] {
  if (bill.cadence === 'once') return bill.nextDate >= from && bill.nextDate <= to ? [bill.nextDate] : [];
  const anchor = bill.dayOfMonth ?? Number(bill.nextDate.slice(8, 10));
  const step = (day: string) => {
    const days = DAYS[bill.cadence];
    return days ? addDays(day, days) : addMonths(day, MONTHS[bill.cadence] ?? 1, anchor);
  };
  const out: string[] = [];
  let day = bill.nextDate;
  for (let guard = 0; day <= to && guard < 2000; guard++) {
    if (day >= from) out.push(day);
    day = step(day);
  }
  return out;
}

/** Half a billing period in days: two due dates closer than this are the same cycle. */
const halfPeriod = (c: Cadence) => (DAYS[c] ?? (MONTHS[c] ?? 1) * 30) / 2;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/** The next 30 days of bills from `today`, and what all active bills cost a month and a year, after credits. */
export function buildOutlook(bills: OutlookBill[], today: string): Outlook {
  const days: OutlookDay[] = Array.from({ length: 30 }, (_, i) => ({ date: addDays(today, i), bills: [], totalCents: 0 }));
  const to = days[29].date;
  const yearly = new Map<string, number>();
  for (const bill of bills) {
    if (bill.state !== 'active') continue;
    // A one-time bill has no yearly cost; Recurrings shows what it sets aside each month instead.
    if (bill.cadence !== 'once') yearly.set(bill.key, yearlyCostCents(bill));
    const cents = chargeAfterCredit(bill);
    for (const date of occurrencesIn(bill, today, to)) {
      if (bill.paidOn && daysApart(date, bill.paidOn) < halfPeriod(bill.cadence)) continue;
      const day = days.find((d) => d.date === date)!;
      day.bills.push({ key: bill.key, name: bill.name, cents });
      day.totalCents += cents;
    }
  }
  // Biggest first on each day: the bar stacks from the bottom and the line names them in that order.
  for (const day of days) day.bills.sort((a, b) => b.cents - a.cents);
  const yearCents = [...yearly.values()].reduce((a, b) => a + b, 0);
  return {
    bills,
    days,
    dueCents: days.reduce((a, d) => a + d.totalCents, 0),
    monthCents: Math.round(yearCents / 12),
    yearCents,
    yearly,
  };
}

/** The theme's green, yellow, amber and red: how heavy a day is, lightest to heaviest. */
const HEAT = ['var(--pos)', 'var(--current)', 'var(--warn)', 'var(--neg)'];

/** A day's color from its share of the heaviest day (0 to 1): green through yellow and amber to red, each step blended in
 *  OKLCH so the shades between stay bright. */
export function heatColor(share: number): string {
  const t = Math.min(1, Math.max(0, share)) * (HEAT.length - 1);
  const k = Math.min(HEAT.length - 2, Math.floor(t));
  const pct = Math.round((t - k) * 100);
  if (pct <= 0) return HEAT[k];
  if (pct >= 100) return HEAT[k + 1];
  return `color-mix(in oklch, ${HEAT[k + 1]} ${pct}%, ${HEAT[k]})`;
}

/** A day's color from its total against the heaviest day. The square root spreads the colors, so when one bill (rent)
 *  dwarfs the rest, the mid-sized days still read yellow or amber instead of all green. */
export function dayHeat(totalCents: number, maxCents: number): string {
  return heatColor(maxCents > 0 ? Math.sqrt(totalCents / maxCents) : 0);
}

const STACK_MAX = 56;
const STACK_FLOOR = 4;
const STACK_GAP = 1;

/** The height of each bill's block on one day (same order as given), sized against the heaviest day. Every block is at
 *  least 4px so a small bill next to rent still shows; blocks sit 1px apart, and the stack never passes 56px: the part
 *  of each block above the floor shrinks to fit, and on a crowded day the blocks share the bar (at least 1px each). */
export function stackHeights(cents: number[], maxCents: number): number[] {
  const n = cents.length;
  if (n === 0) return [];
  const gaps = (n - 1) * STACK_GAP;
  if (n * STACK_FLOOR + gaps > STACK_MAX) {
    return cents.map(() => Math.max(1, Math.floor((STACK_MAX - gaps) / n)));
  }
  const raw = cents.map((c) => Math.max(STACK_FLOOR, maxCents > 0 ? Math.round((c / maxCents) * STACK_MAX) : 0));
  const total = raw.reduce((a, b) => a + b, 0) + gaps;
  if (total <= STACK_MAX) return raw;
  const above = raw.map((h) => h - STACK_FLOOR);
  const room = STACK_MAX - gaps - n * STACK_FLOOR;
  const sum = above.reduce((a, b) => a + b, 0);
  return above.map((a) => STACK_FLOOR + Math.floor((a * room) / sum));
}
