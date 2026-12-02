import { create } from 'zustand';
import { ipc } from '@/lib/ipc';
import { MONTH_START_SETTING, cycleOf, cycleRange, readStartDay } from '@/lib/cycle';
import { budgetsForMonth } from '@/lib/budget-plan';
import { spendOf } from '@/lib/tx-type';
import { useNavStore } from '@/lib/stores/nav-store';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { buildRecurrings, reviewCount, reviewItems } from '@/features/analytics/recurrings-model';
import { cashOf, spendingOf } from '@/features/habits/plan-grades';
import { canShow, checklist, type Checklist, type ChecklistFacts } from './checklist-model';

/** Settings: Get started hidden for good, the month whose check-in was hidden, "Monthly check-in" (on unless '0'), and
 *  the month you last opened Cash flow (or Copy for AI) and Categories in. */
export const KEYS = {
  startHidden: 'checklist.start_hidden',
  monthHidden: 'checklist.month_hidden',
  monthly: 'checklist.monthly',
  lookedBack: 'checklist.looked_back',
  budgetsSeen: 'checklist.budgets_seen',
} as const;

const prevKey = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

interface ChecklistState {
  card: Checklist | null;
  /** The first load is done (the Dashboard waits for it, so nothing moves when the card arrives). */
  loaded: boolean;
  load(profileId: number | null, today: string): Promise<void>;
  /** Hide: Get started for good, or this month's check-in until next month. */
  hide(): Promise<void>;
}

/** The facts each step ticks from, read from the database. */
async function readFacts(profileId: number | null, today: string, month: string, startDay: number): Promise<Omit<ChecklistFacts, 'lookedBack' | 'budgetsSeen'>> {
  // The same two years Recurrings reads, so "Confirm your bills" counts exactly what its To review asks.
  const from = `${Number(today.slice(0, 4)) - 2}-01-01`;
  const [imports, rows, categories, plan, suggestions, checks, lookAlikes, unreviewed, worth, recurring] = await Promise.all([
    ipc().listImports(),
    ipc().listTransactions({ profileId, from, to: today }),
    ipc().listCategories(),
    ipc().getBudgetPlan(),
    ipc().recurringSuggestions(profileId),
    ipc().priceChecks(),
    ipc().lookAlikeRecurrings(),
    ipc().listTransactions({ profileId, reviewed: false }),
    ipc().netWorth(profileId, today),
    ipc().listRecurring(profileId),
  ]);
  const model = buildRecurrings({ recurring, transactions: rows, today, excludedCategoryIds: new Set(categories.filter((c) => c.excluded).map((c) => c.id)) });
  const review = reviewItems(model, { recurring, transactions: rows, lookAlikes, checks });
  const { spendingCents, otherCents } = spendingOf(rows, categories, today.slice(0, 7));
  const budgets = budgetsForMonth(plan, categories, month);
  const other = new Set(categories.filter((c) => c.isOther).map((c) => c.id));
  const last = cycleRange(prevKey(month), startDay);
  return {
    imports: imports.length,
    categorizedPct: spendingCents > 0 ? Math.floor(((spendingCents - otherCents) * 100) / spendingCents) : null,
    budgets: budgets.categories.some((c) => c.budgetCents != null && !c.archived) || budgets.groupBudgets.size > 0,
    billsToReview: suggestions.length + reviewCount(review),
    balances: cashOf(worth) != null,
    toReview: unreviewed.length,
    lastMonthOther: rows.filter((t) => t.postedOn >= last.first && t.postedOn <= last.last && spendOf(t) > 0 && (t.categoryId == null || other.has(t.categoryId))).length,
  };
}

export const useChecklistStore = create<ChecklistState>((set, get) => ({
  card: null,
  loaded: false,
  async load(profileId, today) {
    const keys = [MONTH_START_SETTING, KEYS.startHidden, KEYS.monthHidden, KEYS.monthly, KEYS.lookedBack, KEYS.budgetsSeen];
    const [start, startHidden, monthHidden, monthly, lookedBack, budgetsSeen] = await Promise.all(keys.map((k) => ipc().getSetting(k)));
    const startDay = readStartDay(start);
    const month = cycleOf(today, startDay);
    const prefs = { startHidden: startHidden === '1', monthHidden, monthly: monthly !== '0' };
    // Most days, once set up, no card can show: read nothing.
    if (!canShow(prefs, today, startDay)) {
      set({ card: null, loaded: true });
      return;
    }
    let facts: Awaited<ReturnType<typeof readFacts>>;
    try {
      facts = await readFacts(profileId, today, month, startDay);
    } catch {
      // A failed read never holds up the Dashboard: no card this time.
      set({ card: null, loaded: true });
      return;
    }
    const card = checklist({ ...facts, lookedBack: lookedBack === month, budgetsSeen: budgetsSeen === month }, prefs, today, startDay);
    set({ card, loaded: true });
  },
  async hide() {
    const card = get().card;
    if (!card) return;
    set({ card: null });
    if (card.kind === 'start') await ipc().setSetting(KEYS.startHidden, '1');
    else await ipc().setSetting(KEYS.monthHidden, card.month);
  },
}));

/** This month's key ("YYYY-MM", on the pay cycle). */
async function thisMonth(): Promise<string> {
  const startDay = readStartDay(await ipc().getSetting(MONTH_START_SETTING));
  return cycleOf(useAnalyticsStore.getState().today, startDay);
}

/** "Look back at October" is done: Cash flow opened, or a month copied for AI. */
export async function markLookedBack(): Promise<void> {
  await ipc().setSetting(KEYS.lookedBack, await thisMonth());
}

/** Opening Cash flow or Categories ticks the check-in's look-back and budgets steps. Returns how to stop. */
export function trackCheckInVisits(): () => void {
  return useNavStore.subscribe((s, before) => {
    if (s.section === before.section) return;
    if (s.section === 'cashflow') void markLookedBack();
    if (s.section === 'categories') void thisMonth().then((m) => ipc().setSetting(KEYS.budgetsSeen, m));
  });
}
