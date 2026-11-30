// Who pays you, how often, and about how much a month: the take-home and payday suggestions for planning. Works from
// the income rows already loaded (display amounts, so a paycheck in another currency counts as converted).
import { txTypeOf } from './tx-type';
import type { Transaction } from './types';

export type PayCadence = 'weekly' | 'biweekly' | 'twiceMonthly' | 'monthly';

export interface PaySource {
  merchant: string;
  cadence: PayCadence;
  medianCents: number;
  /** The days of the month it lands on (twice a month: two; monthly: one; weekly and every 2 weeks: none). */
  days: number[];
}

/** A month of pay per deposit: on purpose a little low for weekly and every-2-weeks pay (the extra paychecks in a
 *  5-week or 3-payday month become a cushion). */
const PER_MONTH: Record<PayCadence, number> = { weekly: 4, biweekly: 2, twiceMonthly: 2, monthly: 1 };
const WORDS: Record<PayCadence, string> = { weekly: 'weekly', biweekly: 'every 2 weeks', twiceMonthly: 'twice a month', monthly: 'monthly' };
/** A source smaller than this share of the biggest (interest, cashback) isn't counted as pay. */
const MIN_SHARE_PCT = 3;
const DRIFT: Partial<Record<PayCadence, string>> = { weekly: 'every week', biweekly: 'every 2 weeks' };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};
const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
const titleCase = (s: string) => s.split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
const listOf = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The 3 complete months before today's, oldest first ('YYYY-MM'). */
function completeMonths(today: string): string[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return [3, 2, 1].map((back) => {
    const d = new Date(Date.UTC(y, m - 1 - back, 1));
    return d.toISOString().slice(0, 7);
  });
}

/** Money in that is pay: Income rows, not refunds, not transfers. */
const isPay = (t: Transaction) => txTypeOf(t) === 'income' && t.refundOf == null && t.amountCents > 0;

function incomeSince(txs: Transaction[], today: string) {
  const from = `${completeMonths(today)[0]}-01`;
  return txs.filter((t) => isPay(t) && t.postedOn >= from && t.postedOn <= today).sort((a, b) => a.postedOn.localeCompare(b.postedOn));
}

/** Twice a month when every complete month it paid in has exactly two deposits on steady days (each within 3 days
 *  across the months); every 2 weeks drifts through the month instead. */
function twiceMonthlyDays(deposits: Transaction[], months: string[]): number[] | null {
  const byMonth = months.map((m) => deposits.filter((t) => t.postedOn.startsWith(m)).map((t) => Number(t.postedOn.slice(8, 10))));
  const paid = byMonth.filter((days) => days.length > 0);
  if (paid.length < 2 || paid.some((days) => days.length !== 2)) return null;
  const firsts = paid.map((d) => d[0]);
  const seconds = paid.map((d) => d[1]);
  return spread(firsts) <= 3 && spread(seconds) <= 3 ? [median(firsts), median(seconds)] : null;
}

/** Everyone who paid you in at least 2 of the last 3 complete months, with how often and how much. */
export function paycheckSources(txs: Transaction[], today: string): PaySource[] {
  const months = completeMonths(today);
  const byMerchant = new Map<string, Transaction[]>();
  for (const t of incomeSince(txs, today)) byMerchant.set(t.merchant, [...(byMerchant.get(t.merchant) ?? []), t]);
  const out: PaySource[] = [];
  for (const [merchant, deposits] of byMerchant) {
    if (deposits.length < 2 || months.filter((m) => deposits.some((t) => t.postedOn.startsWith(m))).length < 2) continue;
    const gaps = deposits.slice(1).map((t, i) => dayNumber(t.postedOn) - dayNumber(deposits[i].postedOn));
    const gap = median(gaps);
    const medianCents = median(deposits.map((t) => t.amountCents));
    const days = (ds: Transaction[]) => [median(ds.map((t) => Number(t.postedOn.slice(8, 10))))];
    if (gap <= 10) out.push({ merchant, cadence: 'weekly', medianCents, days: [] });
    else if (gap <= 17) {
      const twice = twiceMonthlyDays(deposits, months);
      out.push(twice ? { merchant, cadence: 'twiceMonthly', medianCents, days: twice } : { merchant, cadence: 'biweekly', medianCents, days: [] });
    } else if (gap >= 25 && gap <= 35) out.push({ merchant, cadence: 'monthly', medianCents, days: days(deposits) });
  }
  const monthly = (p: PaySource) => p.medianCents * PER_MONTH[p.cadence];
  out.sort((a, b) => monthly(b) - monthly(a));
  // A few dollars of interest a month isn't pay: keep sources worth at least 3% of the biggest.
  return out.filter((p) => monthly(p) * 100 >= monthly(out[0]) * MIN_SHARE_PCT);
}

/** About a month of take-home: each paycheck source's month, or else the average income of the last 3 complete months. */
export function takeHomeSuggestion(txs: Transaction[], today: string): { cents: number; reason: string } | null {
  const sources = paycheckSources(txs, today);
  if (sources.length > 0) {
    const cents = sources.reduce((s, p) => s + p.medianCents * PER_MONTH[p.cadence], 0);
    const names = listOf(sources.map((p) => titleCase(p.merchant)));
    return { cents, reason: sources.length === 1 ? `from your ${names} deposits, ${WORDS[sources[0].cadence]}` : `from your ${names} deposits` };
  }
  const months = completeMonths(today);
  const total = incomeSince(txs, today).filter((t) => months.includes(t.postedOn.slice(0, 7))).reduce((s, t) => s + t.amountCents, 0);
  return total > 0 ? { cents: Math.round(total / 3), reason: 'your average income over 3 months' } : null;
}

/** The day a month could start: when the biggest paycheck lands, if it lands on a set day of the month. */
export function paydaySuggestion(txs: Transaction[], today: string): { day: number } | { day: null; reason: string } | null {
  if (incomeSince(txs, today).length === 0) return null;
  const top = paycheckSources(txs, today)[0];
  if (!top) return { day: null, reason: "Your income doesn't come on a set day" };
  const drift = DRIFT[top.cadence];
  if (drift) return { day: null, reason: `Your pay comes ${drift}, so its day moves` };
  const day = top.days[0];
  return day <= 28 ? { day } : { day: null, reason: 'Month starts on can be the 1st to the 28th' };
}
