// Your money style, targets and hidden tips (saved in settings), and the history they're worked out from. Shared by
// Insights and the Dashboard so a choice made on one shows on the other.

import { MONTH_START_SETTING, cycleOf, readStartDay } from '@/lib/cycle';
import { coverHistory } from './insight-cards';
import { cashOf, spendingOf } from './plan-grades';
import { useEffect } from 'react';
import { create } from 'zustand';
import { ipc } from '@/lib/ipc';
import { budgetsForMonth } from '@/lib/budget-plan';
import type { BudgetStatus, Category, HabitsData, Recurring, Tag } from '@/lib/types';
import { IGNORED_TAGS_SETTING } from '@/lib/habits-memory';
import { buildRecurrings } from '@/features/analytics/recurrings-model';
import type { OutlookBill } from '@/features/analytics/recurring-outlook';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useScreen } from '@/app/shell/screen';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { MAX_TARGET, MIN_TARGET, type HiddenTip, type Style, type Tip, type TipAction } from './habits-model';
import { useNavStore } from '@/lib/stores/nav-store';
import { useUndoStore } from '@/features/undo/undo-store';

export const KEYS = {
  style: 'money_style',
  fire: 'habits_target_fire',
  soft: 'habits_target_soft',
  hidden: 'hidden_tips',
  choices: 'habits_budget_choices',
  /** Categories switched off in What to watch (a JSON array of ids). */
  unwatched: 'insights_unwatched_categories',
  /** Tags whose transactions What to watch ignores (read by the habits query too). */
  ignored: IGNORED_TAGS_SETTING,
} as const;

interface HabitsState {
  settingsLoaded: boolean;
  style: Style;
  /** Chosen targets; null means "use the default for my savings rate". */
  targets: Record<Style, number | null>;
  hidden: HiddenTip[];
  /** Categories put in or left out of the suggested budget. */
  choices: Record<number, boolean>;
  /** Each category's budget this month. */
  budgets: Record<number, number | null>;
  data: HabitsData | null;
  /** This month against each budget, for the budget cards. */
  statuses: BudgetStatus[];
  /** Past months for covering an overrun (see coverHistory). */
  cover: ReturnType<typeof coverHistory> | null;
  /** "Month starts on" (1 is calendar months). */
  startDay: number;
  /** Every bill with its usual charge and credit, for the overlapping-services card. */
  bills: OutlookBill[];
  categories: Category[];
  recurring: Recurring[];
  hasSavings: boolean;
  /** For Plan grades: checking and savings balances plus Cash assets (null: none), and the last 12 complete months'
   *  spending with the part in Other. */
  cashCents: number | null;
  gradeSpending: { spendingCents: number; otherCents: number };
  tags: Tag[];
  /** What to watch: categories switched off, and tags ignored. */
  unwatched: number[];
  ignored: number[];
  /** The category just switched off from a card's why, for its Undo. */
  stopped: { categoryId: number; name: string } | null;
  /** The profile and day the data was last loaded for (switching a tag reloads it). */
  loadedFor: { profileId: number | null; today: string } | null;
  setWatched(categoryId: number, on: boolean): Promise<void>;
  setIgnored(tagId: number, on: boolean): Promise<void>;
  stopWatching(categoryId: number, name: string): Promise<void>;
  undoStop(): Promise<void>;
  /** What the last cover did ("Took $80 from Fun for Dining."), for its Undo. */
  covered: string | null;
  /** Cover an overrun from a card: change the budgets as one named undo step, then re-read. */
  applyCover(a: Extract<TipAction, { to: 'cover' }>): Promise<void>;
  /** Undo the last cover (the app's ⌘Z) and re-read. */
  undoCover(): Promise<void>;
  loadSettings(): Promise<void>;
  loadData(profileId: number | null, today: string): Promise<void>;
  setStyle(style: Style): Promise<void>;
  setTarget(style: Style, target: number): Promise<void>;
  hide(tip: Tip, today: string): Promise<void>;
  unhide(id: string): Promise<void>;
  choose(categoryId: number, included: boolean): Promise<void>;
  /** Put every listed category in, or leave them all out. */
  chooseAll(categoryIds: number[], included: boolean): Promise<void>;
}

export const parseTarget = (v: string | null) => {
  const n = v == null ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(MAX_TARGET, Math.max(MIN_TARGET, n)) : null;
};
export const parseChoices = (v: string | null): Record<number, boolean> => {
  try {
    const o = v ? JSON.parse(v) : {};
    return o && typeof o === 'object' && !Array.isArray(o)
      ? Object.fromEntries(Object.entries(o).filter(([k, b]) => Number.isFinite(Number(k)) && typeof b === 'boolean').map(([k, b]) => [Number(k), b as boolean]))
      : {};
  } catch {
    return {};
  }
};
/** A JSON array of ids; anything else is none. */
export const parseIds = (v: string | null): number[] => {
  try {
    const x = JSON.parse(v ?? '[]');
    return Array.isArray(x) ? x.filter((n): n is number => typeof n === 'number') : [];
  } catch {
    return [];
  }
};

export const parseHidden = (v: string | null): HiddenTip[] => {
  try {
    const list = v ? JSON.parse(v) : [];
    return Array.isArray(list) ? list.filter((h) => h && typeof h.id === 'string' && typeof h.value === 'number') : [];
  } catch {
    return [];
  }
};

export const useHabitsStore = create<HabitsState>((set, get) => ({
  settingsLoaded: false,
  style: 'fire',
  targets: { fire: null, soft: null },
  hidden: [],
  choices: {},
  budgets: {},
  data: null,
  statuses: [],
  cover: null,
  startDay: 1,
  bills: [],
  categories: [],
  recurring: [],
  hasSavings: false,
  cashCents: null,
  gradeSpending: { spendingCents: 0, otherCents: 0 },
  tags: [],
  unwatched: [],
  ignored: [],
  stopped: null,
  covered: null,
  loadedFor: null,

  async setWatched(categoryId, on) {
    const unwatched = on ? get().unwatched.filter((id) => id !== categoryId) : [...new Set([...get().unwatched, categoryId])];
    set({ unwatched, stopped: on && get().stopped?.categoryId === categoryId ? null : get().stopped });
    await ipc().setSetting(KEYS.unwatched, JSON.stringify(unwatched));
  },
  async setIgnored(tagId, on) {
    const ignored = on ? [...new Set([...get().ignored, tagId])] : get().ignored.filter((id) => id !== tagId);
    set({ ignored });
    await ipc().setSetting(KEYS.ignored, JSON.stringify(ignored));
    const at = get().loadedFor;
    if (at) await get().loadData(at.profileId, at.today);
  },
  async stopWatching(categoryId, name) {
    await get().setWatched(categoryId, false);
    set({ stopped: { categoryId, name } });
  },
  async undoStop() {
    const s = get().stopped;
    if (!s) return;
    set({ stopped: null });
    await get().setWatched(s.categoryId, true);
  },
  async applyCover(a) {
    await ipc().coverBudgets(a.undoLabel, a.changes, a.scope, a.month);
    set({ covered: a.done });
    const at = get().loadedFor;
    if (at) await get().loadData(at.profileId, at.today);
    useNavStore.getState().refresh();
  },
  async undoCover() {
    set({ covered: null });
    await useUndoStore.getState().undo();
    const at = get().loadedFor;
    if (at) await get().loadData(at.profileId, at.today);
  },

  async loadSettings() {
    const [style, fire, soft, hidden, choices, unwatched, ignored] = await Promise.all(
      [KEYS.style, KEYS.fire, KEYS.soft, KEYS.hidden, KEYS.choices, KEYS.unwatched, KEYS.ignored].map((k) => ipc().getSetting(k)),
    );
    set({
      settingsLoaded: true,
      style: style === 'soft' ? 'soft' : 'fire',
      targets: { fire: parseTarget(fire), soft: parseTarget(soft) },
      hidden: parseHidden(hidden),
      choices: parseChoices(choices),
      unwatched: parseIds(unwatched),
      ignored: parseIds(ignored),
    });
  },
  async loadData(profileId, today) {
    // A year and a month of rows is enough for each bill's latest charge and the credit paired with it.
    const from = `${Number(today.slice(0, 4)) - 1}-${today.slice(5, 7)}-01`;
    const [data, categories, recurring, sources, plan, statuses, saved, rows, tags, start, worth] = await Promise.all([
      ipc().moneyHabits(profileId, today),
      ipc().listCategories(),
      ipc().analyticsRecurring(profileId, today),
      ipc().listSources(),
      ipc().getBudgetPlan(),
      ipc().analyticsBudgets(profileId, today),
      ipc().listRecurring(profileId),
      ipc().listTransactions({ profileId, from, to: today }),
      ipc().listTags(),
      ipc().getSetting(MONTH_START_SETTING),
      ipc().netWorth(profileId, today),
    ]);
    const bills = buildRecurrings({
      recurring: saved,
      transactions: rows,
      today,
      excludedCategoryIds: new Set(categories.filter((c) => c.excluded).map((c) => c.id)),
    }).outlook.bills;
    // Each category's budget this month, as Categories shows it (overrides and shared group budgets included).
    const month = budgetsForMonth(plan, categories, data.currentMonth).categories;
    const budgets = Object.fromEntries(month.filter((c) => c.budgetCents != null).map((c) => [c.id, c.budgetCents]));
    const startDay = readStartDay(start);
    const cover = coverHistory({ plan, categories, spending: data.spending ?? [], month: cycleOf(today, startDay), startDay, rows });
    set({ loadedFor: { profileId, today }, tags, data, categories, recurring, budgets, statuses, cover, startDay, bills,
      hasSavings: sources.some((s) => s.accountType === 'savings'),
      cashCents: cashOf(worth),
      gradeSpending: spendingOf(rows, categories, data.currentMonth),
    });
  },
  async setStyle(style) {
    set({ style });
    await ipc().setSetting(KEYS.style, style);
  },
  async setTarget(style, target) {
    const t = Math.min(MAX_TARGET, Math.max(MIN_TARGET, target));
    set({ targets: { ...get().targets, [style]: t } });
    await ipc().setSetting(KEYS[style], String(t));
  },
  async hide(tip, today) {
    const hidden = [...get().hidden.filter((h) => h.id !== tip.id), { id: tip.id, hiddenAt: today, value: tip.value }];
    set({ hidden });
    await ipc().setSetting(KEYS.hidden, JSON.stringify(hidden));
  },
  async choose(categoryId, included) {
    const choices = { ...get().choices, [categoryId]: included };
    set({ choices });
    await ipc().setSetting(KEYS.choices, JSON.stringify(choices));
  },
  async chooseAll(categoryIds, included) {
    const choices = { ...get().choices, ...Object.fromEntries(categoryIds.map((id) => [id, included])) };
    set({ choices });
    await ipc().setSetting(KEYS.choices, JSON.stringify(choices));
  },
  async unhide(id) {
    const hidden = get().hidden.filter((h) => h.id !== id);
    set({ hidden });
    await ipc().setSetting(KEYS.hidden, JSON.stringify(hidden));
  },
}));

/** Loads the settings once and the history whenever the profile, the day or the screen's return changes. */
export function useHabitsData() {
  const profileId = useProfileStore((s) => s.activeProfileId);
  const today = useAnalyticsStore((s) => s.today);
  const { activation } = useScreen();
  const settingsLoaded = useHabitsStore((s) => s.settingsLoaded);
  const loadSettings = useHabitsStore((s) => s.loadSettings);
  const loadData = useHabitsStore((s) => s.loadData);
  useEffect(() => {
    if (!settingsLoaded) void loadSettings();
  }, [settingsLoaded, loadSettings]);
  useEffect(() => {
    void loadData(profileId, today);
  }, [loadData, profileId, today, activation]);
}
