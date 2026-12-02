import { useScreen } from '@/app/shell/screen';
import { usualEveryday } from './month-projection';
import { PACE_FROM_DAY } from '@/features/habits/insight-cards';
import { useEffect, useState } from 'react';
import { ipc } from '@/lib/ipc';
import { MONTH_START_SETTING, cycleOf, cycleRange, readStartDay } from '@/lib/cycle';
import { withGroupColors } from '@/lib/category-colors';
import { SPREAD_BILLS_SETTING, type Category, type CategoryGroup, type Source, type Transaction } from '@/lib/types';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useAnalyticsStore } from './analytics-store';
import { buildDashboard, type DashboardModel } from './dashboard-model';

export interface DashboardData {
  model: DashboardModel;
  toReview: Transaction[];
  /** Transactions in Other (or uncategorized), across all profiles. */
  otherCount: number;
  /** Transactions with a suggested category to check. */
  suggestedCount: number;
  categoriesById: Record<number, Category>;
  groupsById: Record<number, CategoryGroup>;
  sourcesById: Record<number, Source>;
  /** Your usual month's everyday spending, for the estimate on days 1 to 6 (null after, or with under 3 months). */
  usualEverydayCents: number | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Loads last month and this month for the active profile and builds the dashboard model. `version` reloads it (a page
 *  that changes budgets or bills passes its own). */
export function useDashboardData(version = 0): DashboardData | null {
  const profileId = useProfileStore((s) => s.activeProfileId);
  const today = useAnalyticsStore((s) => s.today);
  const { activation } = useScreen();
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      // "Month starts on": load from the previous month's first day (payday, or the 1st).
      const startDay = readStartDay(await ipc().getSetting(MONTH_START_SETTING));
      const key = cycleOf(today, startDay);
      const [y, m] = key.split('-').map(Number);
      const prevStart = cycleRange(m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`, startDay).first;
      // Days 1 to 6: the estimate uses your usual month, so read six months back (only then).
      const dayOfMonth = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${cycleRange(key, startDay).first}T00:00:00Z`)) / 86_400_000) + 1;
      const early = dayOfMonth < PACE_FROM_DAY;
      const from = early ? cycleRange(`${m <= 6 ? y - 1 : y}-${pad(((m - 7 + 12) % 12) + 1)}`, startDay).first : prevStart;
      const [transactions, categories, groups, recurring, toReview, sources, other, plan, suggestedCount, spreadSetting] = await Promise.all([
        ipc().listTransactions({ profileId, from, to: today }),
        ipc().listCategories(),
        ipc().listCategoryGroups(),
        ipc().analyticsRecurring(profileId, today),
        ipc().listTransactions({ profileId, reviewed: false, limit: 6 }),
        ipc().listSources(),
        ipc().otherGroups(),
        ipc().getBudgetPlan(),
        ipc().suggestionCount(profileId),
        ipc().getSetting(SPREAD_BILLS_SETTING),
      ]);
      if (!live) return;
      setData({
        // Spreading bills that aren't monthly is on unless switched off.
        model: buildDashboard({ transactions, categories, groups, recurring, today, plan, spread: spreadSetting !== '0', startDay }),
        toReview,
        otherCount: other.reduce((n, g) => n + g.count, 0),
        suggestedCount,
        categoriesById: Object.fromEntries(withGroupColors(categories, groups).map((c) => [c.id, c])),
        groupsById: Object.fromEntries(groups.map((g) => [g.id, g])),
        sourcesById: Object.fromEntries(sources.map((s) => [s.id, s])),
        usualEverydayCents: early ? usualEveryday(transactions, categories, key, startDay) : null,
      });
    })();
    return () => {
      live = false;
    };
  }, [profileId, today, activation, version]);

  return data;
}
