import type { Recurring } from './types';

const STEP_DAYS: Partial<Record<Recurring['cadence'], number>> = { weekly: 7, biweekly: 14 };

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/**
 * How many charges of a bill fall due from `from` to `to` (inclusive), starting at its next
 * date: a weekly bill can be due several times in the rest of a month, a monthly one once.
 */
export function dueCharges(r: Recurring, from: string, to: string): number {
  if (!stillDue(r)) return 0;
  const step = STEP_DAYS[r.cadence];
  const end = r.saved?.endsOn ?? null;
  let n = 0;
  for (let day = r.nextDate; day <= to && (end == null || day <= end); day = step ? addDays(day, step) : '9999-12-31') {
    if (day >= from) n++;
    if (!step) break;
  }
  return n;
}

/** Whether a bill has a charge still to come: not a one-time bill already paid, nor one past its last payment. */
export function stillDue(r: Recurring): boolean {
  if (r.cadence === 'once' && r.occurrences > 0) return false;
  const end = r.saved?.endsOn;
  return end == null || r.nextDate <= end;
}
