import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import type { Category, Transaction } from '@/lib/types';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useNavStore } from '@/lib/stores/nav-store';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { DashboardTips } from './dashboard-tips';
import { useHabitsStore } from './habits-store';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import { setFormatAmountsHidden } from '@/lib/format';


afterEach(() => cleanup());

const cat = (id: number, name: string, extra: Partial<Category> = {}): Category => ({
  id, groupId: 1, name, emoji: null, color: null, budgetCents: null, excluded: false, kind: 'expense', sortOrder: id, archived: false, ...extra,
});
let nextId = 1;
const tx = (postedOn: string, amountCents: number, categoryId: number, txType: Transaction['txType'] = 'regular'): Transaction => ({
  id: nextId++, profileId: 1, sourceId: 1, postedOn, description: 'X', merchant: 'x', amountCents, currency: 'USD',
  categoryId, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType,
});

beforeEach(() => {
  // Six months: $6,200 in; $4,000 rent makes needs 65% of income (a warn tip).
  const rows: Transaction[] = [];
  for (let i = 0; i < 6; i++) {
    const m = new Date(Date.UTC(2026, 5 + i, 1)).toISOString().slice(0, 7);
    rows.push(tx(`${m}-01`, 620000, 4, 'income'), tx(`${m}-02`, -400000, 1), tx(`${m}-05`, -70000, 2));
  }
  setIpc(createMemoryIpc({ categories: [cat(1, 'Rent'), cat(2, 'Restaurants'), cat(4, 'Salary', { kind: 'income' })], transactions: rows }));
  useProfileStore.setState({ activeProfileId: null });
  useAnalyticsStore.setState({ today: '2026-11-21' });
  useHabitsStore.setState(useHabitsStore.getInitialState());
});

describe('Dashboard Insights card', () => {
  it('13. shows the style, the savings rate against the target, and the three most useful cards', async () => {
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    await waitFor(() => expect(card).toHaveTextContent('🔥 Savings rate'));
    expect(card).toHaveTextContent('24% of 35% goal');
    const tips = within(card).getAllByRole('article');
    expect(tips).toHaveLength(3);
    expect(tips[0]).toHaveAccessibleName('Needs take most of your income');
  });

  it('leaves out hidden tips', async () => {
    await ipc().setSetting('hidden_tips', JSON.stringify([{ id: 'split', hiddenAt: '2026-11-20', value: 24 }]));
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    // Only two cards are left in this history once the split is hidden.
    await waitFor(() => expect(within(card).getAllByRole('article')).toHaveLength(2));
    expect(within(card).queryByRole('article', { name: 'Needs take most of your income' })).not.toBeInTheDocument();
  });

  it('links to Insights', async () => {
    const user = userEvent.setup();
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    await user.click(within(card).getByRole('button', { name: /Insights/ }));
    expect(useNavStore.getState().section).toBe('insights');
  });

  it('leads with a budget gone over this month (its budget and spending reach the card)', async () => {
    setIpc(createMemoryIpc({
      categories: [cat(1, 'Rent'), cat(2, 'Restaurants', { budgetCents: 150000 }), cat(4, 'Salary', { kind: 'income' })],
      transactions: [...(await ipc().listTransactions({})), tx('2026-11-10', -90000, 2)],
    }));
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    await waitFor(() => expect(within(card).getAllByRole('article')[0]).toHaveAccessibleName('Restaurants is $100 over this month'));
  });

  it('14. "Why am I seeing this?" shows the facts over the page, and Escape or a click outside closes it', async () => {
    const user = userEvent.setup();
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    const first = await within(card).findByRole('article', { name: 'Needs take most of your income' });
    await user.click(within(first).getByRole('button', { name: 'Why am I seeing this?' }));
    const why = screen.getByRole('dialog', { name: 'Why am I seeing this?' });
    expect(why).toHaveTextContent('Needs: 65% of income (aim 50%)');
    // It floats over the card: opening it moves nothing.
    expect(why.className).toContain('absolute');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(within(first).getByRole('button', { name: 'Why am I seeing this?' }));
    await user.click(card);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  // Restaurants: $1,600 spent of $1,500 by Nov 21 ($700 + $900). Shopping: a $1,000 budget, nothing spent.
  const overSetup = async () => {
    setIpc(createMemoryIpc({
      categories: [cat(1, 'Rent'), cat(2, 'Restaurants', { budgetCents: 150000 }), cat(3, 'Shopping', { budgetCents: 100000 }), cat(4, 'Salary', { kind: 'income' })],
      transactions: [...(await ipc().listTransactions({})), tx('2026-11-10', -90000, 2)],
    }));
  };

  it('8. Take $100 from Shopping covers it in one click; a note says so and Undo brings the card back', async () => {
    await overSetup();
    const user = userEvent.setup();
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    const over = await within(card).findByRole('article', { name: 'Restaurants is $100 over this month' });
    expect(over).toHaveTextContent('Shopping can spare $1,000 this month.');
    await user.click(within(over).getByRole('button', { name: 'Take $100 from Shopping' }));
    await waitFor(() => expect(within(card).queryByRole('article', { name: 'Restaurants is $100 over this month' })).not.toBeInTheDocument());
    const plan = await ipc().getBudgetPlan();
    expect(plan.months).toEqual(expect.arrayContaining([
      { categoryId: 2, month: '2026-11', amountCents: 160000 },
      { categoryId: 3, month: '2026-11', amountCents: 90000 },
    ]));
    expect((await ipc().undoState()).undo).toBe('Cover Restaurants from Shopping');
    expect(card).toHaveTextContent('Took $100 from Shopping for Restaurants.');
    await user.click(within(card).getByRole('button', { name: 'Undo' }));
    await within(card).findByRole('article', { name: 'Restaurants is $100 over this month' });
    expect(card).not.toHaveTextContent('Took $100 from Shopping');
  });

  it('12. Other ways lists every cover, and Review budget opens that category in Categories', async () => {
    await overSetup();
    const user = userEvent.setup();
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    const over = await within(card).findByRole('article', { name: 'Restaurants is $100 over this month' });
    await user.click(within(over).getByRole('button', { name: 'Other ways' }));
    const menu = screen.getByRole('menu', { name: 'Other ways' });
    expect(within(menu).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Take from Shopping · can spare $1,000', 'Cover from savings', 'Review budget']);
    // 14. It floats over the card: opening it moves nothing.
    expect(menu.className).toContain('absolute');
    await user.click(within(menu).getByRole('menuitem', { name: 'Review budget' }));
    expect(useNavStore.getState().section).toBe('categories');
    expect(useNavStore.getState().intent?.target).toEqual({ kind: 'category', id: 2, month: '2026-11' });
  });

  it('Other ways closes on Escape', async () => {
    await overSetup();
    const user = userEvent.setup();
    render(<DashboardTips />);
    const over = await screen.findByRole('article', { name: 'Restaurants is $100 over this month' });
    await user.click(within(over).getByRole('button', { name: 'Other ways' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'Other ways' })).not.toBeInTheDocument();
  });

  it('15. Hide amounts masks the amounts on the cover button', async () => {
    await overSetup();
    setFormatAmountsHidden(true);
    try {
      render(<DashboardTips />);
      const over = await screen.findByRole('article', { name: 'Restaurants is ••• over this month' });
      expect(within(over).getByRole('button', { name: 'Take ••• from Shopping' })).toBeInTheDocument();
    } finally {
      setFormatAmountsHidden(false);
    }
  });

  it('15. a higher-than-usual card\'s action opens its transactions this month', async () => {
    setIpc(createMemoryIpc({
      categories: [cat(1, 'Rent'), cat(2, 'Restaurants'), cat(4, 'Salary', { kind: 'income' })],
      transactions: [...(await ipc().listTransactions({})), tx('2026-11-10', -90000, 2)],
    }));
    const user = userEvent.setup();
    render(<DashboardTips />);
    const card = await screen.findByRole('region', { name: 'Insights' });
    const high = await within(card).findByRole('article', { name: 'Restaurants is higher than usual' });
    await user.click(within(high).getByRole('button', { name: 'Show the 2 transactions' }));
    expect(useNavStore.getState().section).toBe('transactions');
    await waitFor(() => expect(useTransactionsStore.getState().filter).toMatchObject({ categoryIds: [2], months: ['2026-11'] }));
  });

  it('is not shown without history', async () => {
    setIpc(createMemoryIpc({ transactions: [] }));
    const { container } = render(<DashboardTips />);
    await waitFor(() => expect(useHabitsStore.getState().data).not.toBeNull());
    expect(container).toBeEmptyDOMElement();
  });
});
