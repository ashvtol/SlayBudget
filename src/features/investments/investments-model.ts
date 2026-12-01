// Words and numbers for the Investments page (investments-view).

import { formatWholeMoney } from '@/lib/format';
import type { AssetType, HoldingChange } from '@/lib/types';

export const TYPE_LABEL: Record<AssetType, string> = {
  stocks: 'Stocks',
  etfs: 'ETFs',
  stocks_etfs: 'Stocks and ETFs',
  funds: 'Mutual funds',
  crypto: 'Crypto',
  options: 'Options',
  cash: 'Cash',
  other: 'Other',
};

/** A color per type, from the theme (works in every theme). */
export const TYPE_COLOR: Record<AssetType, string> = {
  stocks: 'var(--accent)',
  etfs: 'color-mix(in srgb, var(--accent) 62%, var(--panel))',
  stocks_etfs: 'var(--accent)',
  funds: 'color-mix(in srgb, var(--accent) 38%, var(--panel))',
  crypto: 'var(--current)',
  options: 'var(--warn)',
  cash: 'var(--muted)',
  other: 'var(--subtle)',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 2". */
export const shortDay = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** Basis points as a percent: 183 → "1.83%"; with a sign when asked. */
export const percent = (bp: number, sign = false) => `${sign && bp > 0 ? '+' : bp < 0 ? '-' : ''}${(Math.abs(bp) / 100).toFixed(2)}%`;

/** Basis points as a whole share: 4934 → "49%" (under 1% → "<1%"). */
export const share = (bp: number) => (bp > 0 && bp < 100 ? '<1%' : `${Math.round(bp / 100)}%`);

/** Millionths as a plain number: 2_500_000 → "2.5". */
export const units = (micros: number | null) => (micros == null ? '' : new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(micros / 1_000_000));

export type Range = '1M' | '3M' | 'YTD' | '1Y' | 'All';
export const RANGES: { id: Range; label: string }[] = [
  { id: '1M', label: '1M' },
  { id: '3M', label: '3M' },
  { id: 'YTD', label: 'YTD' },
  { id: '1Y', label: '1Y' },
  { id: 'All', label: 'All' },
];
const RANGE_WORDS: Record<Range, string> = { '1M': 'in 1 month', '3M': 'in 3 months', YTD: 'this year', '1Y': 'in 1 year', All: 'since your first file' };

export const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** A range's first day and the step between points. */
export function span(range: Range, today: string): [string, number] {
  const from =
    range === '1M' ? addDays(today, -30) : range === '3M' ? addDays(today, -91) : range === 'YTD' ? `${today.slice(0, 4)}-01-01` : range === '1Y' ? addDays(today, -365) : addDays(today, -365 * 3);
  const days = daysBetween(from, today);
  return [from, days > 400 ? 14 : days > 200 ? 7 : days > 60 ? 3 : 1];
}

/** "+$1,240 (+3.1%) in 1 year, including money you added or took out": the app can't tell growth from deposits. */
export function rangeWords(first: number, last: number, range: Range, currency: string): string {
  const change = last - first;
  const sign = change < 0 ? '-' : '+';
  const pct = first > 0 ? ` (${sign}${(Math.abs(change * 100) / first).toFixed(1)}%)` : '';
  return `${sign}${formatWholeMoney(Math.abs(change), currency)}${pct} ${RANGE_WORDS[range]}, including money you added or took out`;
}

/** "Fidelity: +2 shares since your Oct 31 file". */
export function changeWords(c: HoldingChange, unit: string, currency: string): string {
  const since = `since your ${shortDay(c.since)} file`;
  const q = c.quantityDeltaMicros == null ? '' : units(Math.abs(c.quantityDeltaMicros));
  const what =
    c.change === 'new'
      ? `New ${since}`
      : c.change === 'sold'
        ? `Sold ${since}${c.previousValueCents != null ? ` (${formatWholeMoney(c.previousValueCents, currency)} then)` : ''}`
        : `${c.change === 'more' ? '+' : '-'}${q} ${unit} ${since}`;
  return `${c.name}: ${what}`;
}

/** A CUSIP (9 letters and digits, some digits) is a fund's id, not a ticker anyone reads. */
export const isCusip = (s: string) => s.length === 9 && /^[A-Za-z0-9]+$/.test(s) && /\d/.test(s);
