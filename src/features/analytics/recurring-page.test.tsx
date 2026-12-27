import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import type { Source, Transaction } from '@/lib/types';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useAnalyticsStore } from './analytics-store';
import { RecurringPage } from './recurring-page';
import { useNavStore } from '@/lib/stores/nav-store';

afterEach(() => cleanup());

let nextId = 1;
const tx = (merchant: string, postedOn: string, amountCents: number, sourceId = 1): Transaction => ({
  id: nextId++, profileId: 1, sourceId, postedOn, description: merchant.toUpperCase(), merchant, amountCents, currency: 'USD',
  categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null,
});
const sources: Source[] = [
  { id: 1, profileId: 1, name: 'Amex Gold', kind: 'csv', institution: null, currency: 'USD' },
  { id: 3, profileId: 1, name: 'Citi Checking', kind: 'pdf', institution: null, currency: 'USD' },
];

async function setup() {
  setIpc(createMemoryIpc({
    sources,
    transactions: [
      tx('rent', '2026-09-01', -220000, 3), tx('rent', '2026-10-01', -220000, 3), tx('rent', '2026-11-01', -220000, 3),
      tx('netflix', '2026-08-28', -1799), tx('netflix', '2026-09-28', -1799), tx('netflix', '2026-10-28', -1799),
    ],
  }));
  useProfileStore.setState({ activeProfileId: null });
  useAnalyticsStore.setState({ today: '2026-11-21' });
  render(<RecurringPage />);
  await screen.findByRole('region', { name: 'Recurring summary' });
}

const details = () => screen.getByRole('region', { name: 'Details' });

describe('RecurringPage', () => {
  it('a bill\'s transaction opens in Transactions from anywhere on its row, its category pill too', async () => {
    const user = userEvent.setup();
    await setup();
    useNavStore.setState({ section: 'recurring' });
    const row = await within(details()).findByRole('button', { name: /^Open .* on Nov 1, 2026$/ });
    const pill = within(row).getByText(/category|Uncategorized|Other/i);
    await user.click(pill);
    await waitFor(() => expect(useNavStore.getState().section).toBe('transactions'));
  });

  it('summarises this month against last, the last 12 months, and this year against last', async () => {
    await setup();
    const summary = screen.getByRole('region', { name: 'Recurring summary' });
    expect(summary).toHaveTextContent('This month$2,200 paid');
    expect(summary).toHaveTextContent('$18 left to pay');
    expect(summary).toHaveTextContent('Same as October so far');
    const ring = within(summary).getByRole('img', { name: 'Paid vs due this month' });
    expect(ring).toHaveTextContent('99%paid');
    expect(ring.querySelector('[data-part="paid"]')?.getAttribute('stroke')).toBe('var(--pos)');
    expect(ring.querySelector('[data-part="left"]')).toBeNull(); // what's left is the plain track
    expect(Number(ring.querySelector('[data-part="paid"]')?.getAttribute('stroke-width'))).toBeGreaterThanOrEqual(20);
    // The same chart as Categories: capsule bars, one-letter months, and the 12-month average as its line and tag.
    const chart = within(summary).getByRole('img', { name: /last 12 months/i });
    expect(chart.querySelectorAll('[data-part="bar"]')).toHaveLength(12);
    expect(within(chart).getAllByText(/^[JFMASOND]$/)).toHaveLength(12);
    expect(chart.querySelector('[data-part="budget"]')).not.toBeNull();
    // The line is the same average as the year table's "Monthly average" (over the months your history covers).
    expect(chart.querySelector('[data-part="tag"]')?.textContent).toMatch(/^\$1,48[45]/);
    // What the colors mean sits behind an ⓘ.
    expect(within(summary).queryByText(/above the average/)).not.toBeInTheDocument();
    await userEvent.setup().click(within(summary).getByRole('button', { name: 'What the colors mean' }));
    expect(within(summary).getByText(/above the average/)).toBeInTheDocument();
    const year = within(summary).getByRole('table', { name: 'Bills by year' });
    expect(within(year).getByRole('row', { name: /^This year/ })).toHaveTextContent('$6,654');
    // History covers only the last 3 months: the average is over those, and there's no 2025 to compare.
    expect(within(year).getByRole('row', { name: /^Monthly average/ })).toHaveTextContent('$1,485over the last 3 months');
    expect(within(year).getByRole('row', { name: /^Last year/ })).toHaveTextContent('$0no history in 2025');
    expect(within(year).getByRole('row', { name: /^This year/ })).toHaveTextContent('Not enough history to compare');
  });

  it('lists this month with date, name, frequency, amount and paid state', async () => {
    await setup();
    const rows = within(screen.getByRole('list', { name: 'This month' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^Nov 1st.*Rent.*Monthly.*\$2,200\.00/),
      expect.stringMatching(/^Nov 28th.*Netflix.*Monthly.*\$17\.99/),
    ]);
    expect(within(rows[0]).getByRole('img', { name: 'Paid' })).toBeInTheDocument();
    expect(within(rows[1]).queryByRole('img', { name: 'Paid' })).not.toBeInTheDocument();
  });

  it('details the first bill: next payment, rules, history, metrics, account and charges', async () => {
    await setup();
    const d = details();
    expect(within(d).getByRole('heading', { name: 'Rent' })).toBeInTheDocument();
    expect(d).toHaveTextContent('Next payment$2,200.00around Dec 1st');
    const rules = within(d).getByRole('list', { name: 'Rules' });
    expect(rules).toHaveTextContent('Named Rent');
    expect(rules).toHaveTextContent('from $1,430 to $2,970');
    expect(rules).toHaveTextContent('on the 1st');
    expect(rules).toHaveTextContent('every month');
    const history = within(d).getByRole('list', { name: 'Payment history' });
    const paid = within(history).getByLabelText('Nov: paid').firstElementChild as HTMLElement;
    expect(paid.style.background).toBe('var(--pos)');
    const upcoming = within(history).getByLabelText('Dec: upcoming').firstElementChild as HTMLElement;
    expect(upcoming.style.background).not.toBe('var(--pos)');
    expect(d).toHaveTextContent(/Paid.*Upcoming.*Missed/);
    expect(within(d).getByRole('table', { name: 'Key metrics' })).toHaveTextContent('$6,600.00');
    expect(d).toHaveTextContent('Citi Checking');
    expect(within(within(d).getByRole('list', { name: 'Charges' })).getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows another bill when selected', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(within(screen.getByRole('list', { name: 'This month' })).getByText('Netflix'));
    expect(within(details()).getByRole('heading', { name: 'Netflix' })).toBeInTheDocument();
  });

  it('says so when nothing recurring is found', async () => {
    setIpc(createMemoryIpc({ sources, transactions: [] }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    expect(await screen.findByText(/No recurring charges detected yet/)).toBeInTheDocument();
  });

  it('lists bills due after this month under In the future', async () => {
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx('domain', '2024-01-05', -1500), tx('domain', '2025-01-05', -1500), tx('domain', '2026-01-05', -1500)],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const future = await screen.findByRole('list', { name: 'In the future' });
    expect(future).toHaveTextContent(/Jan 5th.*Domain.*Annually.*\$15\.00/);
  });

  it('does not treat card payments in excluded categories as bills', async () => {
    const pay = (postedOn: string) => ({ ...tx('amex payment', postedOn, -185000, 3), categoryId: 99 });
    setIpc(createMemoryIpc({
      sources,
      categories: [{ id: 99, groupId: 1, name: 'Card Payment', emoji: null, color: null, budgetCents: null, excluded: true, kind: 'transfer', sortOrder: 0, archived: false }],
      transactions: [pay('2026-09-20'), pay('2026-10-20'), pay('2026-11-20'), tx('rent', '2026-09-01', -220000, 3), tx('rent', '2026-10-01', -220000, 3), tx('rent', '2026-11-01', -220000, 3)],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const list = await screen.findByRole('list', { name: 'This month' });
    expect(list).toHaveTextContent('Rent');
    expect(list).not.toHaveTextContent('Amex Payment');
  });

  it("colors a bill's category pill with its group color when the category has none", async () => {
    const t = (postedOn: string) => ({ ...tx('whole foods', postedOn, -5000), categoryId: 10 });
    setIpc(createMemoryIpc({ sources, transactions: [t('2026-09-15'), t('2026-10-15'), t('2026-11-15')] }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const list = await screen.findByRole('list', { name: 'This month' });
    expect((within(list).getAllByText('Groceries').map((e) => e.closest('.rounded-full')).find(Boolean) as HTMLElement).style.background).toContain('rgb(255, 149, 0)');
  });

  it('shows bills that stopped arriving under Not seen lately', async () => {
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx('geico auto', '2026-04-03', -14200), tx('geico auto', '2026-05-03', -14200), tx('geico auto', '2026-06-03', -14200), tx('groceries', '2026-11-10', -2500)],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const stale = await screen.findByRole('list', { name: 'Not seen lately' });
    expect(stale).toHaveTextContent(/GEICO.*Monthly.*\$142\.00/);
    expect(stale).toHaveTextContent('Last Jun 3rd');
  });

  it('dates stopped bills from another year in full and says when nothing is due this month', async () => {
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx('walmart+', '2025-03-22', -1427), tx('walmart+', '2025-04-22', -1427), tx('walmart+', '2025-05-22', -1427), tx('groceries', '2026-11-10', -2500)],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const stale = await screen.findByRole('list', { name: 'Not seen lately' });
    expect(stale).toHaveTextContent('Last May 22, 2025');
    expect(screen.getByText('Nothing due this month.')).toBeInTheDocument();
  });
});

describe('RecurringPage when the statements end before this month', () => {
  it('keeps bills due after the newest statement in This month and asks for newer statements', async () => {
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx('phone co', '2026-07-30', -4500), tx('phone co', '2026-08-30', -4500), tx('phone co', '2026-09-30', -4500), tx('groceries', '2026-10-25', -2500)],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const month = await screen.findByRole('list', { name: 'This month' });
    expect(month).toHaveTextContent(/Phone Co/i);
    expect(screen.queryByRole('list', { name: 'Not seen lately' })).toBeNull();
    expect(screen.getByText("Your newest statement ends Oct 25th. Import newer ones to see what's been paid.")).toBeInTheDocument();
  });
});

describe('RecurringPage bills not seen yet', () => {
  it('says "Not seen yet" when the statements go past the due day without the charge, and why', async () => {
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx('hulu', '2026-08-13', -2763), tx('hulu', '2026-09-13', -2763), tx('hulu', '2026-10-13', -2763), tx('groceries', '2026-11-20', -2500)],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const month = await screen.findByRole('list', { name: 'This month' });
    const row = within(month).getByRole('listitem', { name: /Hulu/i });
    const flag = within(row).getByText('Not seen yet');
    expect(flag).toHaveAttribute('title', "Due Nov 13th. Your statements go to Nov 20th and it isn't there yet.");
    expect(within(row).queryByRole('img', { name: 'Paid' })).toBeNull();
  });

  it('says nothing for a paused bill', async () => {
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx('hulu', '2026-08-13', -2763), tx('hulu', '2026-09-13', -2763), tx('hulu', '2026-10-13', -2763), tx('groceries', '2026-11-20', -2500)],
    }));
    const bill = (await ipc().listRecurring(null)).find((b) => b.merchant === 'hulu')!;
    await ipc().setRecurringStatus(bill.saved!.id, 'paused');
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    await screen.findByRole('list', { name: 'Paused' });
    expect(screen.queryByText('Not seen yet')).toBeNull();
  });

  it('says nothing while the charge may still be posting', async () => {
    setIpc(createMemoryIpc({
      sources,
      transactions: [tx('hulu', '2026-08-13', -2763), tx('hulu', '2026-09-13', -2763), tx('hulu', '2026-10-13', -2763), tx('groceries', '2026-11-14', -2500)],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const month = await screen.findByRole('list', { name: 'This month' });
    expect(within(month).queryByText('Not seen yet')).toBeNull();
  });
});

describe('RecurringPage next 30 days', () => {
  // Rent next Dec 1 ($2,200), Netflix next Nov 28 ($17.99); today Nov 21.
  it('13. shows the next 30 days with what is due, a month and a year', async () => {
    await setup();
    const strip = screen.getByRole('region', { name: 'Next 30 days' });
    // What your bills cost now, not an average: said so.
    expect(strip).toHaveTextContent('$2,218 due · bills now $2,218 a month · $26,616 a year');
    expect(within(strip).getAllByRole('button', { name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), / })).toHaveLength(30);
  });

  it('14. each day says what is due; focusing one lists its bills', async () => {
    const user = userEvent.setup();
    await setup();
    const strip = screen.getByRole('region', { name: 'Next 30 days' });
    const dec1 = within(strip).getByRole('button', { name: 'Tue, Dec 1: Rent, $2,200.00' });
    expect(within(strip).getByRole('button', { name: 'Sat, Nov 21: nothing due' })).toBeInTheDocument();
    await user.click(dec1);
    expect(within(strip).getByRole('group', { name: 'Day details' })).toHaveTextContent('Tue, Dec 1 · Rent $2,200.00');
  });

  it('moving across the days never adds or removes anything: one line changes its text', async () => {
    const user = userEvent.setup();
    await setup();
    const strip = screen.getByRole('region', { name: 'Next 30 days' });
    const line = within(strip).getByRole('group', { name: 'Day details' });
    expect(line).toHaveTextContent('Next: Sat, Nov 28 · Netflix $17.99');
    await user.hover(within(strip).getByRole('button', { name: 'Sat, Nov 21: nothing due' }));
    expect(within(strip).getByRole('group', { name: 'Day details' })).toBe(line);
    expect(line).toHaveTextContent('Sat, Nov 21 · Nothing due');
    await user.hover(within(strip).getByRole('button', { name: 'Tue, Dec 1: Rent, $2,200.00' }));
    expect(line).toHaveTextContent('Tue, Dec 1 · Rent $2,200.00');
    await user.unhover(within(strip).getByRole('button', { name: 'Tue, Dec 1: Rent, $2,200.00' }));
    expect(line).toHaveTextContent('Next: Sat, Nov 28 · Netflix $17.99');
  });

  it('the day under the pointer stands out by dimming the others, with no box or tooltip', async () => {
    const user = userEvent.setup();
    await setup();
    const strip = screen.getByRole('region', { name: 'Next 30 days' });
    const dec1 = within(strip).getByRole('button', { name: 'Tue, Dec 1: Rent, $2,200.00' });
    const nov28 = within(strip).getByRole('button', { name: 'Sat, Nov 28: Netflix, $17.99' });
    expect(dec1).not.toHaveAttribute('title');
    await user.hover(dec1);
    const bar = (b: HTMLElement) => b.querySelector('span') as HTMLElement;
    expect(bar(dec1).style.outline === '' || bar(dec1).style.outline === 'none').toBe(true);
    expect(bar(dec1).style.opacity).toBe('1');
    expect(bar(nov28).style.opacity).toBe('0.4');
    await user.unhover(dec1);
    expect(bar(nov28).style.opacity).toBe('1');
  });

  it('colors each day by how heavy it is: the biggest red, a small one green-ish', async () => {
    await setup();
    const strip = screen.getByRole('region', { name: 'Next 30 days' });
    const bar = (name: string) => within(strip).getByRole('button', { name }).querySelector('[data-part="segment"]') as HTMLElement;
    expect(bar('Tue, Dec 1: Rent, $2,200.00').style.background).toBe('var(--neg)');
    expect(bar('Sat, Nov 28: Netflix, $17.99').style.background).toContain('var(--pos)');
  });

  it('a clicked day stays shown after the pointer leaves', async () => {
    const user = userEvent.setup();
    await setup();
    const strip = screen.getByRole('region', { name: 'Next 30 days' });
    const dec1 = within(strip).getByRole('button', { name: 'Tue, Dec 1: Rent, $2,200.00' });
    await user.click(dec1);
    await user.unhover(dec1);
    expect(within(strip).getByRole('group', { name: 'Day details' })).toHaveTextContent('Tue, Dec 1 · Rent $2,200.00');
  });

  it('15. choosing a bill in a day opens it', async () => {
    const user = userEvent.setup();
    await setup();
    const strip = screen.getByRole('region', { name: 'Next 30 days' });
    await user.click(within(strip).getByRole('button', { name: 'Sat, Nov 28: Netflix, $17.99' }));
    await user.click(within(within(strip).getByRole('group', { name: 'Day details' })).getByRole('button', { name: 'Open Netflix' }));
    await waitFor(() => expect(within(details()).getByRole('heading', { name: 'Netflix' })).toBeInTheDocument());
  });

  it('16. each bill row shows what it costs a year', async () => {
    await setup();
    const month = screen.getByRole('list', { name: 'This month' });
    expect(within(month).getByRole('listitem', { name: 'Rent' })).toHaveTextContent('$26,400 a year');
    expect(within(month).getByRole('listitem', { name: 'Netflix' })).toHaveTextContent('$216 a year');
  });

  it('17. with every bill paused, it says nothing is expected', async () => {
    setIpc(createMemoryIpc({ sources, transactions: [tx('rent', '2026-09-01', -220000, 3), tx('rent', '2026-10-01', -220000, 3), tx('rent', '2026-11-01', -220000, 3)] }));
    for (const b of await ipc().listRecurring(null)) if (b.saved) await ipc().setRecurringStatus(b.saved.id, 'paused');
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    const strip = await screen.findByRole('region', { name: 'Next 30 days' });
    expect(strip).toHaveTextContent('No bills expected in the next 30 days.');
  });
});

describe('RecurringPage management', () => {
  const thisMonth = () => screen.getByRole('list', { name: 'This month' });
  const openActions = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Recurring actions' }));

  it('pauses a bill into Paused and activates it again', async () => {
    const user = userEvent.setup();
    await setup();
    await openActions(user);
    await user.click(screen.getByRole('menuitem', { name: 'Pause' }));
    const paused = await screen.findByRole('list', { name: 'Paused' });
    expect(paused).toHaveTextContent('Rent');
    expect(thisMonth()).not.toHaveTextContent('Rent');
    await user.click(within(paused).getByText('Rent'));
    await openActions(user);
    await user.click(screen.getByRole('menuitem', { name: 'Activate' }));
    expect(await within(thisMonth()).findByText('Rent')).toBeInTheDocument();
  });

  it('archives a bill', async () => {
    const user = userEvent.setup();
    await setup();
    await openActions(user);
    await user.click(screen.getByRole('menuitem', { name: 'Archive' }));
    await user.click(await screen.findByRole('button', { name: /Archived/ }));
    expect(screen.getByRole('list', { name: 'Archived' })).toHaveTextContent('Rent');
  });

  it('deletes a bill after confirming; it comes back as a suggestion', async () => {
    const user = userEvent.setup();
    await setup();
    await openActions(user);
    await user.click(screen.getByRole('menuitem', { name: 'Delete…' }));
    const dialog = screen.getByRole('alertdialog', { name: /Delete Rent/ });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('list', { name: 'Suggestions' })).toHaveTextContent('Rent');
    expect(thisMonth()).not.toHaveTextContent('Rent');
  });

  it('adds or dismisses a suggestion', async () => {
    const user = userEvent.setup();
    await setup();
    await openActions(user);
    await user.click(screen.getByRole('menuitem', { name: 'Delete…' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    const suggestions = await screen.findByRole('list', { name: 'Suggestions' });
    await user.click(within(suggestions).getByRole('button', { name: 'Add Rent' }));
    expect(await within(thisMonth()).findByText('Rent')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Suggestions' })).not.toBeInTheDocument();
  });

  it('edits the rules and says what changed', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(screen.getByRole('button', { name: 'Edit rules' }));
    const form = screen.getByRole('dialog', { name: 'Edit recurring' });
    const max = within(form).getByRole('textbox', { name: 'Maximum amount' });
    await user.clear(max);
    await user.type(max, '2000');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('status')).toHaveTextContent('3 transactions no longer match.');
    expect(within(details()).getByRole('list', { name: 'Rules' })).toHaveTextContent('to $2,000');
  });

  it('creates a bill from a searched transaction', async () => {
    const user = userEvent.setup();
    await setup();
    await openActions(user);
    await user.click(screen.getByRole('menuitem', { name: 'Delete…' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Add recurring' }));
    const picker = screen.getByRole('dialog', { name: 'New recurring' });
    await user.type(within(picker).getByRole('textbox', { name: 'Search transactions' }), 'ren');
    await user.click(await within(picker).findByRole('button', { name: /Rent/ }));
    expect(await within(picker).findByText(/Matches 3 transactions/)).toBeInTheDocument();
    await user.click(within(picker).getByRole('button', { name: 'Save' }));
    expect(await within(thisMonth()).findByText('Rent')).toBeInTheDocument();
  });

describe('RecurringPage actions menu', () => {
  const openActions = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Recurring actions' }));

  it('closes the menu with Escape or a click elsewhere', async () => {
    const user = userEvent.setup();
    await setup();
    await openActions(user);
    expect(screen.getByRole('menu', { name: 'Recurring actions' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'Recurring actions' })).not.toBeInTheDocument();
    await openActions(user);
    await user.click(document.body);
    expect(screen.queryByRole('menu', { name: 'Recurring actions' })).not.toBeInTheDocument();
  });

  it('says so when an action fails', async () => {
    const user = userEvent.setup();
    await setup();
    ipc().setRecurringStatus = async () => {
      throw new Error('database is locked');
    };
    await openActions(user);
    await user.click(screen.getByRole('menuitem', { name: 'Pause' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't do that: database is locked");
  });
});

});

describe('RecurringPage opened from a notification', () => {
  it('selects the bill the notification is about, then clears the request', async () => {
    const { useNavStore } = await import('@/lib/stores/nav-store');
    await setup();
    const netflix = (await ipc().listRecurring(null)).find((r) => r.merchant === 'netflix')!.saved!.id;
    await act(async () => useNavStore.getState().openIntent({ kind: 'recurring', id: netflix }));
    await waitFor(() => expect(within(details()).getByRole('heading', { name: 'Netflix' })).toBeInTheDocument());
    expect(useNavStore.getState().intent).toBeNull();
  });
});

describe('RecurringPage: set-aside, installments and one-time bills', () => {
  async function setupBills() {
    setIpc(createMemoryIpc({
      sources,
      settings: { recurrings_seeded: '1' },
      transactions: [
        tx('geico', '2026-05-10', -60000),
        tx('affirm', '2026-09-01', -10000, 3), tx('affirm', '2026-10-01', -10000, 3), tx('affirm', '2026-11-01', -10000, 3),
      ],
      bills: [
        { name: 'Car insurance', categoryId: null, matchKind: 'merchant', pattern: 'geico', minCents: 50000, maxCents: 70000, frequency: 'yearly', dayOfMonth: 10 },
        { name: 'Laptop', categoryId: null, matchKind: 'merchant', pattern: 'affirm', minCents: 9000, maxCents: 11000, frequency: 'monthly', dayOfMonth: 1, firstDue: '2026-09-01', endsOn: '2027-08-01' },
        { name: 'IRS', categoryId: null, matchKind: 'contains', pattern: 'irs usataxpymt', minCents: 100000, maxCents: 140000, frequency: 'once', dayOfMonth: null, dueOn: '2027-04-15', saveFrom: '2026-11-01' },
      ],
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    await screen.findByRole('region', { name: 'Recurring summary' });
  }
  const row = (name: string) => screen.getAllByRole('listitem', { name })[0];

  it('a yearly bill\'s row says what it sets aside a month', async () => {
    await setupBills();
    expect(row('Car insurance')).toHaveTextContent('Set aside $50/mo');
    // The share takes the place of the yearly cost, so it isn't cut off on a narrow row.
    expect(row('Car insurance')).not.toHaveTextContent('a year');
  });

  it('16. an installment\'s row counts the payments left', async () => {
    await setupBills();
    expect(row('Laptop')).toHaveTextContent('· 9 left');
    expect(row('Laptop')).not.toHaveTextContent('a year');
  });

  it('12. a one-time bill with no charge yet says so, in color and words', async () => {
    await setupBills();
    const badge = within(row('IRS')).getByText('Not charged yet');
    expect(badge.style.color).toBe('var(--accent)');
    expect(row('IRS')).toHaveTextContent('Once');
    expect(row('IRS')).toHaveTextContent('Set aside $200/mo');
    expect(row('IRS')).not.toHaveTextContent('a year');
  });

  it('Next 30 days totals what is set aside each month', async () => {
    await setupBills();
    expect(screen.getByRole('region', { name: 'Next 30 days' })).toHaveTextContent('$250 set aside each month');
  });

  it('the detail says what should be saved by now, and a one-time bill\'s dates', async () => {
    const user = userEvent.setup();
    await setupBills();
    await user.click(row('Car insurance'));
    expect(details()).toHaveTextContent('Set aside $50 a month · about $300 should be saved by now');
    await user.click(row('IRS'));
    expect(details()).toHaveTextContent('Due Apr 15, 2027 · saving since Nov 1, 2026');
    await user.click(row('Laptop'));
    expect(details()).toHaveTextContent('Last payment Aug 1, 2027 · 9 left');
  });

  it('16b. a bill past its end date shows Ended', async () => {
    setIpc(createMemoryIpc({
      sources,
      settings: { recurrings_seeded: '1' },
      transactions: [tx('gympass', '2026-08-15', -4000), tx('gympass', '2026-09-15', -4000)],
      bills: [{ name: 'Gym pass', categoryId: null, matchKind: 'merchant', pattern: 'gympass', minCents: 3000, maxCents: 5000, frequency: 'monthly', dayOfMonth: 15, endsOn: '2026-09-15' }],
    }));
    useAnalyticsStore.setState({ today: '2026-11-21' });
    render(<RecurringPage />);
    await screen.findByRole('region', { name: 'Recurring summary' });
    const badge = within(row('Gym pass')).getByText('Ended');
    expect(badge.style.color).toBe('var(--muted)');
    expect(within(row('Gym pass')).queryByText('Not seen yet')).toBeNull();
  });
});

describe('RecurringPage arrow keys', () => {
  it('move through the bills, the details following, and skip a closed Archived', async () => {
    const user = userEvent.setup();
    await setup();
    const current = () => document.querySelector('li[aria-current="true"]');
    expect(current()).toHaveTextContent('Rent');
    await user.keyboard('{ArrowDown}');
    expect(within(details()).getByRole('heading', { name: 'Netflix' })).toBeInTheDocument();
    expect(current()).toHaveTextContent('Netflix');
    await user.keyboard('{ArrowUp}');
    expect(within(details()).getByRole('heading', { name: 'Rent' })).toBeInTheDocument();
  });
});
