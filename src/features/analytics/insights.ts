// Pure insight derivation from loaded analytics, so the Insights screen stays
// a dumb renderer and the logic is unit-tested.

import type { BudgetStatus, CashFlow, Category, CategoryTotal, MonthlyTotal, Recurring } from '@/lib/types';
import { localeFor } from '@/lib/format';
import { displayCurrency } from '@/features/currency/currency-store';

export interface Insight {
  id: string;
  tone: 'good' | 'warn' | 'info';
  title: string;
  detail: string;
}

interface Input {
  monthly: MonthlyTotal[];
  categories: CategoryTotal[];
  budgets: BudgetStatus[];
  cashflow: CashFlow | null;
  recurring: Recurring[];
  categoryMeta: Record<number, Category>;
}

function money(cents: number): string {
  return new Intl.NumberFormat(localeFor(displayCurrency()), { style: 'currency', currency: displayCurrency(), maximumFractionDigits: 0 }).format(Math.abs(cents) / 100);
}

export function deriveInsights(input: Input): Insight[] {
  const { categories, cashflow, categoryMeta } = input;
  const out: Insight[] = [];

  if (cashflow) {
    const { netDeltaCents, current } = cashflow;
    if (current.netCents < 0) {
      out.push({ id: 'net-negative', tone: 'warn', title: 'Spending outpaced income', detail: `You were ${money(current.netCents)} in the red this period.` });
    } else if (netDeltaCents > 0) {
      out.push({ id: 'net-up', tone: 'good', title: 'Net improved', detail: `Up ${money(netDeltaCents)} versus the previous period.` });
    } else if (netDeltaCents < 0) {
      out.push({ id: 'net-down', tone: 'info', title: 'Net slipped', detail: `Down ${money(netDeltaCents)} versus the previous period.` });
    }
  }

  const top = categories[0];
  if (top && top.categoryId != null) {
    const name = categoryMeta[top.categoryId]?.name ?? 'a category';
    out.push({ id: 'top-category', tone: 'info', title: `${name} is your biggest expense`, detail: `${money(top.totalCents)} across ${top.count} transaction${top.count === 1 ? '' : 's'}.` });
  }

  // Budgets gone over or on pace to are insight cards in Your money habits (with a why and an action), not repeated here.

  return out;
}
