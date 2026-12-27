import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { usePriceStore } from '@/features/prices/price-store';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { SECTIONS, useNavStore } from '@/lib/stores/nav-store';
import { useProfileStore } from '@/lib/stores/profile-store';
import type { Holding } from '@/lib/types';
import { InvestmentsPage } from './investments-page';

afterEach(() => cleanup());

const TODAY = '2026-12-02';
const h = (symbol: string, kind: Holding['kind'], qty: number | null, value: number, cost: number | null, description = `${symbol} FUND`): Holding => ({
  symbol, description, kind, quantityMicros: qty, priceMicros: null, valueCents: value, costCents: cost,
});

/** Fidelity: Oct 31 (8 VOO, 5 AAPL) and Nov 30 (10 VOO, cash); Kraken: Nov 30 (BTC, 5 VOO). */
/** `stored`: closes and types fetched before (prices on once). */
async function setup(on: boolean, empty = false, stored = true, withFund = false) {
  setIpc(createMemoryIpc({
    sources: empty ? [] : [
      { id: 1, profileId: 1, name: 'Fidelity', kind: 'csv', institution: 'Fidelity', currency: 'USD' },
      { id: 2, profileId: 1, name: 'Kraken', kind: 'csv', institution: 'Kraken', currency: 'USD' },
      ...(withFund ? [{ id: 3, profileId: 1, name: 'Example Corp 401(k) Retirement Savings Plan', kind: 'csv' as const, institution: 'Fidelity', currency: 'USD' }] : []),
    ],
    netWorth: {
      setBalances: [], assets: [], debts: [], goals: [],
      snapshots: empty ? [] : [
        { id: 1, sourceId: 1, asOf: '2026-10-31', importId: null, totalCents: 600000, costCents: null, opening: false, fromStatement: false, holdings: [h('VOO', 'ticker', 8_000_000, 500000, 480000), h('AAPL', 'ticker', 5_000_000, 100000, null)] },
        { id: 2, sourceId: 1, asOf: '2026-11-30', importId: null, totalCents: 763910, costCents: 600000, opening: false, fromStatement: false, holdings: [h('VOO', 'ticker', 10_000_000, 663910, 600000), h('', 'cash', null, 100000, null, 'Cash')] },
        { id: 3, sourceId: 2, asOf: '2026-11-30', importId: null, totalCents: 1231955, costCents: 300000, opening: false, fromStatement: false, holdings: [h('BTC', 'crypto', 100_000, 900000, null), h('VOO', 'ticker', 5_000_000, 331955, 300000)] },
        ...(withFund ? [{ id: 4, sourceId: 3, asOf: '2026-11-30', importId: null, totalCents: 500000, costCents: 400000, opening: false, fromStatement: false, holdings: [h('123456789', 'fund' as const, 30_000_000, 500000, 400000, 'TARGET DATE 2055 TRUST')] }] : []),
      ],
    },
    prices: !stored ? { prices: [], symbols: [] } : {
      prices: [
        { symbol: 'VOO', day: '2026-11-30', closeMicros: 663_910_000 }, { symbol: 'VOO', day: '2026-12-01', closeMicros: 660_710_000 }, { symbol: 'VOO', day: '2026-12-02', closeMicros: 672_840_000 },
        { symbol: 'BTC', day: '2026-12-01', closeMicros: 91_000_000_000 }, { symbol: 'BTC', day: '2026-12-02', closeMicros: 89_000_000_000 },
      ],
      symbols: [{ symbol: 'VOO', kind: 'ETF', currency: 'USD' }, { symbol: 'BTC', kind: 'CRYPTOCURRENCY', currency: 'USD' }],
    },
    settings: { recurrings_seeded: '1', ...(on ? { daily_prices: '1' } : {}) },
  }));
  usePriceStore.setState({ loaded: false, enabled: false });
  useProfileStore.setState({ activeProfileId: null });
  useAnalyticsStore.setState({ today: TODAY });
  render(<InvestmentsPage />);
  return screen.findByRole('main', { name: 'Investments' });
}
const details = () => screen.getByRole('region', { name: 'Details' });
const rowOf = (list: HTMLElement, text: string) => within(list).getAllByRole('listitem').find((r) => r.textContent!.includes(text))!;
const holdingsList = (page: HTMLElement) => within(page).getByRole('list', { name: 'Holdings' });

describe('Investments in the sidebar', () => {
  it('comes right after Net worth, on ⌘9', () => {
    const ids = SECTIONS.map((s) => s.id);
    expect(ids.indexOf('investments')).toBe(ids.indexOf('networth') + 1);
    expect(SECTIONS.find((s) => s.id === 'investments')).toMatchObject({ label: 'Investments', shortcut: '9' });
  });
});

describe('InvestmentsPage', () => {
  it('with no investment account, says what to import and opens Import', async () => {
    const page = await setup(false, true);
    expect(await within(page).findByText(/Import a positions file from your brokerage or exchange/)).toBeInTheDocument();
    await userEvent.setup().click(within(page).getByRole('button', { name: 'Import' }));
    expect(useNavStore.getState().section).toBe('import');
  });

  it('prices never on: the total from your files, one Stocks and ETFs slice with a note, no movers', async () => {
    const page = await setup(false, false, false);
    const total = await within(page).findByRole('region', { name: 'Investments total' });
    // $7,639.10 + $1,000 + $9,000 + $3,319.55
    expect(total).toHaveTextContent('$19,959');
    expect(total).toHaveTextContent('Values from your files · latest Nov 30');
    expect(within(total).getByRole('button', { name: 'Get daily prices' })).toBeInTheDocument();
    expect(total).toHaveTextContent('including money you added or took out');
    expect(within(total).getByRole('img', { name: 'Investments over time' })).toBeInTheDocument();
    const alloc = within(page).getByRole('region', { name: 'Allocation' });
    expect(alloc).toHaveTextContent('Stocks and ETFs');
    expect(alloc).toHaveTextContent('Turn on daily prices to tell stocks from ETFs');
    expect(within(page).queryByRole('region', { name: 'Top movers' })).toBeNull();
    const accounts = within(page).getByRole('region', { name: 'Accounts' });
    const names = within(accounts).getAllByRole('listitem').map((r) => r.textContent);
    // Largest first: Kraken $12,319.55, Fidelity $7,639.10.
    expect(names[0]).toContain('Kraken');
    expect(names[0]).toContain('$12,319.55');
    expect(names[1]).toContain('Fidelity');
    expect(names[1]).toContain('From your Nov 30 file');
    const list = holdingsList(page);
    const voo = rowOf(list, 'VOO');
    expect(voo).toHaveTextContent('2 accounts');
    expect(voo).toHaveTextContent('15 shares');
    expect(voo).toHaveTextContent('$9,958.65');
    // $9,958.65 over $9,000 of cost
    expect(voo).toHaveTextContent('+$959');
    expect(within(list).getAllByRole('listitem').at(-1)).toHaveTextContent('Cash');
  });

  it('prices on: day change, types from the price source, movers, and a Today column', async () => {
    const page = await setup(true);
    const total = await within(page).findByRole('region', { name: 'Investments total' });
    await waitFor(() => expect(total).toHaveTextContent('Prices from Dec 2 close'));
    // VOO 15 × ($672.84 − $660.71) = $181.95; BTC 0.1 × ($89,000 − $91,000) = −$200
    expect(total).toHaveTextContent('-$18');
    expect(total).toHaveTextContent('today');
    const alloc = within(page).getByRole('region', { name: 'Allocation' });
    expect(alloc).toHaveTextContent('ETFs');
    expect(alloc).toHaveTextContent('Crypto');
    expect(alloc).not.toHaveTextContent('Turn on daily prices');
    const movers = within(page).getByRole('region', { name: 'Top movers' });
    expect(within(movers).getByRole('button', { name: /VOO/ })).toHaveTextContent('1.83%');
    expect(within(movers).getByLabelText('Up 1.83%')).toBeInTheDocument();
    expect(within(movers).getByLabelText('Down 2.19%')).toBeInTheDocument();
    const voo = rowOf(holdingsList(page), 'VOO');
    expect(voo).toHaveTextContent('$672.84');
    expect(voo).toHaveTextContent('Dec 2 close');
    expect(within(voo).getByLabelText('Up 1.83%')).toBeInTheDocument();
    const fidelity = within(within(page).getByRole('region', { name: 'Accounts' })).getAllByRole('listitem').find((r) => r.textContent!.includes('Fidelity'))!;
    expect(fidelity).toHaveTextContent('Prices from Dec 2 close');
  });

  it('a year before your first file is not a change: the chart and its words start at the first file', async () => {
    const page = await setup(false, false, false);
    const total = await within(page).findByRole('region', { name: 'Investments total' });
    expect(total).toHaveTextContent('since your first file, including money you added or took out');
    expect(total).not.toHaveTextContent('in 1 year');
  });

  it('prices off, there is no Today to sort by', async () => {
    const page = await setup(false, false, false);
    await within(page).findByRole('list', { name: 'Holdings' });
    expect(within(page).queryByRole('radio', { name: 'Today' })).toBeNull();
  });

  it('prices on, a ticker the source does not know is not told to turn prices on', async () => {
    setIpc(createMemoryIpc({
      sources: [{ id: 1, profileId: 1, name: 'A', kind: 'csv', institution: null, currency: 'USD' }],
      netWorth: {
        setBalances: [], assets: [], debts: [], goals: [],
        snapshots: [{ id: 1, sourceId: 1, asOf: '2026-11-30', importId: null, totalCents: 67391, costCents: null, opening: false, fromStatement: false, holdings: [h('VOO', 'ticker', 1_000_000, 66391, null), h('ZZZQ', 'ticker', 1_000_000, 1000, null)] }],
      },
      prices: { prices: [{ symbol: 'VOO', day: '2026-12-01', closeMicros: 660_710_000 }, { symbol: 'VOO', day: '2026-12-02', closeMicros: 672_840_000 }], symbols: [{ symbol: 'VOO', kind: 'ETF', currency: 'USD' }, { symbol: 'ZZZQ', kind: null }] },
      settings: { recurrings_seeded: '1', daily_prices: '1' },
    }));
    usePriceStore.setState({ loaded: false, enabled: false });
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<InvestmentsPage />);
    const alloc = await within(await screen.findByRole('main', { name: 'Investments' })).findByRole('region', { name: 'Allocation' });
    expect(alloc).toHaveTextContent('Stocks and ETFs');
    expect(alloc).not.toHaveTextContent('Turn on daily prices');
  });

  it('a slice filters the holdings, and Show all brings them back', async () => {
    const user = userEvent.setup();
    const page = await setup(true);
    const alloc = await within(page).findByRole('region', { name: 'Allocation' });
    await waitFor(() => expect(alloc).toHaveTextContent('Crypto'));
    await user.click(within(alloc).getByRole('button', { name: /^Crypto/ }));
    expect(within(holdingsList(page)).getAllByRole('listitem')).toHaveLength(1);
    expect(holdingsList(page)).toHaveTextContent('BTC');
    await user.click(within(page).getByRole('button', { name: 'Show all' }));
    expect(within(holdingsList(page)).getAllByRole('listitem')).toHaveLength(3);
  });

  it('sorts by gain', async () => {
    const user = userEvent.setup();
    const page = await setup(false, false, false);
    await within(page).findByRole('list', { name: 'Holdings' });
    await user.click(within(page).getByRole('radio', { name: 'Gain' }));
    const rows = within(holdingsList(page)).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('VOO');
  });

  it("a holding's page: its price chart, each account, and what changed since the previous file", async () => {
    const user = userEvent.setup();
    const page = await setup(true);
    const list = await within(page).findByRole('list', { name: 'Holdings' });
    await waitFor(() => expect(rowOf(list, 'VOO')).toHaveTextContent('$672.84'));
    await user.click(within(rowOf(list, 'VOO')).getByRole('button', { name: /VOO/ }));
    const d = await waitFor(() => {
      expect(details()).toHaveTextContent('Fidelity');
      return details();
    });
    expect(d).toHaveTextContent('ETF');
    expect(d).toHaveTextContent('$672.84');
    expect(within(d).getByRole('img', { name: 'VOO price' })).toBeInTheDocument();
    const positions = within(d).getByRole('region', { name: 'Positions' });
    expect(positions).toHaveTextContent('Kraken');
    expect(positions).toHaveTextContent('5 shares');
    expect(d).toHaveTextContent('+2 shares since your Oct 31 file');
  });

  it("prices off, a holding's page says how to see its price over time", async () => {
    const user = userEvent.setup();
    const page = await setup(false);
    const list = await within(page).findByRole('list', { name: 'Holdings' });
    await user.click(within(rowOf(list, 'BTC')).getByRole('button', { name: /BTC/ }));
    await waitFor(() => expect(details()).toHaveTextContent('Turn on daily prices to see this price over time'));
  });

  it('a fund known only by its CUSIP: named by its description, no price chart promised, its account name in full', async () => {
    const user = userEvent.setup();
    const page = await setup(true, false, true, true);
    const list = await within(page).findByRole('list', { name: 'Holdings' });
    const fund = rowOf(list, 'TARGET DATE 2055 TRUST');
    expect(fund).not.toHaveTextContent('123456789');
    await user.click(within(fund).getByRole('button'));
    await waitFor(() => expect(details()).toHaveTextContent('This fund has no ticker, so it keeps the value from your file.'));
    expect(details()).not.toHaveTextContent('123456789');
    expect(details()).not.toHaveTextContent('yet');
    expect(within(details()).getByRole('region', { name: 'Positions' })).toHaveTextContent('Example Corp 401(k) Retirement Savings Plan');
  });

  it('a holding whose cost one account lacks says so in the row, not with a bare dash', async () => {
    setIpc(createMemoryIpc({
      sources: [
        { id: 1, profileId: 1, name: 'A', kind: 'csv', institution: null, currency: 'USD' },
        { id: 2, profileId: 1, name: 'B', kind: 'csv', institution: null, currency: 'USD' },
      ],
      netWorth: {
        setBalances: [], assets: [], debts: [], goals: [],
        snapshots: [
          { id: 1, sourceId: 1, asOf: '2026-11-30', importId: null, totalCents: 66000, costCents: 50000, opening: false, fromStatement: false, holdings: [h('VOO', 'ticker', 1_000_000, 66000, 50000)] },
          { id: 2, sourceId: 2, asOf: '2026-11-30', importId: null, totalCents: 66000, costCents: null, opening: false, fromStatement: false, holdings: [h('VOO', 'ticker', 1_000_000, 66000, null)] },
        ],
      },
      settings: { recurrings_seeded: '1' },
    }));
    useProfileStore.setState({ activeProfileId: null });
    useAnalyticsStore.setState({ today: TODAY });
    render(<InvestmentsPage />);
    const page = await screen.findByRole('main', { name: 'Investments' });
    const voo = rowOf(await within(page).findByRole('list', { name: 'Holdings' }), 'VOO');
    expect(voo).toHaveTextContent('Cost unknown in 1 account');
    expect(voo).not.toHaveTextContent('—');
  });

  it('turning prices on from the page', async () => {
    const page = await setup(false);
    const total = await within(page).findByRole('region', { name: 'Investments total' });
    await userEvent.setup().click(within(total).getByRole('button', { name: 'Get daily prices' }));
    expect(await ipc().getSetting('daily_prices')).toBe('1');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Investments total' })).toHaveTextContent('Prices from Dec 2 close'));
  });
});

describe('InvestmentsPage arrow keys', () => {
  it('open the first holding, then move through the list', async () => {
    const user = userEvent.setup();
    const page = await setup(true);
    await within(page).findByRole('list', { name: 'Holdings' });
    const rows = () => within(holdingsList(page)).getAllByRole('button');
    await user.keyboard('{ArrowDown}');
    expect(rows()[0]).toHaveAttribute('aria-current', 'true');
    await user.keyboard('{ArrowDown}');
    expect(rows()[1]).toHaveAttribute('aria-current', 'true');
    expect(rows()[0]).not.toHaveAttribute('aria-current');
  });
});
