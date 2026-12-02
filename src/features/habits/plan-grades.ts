// Plan grades (spec/SPEC-plan-grades.md): Weak, Fair, Good or Excellent on four Money habits numbers, each with why and
// what the next level takes. Fixed rules of thumb, the same for everyone; never a score.

import type { Category, HabitsData, NetWorth, Transaction } from '@/lib/types';
import { spendOf } from '@/lib/tx-type';
import { formatCurrency } from '@/lib/format';
import { avgIncome, avgSpend, completeMonths, emergencyRange, incomeMonths, savingsRate } from './habits-model';

export type Level = 'weak' | 'fair' | 'good' | 'excellent';
export type GradeId = 'savings' | 'needs' | 'emergency' | 'categorized';

/** Where to act on a grade. */
export type GradeLink = 'suggested-budget' | 'categories' | 'net-worth' | 'clean-up-other';

export interface Grade {
  id: GradeId;
  name: string;
  /** The number as shown ("18%", "1.8 months"); empty when not graded. */
  value: string;
  /** null: not graded (see `missing`). */
  level: Level | null;
  why: string;
  next: string;
  missing?: string;
  link: GradeLink;
}

export interface GradeInput {
  data: HabitsData;
  /** Checking and savings balances plus Cash assets; null when there's none of them. */
  cashCents: number | null;
  /** The last 12 months' spending, and the part of it in Other (or uncategorized). */
  spendingCents: number;
  otherCents: number;
  currency: string;
  today: string;
}

/** Where each level starts. `down`: lower is better (a level starts at or below its number). */
export const THRESHOLDS: Record<GradeId, { fair: number; good: number; excellent: number; down?: boolean; unit: string }> = {
  savings: { fair: 10, good: 15, excellent: 25, unit: '%' },
  needs: { fair: 75, good: 60, excellent: 50, down: true, unit: '%' },
  emergency: { fair: 1, good: 3, excellent: 6, unit: ' months' },
  categorized: { fair: 80, good: 90, excellent: 98, unit: '%' },
};
export const LEVEL_NAME: Record<Level, string> = { weak: 'Weak', fair: 'Fair', good: 'Good', excellent: 'Excellent' };
const ORDER: GradeId[] = ['savings', 'needs', 'emergency', 'categorized'];
const RANK: Record<Level, number> = { weak: 0, fair: 1, good: 2, excellent: 3 };
const LEVELS: Level[] = ['weak', 'fair', 'good', 'excellent'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function levelOf(id: GradeId, value: number): Level {
  const t = THRESHOLDS[id];
  const reached = (at: number) => (t.down ? value <= at : value >= at);
  if (reached(t.excellent)) return 'excellent';
  if (reached(t.good)) return 'good';
  if (t.down ? value <= t.fair : value >= t.fair) return 'fair';
  return 'weak';
}

/** The next level up and where it starts; null at Excellent. */
function nextLevel(id: GradeId, level: Level): { level: Level; at: number } | null {
  const up = LEVELS[RANK[level] + 1] as Exclude<Level, 'weak'> | undefined;
  return up ? { level: up, at: THRESHOLDS[id][up] } : null;
}
const orMore = (id: GradeId) => (THRESHOLDS[id].down ? 'or less' : 'or more');
const to10 = (cents: number) => Math.round(cents / 1000) * 1000;

export function planGrades(input: GradeInput): Grade[] {
  const money = (cents: number) => formatCurrency(Math.abs(cents) / 100, input.currency, { maximumFractionDigits: 0, minimumFractionDigits: 0 });
  const complete = completeMonths(input.data);
  const withIncome = incomeMonths(complete).slice(-12);
  const history = withIncome.length === 0 ? 'Needs income in your statements.' : withIncome.length < 3 ? 'Needs 3 months of history with income.' : null;
  const income = avgIncome(complete);
  const saved = income - avgSpend(complete);
  const grades: Grade[] = [];
  const notGraded = (id: GradeId, name: string, missing: string, link: GradeLink): Grade => ({ id, name, value: '', level: null, why: '', next: '', missing, link });

  // Savings rate.
  const rate = savingsRate(complete);
  if (history || rate == null) grades.push(notGraded('savings', 'Savings rate', history ?? 'Needs 3 months of history with income.', 'suggested-budget'));
  else {
    const level = levelOf('savings', rate);
    const up = nextLevel('savings', level);
    const n = withIncome.length;
    grades.push({
      id: 'savings',
      name: 'Savings rate',
      value: `${rate}%`,
      level,
      why: rate >= 0 ? `You keep ${rate}% of what comes in, over the last ${n} months.` : `${money(-saved)} a month more spent than came in, over the last ${n} months.`,
      next: up ? `${LEVEL_NAME[up.level]} is ${up.at}% ${orMore('savings')}: about ${money(to10(((up.at - rate) / 100) * income))} a month more saved.` : 'Keep it at 25% or more.',
      link: 'suggested-budget',
    });
  }

  // Needs: essentials over income, the same months.
  if (history) grades.push(notGraded('needs', 'Needs', history, 'categories'));
  else {
    const essentials = Math.round(withIncome.reduce((s, m) => s + m.essentialCents, 0) / withIncome.length);
    const share = Math.round((essentials / income) * 100);
    const level = levelOf('needs', share);
    const up = nextLevel('needs', level);
    grades.push({
      id: 'needs',
      name: 'Needs',
      value: `${share}%`,
      level,
      why: `Needs take ${share}% of income: ${money(essentials)} of ${money(income)} a month.`,
      next: up ? `${LEVEL_NAME[up.level]} is ${up.at}% ${orMore('needs')}: about ${money(to10(essentials - (up.at / 100) * income))} a month less on needs, or more income.` : 'Keep needs at 50% or less.',
      link: 'categories',
    });
  }

  // Emergency fund: cash over a month of essentials.
  const fund = emergencyRange(input.data);
  if (history || !fund || fund.monthlyCents <= 0) grades.push(notGraded('emergency', 'Emergency fund', history ?? 'Needs 3 months of history with income.', 'net-worth'));
  else if (input.cashCents == null) grades.push(notGraded('emergency', 'Emergency fund', 'Add your account balances in Net worth.', 'net-worth'));
  else {
    const cash = Math.max(0, input.cashCents);
    const months = cash / fund.monthlyCents;
    const level = levelOf('emergency', months);
    const up = nextLevel('emergency', level);
    let next = 'Keep 6 months or more aside.';
    if (up) {
      const more = up.at * fund.monthlyCents - cash;
      next = `${LEVEL_NAME[up.level]} is ${up.at} months: ${money(more)} more.`;
      if (saved > 0) {
        const [y, m] = input.today.split('-').map(Number);
        const k = m - 1 + Math.ceil(more / saved);
        next += ` Saving ${money(saved)} a month, as you do now, gets there by ${MONTHS[k % 12]} ${y + Math.floor(k / 12)}.`;
      }
    }
    grades.push({
      id: 'emergency',
      name: 'Emergency fund',
      value: cash === 0 ? '0 months' : `${months.toFixed(1)} months`,
      level,
      why: `${money(cash)} in checking and savings; a month of essentials is about ${money(fund.monthlyCents)}.`,
      next,
      link: 'net-worth',
    });
  }

  // Categorized: spending not in Other.
  if (input.spendingCents <= 0) grades.push(notGraded('categorized', 'Categorized', 'Needs spending in your statements.', 'clean-up-other'));
  else {
    const share = Math.floor(((input.spendingCents - input.otherCents) * 100) / input.spendingCents);
    const level = levelOf('categorized', share);
    const up = nextLevel('categorized', level);
    grades.push({
      id: 'categorized',
      name: 'Categorized',
      value: `${share}%`,
      level,
      why: `${money(input.otherCents)} of ${money(input.spendingCents)} spent in the last 12 months is in Other.`,
      next: up
        ? `${LEVEL_NAME[up.level]} is ${up.at}% ${orMore('categorized')}: categorize about ${money(input.otherCents - ((100 - up.at) / 100) * input.spendingCents)} more.`
        : 'Keep it at 98% or more: categorize new charges as they come.',
      link: 'clean-up-other',
    });
  }

  // The weakest first, then the table's order; not graded last.
  const rank = (g: Grade) => (g.level == null ? 4 : RANK[g.level]);
  return grades.sort((a, b) => rank(a) - rank(b) || ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}

/** Cash for the emergency fund: checking and savings balances plus Cash assets (Net worth); null with none of them. */
export function cashOf(nw: Pick<NetWorth, 'accounts' | 'assets'>): number | null {
  const accounts = nw.accounts.filter((a) => (a.accountType === 'checking' || a.accountType === 'savings') && a.balance != null);
  const assets = nw.assets.filter((a) => a.kind === 'cash' && a.cents != null);
  if (accounts.length === 0 && assets.length === 0) return null;
  return accounts.reduce((s, a) => s + a.balance!.displayCents, 0) + assets.reduce((s, a) => s + (a.cents as number), 0);
}

/** The last 12 complete months' spending (before `currentMonth`, "YYYY-MM"), and the part in Other or uncategorized. */
export function spendingOf(
  rows: Pick<Transaction, 'postedOn' | 'amountCents' | 'categoryId' | 'txType'>[],
  categories: Pick<Category, 'id' | 'excluded' | 'isOther'>[],
  currentMonth: string,
): { spendingCents: number; otherCents: number } {
  const [y, m] = currentMonth.split('-').map(Number);
  const from = `${y - 1}-${String(m).padStart(2, '0')}-01`;
  const to = `${currentMonth}-01`;
  const excluded = new Set(categories.filter((c) => c.excluded).map((c) => c.id));
  const other = new Set(categories.filter((c) => c.isOther).map((c) => c.id));
  let spendingCents = 0;
  let otherCents = 0;
  for (const t of rows) {
    if (t.postedOn < from || t.postedOn >= to || (t.categoryId != null && excluded.has(t.categoryId))) continue;
    const spent = spendOf(t);
    spendingCents += spent;
    if (t.categoryId == null || other.has(t.categoryId)) otherCents += spent;
  }
  return { spendingCents, otherCents };
}
