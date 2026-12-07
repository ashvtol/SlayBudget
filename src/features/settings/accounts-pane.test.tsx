import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useNavStore } from '@/lib/stores/nav-store';
import type { Transaction } from '@/lib/types';
import { AccountsPane, mergeSummary } from './accounts-pane';

const tx = (id: number, sourceId: number): Transaction => ({
  id, profileId: 1, sourceId, postedOn: '2026-11-03', description: `ROW ${id}`, merchant: 'row', amountCents: -100, currency: 'USD',
  categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null,
});

afterEach(() => cleanup());
beforeEach(() => {
  useProfileStore.setState({ profiles: [{ id: 1, name: 'Me', color: '#5b8cff', sortOrder: 0 }], activeProfileId: 1 });
  setIpc(
    createMemoryIpc({
      settings: { watched_folder: '/Users/me/Statements' },
      sources: [
        { id: 1, profileId: 1, name: 'Ink', kind: 'csv', institution: 'Chase', currency: 'USD', accountType: 'card' },
        { id: 2, profileId: 1, name: 'Checking', kind: 'pdf', institution: 'Citi', currency: 'USD', accountType: 'checking' },
      ],
      transactions: [tx(1, 1), tx(2, 1), tx(3, 2)],
      tags: [{ id: 9, name: 'Business', color: '#ddb24a' }],
      accountClues: [
        { id: 1, sourceId: 1, kind: 'last4', value: 'Chase|1004' },
        { id: 2, sourceId: 1, kind: 'layout', value: 'csv:amount|description|transaction date' },
      ],
    }),
  );
});

/** ⋯ › Merge into › `target`. */
async function mergeInto(user: ReturnType<typeof userEvent.setup>, card: HTMLElement, target: string) {
  await user.click(within(card).getByRole('button', { name: 'Account actions' }));
  const menu = () => screen.getByRole('menu', { name: 'Account actions' });
  await user.click(within(menu()).getByRole('menuitem', { name: 'Merge into' }));
  await user.click(within(menu()).getByRole('menuitem', { name: target }));
}

describe('AccountsPane', () => {
  it('lists accounts and edits one', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    expect(within(ink).getByRole('radio', { name: 'Card' })).toBeChecked();
    const name = within(ink).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Ink Business{Enter}');
    await waitFor(async () => expect((await ipc().listSources()).find((s) => s.id === 1)?.name).toBe('Ink Business'));
    await user.click(within(screen.getByRole('group', { name: 'Ink Business' })).getByRole('radio', { name: 'Checking' }));
    await waitFor(async () => expect((await ipc().listSources()).find((s) => s.id === 1)?.accountType).toBe('checking'));
  });

  it('a default tag can also go on what the account already has', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    await user.selectOptions(within(ink).getByRole('combobox', { name: 'Default tag' }), 'Business');
    const also = within(ink).getByRole('checkbox', { name: 'Also tag the 2 transactions already in Ink' });
    await user.click(also);
    await user.click(within(ink).getByRole('button', { name: 'Save default tag' }));
    await waitFor(async () => expect((await ipc().listTransactions({})).filter((t) => t.tagIds?.includes(9)).map((t) => t.id).sort()).toEqual([1, 2]));
  });

  it('says what each account is recognized by, and forgets one', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    const by = await within(ink).findByRole('list', { name: 'Recognized by' });
    expect(by).toHaveTextContent('Chase, ending 1004');
    expect(by).toHaveTextContent('CSV files with columns Amount, Description, Transaction date');
    await user.click(within(by).getByRole('button', { name: 'Forget Chase, ending 1004' }));
    await waitFor(() => expect(within(by).getAllByRole('listitem')).toHaveLength(1));
    expect(within(screen.getByRole('group', { name: 'Checking' })).getByText('Nothing yet: asked on its next import.')).toBeInTheDocument();
  });

  it('makes a folder for each account in the watched folder', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    await user.click(await screen.findByRole('button', { name: 'Create a folder for each account' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Made 2 folders in /Users/me/Statements');
  });
});

describe('AccountsPane: merge into another account', () => {
  it('offers only the profile’s other accounts in the same currency', async () => {
    setIpc(
      createMemoryIpc({
        sources: [
          { id: 1, profileId: 1, name: 'Ink', kind: 'csv', institution: 'Chase', currency: 'USD' },
          { id: 2, profileId: 1, name: 'Ink PDF', kind: 'pdf', institution: 'Chase', currency: 'USD' },
          { id: 3, profileId: 1, name: 'Toronto', kind: 'csv', institution: null, currency: 'CAD' },
        ],
      }),
    );
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    // A ⋯ button on the name's row, as a Mac app puts an item's actions: ⋯ › Merge into › the accounts.
    const more = within(ink).getByRole('button', { name: 'Account actions' });
    expect(ink.firstElementChild!.contains(more) && ink.firstElementChild!.contains(within(ink).getByRole('textbox', { name: 'Name' }))).toBe(true);
    const user = userEvent.setup();
    await user.click(more);
    await user.click(within(screen.getByRole('menu', { name: 'Account actions' })).getByRole('menuitem', { name: 'Merge into' }));
    expect(within(screen.getByRole('menu', { name: 'Account actions' })).getAllByRole('menuitem').map((o) => o.textContent)).toEqual(['Ink PDF']);
    // Nothing to merge with: no ⋯.
    expect(within(screen.getByRole('group', { name: 'Toronto' })).queryByRole('button', { name: 'Account actions' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Merge into' })).toBeNull();
  });

  it('asks first, in words from the preview; Cancel changes nothing', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    await mergeInto(user, ink, 'Checking');
    const dialog = await screen.findByRole('alertdialog', { name: 'Merge Ink into Checking?' });
    expect(dialog).toHaveTextContent('2 transactions move over.');
    expect(dialog).toHaveTextContent('Its statement clues move too, then Ink is removed.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect((await ipc().listSources()).length).toBe(2);
  });

  it('Merge removes the account, says so, and is one undo step', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    await mergeInto(user, ink, 'Checking');
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Ink' })).toBeNull());
    expect(screen.getByRole('status')).toHaveTextContent('Merged Ink into Checking.');
    expect((await ipc().listTransactions({})).every((t) => t.sourceId === 2)).toBe(true);
    expect((await ipc().undoState()).undo).toBe('Merge Ink into Checking');
  });
});

describe('mergeSummary', () => {
  const none = { merged: 0, moved: 0, sourceDeleted: true, clues: 0, balances: 0, holdings: 0, goals: 0, rules: 0 };
  it('says only the parts that apply', () => {
    expect(mergeSummary({ ...none, merged: 98, moved: 14, balances: 2, clues: 1 }, 'Amex (CSV)', 'Amex Gold')).toBe(
      '112 transactions: 98 are already in Amex Gold and are combined (your categories, notes and tags are kept), 14 move over. ' +
        'Its balances and statement clues move too, then Amex (CSV) is removed.',
    );
    expect(mergeSummary({ ...none, merged: 1 }, 'A', 'B')).toBe(
      '1 transaction: it is already in B and is combined (your category, notes and tags are kept). Then A is removed.',
    );
    expect(mergeSummary(none, 'A', 'B')).toBe('It has no transactions. Then A is removed.');
    expect(mergeSummary({ ...none, holdings: 1, goals: 1, rules: 2 }, 'A', 'B')).toBe(
      'It has no transactions. Its holdings, savings goals and rules move too, then A is removed.',
    );
  });
});

describe('AccountsPane: the rest of the app follows', () => {
  it('a merge or a rename refreshes every screen (the sidebar lists accounts too)', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    const tick = () => useNavStore.getState().refreshTick;
    const start = tick();
    const name = within(ink).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Ink Business{Enter}');
    await waitFor(() => expect(tick()).toBe(start + 1));
    await mergeInto(user, screen.getByRole('group', { name: 'Ink Business' }), 'Checking');
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(tick()).toBe(start + 2));
  });
});

describe('AccountsPane: account types', () => {
  const untyped = () => {
    let n = 1;
    const credit = (sourceId: number, postedOn: string) => ({ ...tx(100 + n++, sourceId), postedOn, description: 'PAYMENT THANK YOU', amountCents: 50000 });
    setIpc(
      createMemoryIpc({
        sources: [
          { id: 1, profileId: 1, name: 'Citi-Costco', kind: 'csv', institution: 'Citi', currency: 'USD' },
          { id: 2, profileId: 1, name: 'Citi-Checking', kind: 'pdf', institution: 'Citi', currency: 'USD' },
          { id: 3, profileId: 1, name: 'Household', kind: 'csv', institution: null, currency: 'USD' },
        ],
        transactions: [credit(1, '2026-10-03'), credit(1, '2026-11-03')],
      }),
    );
  };

  it('Investment is a type', async () => {
    const user = userEvent.setup();
    render(<AccountsPane />);
    const ink = await screen.findByRole('group', { name: 'Ink' });
    await user.click(within(ink).getByRole('radio', { name: 'Investment' }));
    await waitFor(async () => expect((await ipc().listSources()).find((s) => s.id === 1)?.accountType).toBe('investment'));
  });

  it('an account with no type says what it looks like and why, and one click sets it', async () => {
    untyped();
    const user = userEvent.setup();
    render(<AccountsPane />);
    const costco = await screen.findByRole('group', { name: 'Citi-Costco' });
    expect(await within(costco).findByText('Looks like a card: it gets card payments (“PAYMENT THANK YOU”).')).toBeInTheDocument();
    // Nothing is picked until you say so.
    expect(within(costco).getByRole('radio', { name: 'Card' })).not.toBeChecked();
    await user.click(within(costco).getByRole('button', { name: 'Set as Card' }));
    await waitFor(() => expect(within(costco).getByRole('radio', { name: 'Card' })).toBeChecked());
    expect(within(costco).queryByText(/Looks like/)).toBeNull();
    // Nothing to go on: no guess.
    expect(within(screen.getByRole('group', { name: 'Household' })).queryByText(/Looks like/)).toBeNull();
  });

  it('two or more guesses: Set all, in one undo step', async () => {
    untyped();
    const user = userEvent.setup();
    render(<AccountsPane />);
    const pane = await screen.findByRole('region', { name: 'Accounts' });
    expect(await within(pane).findByText('2 accounts have no type. SlayBudget can tell from their names and statements.')).toBeInTheDocument();
    await user.click(within(pane).getByRole('button', { name: 'Set all 2' }));
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Citi-Checking' })).getByRole('radio', { name: 'Checking' })).toBeChecked());
    expect(within(screen.getByRole('group', { name: 'Citi-Costco' })).getByRole('radio', { name: 'Card' })).toBeChecked();
    expect(within(pane).queryByRole('button', { name: /Set all/ })).toBeNull();
    expect((await ipc().undoState()).undo).toBe('Set Account Types');
  });
});
