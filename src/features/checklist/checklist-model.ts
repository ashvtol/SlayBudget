// Get started and Monthly tasks (spec/SPEC-get-started.md): one card at the top of the Dashboard. Get started until the
// app is set up, then a check-in on each month's first 7 days. Every step ticks itself from the data; never by hand.

import { cycleOf, cycleRange } from '@/lib/cycle';

export type StepId = 'import' | 'categories' | 'budgets' | 'bills' | 'balances' | 'review' | 'other' | 'answer' | 'look-back' | 'budgets-month';

export interface Step {
  id: StepId;
  label: string;
  /** "4 to review", "12": what's left, when there's a count. */
  count?: string;
  done: boolean;
}

export interface Checklist {
  kind: 'start' | 'month';
  title: string;
  steps: Step[];
  done: number;
  total: number;
  allDone: boolean;
  /** The month a check-in is for ("YYYY-MM"), for Hide for this month. */
  month: string;
}

/** What the app knows, from the data. */
export interface ChecklistFacts {
  imports: number;
  /** Share of the last 12 months' spending outside Other; null with no spending. */
  categorizedPct: number | null;
  budgets: boolean;
  /** Recurrings' questions: suggested bills, look-alikes, "New price?". */
  billsToReview: number;
  /** A checking or savings balance, or a Cash asset. */
  balances: boolean;
  /** Transactions to review. */
  toReview: number;
  /** Last month's transactions in Other (or uncategorized). */
  lastMonthOther: number;
  /** Opened Cash flow (or Copy for AI), and Categories, this month. */
  lookedBack: boolean;
  budgetsSeen: boolean;
}

export interface ChecklistPrefs {
  startHidden: boolean;
  /** The month whose check-in was hidden ("YYYY-MM"). */
  monthHidden: string | null;
  /** Settings' "Monthly check-in". */
  monthly: boolean;
}

/** How many days a check-in shows, from the month's first day. */
export const CHECK_IN_DAYS = 7;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CATEGORIZED_DONE = 90;

const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1];
const prevKey = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

function card(kind: Checklist['kind'], title: string, steps: Step[], month: string): Checklist {
  const done = steps.filter((s) => s.done).length;
  return { kind, title, steps, done, total: steps.length, allDone: done === steps.length, month };
}

/** Whether a check-in is due today by the settings alone: on, within its 7 days, and not hidden for this month. */
function checkInDay(p: ChecklistPrefs, today: string, startDay: number): boolean {
  const month = cycleOf(today, startDay);
  const first = cycleRange(month, startDay).first;
  const day = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000);
  return p.monthly && day < CHECK_IN_DAYS && p.monthHidden !== month;
}

/** Whether any card could show today, before reading the data: most days, once set up, nothing is read at all. */
export function canShow(p: ChecklistPrefs, today: string, startDay: number): boolean {
  return !p.startHidden || checkInDay(p, today, startDay);
}

/** The card to show today, or null. */
export function checklist(f: ChecklistFacts, p: ChecklistPrefs, today: string, startDay: number): Checklist | null {
  const month = cycleOf(today, startDay);
  const start = card(
    'start',
    'Get started',
    [
      { id: 'import', label: 'Import a statement', done: f.imports > 0 },
      { id: 'categories', label: 'Check your categories', done: f.categorizedPct != null && f.categorizedPct >= CATEGORIZED_DONE },
      { id: 'budgets', label: 'Set budgets', done: f.budgets },
      { id: 'bills', label: 'Confirm your bills', count: f.billsToReview > 0 ? `${f.billsToReview} to review` : undefined, done: f.imports > 0 && f.billsToReview === 0 },
      { id: 'balances', label: 'Add your account balances', done: f.balances },
    ],
    month,
  );
  if (start.allDone) start.title = "You're set up";

  // The check-in: the month's first 7 days, once Get started is done or hidden, unless switched off or hidden.
  const due = checkInDay(p, today, startDay) && (start.allDone || p.startHidden);
  if (due) {
    return card(
      'month',
      `${monthName(month)} check-in`,
      [
        { id: 'review', label: 'Review new transactions', count: f.toReview > 0 ? String(f.toReview) : undefined, done: f.toReview === 0 },
        { id: 'other', label: "Clean up last month's Other", count: f.lastMonthOther > 0 ? String(f.lastMonthOther) : undefined, done: f.lastMonthOther === 0 },
        { id: 'answer', label: 'Answer bill questions', count: f.billsToReview > 0 ? String(f.billsToReview) : undefined, done: f.billsToReview === 0 },
        { id: 'look-back', label: `Look back at ${monthName(prevKey(month))}`, done: f.lookedBack },
        { id: 'budgets-month', label: `Check ${monthName(month)}'s budgets`, done: f.budgetsSeen },
      ],
      month,
    );
  }
  return p.startHidden ? null : start;
}
