import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, vi } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import type { Source, Transaction } from '@/lib/types';
import { DetailPane, ReviewButton } from './detail-pane';
import { useTransactionsStore } from './transactions-store';

afterEach(() => cleanup());

function tx(over: Partial<Transaction> & Pick<Transaction, 'id' | 'postedOn' | 'description' | 'amountCents' | 'merchant'>): Transaction {
  return { profileId: 1, sourceId: 1, currency: 'USD', categoryId: null, categoryLocked: false, reviewed: false, notes: null, refundOf: null, ...over };
}

const sources: Source[] = [{ id: 1, profileId: 1, name: 'Amex', kind: 'csv', institution: 'American Express', currency: 'USD' }];
const seed = {
  sources,
  transactions: [
    tx({ id: 1, postedOn: '2026-11-14', description: 'WHOLE FOODS', merchant: 'whole foods', amountCents: -6418, categoryId: 10, notes: 'groceries run' }),
    tx({ id: 2, postedOn: '2026-10-20', description: 'WHOLE FOODS', merchant: 'whole foods', amountCents: -5000 }),
    tx({ id: 3, postedOn: '2026-11-10', description: 'PAYROLL', merchant: 'payroll', amountCents: 325000 }),
  ],
};

async function renderPane(id: number | null, onPickCategory = () => {}, onClose = () => {}) {
  setIpc(createMemoryIpc(seed));
  useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
  await useTransactionsStore.getState().load(null);
  render(
    <>
      {id != null && <ReviewButton id={id} />}
      <DetailPane id={id} onClose={onClose} onPickCategory={onPickCategory} />
    </>,
  );
}

describe('DetailPane', () => {
  it('renders nothing when no transaction is selected', async () => {
    await renderPane(null);
    expect(screen.queryByLabelText('Transaction detail')).not.toBeInTheDocument();
  });

  it('shows amount, category, source and notes', async () => {
    await renderPane(1);
    expect(screen.getByRole('heading', { name: 'Whole Foods' })).toBeInTheDocument();
    expect(screen.getByTestId('detail-amount')).toHaveTextContent('$64.18');
    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Account' })).toHaveTextContent('Amex');
    expect(screen.getByText('Saturday, Nov 14, 2026')).toBeInTheDocument();
    expect(screen.getByText('To review')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('groceries run');
  });

  it('lists similar transactions by month with day headers and full rows', async () => {
    await renderPane(1);
    const section = screen.getByLabelText('Similar transactions');
    expect(section).toHaveTextContent('October 2026');
    expect(section).toHaveTextContent('Tue, October 20');
    expect(within(section).getAllByRole('row')).toHaveLength(1);
    expect(within(section).getByTestId('amount')).toHaveTextContent('$50.00');
  });

  it('shows income in green without a sign, and no similar section when unique', async () => {
    await renderPane(3);
    expect(screen.getByTestId('detail-amount')).toHaveTextContent('$3,250.00');
    expect((screen.getByTestId('detail-amount').firstElementChild as HTMLElement).style.color).toBe('var(--pos)');
    expect(screen.queryByLabelText('Similar transactions')).not.toBeInTheDocument();
  });

  it('persists notes on blur', async () => {
    const user = userEvent.setup();
    await renderPane(1);
    const box = screen.getByRole('textbox');
    await user.clear(box);
    await user.type(box, 'updated note');
    await user.tab();
    await waitFor(() => expect(useTransactionsStore.getState().byId(1)!.notes).toBe('updated note'));
  });

  it('toggles reviewed and opens the category picker', async () => {
    const user = userEvent.setup();
    const onPickCategory = vi.fn();
    await renderPane(1, onPickCategory);
    const mark = screen.getByRole('button', { name: 'Mark as Reviewed' });
    expect(mark).toHaveAttribute('aria-pressed', 'false');
    expect(mark.querySelector('svg')).toBeNull();
    await user.click(mark);
    await waitFor(() => expect(useTransactionsStore.getState().byId(1)!.reviewed).toBe(true));
    const done = screen.getByRole('button', { name: 'Reviewed' });
    expect(done).toHaveAttribute('aria-pressed', 'true');
    expect(done).toHaveAttribute('title', 'Mark as Not Reviewed');
    expect(done.style.color).toBe('var(--pos)');
    expect(done.querySelector('svg')).toBeNull();
    expect(screen.queryByText('To review')).not.toBeInTheDocument();
    await user.click(screen.getByText('Groceries'));
    expect(onPickCategory).toHaveBeenCalledWith(1);
  });

  it('splits a transaction into parts that must balance, then lists them', async () => {
    const user = userEvent.setup();
    await renderPane(1); // -$64.18
    await user.click(screen.getByRole('button', { name: 'Split transaction' }));
    // seeded: part 1 = -64.18, part 2 = 0.00 → already balanced
    const save = screen.getByRole('button', { name: 'Save split' });
    expect(save).toBeEnabled();
    // unbalance it, Save disables
    const p2 = screen.getByLabelText('Part 2 amount');
    await user.clear(p2);
    await user.type(p2, '-10.00');
    expect(screen.getByRole('button', { name: 'Save split' })).toBeDisabled();
    expect(screen.getByText('+$10.00 left')).toBeInTheDocument();
    // rebalance part 1 to -54.18
    const p1 = screen.getByLabelText('Part 1 amount');
    await user.clear(p1);
    await user.type(p1, '-54.18');
    await user.click(screen.getByRole('button', { name: 'Save split' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit split' })).toBeInTheDocument());
    const list = screen.getByLabelText('Split');
    expect(list).toHaveTextContent('$54.18');
    expect(list).toHaveTextContent('$10.00');
  });

  it('adds and removes parts', async () => {
    const user = userEvent.setup();
    await renderPane(1);
    await user.click(screen.getByRole('button', { name: 'Split transaction' }));
    await user.click(screen.getByRole('button', { name: '+ Add part' }));
    expect(screen.getByLabelText('Part 3 amount')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove part 3' }));
    expect(screen.queryByLabelText('Part 3 amount')).not.toBeInTheDocument();
  });

  it('asks first: nothing else moves until you choose, with the others listed and ticked', async () => {
    const user = userEvent.setup();
    await renderPane(2);
    await act(() => useTransactionsStore.getState().setCategory(2, 20));
    const offer = await screen.findByRole('region', { name: /Apply .Fuel. to other transactions/ });
    // The other Whole Foods row hasn't moved yet.
    expect((await ipc().listTransactions({})).find((t) => t.id === 1)?.categoryId).not.toBe(20);
    await user.click(within(offer).getByRole('button', { name: /Apply to 1/ }));
    await waitFor(async () => expect((await ipc().listTransactions({})).find((t) => t.id === 1)?.categoryId).toBe(20));
  });

  it('makes a transaction recurring, leaving out a matching charge you untick', async () => {
    const user = userEvent.setup();
    await renderPane(1);
    const detail = () => screen.getByRole('article', { name: 'Transaction detail' });
    await user.click(within(detail()).getByRole('button', { name: 'Make recurring' }));
    const form = await screen.findByRole('dialog', { name: 'New recurring' });
    // Any day and from $40: Oct 20's $50 fits too.
    await user.clear(within(form).getByLabelText('Day of month'));
    await user.clear(within(form).getByLabelText('Minimum amount'));
    await user.type(within(form).getByLabelText('Minimum amount'), '40');
    await within(form).findByText('Matches 2 transactions');
    await user.click(within(form).getByRole('button', { name: 'Show the matching transactions' }));
    await user.click(within(form).getByRole('checkbox', { name: 'Include WHOLE FOODS on 2026-10-20' }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await within(detail()).findByText('Whole Foods', { selector: '[data-testid="recurring-name"]' });
    const rows = await ipc().listTransactions({});
    expect(rows.find((t) => t.id === 1)?.recurringId).not.toBeNull();
    expect(rows.find((t) => t.id === 2)?.recurringId ?? null).toBeNull();
  });

  it('does not show the question on another transaction', async () => {
    await renderPane(3);
    await act(() => useTransactionsStore.getState().setCategory(2, 20));
    expect(useTransactionsStore.getState().platformOffer).not.toBeNull();
    expect(screen.queryByRole('region', { name: /to other transactions/ })).not.toBeInTheDocument();
  });

  it('changes the type; a transfer shows Transfer instead of a category', async () => {
    const user = userEvent.setup();
    await renderPane(1);
    const type = screen.getByRole('radiogroup', { name: 'Type' });
    expect(within(type).getByRole('radio', { name: 'Regular' })).toBeChecked();
    await user.click(within(type).getByRole('radio', { name: 'Internal transfer' }));
    await waitFor(() => expect(within(type).getByRole('radio', { name: 'Internal transfer' })).toBeChecked());
    const detail = screen.getByRole('article', { name: 'Transaction detail' });
    expect(within(detail).getByText('Transfer')).toBeInTheDocument();
    expect(useTransactionsStore.getState().byId(1)).toMatchObject({ txType: 'transfer', categoryId: null });
  });

  it('makes a transaction recurring, shows its bill, and unlinks it', async () => {
    const user = userEvent.setup();
    await renderPane(1);
    const detail = () => screen.getByRole('article', { name: 'Transaction detail' });
    await user.click(within(detail()).getByRole('button', { name: 'Make recurring' }));
    const form = await screen.findByRole('dialog', { name: 'New recurring' });
    expect(within(form).getByRole('textbox', { name: 'Name' })).toHaveValue('Whole Foods');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(detail()).findByText('Whole Foods', { selector: '[data-testid="recurring-name"]' })).toBeInTheDocument();
    await user.click(within(detail()).getByRole('button', { name: 'Not recurring' }));
    await waitFor(() => expect(within(detail()).getByRole('button', { name: 'Make recurring' })).toBeInTheDocument());
  });
});

describe('DetailPane month a bill counts in', () => {
  async function renderOne(over: Partial<Transaction>) {
    setIpc(createMemoryIpc({ sources, transactions: [tx({ id: 7, postedOn: '2026-10-31', description: 'RENT LLC ACH', merchant: 'rent llc ach', amountCents: -167500, ...over })] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    // The memory IPC works countsOn out from bills; set it on the loaded row as the core would.
    useTransactionsStore.setState((st) => ({ transactions: st.transactions.map((t) => (t.id === 7 ? { ...t, ...over } : t)) }));
    render(<DetailPane id={7} onPickCategory={() => {}} />);
  }

  it('says which month a bill paid around a month’s end counts in, and why', async () => {
    await renderOne({ countsOn: '2026-11-01' });
    expect(await screen.findByText('Counts in November: it pays the bill due Nov 1st')).toBeInTheDocument();
  });

  it('says nothing for a charge in its own month', async () => {
    await renderOne({});
    await screen.findByRole('article', { name: 'Transaction detail' });
    expect(screen.queryByText(/^Counts in /)).toBeNull();
  });
});

describe('DetailPane statement section', () => {
  async function renderWith(description: string, statement?: { fileName: string; importedAt: string; fields: [string, string][] }) {
    setIpc(
      createMemoryIpc({
        sources,
        transactions: [tx({ id: 7, postedOn: '2026-11-14', description, merchant: 'gantry public house', amountCents: -4200 })],
        statements: statement ? { 7: statement } : undefined,
      }),
    );
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    return screen.findByRole('group', { name: 'Statement' });
  }

  it('shows the line as it appears on the statement, with the clues read from it', async () => {
    const section = await renderWith('TST* GANTRY PUBLIC HOUSE SEATTLE WA');
    expect(within(section).getByText('TST* GANTRY PUBLIC HOUSE SEATTLE WA')).toBeInTheDocument();
    const row = (label: string) => within(section).getByText(label).closest('[data-row]');
    expect(row('Paid through')).toHaveTextContent('Toast');
    expect(row('Location')).toHaveTextContent('Seattle, WA');
    // Always shown here, so nothing to close.
    expect(within(section).queryByRole('button', { name: 'Close statement details' })).not.toBeInTheDocument();
  });

  it('lists extra statement columns and the file it came from', async () => {
    const section = await renderWith('UBER', { fileName: 'YTD-2026.csv', importedAt: '2026-11-21T15:34:55.365Z', fields: [['Address', '1455 MARKET ST'], ['Status', 'Cleared']] });
    await waitFor(() => expect(within(section).getByText('1455 MARKET ST')).toBeInTheDocument());
    expect(within(section).getByText('Cleared')).toBeInTheDocument();
    expect(within(section).getByText(/YTD-2026\.csv/)).toBeInTheDocument();
    expect(within(section).getByText(/Amex/)).toBeInTheDocument();
  });
});

describe('DetailPane possible duplicate', () => {
  const REASON = 'Same place a day apart as SHAKE SHACK 123 on Nov 17 ($30.31); the amount changed by $6.00 (a tip?).';
  async function renderFlagged(id: number, onOpen = vi.fn()) {
    const ipc = createMemoryIpc({
      sources,
      tags: [{ id: 7, name: 'Possible duplicate', color: '#ddb24a' }],
      transactions: [
        tx({ id: 1, postedOn: '2026-11-17', description: 'SHAKE SHACK 123', merchant: 'shake shack', amountCents: -3031, reviewed: true }),
        tx({ id: 2, postedOn: '2026-11-18', description: 'SHAKE SHACK 123', merchant: 'shake shack', amountCents: -3631, tagIds: [7] }),
      ],
      duplicateFlags: [{ id: 5, txId: 2, otherId: 1, importId: 3, confidence: 'likely', reason: REASON, createdAt: '', resolvedAt: null, resolution: null }],
    });
    setIpc(ipc);
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={id} onPickCategory={() => {}} onOpen={onOpen} />);
    return { ipc, onOpen, box: await screen.findByRole('region', { name: 'Possible duplicate' }) };
  }
  const ids = async (ipc: ReturnType<typeof createMemoryIpc>) => (await ipc.listTransactions({})).map((t) => t.id).sort();

  it('explains why and shows the other transaction, which opens on click', async () => {
    const user = userEvent.setup();
    const { box, onOpen } = await renderFlagged(2);
    expect(box).toHaveTextContent(REASON);
    const other = within(box).getByRole('button', { name: /Open the other transaction/ });
    expect(other).toHaveTextContent('Nov 17');
    expect(other).toHaveTextContent('Shake Shack');
    expect(other).toHaveTextContent('$30.31');
    expect(other).toHaveTextContent('Amex');
    await user.click(other);
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('not a duplicate keeps both and clears the tag', async () => {
    const user = userEvent.setup();
    const { box, ipc } = await renderFlagged(2);
    await user.click(within(box).getByRole('button', { name: 'Not a duplicate' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Possible duplicate' })).not.toBeInTheDocument());
    expect(await ids(ipc)).toEqual([1, 2]);
    expect((await ipc.listTransactions({})).find((t) => t.id === 2)?.tagIds).toEqual([]);
  });

  it('delete this one, after a confirm', async () => {
    const user = userEvent.setup();
    const { box, ipc } = await renderFlagged(2);
    await user.click(within(box).getByRole('button', { name: 'Delete this one' }));
    await user.click(within(screen.getByRole('alertdialog', { name: 'Delete this transaction?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await ids(ipc)).toEqual([1]));
  });

  it('delete the other one, after a confirm, from either side of the pair', async () => {
    const user = userEvent.setup();
    const { box, ipc } = await renderFlagged(1);
    await user.click(within(box).getByRole('button', { name: 'Delete the other one' }));
    await user.click(within(screen.getByRole('alertdialog', { name: 'Delete the other transaction?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await ids(ipc)).toEqual([1]));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Possible duplicate' })).not.toBeInTheDocument());
  });

  it('shows nothing for a transaction without an open flag', async () => {
    await renderPane(1);
    await act(async () => {});
    expect(screen.queryByRole('region', { name: 'Possible duplicate' })).not.toBeInTheDocument();
  });
});

describe('DetailPane in another display currency', () => {
  it('shows the amount converted, and what it originally was', async () => {
    const ipc = createMemoryIpc({ sources, transactions: [tx({ id: 1, postedOn: '2026-10-14', description: 'WHOLE FOODS', merchant: 'whole foods', amountCents: -6418 })] });
    await ipc.setSetting('display_currency', 'INR');
    setIpc(ipc);
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={1} onPickCategory={() => {}} />);
    expect(screen.getByTestId('detail-amount')).toHaveTextContent('₹');
    expect(screen.getByTestId('detail-original')).toHaveTextContent('Originally $64.18');
  });

  it('shows why a category was chosen, and a suggestion to accept or reject', async () => {
    const user = userEvent.setup();
    setIpc(
      createMemoryIpc({
        sources,
        transactions: [
          tx({ id: 7, postedOn: '2026-11-01', description: 'STARBUCKS 12', merchant: 'starbucks', amountCents: -650, categoryId: 20, categorySource: 'model', categoryReason: 'Like 6 others you put in Fuel (Shell)', suggestedCategoryId: 10, suggestedReason: 'Known merchant: Starbucks' }),
        ],
      }),
    );
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    expect(screen.getByText('Like 6 others you put in Fuel (Shell)')).toBeInTheDocument();
    const box = screen.getByRole('group', { name: 'Suggested category' });
    expect(box).toHaveTextContent('Groceries');
    expect(box).toHaveTextContent('Known merchant: Starbucks');
    await user.click(within(box).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(useTransactionsStore.getState().byId(7)?.categoryId).toBe(10));
    expect(screen.queryByRole('group', { name: 'Suggested category' })).not.toBeInTheDocument();
  });

  it('chooses another category instead of the suggested one', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({ sources, transactions: [tx({ id: 7, postedOn: '2026-11-01', description: 'WISE', merchant: 'wise', amountCents: -50000, categoryId: null, suggestedCategoryId: 20, suggestedReason: 'Like 3 others you put in Fuel' })] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    await user.click(within(screen.getByRole('group', { name: 'Suggested category' })).getByRole('button', { name: 'Choose another' }));
    await user.type(screen.getByRole('textbox', { name: 'Search categories' }), 'gro{Enter}');
    await waitFor(() => expect(useTransactionsStore.getState().byId(7)?.categoryId).toBe(10));
    expect(screen.queryByRole('group', { name: 'Suggested category' })).not.toBeInTheDocument();
  });

  it('a payment app asks before moving the others with its name, with nothing ticked and a contains option', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({ sources, transactions: [
      tx({ id: 7, postedOn: '2026-11-01', description: 'WISE INC WISE', merchant: 'wise inc wise', amountCents: -50000 }),
      tx({ id: 8, postedOn: '2026-10-01', description: 'WISE INC WISE', merchant: 'wise inc wise', amountCents: -40000 }),
      tx({ id: 9, postedOn: '2026-09-01', description: 'WISE INC WISE', merchant: 'wise inc wise', amountCents: -30000 }),
      tx({ id: 10, postedOn: '2026-08-01', description: 'WISE INC WISE', merchant: 'wise inc wise', amountCents: -20000, categoryId: 10, categorySource: 'user' }),
    ] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null, platformOffer: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    await act(() => useTransactionsStore.getState().setCategory(7, 20));
    const ask = await screen.findByRole('region', { name: /Apply .Fuel. to other transactions\?/ });
    expect(useTransactionsStore.getState().byId(8)?.categoryId).toBeNull();
    expect(await within(ask).findByRole('radio', { name: /Names containing/ })).toBeInTheDocument();
    for (const box of within(ask).getAllByRole('checkbox', { name: /^Include / })) expect(box).not.toBeChecked();
    await user.click(within(ask).getByRole('button', { name: 'Statement details for WISE INC WISE on 2026-10-01' }));
    expect(within(ask).getByRole('group', { name: 'Statement for WISE INC WISE' })).toHaveTextContent('Appears on statement as');
    await user.click(within(within(ask).getByRole('group', { name: 'Statement for WISE INC WISE' })).getByRole('button', { name: 'Close statement details' }));
    await user.click(within(ask).getByRole('checkbox', { name: /2026-10-01/ }));
    await user.click(within(ask).getByRole('button', { name: 'Apply to 1' }));
    await waitFor(() => expect(useTransactionsStore.getState().byId(8)?.categoryId).toBe(20));
    expect(useTransactionsStore.getState().byId(9)?.categoryId).toBeNull();
    expect(useTransactionsStore.getState().byId(10)?.categoryId).toBe(10);
    expect(screen.queryByRole('region', { name: /to other transactions/ })).not.toBeInTheDocument();
  });

  it('rows you set yourself are held back, then asked about, ticked: one Apply moves them all (Peacock)', async () => {
    const user = userEvent.setup();
    // Every Peacock row was moved to Subscriptions together earlier, which made each one yours.
    setIpc(createMemoryIpc({ sources, transactions: [
      tx({ id: 7, postedOn: '2026-11-09', description: 'PEACOCK', merchant: 'peacock new', amountCents: -1989, categoryId: 10, categorySource: 'user' }),
      tx({ id: 8, postedOn: '2026-10-09', description: 'PEACOCK', merchant: 'peacock new', amountCents: -1989, categoryId: 10, categorySource: 'user' }),
      tx({ id: 9, postedOn: '2026-09-09', description: 'PEACOCK', merchant: 'peacock new', amountCents: -1657, categoryId: 10, categorySource: 'user' }),
      tx({ id: 10, postedOn: '2026-08-09', description: 'PEACOCK', merchant: 'peacock new', amountCents: -1657, categoryId: 10, categoryLocked: true }),
    ] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null, platformOffer: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    await act(() => useTransactionsStore.getState().setCategory(7, 20));
    const ask = await screen.findByRole('region', { name: /Apply .Fuel. to other transactions\?/ });
    const boxes = within(ask).getAllByRole('checkbox', { name: /^Include / });
    expect(boxes.filter((b) => (b as HTMLInputElement).checked)).toHaveLength(2);
    await user.click(within(ask).getByRole('button', { name: 'Apply to 2' }));
    await waitFor(() => expect(useTransactionsStore.getState().byId(8)?.categoryId).toBe(20));
    expect(useTransactionsStore.getState().byId(9)?.categoryId).toBe(20);
    expect(useTransactionsStore.getState().byId(10)?.categoryId).toBe(10);
  });

  it('nothing of yours: still asked first, and nothing moves until you say', async () => {
    setIpc(createMemoryIpc({ sources, transactions: [
      tx({ id: 7, postedOn: '2026-11-09', description: 'PEACOCK', merchant: 'peacock new', amountCents: -1989, categoryId: 10 }),
      tx({ id: 8, postedOn: '2026-10-09', description: 'PEACOCK', merchant: 'peacock new', amountCents: -1989, categoryId: 10 }),
    ] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null, platformOffer: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    await act(() => useTransactionsStore.getState().setCategory(7, 20));
    expect(await screen.findByRole('region', { name: /to other transactions/ })).toBeInTheDocument();
    expect(useTransactionsStore.getState().byId(8)?.categoryId).toBe(10);
  });

  it('Not now closes the question without moving anything', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({ sources, transactions: [
      tx({ id: 7, postedOn: '2026-11-01', description: 'WISE INC WISE', merchant: 'wise inc wise', amountCents: -50000 }),
      tx({ id: 8, postedOn: '2026-10-01', description: 'WISE INC WISE', merchant: 'wise inc wise', amountCents: -40000 }),
    ] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null, platformOffer: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    await act(() => useTransactionsStore.getState().setCategory(7, 20));
    await user.click(within(await screen.findByRole('region', { name: /to other transactions/ })).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: /to other transactions/ })).not.toBeInTheDocument();
    expect(useTransactionsStore.getState().byId(8)?.categoryId).toBeNull();
  });

  it('rejecting a suggestion keeps the category', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({ sources, transactions: [tx({ id: 7, postedOn: '2026-11-01', description: 'X', merchant: 'x', amountCents: -650, categoryId: 20, suggestedCategoryId: 10 })] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={7} onPickCategory={() => {}} />);
    await user.click(within(screen.getByRole('group', { name: 'Suggested category' })).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Suggested category' })).not.toBeInTheDocument());
    expect(useTransactionsStore.getState().byId(7)?.categoryId).toBe(20);
  });

  it('links a transfer to its other side', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    setIpc(createMemoryIpc({ sources, transactions: [
      tx({ id: 8, postedOn: '2026-11-01', description: 'TRANSFER', merchant: 'transfer', amountCents: -50000, txType: 'transfer', transferPairId: 9, categoryReason: 'Transfer to Savings', categorySource: 'transfer' }),
      tx({ id: 9, postedOn: '2026-11-02', description: 'TRANSFER', merchant: 'transfer', amountCents: 50000, txType: 'transfer', transferPairId: 8 }),
    ] }));
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={8} onPickCategory={() => {}} onOpen={onOpen} />);
    await user.click(screen.getByRole('button', { name: 'Transfer to Savings' }));
    expect(onOpen).toHaveBeenCalledWith(9);
  });
});

describe('a credit that pays back a bill', () => {
  it('links to a bill from the credit, then shows which bill it pays back and can be unlinked', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({
      sources,
      transactions: [
        tx({ id: 1, postedOn: '2026-10-22', description: 'WALMART+ MEMBER', merchant: 'walmart+ member', amountCents: -1428 }),
        tx({ id: 2, postedOn: '2026-10-22', description: 'PLATINUM WALMART+ CREDIT', merchant: 'platinum walmart+', amountCents: 1428 }),
      ],
    }));
    const id = await ipc().createRecurring({ name: 'Walmart+', categoryId: null, matchKind: 'merchant', pattern: 'walmart+ member', minCents: 900, maxCents: 1900, frequency: 'monthly', dayOfMonth: null });
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={2} onClose={() => {}} onPickCategory={() => {}} />);
    const pane = () => screen.getByLabelText('Transaction detail');
    expect(within(pane()).queryByRole('button', { name: 'Make recurring' })).not.toBeInTheDocument();
    // The same amount on the same day: suggested.
    await user.click(await within(pane()).findByRole('button', { name: 'Yes, pays back Walmart+' }));
    expect(await within(pane()).findByText('Pays back Walmart+')).toBeInTheDocument();
    const bill = async () => (await ipc().listRecurring(null)).find((b) => b.saved?.id === id)!.saved!;
    expect((await bill()).paidBackBy).toEqual(['platinum walmart+']);
    await user.click(within(pane()).getByRole('button', { name: 'Not a payback' }));
    await waitFor(() => expect(within(pane()).getByRole('button', { name: 'Pays back a bill' })).toBeInTheDocument());
    expect((await bill()).paidBackBy).toEqual([]);
  });

  it('with many bills, the list scrolls inside the popup and a search box finds one', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx({ id: 2, postedOn: '2026-10-22', description: 'PLATINUM WALMART+ CREDIT', merchant: 'platinum walmart+', amountCents: 1428 })],
    }));
    for (let i = 0; i < 30; i++) {
      await ipc().createRecurring({ name: `Bill ${String(i).padStart(2, '0')}`, categoryId: null, matchKind: 'merchant', pattern: `bill ${i}`, minCents: 900, maxCents: 1900, frequency: 'monthly', dayOfMonth: null });
    }
    await ipc().createRecurring({ name: 'Walmart+', categoryId: null, matchKind: 'merchant', pattern: 'walmart+ member', minCents: 900, maxCents: 1900, frequency: 'monthly', dayOfMonth: null });
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={2} onClose={() => {}} onPickCategory={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Pays back a bill' }));
    const dialog = screen.getByRole('dialog', { name: 'Pays back a bill' });
    // The popup keeps to the window; the list scrolls inside it.
    expect(dialog.style.maxHeight).toBe('85vh');
    expect(within(dialog).getByRole('list', { name: 'Bills' }).className).toMatch(/overflow-y-auto/);
    await user.type(within(dialog).getByRole('searchbox', { name: 'Find a bill' }), 'walm');
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Walmart+']);
    await user.click(within(dialog).getByRole('button', { name: 'Walmart+' }));
    expect(await screen.findByText('Pays back Walmart+')).toBeInTheDocument();
  });
});

describe('one card credit name shared by several bills (a digital entertainment credit for two subscriptions)', () => {
  async function shared() {
    setIpc(createMemoryIpc({
      sources,
      transactions: [
        tx({ id: 1, postedOn: '2026-11-25', description: 'NYTIMES.COM NY', merchant: 'nytimes.com ny', amountCents: -409 }),
        tx({ id: 2, postedOn: '2026-11-25', description: 'D J*WSJ', merchant: 'd j', amountCents: -884 }),
        tx({ id: 3, postedOn: '2026-11-25', description: 'PLATINUM DIGITAL ENTERTAINMENT CREDIT', merchant: 'platinum digital', amountCents: 409 }),
        tx({ id: 4, postedOn: '2026-11-25', description: 'PLATINUM DIGITAL ENTERTAINMENT CREDIT', merchant: 'platinum digital', amountCents: 884 }),
      ],
    }));
    const rule = (name: string, pattern: string) => ({ name, categoryId: null, matchKind: 'merchant' as const, pattern, minCents: 100, maxCents: 2000, frequency: 'monthly' as const, dayOfMonth: null });
    const nyt = await ipc().createRecurring(rule('NYTimes', 'nytimes.com ny'));
    const wsj = await ipc().createRecurring(rule('WSJ', 'd j'));
    await ipc().setRecurringPaidBackBy(wsj, ['platinum digital']);
    useTransactionsStore.setState({ transactions: [], categoriesById: {}, sourcesById: {}, selected: new Set(), cursor: 0, moveNote: null });
    await useTransactionsStore.getState().load(null);
    return { nyt, wsj };
  }
  const pane = () => screen.getByLabelText('Transaction detail');

  it('each credit says the bill it pays back by its amount and day, not just its name', async () => {
    await shared();
    render(<DetailPane id={4} onClose={() => {}} onPickCategory={() => {}} />);
    expect(await within(pane()).findByText('Pays back WSJ')).toBeInTheDocument();
    cleanup();
    render(<DetailPane id={3} onClose={() => {}} onPickCategory={() => {}} />);
    await within(pane()).findByRole('button', { name: 'Yes, pays back NYTimes' });
    expect(within(pane()).queryByText('Pays back WSJ')).not.toBeInTheDocument();
  });

  it('a bill with a charge of the same amount within 2 days is suggested, and Yes links it', async () => {
    const user = userEvent.setup();
    const { nyt } = await shared();
    render(<DetailPane id={3} onClose={() => {}} onPickCategory={() => {}} />);
    await waitFor(() => expect(pane()).toHaveTextContent('Looks like it pays back NYTimes: same amount on Nov 25'));
    await user.click(within(pane()).getByRole('button', { name: 'Yes, pays back NYTimes' }));
    expect(await within(pane()).findByText('Pays back NYTimes')).toBeInTheDocument();
    const bill = (await ipc().listRecurring(null)).find((b) => b.saved?.id === nyt)!.saved!;
    expect(bill.paidBackBy).toEqual(['platinum digital']);
  });

  it('in the picker, the bill with the same amount comes first', async () => {
    const user = userEvent.setup();
    await shared();
    render(<DetailPane id={3} onClose={() => {}} onPickCategory={() => {}} />);
    await user.click(await within(pane()).findByRole('button', { name: 'Another bill' }));
    const dialog = screen.getByRole('dialog', { name: 'Pays back a bill' });
    expect(within(dialog).getAllByRole('button')[0]).toHaveTextContent('NYTimes');
  });

  it("a bill you said isn't paid back is not suggested again", async () => {
    const { nyt } = await shared();
    await ipc().setRecurringPaidBackBy(nyt, []);
    await useTransactionsStore.getState().load(null);
    render(<DetailPane id={3} onClose={() => {}} onPickCategory={() => {}} />);
    await within(pane()).findByRole('button', { name: 'Pays back a bill' });
    expect(within(pane()).queryByRole('button', { name: /Yes, pays back/ })).not.toBeInTheDocument();
  });
});

