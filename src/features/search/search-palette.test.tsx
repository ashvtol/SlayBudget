import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { createMemoryIpc, setIpc } from '@/lib/ipc';
import type { Source, Transaction } from '@/lib/types';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useNavStore } from '@/lib/stores/nav-store';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import { useSearchStore } from './search-store';
import { SearchPalette } from './search-palette';
import { installReturnFocus } from '@/lib/return-focus';

afterEach(() => cleanup());

const sources: Source[] = [{ id: 1, profileId: 1, name: 'Amex', kind: 'csv', institution: null, currency: 'USD' }];
const transactions: Transaction[] = [
  { id: 1, profileId: 1, sourceId: 1, postedOn: '2026-10-04', description: 'STARBUCKS', merchant: 'starbucks', amountCents: -650, currency: 'USD', categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null },
  { id: 2, profileId: 1, sourceId: 1, postedOn: '2026-11-01', description: 'WHOLE FOODS', merchant: 'whole foods', amountCents: -5000, currency: 'USD', categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null },
];

async function setup() {
  setIpc(createMemoryIpc({ sources, transactions }));
  useProfileStore.setState({ activeProfileId: null });
  useSearchStore.setState({ open: true, query: '', results: [], loading: false });
  await useTransactionsStore.getState().load(null);
  render(<SearchPalette />);
}

describe('SearchPalette', () => {
  it('Escape closes it and puts you back in the field you were typing in, caret and all', async () => {
    const stop = installReturnFocus(document);
    const user = userEvent.setup();
    setIpc(createMemoryIpc({ sources, transactions }));
    useSearchStore.setState({ open: false, query: '', results: [], loading: false });
    render(
      <>
        <textarea aria-label="Notes" defaultValue="Lunch with Sam" />
        <SearchPalette />
      </>,
    );
    const notes = screen.getByLabelText('Notes') as HTMLTextAreaElement;
    await user.click(notes);
    notes.setSelectionRange(5, 5);
    useSearchStore.getState().openPalette();
    await waitFor(() => expect(screen.getByLabelText('Search query')).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(notes).toHaveFocus());
    expect(notes.selectionStart).toBe(5);
    await user.keyboard('!');
    expect(notes.value).toBe('Lunch! with Sam');
    stop();
  });

  it('searches as you type and navigates on pick', async () => {
    const user = userEvent.setup();
    await setup();
    await user.type(screen.getByLabelText('Search query'), 'starb');
    await waitFor(() => expect(screen.getByText('STARBUCKS')).toBeInTheDocument());
    expect(screen.queryByText('WHOLE FOODS')).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(useNavStore.getState().section).toBe('transactions');
      expect(useSearchStore.getState().open).toBe(false);
    });
  });

  it('shows the category of each result even before the Transactions screen was opened', async () => {
    const user = userEvent.setup();
    const coffee = { id: 5, groupId: 1, name: 'Coffee', emoji: null, color: '#884422', budgetCents: null, excluded: false, kind: 'expense' as const, sortOrder: 0, archived: false };
    setIpc(createMemoryIpc({ sources, categories: [coffee], transactions: [{ ...transactions[0], categoryId: 5 }] }));
    useProfileStore.setState({ activeProfileId: null });
    useSearchStore.setState({ open: true, query: '', results: [], loading: false });
    useTransactionsStore.setState({ categoriesById: {} });
    render(<SearchPalette />);
    await user.type(screen.getByLabelText('Search query'), 'starb');
    await waitFor(() => expect(screen.getByText('STARBUCKS')).toBeInTheDocument());
    expect(await screen.findByText('Coffee')).toBeInTheDocument();
    expect(screen.queryByText('Needs category')).not.toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    await setup();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(useSearchStore.getState().open).toBe(false));
  });

  it('searching an amount shows exact matches first, then the ones close to it under a heading', async () => {
    const user = userEvent.setup();
    const row = (id: number, postedOn: string, description: string, amountCents: number): Transaction => ({
      id, profileId: 1, sourceId: 1, postedOn, description, merchant: description.toLowerCase(), amountCents, currency: 'USD',
      categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null,
    });
    setIpc(createMemoryIpc({ sources, transactions: [row(1, '2026-11-01', 'COFFEE ROASTERS', -4250), row(2, '2026-10-01', 'BOOKSTORE', -4300), row(3, '2026-09-01', 'GROCERIES', -9000)] }));
    useProfileStore.setState({ activeProfileId: null });
    useSearchStore.setState({ open: true, query: '', results: [], loading: false });
    render(<SearchPalette />);
    await user.type(screen.getByLabelText('Search query'), '42.50');
    await waitFor(() => expect(screen.getByText('BOOKSTORE')).toBeInTheDocument());
    const text = (el: HTMLElement) => el.textContent ?? '';
    const order = screen.getAllByText(/COFFEE ROASTERS|Close to \$42\.50|BOOKSTORE/).map(text);
    expect(order).toEqual(['COFFEE ROASTERS', 'Close to $42.50', 'BOOKSTORE']);
    expect(screen.queryByText('GROCERIES')).not.toBeInTheDocument();
  });

  it('a number that matches no amount is searched as words, with no heading', async () => {
    const user = userEvent.setup();
    const toll: Transaction = { ...transactions[0], id: 9, description: 'SR 520 TOLL', merchant: 'sr 520 toll', amountCents: -425 };
    setIpc(createMemoryIpc({ sources, transactions: [toll] }));
    useProfileStore.setState({ activeProfileId: null });
    useSearchStore.setState({ open: true, query: '', results: [], loading: false });
    render(<SearchPalette />);
    await user.type(screen.getByLabelText('Search query'), 'sr 520');
    await waitFor(() => expect(screen.getByText('SR 520 TOLL')).toBeInTheDocument());
    expect(screen.queryByText(/^Close to/)).toBeNull();
  });

  it('shows which account each result came from, muted, beside its date', async () => {
    const user = userEvent.setup();
    await setup();
    await user.type(screen.getByLabelText('Search query'), 'starb');
    const account = await screen.findByText('Amex');
    expect(account.getAttribute('style')).toContain('var(--muted)');
    expect(account.closest('button')).toHaveTextContent('STARBUCKS');
  });

  it('typing "copy" or "ai" offers Copy for AI: last month or this month so far, copied and closed', async () => {
    useAnalyticsStore.setState({ today: '2026-11-05' });
    // user-event brings its own clipboard; read what was copied from it.
    const user = userEvent.setup();
    await setup();
    expect(screen.queryByRole('button', { name: /for AI/ })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Search query'), 'copy');
    expect(screen.getByRole('button', { name: 'Copy this month so far for AI' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy last month for AI' }));
    await waitFor(() => expect(useSearchStore.getState().open).toBe(false));
    expect(await navigator.clipboard.readText()).toContain('My spending for October 2026');
  });
});
