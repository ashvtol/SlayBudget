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
async function setup(on: boolean, empty = false, stored = true) {
  setIpc(createMemoryIpc({
    sources: empty ? [] : [
      { id: 1, profileId: 1, name: 'Fidelity', kind: 'csv', institution: 'Fidelity', currency: 'USD' },
      { id: 2, profileId: 1, name: 'Kraken', kind: 'csv', institution: 'Kraken', currency: 'USD' },
    ],
    netWorth: {
      setBalances: [], assets: [], debts: [], goals: [],
      snapshots: empty ? [] : [
        { id: 1, sourceId: 1, asOf: '2026-10-31', importId: null, totalCents: 600000, costCents: null, opening: false, fromStatement: false, holdings: [h('VOO', 'ticker', 8_000_000, 500000, 480000), h('AAPL', 'ticker', 5_000_000, 100000, null)] },
        { id: 2, sourceId: 1, asOf: '2026-11-30', importId: null, totalCents: 763910, costCents: 600000, opening: false, fromStatement: false, holdings: [h('VOO', 'ticker', 10_000_000, 663910, 600000), h('', 'cash', null, 100000, null, 'Cash')] },
        { id: 3, sourceId: 2, asOf: '2026-11-30', importId: null, totalCents: 1231955, costCents: 300000, opening: false, fromStatement: false, holdings: [h('BTC', 'crypto', 100_000, 900000, null), h('VOO', 'ticker', 5_000_000, 331955, 300000)] },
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
const rowOf = (table: HTMLElement, text: string) => within(table).getAllByRole('row').find((r) => r.textContent!.includes(text))!;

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
    const table = within(page).getByRole('table', { name: 'Holdings' });
    const voo = rowOf(table, 'VOO');
    expect(voo).toHaveTextContent('2 accounts');
    expect(voo).toHaveTextContent('15');
    expect(voo).toHaveTextContent('$9,958.65');
    // $9,958.65 over $9,000 of cost
    expect(voo).toHaveTextContent('+$959'); expect(voo).toHaveTextContent('11%');
    expect(within(table).getAllByRole('row').at(-1)).toHaveTextContent('Cash');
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
    expect(movers).toHaveTextContent('VOO');
    expect(movers).toHaveTextContent('+1.83%');
    expect(movers).toHaveTextContent('BTC');
    expect(movers).toHaveTextContent('-2.19%');
    const voo = rowOf(within(page).getByRole('table', { name: 'Holdings' }), 'VOO');
    expect(voo).toHaveTextContent('$672.84');
    expect(voo).toHaveTextContent('Dec 2');
    expect(voo).toHaveTextContent('+$181.95');
  });

  it('a year before your first file is not a change: the chart and its words start at the first file', async () => {
    const page = await setup(false, false, false);
    const total = await within(page).findByRole('region', { name: 'Investments total' });
    expect(total).toHaveTextContent('since your first file, including money you added or took out');
    expect(total).not.toHaveTextContent('in 1 year');
  });

  it('prices off, there is no Today to sort by', async () => {
    const page = await setup(false, false, false);
    await within(page).findByRole('table', { name: 'Holdings' });
    expect(within(page).queryByRole('radio', { name: 'Today' })).toBeNull();
  });

  it('a slice filters the holdings, and Show all brings them back', async () => {
    const user = userEvent.setup();
    const page = await setup(true);
    const alloc = await within(page).findByRole('region', { name: 'Allocation' });
    await waitFor(() => expect(alloc).toHaveTextContent('Crypto'));
    await user.click(within(alloc).getByRole('button', { name: /^Crypto/ }));
    const table = within(page).getByRole('table', { name: 'Holdings' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(table).toHaveTextContent('BTC');
    await user.click(within(page).getByRole('button', { name: 'Show all' }));
    expect(within(within(page).getByRole('table', { name: 'Holdings' })).getAllByRole('row')).toHaveLength(4);
  });

  it('sorts by gain', async () => {
    const user = userEvent.setup();
    const page = await setup(false, false, false);
    await within(page).findByRole('table', { name: 'Holdings' });
    await user.click(within(page).getByRole('radio', { name: 'Gain' }));
    const rows = within(within(page).getByRole('table', { name: 'Holdings' })).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('VOO');
  });

  it("a holding's page: its price chart, each account, and what changed since the previous file", async () => {
    const user = userEvent.setup();
    const page = await setup(true);
    const table = await within(page).findByRole('table', { name: 'Holdings' });
    await waitFor(() => expect(rowOf(table, 'VOO')).toHaveTextContent('$672.84'));
    await user.click(within(rowOf(table, 'VOO')).getByRole('button', { name: /VOO/ }));
    const d = await waitFor(() => {
      expect(details()).toHaveTextContent('Fidelity');
      return details();
    });
    expect(within(d).getByRole('img', { name: 'VOO price' })).toBeInTheDocument();
    expect(d).toHaveTextContent('Kraken');
    expect(d).toHaveTextContent('+2 shares since your Oct 31 file');
  });

  it("prices off, a holding's page says how to see its price over time", async () => {
    const user = userEvent.setup();
    const page = await setup(false);
    const table = await within(page).findByRole('table', { name: 'Holdings' });
    await user.click(within(rowOf(table, 'BTC')).getByRole('button', { name: /BTC/ }));
    await waitFor(() => expect(details()).toHaveTextContent('Turn on daily prices to see this price over time'));
  });

  it('turning prices on from the page', async () => {
    const page = await setup(false);
    const total = await within(page).findByRole('region', { name: 'Investments total' });
    await userEvent.setup().click(within(total).getByRole('button', { name: 'Get daily prices' }));
    expect(await ipc().getSetting('daily_prices')).toBe('1');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Investments total' })).toHaveTextContent('Prices from Dec 2 close'));
  });
});
