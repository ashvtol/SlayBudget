// A payment plan's last payment, from a charge that says where it is in the plan. Mirrors `recurrings::plan_end`.

import type { Cadence } from './types';

const MONTHS: Partial<Record<Cadence, number>> = { monthly: 1, quarterly: 3, yearly: 12, biennial: 24, triennial: 36, quadrennial: 48 };
const pad = (n: number) => String(n).padStart(2, '0');

/** "MONTHLY INSTALLMENTS (8 OF 12)" on Oct 31, monthly: Feb 28, the 12th payment. Null when the text has no "N OF M"
 *  with N from 1 to M (M from 2 to 120), or for a one-time bill. */
/** Where a charge is in a payment plan: [N, M] for "N OF M" (N from 1 to M, M from 2 to 120), else null. Mirrors
 *  `recurrings::plan_numbers`. */
export function planNumbers(description: string): [number, number] | null {
  const words = description.split(/\s+/).map((w) => w.replace(/^[(),]+|[(),]+$/g, '').toLowerCase());
  const num = (w: string) => (/^\d+$/.test(w) ? Number(w) : null);
  for (let i = 0; i + 2 < words.length; i++) {
    const n = num(words[i]);
    const m = num(words[i + 2]);
    if (words[i + 1] === 'of' && n != null && m != null && n >= 1 && n <= m && m >= 2 && m <= 120) return [n, m];
  }
  return null;
}

export function planEnd(description: string, postedOn: string, cadence: Cadence): string | null {
  if (cadence === 'once') return null;
  const place = planNumbers(description);
  if (place == null) return null;
  const left = place[1] - place[0];
  const [y, mo, d] = postedOn.split('-').map(Number);
  if (cadence === 'weekly' || cadence === 'biweekly') {
    return new Date(Date.UTC(y, mo - 1, d + left * (cadence === 'weekly' ? 7 : 14))).toISOString().slice(0, 10);
  }
  const total = y * 12 + (mo - 1) + left * (MONTHS[cadence] ?? 1);
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  // Charged on a month's last day: the last payment is on its month's last day too.
  const monthEnd = d === new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(monthEnd ? last : Math.min(d, last))}`;
}
