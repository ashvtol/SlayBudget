import { useEffect, useMemo, useState } from 'react';
import { defaultTarget, completeMonths, savingsRate } from '@/features/habits/habits-model';
import { KEYS, parseTarget } from '@/features/habits/habits-store';
import { budgetsForMonth } from '@/lib/budget-plan';
import { cycleLabel, cycleOf } from '@/lib/cycle';
import { ipc } from '@/lib/ipc';
import { takeHomeSuggestion } from '@/lib/paychecks';
import { useNavStore } from '@/lib/stores/nav-store';
import { PLAN_INCOME_SETTING, PLAN_SAVINGS_SETTING, type BudgetPlan, type Category, type Recurring, type Transaction } from '@/lib/types';
import { billsOutsideBudgets, budgetTotalCents, savingsSuggestion } from './plan';
import { PlanBlock } from './plan-block';
import { displayName } from './recurrings-model';

const readCents = (v: string | null) => (v != null && /^\d+$/.test(v) ? Number(v) : null);

/** The Plan block with its data: your take-home and savings (settings), the suggestions, this month's budgets and the
 *  bills no budget covers. */
export function PlanSection({ transactions, categories, plan, recurring, today, profileId, startDay = 1, onBudgets }: {
  transactions: Transaction[];
  categories: Category[];
  plan: BudgetPlan;
  recurring: Recurring[];
  today: string;
  profileId: number | null;
  /** "Month starts on": the plan is for this pay cycle. */
  startDay?: number;
  onBudgets(): void;
}) {
  const [saved, setSaved] = useState<{ income: number | null; savings: number | null; target: number | null } | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([
      ipc().getSetting(PLAN_INCOME_SETTING),
      ipc().getSetting(PLAN_SAVINGS_SETTING),
      ipc().getSetting(KEYS.style),
      ipc().getSetting(KEYS.fire),
      ipc().getSetting(KEYS.soft),
      ipc().moneyHabits(profileId, today),
    ]).then(([income, savings, style, fire, soft, habits]) => {
      if (!live) return;
      const s = style === 'soft' ? 'soft' : 'fire';
      const target = (s === 'fire' ? parseTarget(fire) : parseTarget(soft)) ?? defaultTarget(s, savingsRate(completeMonths(habits)));
      setSaved({ income: readCents(income), savings: readCents(savings), target });
    });
    return () => {
      live = false;
    };
  }, [profileId, today]);

  const monthKey = cycleOf(today, startDay);
  const lines = useMemo(() => {
    const month = budgetsForMonth(plan, categories, monthKey);
    const bills = billsOutsideBudgets(recurring, month, monthKey, today, startDay);
    const items = bills.ids.map((id) => {
      const r = recurring.find((x) => x.saved?.id === id)!;
      return { id, name: displayName(r), cents: billsOutsideBudgets([r], month, monthKey, today, startDay).cents };
    });
    return { budgetsCents: budgetTotalCents(month), bills: { cents: bills.cents, items }, suggestion: takeHomeSuggestion(transactions, today) };
  }, [plan, categories, recurring, transactions, monthKey, today, startDay]);

  if (!saved) return null;
  const store = (key: string, field: 'income' | 'savings') => (cents: number | null) => {
    setSaved((s) => (s ? { ...s, [field]: cents } : s));
    void ipc().setSetting(key, cents == null ? '' : String(cents));
  };
  return (
    <PlanBlock
      monthName={cycleLabel(monthKey, startDay)}
      takeHomeCents={saved.income}
      takeHomeSuggestion={lines.suggestion}
      savingsCents={saved.savings}
      savingsSuggestionCents={savingsSuggestion(saved.target, saved.income, (saved.income ?? 0) - lines.budgetsCents - lines.bills.cents)}
      budgetsCents={lines.budgetsCents}
      bills={lines.bills}
      onTakeHome={store(PLAN_INCOME_SETTING, 'income')}
      onSavings={store(PLAN_SAVINGS_SETTING, 'savings')}
      onBudgets={onBudgets}
      onBill={(id) => useNavStore.getState().openIntent({ kind: 'recurring', id })}
    />
  );
}
