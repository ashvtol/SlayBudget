import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { useNavStore } from '@/lib/stores/nav-store';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import { checklist } from './checklist-model';
import { useChecklistStore } from './checklist-store';
import { ChecklistCard } from './checklist-card';

afterEach(cleanup);

const facts = { imports: 2, categorizedPct: 95, budgets: true, billsToReview: 4, balances: false, toReview: 3, lastMonthOther: 0, lookedBack: false, budgetsSeen: false };
const prefs = { startHidden: false, monthHidden: null, monthly: true };

describe('Get started card', () => {
  it('shows the count and each step: Done in words, or a way to open it; done rows keep their place', () => {
    setIpc(createMemoryIpc({}));
    useChecklistStore.setState({ card: checklist(facts, prefs, '2026-12-10', 1) });
    render(<ChecklistCard />);
    const card = screen.getByRole('region', { name: 'Get started' });
    expect(within(card).getByText('3 of 5 done')).toBeInTheDocument();
    expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');
    const rows = within(card).getAllByRole('listitem');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Import a statement: done',
      'Check your categories: done',
      'Set budgets: done',
      'Confirm your bills, 4 to review: to do',
      'Add your account balances: to do',
    ]);
    // Every row is the same fixed height, done or not.
    expect(new Set(rows.map((r) => r.className.match(/h-\[\d+px\]/)?.[0]))).toEqual(new Set(['h-[30px]']));
    expect(within(rows[0]).getByText('Done')).toBeInTheDocument();
    fireEvent.click(within(rows[4]).getByRole('button', { name: 'Add your account balances' }));
    expect(useNavStore.getState().section).toBe('networth');
    fireEvent.click(within(rows[3]).getByRole('button', { name: /Confirm your bills/ }));
    expect(useNavStore.getState().section).toBe('recurring');
    // Set budgets opens Paste a list on Categories.
    fireEvent.click(within(rows[2]).getByRole('button', { name: 'Set budgets' }));
    expect(useNavStore.getState()).toMatchObject({ section: 'categories', pasteList: true });
  });

  it('Hide puts it away', async () => {
    setIpc(createMemoryIpc({}));
    useChecklistStore.setState({ card: checklist(facts, prefs, '2026-12-10', 1) });
    render(<ChecklistCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide Get started' }));
    await act(async () => {});
    expect(screen.queryByRole('region', { name: 'Get started' })).not.toBeInTheDocument();
    expect(await ipc().getSetting('checklist.start_hidden')).toBe('1');
  });
});

describe('Check-in card', () => {
  it('Review new transactions opens Transactions filtered to not reviewed', async () => {
    setIpc(createMemoryIpc({}));
    useChecklistStore.setState({ card: checklist({ ...facts, balances: true, billsToReview: 0 }, prefs, '2026-12-02', 1) });
    render(<ChecklistCard />);
    const card = screen.getByRole('region', { name: 'December check-in' });
    expect(within(card).getByRole('button', { name: 'Hide for this month' })).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: /Review new transactions/ }));
    await act(async () => {});
    expect(useNavStore.getState().section).toBe('transactions');
    expect(useTransactionsStore.getState().filter.reviewed).toBe(false);
  });
});
