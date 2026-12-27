import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { SECTIONS, useNavStore } from '@/lib/stores/nav-store';
import { useProfileStore } from '@/lib/stores/profile-store';
import type { Source, Transaction } from '@/lib/types';
import { NetWorthPage } from './net-worth-page';

afterEach(() => cleanup());

const TODAY = '2026-11-30';
const sources: Source[] = [
  { id: 1, profileId: 1, name: 'Citi Checking', kind: 'csv', institution: null, currency: 'USD', accountType: 'checking' },
  { id: 2, profileId: 1, name: 'Amex', kind: 'csv', institution: null, currency: 'USD', accountType: 'card' },
  { id: 3, profileId: 1, name: 'Savings', kind: 'csv', institution: null, currency: 'USD', accountType: 'savings' },
];
let id = 1;
const tx = (sourceId: number, postedOn: string, amountCents: number): Transaction => ({
  id: id++, profileId: 1, sourceId, postedOn, description: 'X', merchant: 'x', amountCents, currency: 'USD', categoryId: null,
  categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: amountCents > 0 ? 'income' : 'regular',
});

async function setup() {
  setIpc(createMemoryIpc({
    sources,
    transactions: [tx(1, '2026-11-29', -5000), tx(2, '2026-11-25', -30000)],
    imports: [{ id: 1, sourceId: 1, sourceName: 'Citi Checking', fileName: 'nov.ofx', importedAt: '2026-11-28T09:00:00Z', importedRows: 0, skippedRows: 0, transactionIds: [], balanceCents: 421240, balanceOn: '2026-11-28' }],
    netWorth: {
      setBalances: [{ id: 1, sourceId: 2, cents: -124000, on: '2026-11-20' }],
      assets: [{ id: 2, name: 'Home', kind: 'home', profileId: null, values: [{ cents: 42000000, on: '2026-06-01' }] }],
      debts: [],
      goals: [],
    },
    settings: { recurrings_seeded: '1' },
  }));
  useProfileStore.setState({ activeProfileId: null });
  useAnalyticsStore.setState({ today: TODAY });
  render(<NetWorthPage />);
  await screen.findByRole('region', { name: 'Net worth' });
}

const list = () => screen.getByRole('main', { name: 'Net worth' });
const details = () => screen.getByRole('region', { name: 'Details' });

describe('Net worth in the sidebar', () => {
  it('comes after Cash flow, on ⌘8, and the other shortcuts stay', () => {
    const ids = SECTIONS.map((s) => s.id);
    expect(ids.indexOf('networth')).toBe(ids.indexOf('cashflow') + 1);
    expect(SECTIONS.find((s) => s.id === 'networth')).toMatchObject({ label: 'Net worth', shortcut: '8' });
    expect(SECTIONS.find((s) => s.id === 'categories')?.shortcut).toBe('4');
  });
});

describe('NetWorthPage', () => {
  it('shows where you stand: the total, a chart, assets and debts with where each number comes from', async () => {
    await setup();
    // Assets: checking $4,162.40 + home $420,000; debts: Amex $1,540.
    expect(screen.getByRole('region', { name: 'Net worth' })).toHaveTextContent('$422,622');
    expect(within(list()).getByRole('img', { name: 'Net worth over time' })).toBeInTheDocument();
    const assets = within(list()).getByRole('region', { name: 'Assets' });
    expect(assets).toHaveTextContent('Property');
    expect(assets).toHaveTextContent('Citi Checking');
    expect(assets).toHaveTextContent('From your Nov 28 statement · + 1 transaction since');
    const debts = within(list()).getByRole('region', { name: 'Debts' });
    expect(debts).toHaveTextContent('Amex');
    expect(debts).toHaveTextContent('Set by you on Nov 20 · + 1 transaction since');
    expect(list()).toHaveTextContent('Debts are under 1% of assets');
    expect(list()).toHaveTextContent('1 account has no balance');
  });

  it('adds a balance to an account that has none', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(within(list()).getByRole('button', { name: 'Add a balance for Savings' }));
    await user.type(within(details()).getByRole('textbox', { name: 'Balance today' }), '5,000');
    await user.click(within(details()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(list()).getByRole('region', { name: 'Assets' })).toHaveTextContent('Savings'));
    expect(list()).not.toHaveTextContent('has no balance');
  });

  it('a card takes what you owe', async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(within(list()).getByRole('button', { name: /^Amex/ }));
    await user.type(within(details()).getByRole('textbox', { name: 'I owe' }), '900');
    await user.click(within(details()).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await ipc().netWorth(null, TODAY)).accounts.find((a) => a.sourceId === 2)!.balance!.cents).toBe(-90000));
  });

  it('adds an asset and a loan paid by a bill, with its payoff', async () => {
    const user = userEvent.setup();
    await setup();
    await ipc().createRecurring({ name: 'Car payment', categoryId: null, matchKind: 'merchant', pattern: 'toyota', minCents: 30000, maxCents: 50000, frequency: 'monthly', dayOfMonth: 5 });
    await user.click(screen.getByRole('button', { name: 'Add asset' }));
    await user.type(within(details()).getByRole('textbox', { name: 'Name' }), 'Car');
    await user.selectOptions(within(details()).getByRole('combobox', { name: 'Kind' }), 'vehicle');
    await user.type(within(details()).getByRole('textbox', { name: 'Value' }), '18000');
    await user.click(within(details()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(list()).getByRole('region', { name: 'Assets' })).toHaveTextContent('Vehicles'));

    await user.click(screen.getByRole('button', { name: 'Add loan' }));
    await user.type(within(details()).getByRole('textbox', { name: 'Name' }), 'Car loan');
    await user.selectOptions(within(details()).getByRole('combobox', { name: 'Kind' }), 'car');
    await user.type(within(details()).getByRole('textbox', { name: 'Balance' }), '12000');
    await user.type(within(details()).getByRole('textbox', { name: 'Rate (APR %)' }), '6.5');
    await user.type(within(details()).getByRole('textbox', { name: 'Monthly payment' }), '400');
    await user.selectOptions(within(details()).getByRole('combobox', { name: 'Paid by' }), 'Car payment');
    await user.click(within(details()).getByRole('button', { name: 'Save' }));
    const debts = await within(list()).findByRole('region', { name: 'Debts' });
    await waitFor(() => expect(debts).toHaveTextContent('Car loan'));
    expect(debts).toHaveTextContent(/Paid off in \w{3} 20\d\d/);
  });

  it('adds a goal by hand; no emergency fund suggestion without a month of spending', async () => {
    const user = userEvent.setup();
    await setup();
    const goals = within(list()).getByRole('region', { name: 'Goals' });
    expect(await ipc().listGoals()).toEqual([]);
    // No complete month of spending yet: no emergency fund suggestion.
    expect(within(goals).queryByRole('button', { name: /^Add Emergency fund/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add goal' }));
    await user.type(within(details()).getByRole('textbox', { name: 'Name' }), 'Trip');
    await user.type(within(details()).getByRole('textbox', { name: 'Target' }), '3000');
    await user.type(within(details()).getByRole('textbox', { name: 'I have' }), '750');
    await user.click(within(details()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(list()).getByRole('region', { name: 'Goals' })).toHaveTextContent('$750 of $3,000 · 25%'));
  });
});

describe('NetWorthPage: the emergency fund suggestion', () => {
  it('6 months of spending, saved only when you click', async () => {
    const user = userEvent.setup();
    const rows = ['2026-08', '2026-09', '2026-10'].map((m) => tx(1, `${m}-10`, -400000));
    setIpc(createMemoryIpc({ sources, transactions: rows, settings: { recurrings_seeded: '1' } }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<NetWorthPage />);
    const goals = await screen.findByRole('region', { name: 'Goals' });
    expect(await within(goals).findByText('Suggested: $24,000, 6 months of spending')).toBeInTheDocument();
    expect(await ipc().listGoals()).toEqual([]);
    await user.click(within(goals).getByRole('button', { name: 'Add Emergency fund' }));
    await waitFor(async () => expect((await ipc().listGoals()).map((g) => [g.name, g.targetCents])).toEqual([['Emergency fund', 2400000]]));
  });
});

describe('NetWorthPage: an account with no type', () => {
  it('can say it owes, with a choice between a balance and what you owe', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({ sources: [{ id: 1, profileId: 1, name: 'Citi Costco', kind: 'csv', institution: null, currency: 'USD' }], settings: { recurrings_seeded: '1' } }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<NetWorthPage />);
    await user.click(await screen.findByRole('button', { name: 'Add a balance for Citi Costco' }));
    await user.click(within(details()).getByRole('radio', { name: 'I owe' }));
    await user.type(within(details()).getByRole('textbox', { name: 'I owe' }), '1,018');
    await user.click(within(details()).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await ipc().netWorth(null, TODAY)).accounts[0].balance?.cents).toBe(-101800));
  });
});

describe('NetWorthPage: investments', () => {
  it('an investment account shows under Investments, and its holdings in the detail', async () => {
    const user = userEvent.setup();
    const holdings = [
      { symbol: 'FZFXX', description: 'HELD IN MONEY MARKET', kind: 'cash' as const, quantityMicros: null, priceMicros: null, valueCents: 25000, costCents: null },
      { symbol: 'AAPL', description: 'APPLE INC', kind: 'ticker' as const, quantityMicros: 10500000, priceMicros: 200000000, valueCents: 210000, costCents: 150000 },
      { symbol: '123456789', description: 'TARGET 2055 FUND', kind: 'fund' as const, quantityMicros: 100001000, priceMicros: 150000000, valueCents: 1500015, costCents: null },
    ];
    setIpc(createMemoryIpc({
      sources: [{ id: 5, profileId: 1, name: 'Fidelity Individual', kind: 'csv', institution: 'Fidelity', currency: 'USD' }],
      netWorth: {
        setBalances: [], assets: [], debts: [], goals: [],
        snapshots: [{ id: 1, sourceId: 5, asOf: '2026-11-28', importId: null, totalCents: 1735015, costCents: 150000, opening: false, fromStatement: false, holdings }],
      },
      settings: { recurrings_seeded: '1' },
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<NetWorthPage />);
    const assets = await within(await screen.findByRole('main', { name: 'Net worth' })).findByRole('region', { name: 'Assets' });
    expect(assets).toHaveTextContent('Investments');
    expect(assets).toHaveTextContent('From your Nov 28 positions file');
    expect(list()).not.toHaveTextContent('has no balance');
    await user.click(within(assets).getByRole('button', { name: /^Fidelity Individual/ }));
    const table = await within(details()).findByRole('table', { name: 'Holdings' });
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows[0]).toContain('TARGET 2055 FUND');
    expect(rows[0]).toContain('No cost basis in this file');
    expect(rows.find((r) => r!.includes('APPLE INC'))).toContain('+$600 (40%)');
    expect(rows.find((r) => r!.includes('Cash'))).toContain('$250');
    expect(details()).toHaveTextContent('Holdings on Nov 28, 2026');
  });

  it('links to the Investments page', async () => {
    setIpc(createMemoryIpc({
      sources: [{ id: 5, profileId: 1, name: 'Fidelity Individual', kind: 'csv', institution: 'Fidelity', currency: 'USD' }],
      netWorth: {
        setBalances: [], assets: [], debts: [], goals: [],
        snapshots: [{ id: 1, sourceId: 5, asOf: '2026-11-28', importId: null, totalCents: 1000, costCents: null, opening: false, fromStatement: false, holdings: [] }],
      },
      settings: { recurrings_seeded: '1' },
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<NetWorthPage />);
    const link = await within(await screen.findByRole('main', { name: 'Net worth' })).findByRole('button', { name: 'See all investments' });
    await userEvent.setup().click(link);
    expect(useNavStore.getState().section).toBe('investments');
  });
});

describe('NetWorthPage: daily prices', () => {
  const holdings = [
    { symbol: 'FZFXX', description: 'HELD IN MONEY MARKET', kind: 'cash' as const, quantityMicros: null, priceMicros: null, valueCents: 25000, costCents: null },
    { symbol: 'AAPL', description: 'APPLE INC', kind: 'ticker' as const, quantityMicros: 10500000, priceMicros: 200000000, valueCents: 210000, costCents: 150000 },
    { symbol: 'ZZZQ', description: 'DELISTED CO', kind: 'ticker' as const, quantityMicros: 1000000, priceMicros: 10000000, valueCents: 1000, costCents: null },
  ];
  async function priced(on: boolean) {
    setIpc(createMemoryIpc({
      sources: [{ id: 5, profileId: 1, name: 'Fidelity Individual', kind: 'csv', institution: 'Fidelity', currency: 'USD' }],
      netWorth: {
        setBalances: [], assets: [], debts: [], goals: [],
        snapshots: [{ id: 1, sourceId: 5, asOf: '2026-11-28', importId: null, totalCents: 236000, costCents: 150000, opening: false, fromStatement: false, holdings }],
      },
      prices: {
        prices: [{ symbol: 'AAPL', day: '2026-11-27', closeMicros: 198000000 }, { symbol: 'AAPL', day: '2026-11-30', closeMicros: 210000000 }],
        symbols: [{ symbol: 'AAPL', kind: 'EQUITY' }, { symbol: 'ZZZQ', kind: null }],
      },
      settings: { recurrings_seeded: '1', ...(on ? { daily_prices: '1' } : {}) },
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<NetWorthPage />);
    return within(await screen.findByRole('main', { name: 'Net worth' })).findByRole('region', { name: 'Daily prices' });
  }

  it('off: says values are from your files, exactly what turning prices on sends, and one click turns them on', async () => {
    const bar = await priced(false);
    expect(bar).toHaveTextContent('Values are from your files.');
    expect(bar).toHaveTextContent('Sends only ticker symbols (like VOO or BTC) to Yahoo Finance, once a day. Never your accounts, amounts or anything else.');
    await userEvent.setup().click(within(bar).getByRole('button', { name: 'Get daily prices' }));
    expect(await ipc().getSetting('daily_prices')).toBe('1');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Daily prices' })).toHaveTextContent('Prices from Nov 30 close'));
  });

  it('on: the account at today\'s prices with its source line and day change; the detail shows each price\'s date', async () => {
    const bar = await priced(true);
    // 10.5 AAPL × ($210 − $198)
    expect(bar).toHaveTextContent('Prices from Nov 30 close · +$126 today');
    const assets = within(list()).getByRole('region', { name: 'Assets' });
    // The prices line sits under the Investments group, not on its own between the chart and the assets.
    expect(within(assets).getByRole('region', { name: 'Daily prices' })).toBe(bar);
    expect(assets).toHaveTextContent('Prices from Nov 30 close · shares from your Nov 28 file');
    // $250 cash + 10.5 × $210 + ZZZQ's file $10
    expect(assets).toHaveTextContent('$2,465');
    await userEvent.setup().click(within(assets).getByRole('button', { name: /^Fidelity Individual/ }));
    const table = await within(details()).findByRole('table', { name: 'Holdings' });
    const apple = within(table).getAllByRole('row').find((r) => r.textContent!.includes('APPLE INC'))!;
    expect(apple).toHaveTextContent('$210.00');
    expect(apple).toHaveTextContent('Nov 30');
    expect(apple).toHaveTextContent('+$126.00');
    expect(details()).toHaveTextContent('Shares from Nov 28, 2026 · prices from Nov 30 close');
    expect(details()).toHaveTextContent("No price for ZZZQ; using your file's value");
  });
});

describe('NetWorthPage: laid out like Copilot', () => {
  it('the top card has assets and debts with their change, and the ranges under the chart', async () => {
    await setup();
    const card = screen.getByRole('region', { name: 'Net worth' });
    // Checking $4,162.40 + home $420,000; Amex $1,540.
    expect(within(card).getByRole('group', { name: 'Assets' })).toHaveTextContent('$424,162');
    expect(within(card).getByRole('group', { name: 'Debts' })).toHaveTextContent('$1,540');
    const ranges = within(card).getByRole('radiogroup', { name: 'Range' });
    const chart = within(card).getByRole('img', { name: 'Net worth over time' });
    expect(chart.compareDocumentPosition(ranges) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('an account added during the range isn\'t growth: its first value is carried back, dashed, and named', async () => {
    setIpc(createMemoryIpc({
      sources: [sources[0], { id: 5, profileId: 1, name: 'Fidelity Individual', kind: 'csv', institution: 'Fidelity', currency: 'USD' }],
      transactions: [tx(1, '2026-11-29', -5000)],
      imports: [{ id: 1, sourceId: 1, sourceName: 'Citi Checking', fileName: 'nov.ofx', importedAt: '2026-11-28T09:00:00Z', importedRows: 0, skippedRows: 0, transactionIds: [], balanceCents: 421240, balanceOn: '2026-11-28' }],
      netWorth: {
        setBalances: [], assets: [], debts: [], goals: [],
        snapshots: [{ id: 1, sourceId: 5, asOf: '2026-11-28', importId: null, totalCents: 1735015, costCents: null, opening: false, fromStatement: false, holdings: [] }],
      },
      settings: { recurrings_seeded: '1' },
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<NetWorthPage />);
    const card = await screen.findByRole('region', { name: 'Net worth' });
    await userEvent.setup().click(within(card).getByRole('radio', { name: '1M' }));
    // Only the $50 spent from checking is a change: $21,562.55 → $21,512.55.
    await waitFor(() => expect(within(card).getAllByLabelText('Down 0.23%')).toHaveLength(2));
    expect(within(card).queryByLabelText(/999/)).toBeNull();
    expect(card).toHaveTextContent('Fidelity Individual is new since Oct 31, 2026, so it isn\'t counted as growth.');
    expect(within(card).getByRole('img', { name: 'Net worth over time' }).querySelector('[data-part="estimate"]')).not.toBeNull();
  });

  it('a line shows its change over the range', async () => {
    setIpc(createMemoryIpc({
      sources: [],
      netWorth: { setBalances: [], assets: [{ id: 2, name: 'Home', kind: 'home', profileId: null, values: [{ cents: 40000000, on: '2026-01-01' }, { cents: 42000000, on: '2026-06-01' }] }], debts: [], goals: [] },
      settings: { recurrings_seeded: '1' },
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<NetWorthPage />);
    const assets = await within(await screen.findByRole('main', { name: 'Net worth' })).findByRole('region', { name: 'Assets' });
    // A year back (Nov 30, 2025) Home had no value yet: no change. Pick All, from its first value: $400k → $420k.
    expect(within(assets).queryByLabelText(/^Up /)).toBeNull();
    await userEvent.setup().click(screen.getByRole('radio', { name: 'All' }));
    await waitFor(() => expect(within(assets).getByLabelText('Up 5.00%')).toBeInTheDocument());
  });

  it('opens the first line on arrival instead of an empty pane', async () => {
    await setup();
    await waitFor(() => expect(details()).toHaveTextContent('Home'));
  });
});

describe('NetWorthPage arrow keys', () => {
  it('move through accounts, assets, debts and goals, the open one highlighted', async () => {
    const user = userEvent.setup();
    await setup();
    await ipc().addGoal({ name: 'Trip', targetCents: 100000, byDate: null, haveCents: 0, sourceId: null, profileId: null });
    cleanup();
    render(<NetWorthPage />);
    await screen.findByRole('region', { name: 'Net worth' });
    const current = () => list().querySelector('[aria-current="true"]')?.textContent ?? '';
    await user.click(within(list()).getByRole('button', { name: /^Amex/ }));
    await user.keyboard('{ArrowDown}');
    expect(current()).toMatch(/^Trip/);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(within(list()).getByRole('region', { name: 'Assets' })).toHaveTextContent(current());
    await user.click(within(list()).getByRole('button', { name: 'Add a balance for Savings' }));
    expect(current()).toMatch(/^Savings/);
  });
});
