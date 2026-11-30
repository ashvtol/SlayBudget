// Pay-cycle months: with "Month starts on" the 15th, November runs Nov 15 to Dec 14 (a cycle is named by the month it
// starts in). Starting on the 1st, a cycle is exactly the calendar month. Days 1 to 28 only, so no month is short.

/** "Month starts on": absent or '1' is calendar months; '1' to '28'. */
export const MONTH_START_SETTING = 'month_start_day';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const pad = (n: number) => String(n).padStart(2, '0');

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The setting's day, or 1 when it's absent or not a day from 1 to 28. */
export function readStartDay(v: string | null): number {
  const n = v != null && /^\d+$/.test(v) ? Number(v) : NaN;
  return n >= 1 && n <= 28 ? n : 1;
}

/** The cycle ('YYYY-MM') a day falls in: shifting it back `startDay − 1` days lands in the month the cycle starts in. */
export const cycleOf = (day: string, startDay: number): string => (startDay <= 1 ? day.slice(0, 7) : addDays(day, -(startDay - 1)).slice(0, 7));

/** A cycle's first and last day, and how many days it has. */
export function cycleRange(key: string, startDay: number): { first: string; last: string; days: number } {
  const [y, m] = key.split('-').map(Number);
  const first = `${y}-${pad(m)}-${pad(startDay)}`;
  const next = new Date(Date.UTC(y, m, startDay)).toISOString().slice(0, 10);
  const last = addDays(next, -1);
  const days = Math.round((Date.parse(`${next}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000);
  return { first, last, days };
}

/** "November", or with its dates when the month doesn't start on the 1st: "November · Nov 15 – Dec 14". */
export function cycleLabel(key: string, startDay: number): string {
  const name = MONTHS[Number(key.slice(5, 7)) - 1];
  if (startDay <= 1) return name;
  const { first, last } = cycleRange(key, startDay);
  const short = (d: string) => `${SHORT[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
  return `${name} · ${short(first)} – ${short(last)}`;
}
