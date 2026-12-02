import type { Transaction } from './types';

/** Rupees group the Indian way (12,34,567); everything else as in the US. */
export const localeFor = (currency: string) => (currency === 'INR' ? 'en-IN' : 'en-US');

/** What an amount reads as while Hide amounts is on. */
export const HIDDEN_AMOUNT = '•••';
let amountsHidden = false;
/** Hide amounts (Settings, the sidebar's eye, ⌘⇧H): every formatted amount reads •••. Set by the display store. */
export function setFormatAmountsHidden(on: boolean) {
  amountsHidden = on;
}

/** Every amount in the app goes through here (or a helper built on it), so Hide amounts reaches all of them: an amount
 *  in units (dollars, not cents) in `currency`, with `opts` as for Intl.NumberFormat. A test fails on any other
 *  currency formatter. */
export function formatCurrency(value: number, currency: string, opts: Intl.NumberFormatOptions = {}, locale?: string): string {
  if (amountsHidden) return HIDDEN_AMOUNT;
  return new Intl.NumberFormat(locale ?? localeFor(currency), { ...opts, style: 'currency', currency }).format(value);
}

/** An amount for text copied out of the app (Copy for AI): always the real amount, since Hide amounts only covers the
 *  screen. Whole units unless `cents` is set; always positive (callers add any sign). */
export function formatCopiedMoney(cents: number, currency: string, opts: { cents?: boolean } = {}): string {
  const digits = opts.cents ? 2 : 0;
  const units = opts.cents ? Math.abs(cents) / 100 : Math.abs(Math.round(cents / 100));
  return new Intl.NumberFormat(localeFor(currency), { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(units);
}

/** A formatted amount in parts (its symbol, its number), hidden as no symbol and •••. */
export function currencyParts(value: number, currency: string, opts: Intl.NumberFormatOptions = {}): Intl.NumberFormatPart[] {
  if (amountsHidden) return [{ type: 'integer', value: HIDDEN_AMOUNT }];
  return new Intl.NumberFormat(localeFor(currency), { ...opts, style: 'currency', currency }).formatToParts(value);
}

/** Format integer cents as currency, always positive (callers add any sign). */
export function formatMoney(cents: number, currency: string): string {
  return formatCurrency(Math.abs(cents) / 100, currency);
}

/** Whole currency units for totals: "$2,218". */
export function formatWholeMoney(cents: number, currency: string): string {
  return formatCurrency(Math.abs(Math.round(cents / 100)), currency, { maximumFractionDigits: 0, minimumFractionDigits: 0 });
}

/** Money in gets a leading plus; money out is shown bare. */
export function formatSignedMoney(cents: number, currency: string): string {
  const base = formatMoney(cents, currency);
  return cents > 0 && !amountsHidden ? `+${base}` : base;
}

export interface DayGroup {
  day: string; // YYYY-MM-DD
  transactions: Transaction[];
}

/** Group an already-sorted (newest first) list into contiguous day runs. */
export function groupByDay(transactions: Transaction[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const t of transactions) {
    const last = groups[groups.length - 1];
    if (last && last.day === t.postedOn) last.transactions.push(t);
    else groups.push({ day: t.postedOn, transactions: [t] });
  }
  return groups;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "Today", "Yesterday", or "Mon Nov 10" / "Nov 10, 2025" for older dates. */
export function relativeDayLabel(day: string, today: Date = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const diffDays = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()];
  const base = `${weekday} ${MONTHS[m - 1]} ${d}`;
  return y === today.getFullYear() ? base : `${MONTHS[m - 1]} ${d}, ${y}`;
}

const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Transaction list day header: "Today", "Yesterday", "Thu, November 19" (year added when not this year). */
export function dayHeaderLabel(day: string, today: Date = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const diffDays = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()];
  const base = `${weekday}, ${LONG_MONTHS[m - 1]} ${d}`;
  return y === today.getFullYear() ? base : `${base}, ${y}`;
}

/** "May 9" from "2026-05-09". */
export function shortDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
