import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { historyArea } from '@/features/charts/svg/budget-history-chart';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { createMemoryIpc, setIpc, ipc } from '@/lib/ipc';
import type { Category, CategoryGroup, Transaction } from '@/lib/types';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useAnalyticsStore } from './analytics-store';
import { CategoriesPage } from './categories-page';
import { useNavStore } from '@/lib/stores/nav-store';

afterEach(() => cleanup());

const groups: CategoryGroup[] = [
  { id: 1, name: 'Home', emoji: '🏠', color: '#4c85ee', sortOrder: 0 },
  { id: 2, name: 'Food & Drink', emoji: '🍔', color: '#e8743b', sortOrder: 1 },
];
const cat = (id: number, groupId: number, name: string, budgetCents: number | null): Category => ({
  id, groupId, name, emoji: null, color: null, budgetCents, excluded: false, kind: 'expense', sortOrder: id, archived: false,
});
let nextId = 1;
const tx = (postedOn: string, amountCents: number, categoryId: number): Transaction => ({
  id: nextId++, profileId: 1, sourceId: 1, postedOn, description: 'X', merchant: 'x', amountCents, currency: 'USD',
  categoryId, categoryLocked: false, reviewed: true, notes: null, refundOf: null,
});

async function setup() {
  setIpc(createMemoryIpc({
    groups,
    categories: [cat(10, 1, 'Rent', 220000), cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', 20000)],
    transactions: [tx('2026-11-01', -220000, 10), tx('2026-11-03', -12000, 20), tx('2026-11-04', -4000, 21)],
  }));
  useProfileStore.setState({ activeProfileId: null });
  useAnalyticsStore.setState({ today: '2026-11-21' });
  render(<CategoriesPage />);
  await screen.findByRole('region', { name: 'Budget summary' });
}

const tree = () => screen.getByRole('grid', { name: 'Categories' });
const details = () => screen.getByRole('region', { name: 'Details' });

describe('CategoriesPage', () => {
  it('summarises this month against the budget and last month, and this year against last', async () => {
    await setup();
    const summary = screen.getByRole('region', { name: 'Budget summary' });
    expect(summary).toHaveTextContent('November$2,360 spent');
    // The same "left" as the Dashboard's Monthly spending, with the same sum.
    await waitFor(() => expect(summary).toHaveTextContent('$340 left to spend'));
    expect(summary).toHaveTextContent('$2,700 budgeted − $2,360 spent');
    expect(summary).not.toHaveTextContent('left of');
    expect(summary).toHaveTextContent('Nothing in October to compare');
    const ring = within(summary).getByRole('img', { name: 'Spent vs budget' });
    expect(ring).toHaveTextContent('87%spent');
    expect(ring.querySelector('[data-part="spent"]')?.getAttribute('stroke')).toBe('var(--pos)');
    // No month-by-month chart here: the detail pane beside it already shows each month against the budget.
    expect(within(summary).queryByRole('img', { name: /each month/ })).not.toBeInTheDocument();
    const year = within(summary).getByRole('table', { name: 'Spending by year' });
    expect(within(year).getByRole('row', { name: /^This year/ })).toHaveTextContent('$2,360');
  });

  it('shows groups and categories with spent and budget', async () => {
    await setup();
    expect(within(tree()).getByRole('row', { name: /Food & Drink/ })).toHaveTextContent('$160');
    expect(within(tree()).getByRole('row', { name: /Groceries/ })).toHaveTextContent('$120');
    expect(within(tree()).getByRole('row', { name: /Groceries/ })).toHaveTextContent('$300');
  });

  it('details all categories by default with history, metrics and the biggest this month (not the list again)', async () => {
    await setup();
    expect(within(details()).getByRole('heading', { name: 'All categories' })).toBeInTheDocument();
    await waitFor(() => expect(details()).toHaveTextContent('$340 left'));
    expect(within(details()).getByRole('img', { name: 'Budget history' })).toBeInTheDocument();
    expect(within(details()).getByRole('table', { name: 'Key metrics' })).toHaveTextContent('2026');
    expect(within(details()).queryByRole('table', { name: 'Category budgets' })).toBeNull();
    const biggest = within(details()).getByRole('list', { name: 'Biggest in November' });
    expect(within(biggest).getAllByRole('listitem').map((r) => r.textContent?.split('$')[0])).toEqual(['Rent', 'Groceries', 'Restaurants']);
  });

  it('the list shows what is left in each category', async () => {
    await setup();
    expect(within(tree()).getByRole('row', { name: /Groceries/ })).toHaveTextContent('$180');
  });

  it('selects a category from the tree', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(within(tree()).getByRole('row', { name: /Groceries/ }));
    expect(within(details()).getByRole('heading', { name: 'Groceries' })).toBeInTheDocument();
    expect(details()).toHaveTextContent('$180 left');
  });

  it('edits a budget', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    const input = within(details()).getByRole('textbox', { name: 'Budget for Groceries' });
    await user.clear(input);
    await user.type(input, '400{Enter}');
    await waitFor(async () => expect((await ipc().listCategories()).find((c) => c.id === 20)?.budgetCents).toBe(40000));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Budget summary' })).toHaveTextContent('$2,800 budgeted'));
  });

  it('excludes the selected category', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(within(tree()).getByRole('row', { name: /Restaurants/ }));
    await user.click(screen.getByRole('button', { name: 'Category actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Type' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Excluded' }));
    await waitFor(() => expect(within(screen.getByRole('grid', { name: 'Excluded' })).getByRole('row', { name: /Restaurants/ })).toBeInTheDocument());
    expect(within(tree()).queryByRole('row', { name: /Restaurants/ })).not.toBeInTheDocument();
  });

  it('collapses a group', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(within(tree()).getByRole('button', { name: 'Collapse Food & Drink' }));
    expect(within(tree()).queryByRole('row', { name: /Groceries/ })).not.toBeInTheDocument();
  });

  it('clears a budget when the amount is emptied', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    await user.clear(within(details()).getByRole('textbox', { name: 'Budget for Restaurants' }));
    await user.keyboard('{Enter}');
    await waitFor(async () => expect((await ipc().listCategories()).find((c) => c.id === 21)?.budgetCents).toBeNull());
  });

  it('adds a category from the + menu and selects it', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.click(screen.getByRole('menuitem', { name: /Pets/ }));
    await waitFor(() => expect(within(tree()).getByRole('row', { name: /Pets/ })).toBeInTheDocument());
    expect(within(details()).getByRole('heading', { name: 'Pets' })).toBeInTheDocument();
  });

  it('cleans up Other from its detail', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({
      groups: [...groups, { id: 3, name: 'Other', emoji: null, color: '#888888', sortOrder: 2 }],
      categories: [cat(10, 1, 'Rent', 220000), cat(20, 2, 'Groceries', 30000), cat(30, 3, 'Other', null)],
      transactions: [tx('2026-11-01', -4000, 30), tx('2026-11-02', -5000, 30)],
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    await screen.findByRole('region', { name: 'Budget summary' });
    await user.click(within(tree()).getByRole('row', { name: /Other/ }));
    await user.click(screen.getByRole('button', { name: 'Clean up' }));
    const region = await screen.findByRole('region', { name: 'Clean up Other' });
    await waitFor(() => expect(region).toHaveTextContent('2 left in Other'));
  });

  it('opens Clean up Other when asked from elsewhere', async () => {
    useNavStore.setState({ cleanUpOther: true });
    setIpc(createMemoryIpc({
      groups: [...groups, { id: 3, name: 'Other', emoji: null, color: '#888888', sortOrder: 2 }],
      categories: [cat(10, 1, 'Rent', 220000), cat(30, 3, 'Other', null)],
      transactions: [tx('2026-11-01', -4000, 30)],
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    expect(await screen.findByRole('region', { name: 'Clean up Other' })).toBeInTheDocument();
    expect(useNavStore.getState().cleanUpOther).toBe(false);
  });

  it('opens Clean up Other when asked again after the screen was already open', async () => {
    useNavStore.setState({ cleanUpOther: false });
    setIpc(createMemoryIpc({
      groups: [...groups, { id: 3, name: 'Other', emoji: null, color: '#888888', sortOrder: 2 }],
      categories: [cat(10, 1, 'Rent', 220000), cat(30, 3, 'Other', null)],
      transactions: [tx('2026-11-01', -4000, 30)],
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    await screen.findByRole('region', { name: 'Budget summary' });
    expect(screen.queryByRole('region', { name: 'Clean up Other' })).not.toBeInTheDocument();
    act(() => useNavStore.getState().openCleanUpOther());
    expect(await screen.findByRole('region', { name: 'Clean up Other' })).toBeInTheDocument();
    expect(useNavStore.getState().cleanUpOther).toBe(false);
  });

  it('opens Clean up Other when asked while Clean up was left on and another category is selected', async () => {
    const user = userEvent.setup();
    useNavStore.setState({ cleanUpOther: true });
    setIpc(createMemoryIpc({
      groups: [...groups, { id: 3, name: 'Other', emoji: null, color: '#888888', sortOrder: 2 }],
      categories: [cat(10, 1, 'Rent', 220000), cat(30, 3, 'Other', null)],
      transactions: [tx('2026-11-01', -4000, 30)],
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    await screen.findByRole('region', { name: 'Clean up Other' });
    // Moved to another category (as after creating one) without turning Clean up off.
    await user.click(within(tree()).getByRole('row', { name: /Rent/ }));
    expect(screen.queryByRole('region', { name: 'Clean up Other' })).not.toBeInTheDocument();
    act(() => useNavStore.getState().openCleanUpOther());
    expect(await screen.findByRole('region', { name: 'Clean up Other' })).toBeInTheDocument();
    expect(useNavStore.getState().cleanUpOther).toBe(false);
  });

  it('with no Other category, a later ask goes back to All to show Clean up', async () => {
    const user = userEvent.setup();
    useNavStore.setState({ cleanUpOther: true });
    setIpc(createMemoryIpc({ groups, categories: [cat(10, 1, 'Rent', 220000)], transactions: [tx('2026-11-01', -4000, null as unknown as number)] }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    await screen.findByRole('region', { name: 'Clean up Other' });
    await user.click(within(tree()).getByRole('row', { name: /Rent/ }));
    expect(screen.queryByRole('region', { name: 'Clean up Other' })).not.toBeInTheDocument();
    act(() => useNavStore.getState().openCleanUpOther());
    expect(await screen.findByRole('region', { name: 'Clean up Other' })).toBeInTheDocument();
  });

  it('opens Clean up Other for uncategorized rows when there is no Other category', async () => {
    useNavStore.setState({ cleanUpOther: true });
    setIpc(createMemoryIpc({ groups, categories: [cat(10, 1, 'Rent', 220000)], transactions: [tx('2026-11-01', -4000, null as unknown as number)] }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    const region = await screen.findByRole('region', { name: 'Clean up Other' });
    await waitFor(() => expect(region).toHaveTextContent('1 left in Other'));
  });
});

describe('CategoriesPage income', () => {
  it('lists income categories in their own section with this month\'s income and no budget', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({
      groups: [...groups, { id: 5, name: 'Income', emoji: null, color: '#57bd57', sortOrder: 5 }],
      categories: [cat(10, 1, 'Rent', 220000), { ...cat(50, 5, 'Salary', null), kind: 'income' }],
      transactions: [tx('2026-11-01', -220000, 10), { ...tx('2026-11-05', 500000, 50), txType: 'income' }],
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    const income = await screen.findByRole('grid', { name: 'Income' });
    expect(within(income).getByRole('row', { name: /Salary/ })).toHaveTextContent('$5,000');
    expect(within(screen.getByRole('grid', { name: 'Categories' })).queryByRole('row', { name: /Salary/ })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Budget summary' })).toHaveTextContent('November$2,200 spent');
    await user.click(within(income).getByRole('row', { name: /Salary/ }));
    expect(within(screen.getByRole('region', { name: 'Details' })).getByRole('heading', { name: 'Salary' })).toBeInTheDocument();
  });
});

describe('CategoriesPage expected bills', () => {
  it('outlines bills still due this month in their category', async () => {
    setIpc(createMemoryIpc({
      groups,
      categories: [cat(10, 1, 'Rent', 220000), cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', 20000)],
      transactions: [tx('2026-08-25', -4000, 21), tx('2026-09-25', -4000, 21), tx('2026-10-25', -4000, 21)].map((t) => ({ ...t, merchant: 'supper club', description: 'SUPPER CLUB' })),
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    const row = await within(await screen.findByRole('grid', { name: 'Categories' })).findByRole('row', { name: /Restaurants/ });
    expect(await within(row).findByLabelText('Expected $40')).toBeInTheDocument();
    // The bill still due is in the same sum as on the Dashboard.
    await waitFor(() => expect(screen.getByRole('region', { name: 'Budget summary' })).toHaveTextContent('− $40 bills'));
  });
});

describe('CategoriesPage budgets (Copilot)', () => {
  async function setupWith(over: { settings?: Record<string, string>; before?: () => Promise<void> } = {}) {
    setIpc(createMemoryIpc({
      groups,
      settings: over.settings,
      categories: [cat(10, 1, 'Rent', 220000), cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', 20000)],
      transactions: [
        tx('2026-11-01', -220000, 10), tx('2026-11-03', -12000, 20), tx('2026-11-04', -24000, 21),
        tx('2026-10-04', -35000, 21), tx('2026-09-04', -35000, 21), tx('2026-08-04', -35000, 21),
        tx('2026-10-03', -10000, 20), tx('2026-09-03', -10000, 20), tx('2026-08-03', -10000, 20),
      ],
    }));
    await over.before?.();
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    await screen.findByRole('region', { name: 'Budget summary' });
  }
  const selectRow = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => user.click(within(tree()).getByRole('row', { name }));

  it('Save budget is a macOS primary button, readable in every theme (text in the accent\'s own ink, not white)', async () => {
    const user = userEvent.setup();
    await setupWith();
    await selectRow(user, /Groceries/);
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    const save = within(details()).getByRole('button', { name: 'Save budget' });
    expect(save).toHaveClass('btn', 'btn-primary');
    expect(save).toBeEnabled();
  });

  it('sets a different budget for one month, which shows in the tree for that month only', async () => {
    const user = userEvent.setup();
    await setupWith();
    await selectRow(user, /Groceries/);
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    await user.selectOptions(within(details()).getByRole('combobox', { name: 'Budget period' }), 'Different budgets per month');
    expect(within(details()).getByRole('combobox', { name: 'Month' })).toHaveDisplayValue('November 2026');
    const amount = within(details()).getByRole('textbox', { name: 'Budget amount' });
    await user.clear(amount);
    await user.type(amount, '450');
    await user.click(within(details()).getByRole('button', { name: 'Save budget' }));
    await waitFor(async () => expect((await ipc().getBudgetPlan()).months).toEqual([{ categoryId: 20, month: '2026-11', amountCents: 45000 }]));
    await waitFor(() => expect(within(tree()).getByRole('row', { name: /Groceries/ })).toHaveTextContent('$450'));
    expect((await ipc().listCategories()).find((c) => c.id === 20)?.budgetCents).toBe(30000);
  });

  it('saving the same budget for all months replaces the per-month ones', async () => {
    const user = userEvent.setup();
    await setupWith({ before: () => ipc().setBudget(20, '2026-12', 1000) });
    await selectRow(user, /Groceries/);
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    expect(within(details()).getByRole('combobox', { name: 'Budget period' })).toHaveDisplayValue('Different budgets per month');
    await user.selectOptions(within(details()).getByRole('combobox', { name: 'Budget period' }), 'Same budget for all months');
    const amount = within(details()).getByRole('textbox', { name: 'Budget amount' });
    await user.clear(amount);
    await user.type(amount, '350');
    await user.click(within(details()).getByRole('button', { name: 'Save budget' }));
    await waitFor(async () => expect((await ipc().getBudgetPlan()).months).toEqual([]));
    expect((await ipc().listCategories()).find((c) => c.id === 20)?.budgetCents).toBe(35000);
  });

  it('gives a group one shared budget; its categories then have none of their own', async () => {
    const user = userEvent.setup();
    await setupWith();
    await selectRow(user, /Food & Drink/);
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    const amount = within(details()).getByRole('textbox', { name: 'Shared budget for Food & Drink' });
    await user.type(amount, '600');
    await user.click(within(details()).getByRole('button', { name: 'Save budget' }));
    await waitFor(() => expect(within(tree()).getByRole('row', { name: /Food & Drink/ })).toHaveTextContent('$600'));
    expect(within(tree()).getByRole('row', { name: /Groceries/ })).not.toHaveTextContent('$300');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Budget summary' })).toHaveTextContent('$2,800 budgeted'));
  });

  it('offers rollover only when rollovers are on, and shows what carried over', async () => {
    const user = userEvent.setup();
    await setupWith({ settings: { 'budgets.rollovers': '1' } });
    await selectRow(user, /Groceries/);
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    await user.click(within(details()).getByRole('checkbox', { name: 'Roll over unspent budget' }));
    await user.click(within(details()).getByRole('button', { name: 'Save budget' }));
    await waitFor(async () => expect((await ipc().getBudgetPlan()).rollovers).toEqual([{ categoryId: 20, since: '2026-11' }]));
  });

  it('shows what carried over and counts it in what is left', async () => {
    const user = userEvent.setup();
    // Rolling over since October: 300 budget - 100 spent = +200 into November.
    await setupWith({ settings: { 'budgets.rollovers': '1' }, before: () => ipc().setRollover(20, '2026-10') });
    await selectRow(user, /Groceries/);
    expect(details()).toHaveTextContent('Rollover +$200');
    expect(details()).toHaveTextContent('$380 left');
  });

  it('does not offer rollover while rollovers are off', async () => {
    const user = userEvent.setup();
    await setupWith();
    await selectRow(user, /Groceries/);
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    expect(within(details()).queryByRole('checkbox', { name: 'Roll over unspent budget' })).not.toBeInTheDocument();
  });

  it('rebalances toward where money is going, for this month only', async () => {
    const user = userEvent.setup();
    await setupWith();
    await user.click(screen.getByRole('button', { name: 'Rebalance' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview budget changes' });
    expect(dialog).toHaveTextContent('without changing your total budget amount');
    // Restaurants usually spends 350 against 200; Groceries usually 100 against 300.
    expect(within(dialog).getByRole('row', { name: /Restaurants/ })).toHaveTextContent('+$150');
    expect(within(dialog).getByRole('row', { name: /Groceries/ })).toHaveTextContent('-$150');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(async () =>
      expect((await ipc().getBudgetPlan()).months).toEqual([
        { categoryId: 20, month: '2026-11', amountCents: 15000 },
        { categoryId: 21, month: '2026-11', amountCents: 35000 },
      ]),
    );
    expect(screen.queryByRole('dialog', { name: 'Preview budget changes' })).not.toBeInTheDocument();
  });

  it('rebalances from now on as new defaults', async () => {
    const user = userEvent.setup();
    await setupWith();
    await user.click(screen.getByRole('button', { name: 'Rebalance' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview budget changes' });
    await user.click(within(dialog).getByRole('radio', { name: 'From now on' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await ipc().listCategories()).find((c) => c.id === 21)?.budgetCents).toBe(35000));
    expect((await ipc().getBudgetPlan()).months).toEqual([]);
  });

  it('says so when budgets already match spending', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({ groups, categories: [cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', 20000)], transactions: [] }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    await screen.findByRole('region', { name: 'Budget summary' });
    await user.click(screen.getByRole('button', { name: 'Rebalance' }));
    expect(screen.getByRole('dialog', { name: 'Preview budget changes' })).toHaveTextContent('Your budgets already match your spending.');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('keeps table inputs from overwriting per-month budgets or shared group members', async () => {
    const user = userEvent.setup();
    await setupWith({
      before: async () => {
        await ipc().setBudget(20, '2026-12', 1000);
        await ipc().setGroupBudget(1, 250000);
      },
    });
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    expect(within(details()).getByRole('textbox', { name: 'Budget for Groceries' })).toBeDisabled();
    expect(within(details()).queryByRole('textbox', { name: 'Budget for Rent' })).not.toBeInTheDocument();
    expect(within(details()).getByRole('textbox', { name: 'Budget for Restaurants' })).toBeEnabled();
  });

  it('edits a selected category in one place: the header editor, not its table row too', async () => {
    const user = userEvent.setup();
    await setupWith();
    await selectRow(user, /Groceries/);
    await user.click(screen.getByRole('button', { name: 'Edit budget' }));
    expect(within(details()).getByRole('textbox', { name: 'Budget amount' })).toBeInTheDocument();
    expect(within(details()).queryByRole('textbox', { name: 'Budget for Groceries' })).not.toBeInTheDocument();
  });

  it('offers Rebalance only once two categories have budgets', async () => {
    setIpc(createMemoryIpc({ groups, categories: [cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', null)], transactions: [] }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    await screen.findByRole('region', { name: 'Budget summary' });
    expect(screen.getByRole('button', { name: 'Rebalance' })).toBeDisabled();
  });
});

describe('CategoriesPage month picked on the history chart', () => {
  it('hovering a month shows its spending in the header without picking it', async () => {
    await setup();
    const chart = within(details()).getByRole('img', { name: 'Budget history' });
    const area = historyArea(560, 120);
    const spentIn = () => within(details()).getByText(/^Spent in/).textContent;
    fireEvent.pointerMove(chart, { clientX: area.left + (area.width / 24) * 22.5 });
    expect(spentIn()).toBe('Spent in October 2026');
    fireEvent.pointerLeave(chart);
    expect(spentIn()).toBe('Spent in Nov');
  });

  it('clicking a month bar shows that month in the detail, and Back returns to this month', async () => {
    const user = userEvent.setup();
    await setup();
    const chart = within(details()).getByRole('img', { name: 'Budget history' });
    const area = historyArea(560, 120);
    // 24 months ending Nov 2026: index 22 is October.
    fireEvent.click(chart, { clientX: area.left + (area.width / 24) * 22.5 });
    const spentIn = () => within(details()).getByText(/^Spent in/).textContent;
    expect(spentIn()).toBe('Spent in October 2026');
    expect(within(details()).getByRole('table', { name: 'Category budgets' })).toHaveTextContent('Groceries');
    await user.click(within(details()).getByRole('button', { name: 'Back to this month' }));
    expect(spentIn()).toBe('Spent in Nov');
    expect(within(details()).queryByRole('button', { name: 'Back to this month' })).toBeNull();
  });
});

describe("CategoriesPage a category's transactions", () => {
  it('lists the selected category transactions by month, and opens one in Transactions', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(within(tree()).getByRole('row', { name: /Groceries/ }));
    const list = within(details()).getByRole('grid', { name: 'Groceries transactions' });
    expect(within(list).getByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
    expect(within(list).getAllByRole('row')).toHaveLength(1);
    expect(within(list).getByRole("row")).toHaveTextContent("Nov 3");
    expect(within(list).getByRole("row")).toHaveTextContent("$120.00");
    expect(within(details()).queryByRole('table', { name: 'Category budgets' })).toBeNull();
  });
});

describe('CategoriesPage transaction drawer', () => {
  it('opens a clicked transaction in a side pane to edit it, without leaving Categories', async () => {
    const user = userEvent.setup();
    useNavStore.setState({ section: 'categories' });
    await setup();
    await user.click(within(tree()).getByRole('row', { name: /Groceries/ }));
    const list = within(details()).getByRole('grid', { name: 'Groceries transactions' });
    await user.click(within(list).getByRole('row'));
    const drawer = await screen.findByRole('dialog', { name: 'Transaction' });
    expect(await within(drawer).findByRole('article', { name: 'Transaction detail' })).toBeInTheDocument();
    expect(within(drawer).getByRole('textbox', { name: /notes/i })).toBeInTheDocument();
    expect(useNavStore.getState().section).toBe('categories');
    // Recategorize from the pane: the category page reflects it.
    await user.click(within(drawer).getByRole('button', { name: /Groceries/i }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Choose category' })).getByRole('button', { name: /Restaurants/ }));
    await waitFor(() => expect(within(tree()).getByRole('row', { name: /Groceries/ })).toHaveTextContent('$0'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Transaction' })).toBeNull());
  });
});

describe('CategoriesPage opened from a notification', () => {
  it('selects the category and the month the notification is about', async () => {
    await setup();
    await act(async () => useNavStore.getState().openIntent({ kind: 'category', id: 20, month: '2026-10' }));
    await waitFor(() => expect(within(details()).getByText('Spent in October 2026')).toBeInTheDocument());
    expect(within(details()).getByRole('heading', { name: 'Groceries' })).toBeInTheDocument();
    expect(useNavStore.getState().intent).toBeNull();
  });

  it('a recap for All categories shows that month for everything', async () => {
    await setup();
    await act(async () => useNavStore.getState().openIntent({ kind: 'category', id: null, month: '2026-10' }));
    await waitFor(() => expect(within(details()).getByRole('heading', { name: 'All categories' })).toBeInTheDocument());
    expect(details()).toHaveTextContent('Spent in October 2026');
  });
});

describe('CategoriesPage: the Plan block (Left to plan)', () => {
  const pay = (postedOn: string): Transaction => ({ ...tx(postedOn, 395000, 90), merchant: 'paycheck', txType: 'income' });
  async function setupPlan(settings: Record<string, string> = {}) {
    const mem = createMemoryIpc({
      groups,
      categories: [cat(10, 1, 'Rent', 220000), cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', 20000), { ...cat(90, 1, 'Paycheck', null), kind: 'income' }],
      transactions: [tx('2026-11-01', -220000, 10), ...['2026-08', '2026-09', '2026-10', '2026-11'].flatMap((m) => [pay(`${m}-01`), pay(`${m}-15`)])],
    });
    for (const [k, v] of Object.entries(settings)) await mem.setSetting(k, v);
    setIpc(mem);
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    return screen.findByRole('region', { name: 'Plan' });
  }

  it('suggests a take-home from the paychecks and saves it only when you click', async () => {
    const plan = await setupPlan();
    expect(plan).toHaveTextContent('Add your take-home pay to plan the month');
    expect(plan).toHaveTextContent('from your Paycheck deposits, twice a month');
    expect(await ipc().getSetting('plan_income_cents')).toBeNull();
    fireEvent.click(within(plan).getByRole('button', { name: 'Use $7,900' }));
    await waitFor(async () => expect(await ipc().getSetting('plan_income_cents')).toBe('790000'));
    // Budgets 2,700, no bills outside them, nothing saved yet: 5,200 left.
    expect(await within(plan).findByRole('status')).toHaveTextContent('$5,200 left to plan');
  });

  it('reads what you set, and a savings amount makes it all planned', async () => {
    const plan = await setupPlan({ plan_income_cents: '790000', plan_savings_cents: '520000' });
    expect(await within(plan).findByRole('status')).toHaveTextContent('All planned');
  });
});

describe('CategoriesPage on a pay cycle', () => {
  it('Month starts on the 15th: the summary is for Nov 15 – Dec 14, so the early-November rows are October', async () => {
    const mem = createMemoryIpc({
      groups,
      categories: [cat(10, 1, 'Rent', 220000), cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', 20000)],
      transactions: [tx('2026-11-01', -220000, 10), tx('2026-11-03', -12000, 20), tx('2026-11-16', -4000, 21)],
    });
    await mem.setSetting('month_start_day', '15');
    setIpc(mem);
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    const summary = await screen.findByRole('region', { name: 'Budget summary' });
    await waitFor(() => expect(summary).toHaveTextContent('November · Nov 15 – Dec 14$40 spent'));
    expect(await screen.findByRole('region', { name: 'Plan' })).toHaveTextContent('Plan · November · Nov 15 – Dec 14');
  });
});

describe('CategoriesPage when history starts late', () => {
  it('says there is not enough history instead of a percent, and averages only the months it covers', async () => {
    setIpc(createMemoryIpc({
      groups,
      categories: [cat(10, 1, 'Rent', 220000), cat(20, 2, 'Groceries', 30000), cat(21, 2, 'Restaurants', 20000)],
      transactions: [tx('2025-12-10', -60000, 20), tx('2026-11-01', -220000, 10)],
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<CategoriesPage />);
    const year = within(await screen.findByRole('region', { name: 'Budget summary' })).getByRole('table', { name: 'Spending by year' });
    expect(within(year).getByRole('row', { name: /^This year/ })).toHaveTextContent('Not enough history to compare: it starts Dec 10, 2025');
    // The 12 months before November 2026 are Nov 2025 - Oct 2026; history covers Dec - Oct, 11 of them.
    expect(within(year).getByRole('row', { name: /^Monthly average/ })).toHaveTextContent('over the last 11 months');
    expect(within(year).getByRole('row', { name: /^Last year/ })).toHaveTextContent('from Dec 10, 2025');
    const metrics = within(screen.getByRole('region', { name: 'Details' })).getByRole('table', { name: 'Key metrics' });
    expect(metrics).toHaveTextContent('2025 · from Dec 10');
  });
});

describe('Paste a list', () => {
  it('opens from the header, and adds what you pasted', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Paste a list' }));
    const sheet = await screen.findByRole('dialog', { name: 'Paste a list' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Your list' }), { target: { value: 'Groceries 450' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add 1 item' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Paste a list' })).not.toBeInTheDocument());
    expect((await ipc().listCategories()).find((c) => c.name === 'Groceries')!.budgetCents).toBe(45000);
    expect(screen.getByRole('status')).toHaveTextContent('Added 1 item. ⌘Z takes it back.');
  });

  it('opens when another screen asks (Get started\'s Set budgets)', async () => {
    await setup();
    act(() => useNavStore.getState().openPasteList());
    expect(await screen.findByRole('dialog', { name: 'Paste a list' })).toBeInTheDocument();
    expect(useNavStore.getState().pasteList).toBe(false);
  });
});

describe('CategoriesPage arrow keys', () => {
  it('move through groups and their categories, skipping a collapsed group\'s', async () => {
    const user = userEvent.setup();
    await setup();
    const heading = (name: string) => within(details()).getByRole('heading', { name });
    await user.click(within(tree()).getByRole('row', { name: 'Food & Drink' }));
    await user.keyboard('{ArrowDown}');
    expect(heading('Groceries')).toBeInTheDocument();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(heading('Rent')).toBeInTheDocument();
    await user.click(within(tree()).getByRole('button', { name: 'Collapse Home' }));
    await user.click(within(tree()).getByRole('row', { name: 'Home' }));
    await user.keyboard('{ArrowDown}');
    expect(heading('Food & Drink')).toBeInTheDocument();
  });
});
