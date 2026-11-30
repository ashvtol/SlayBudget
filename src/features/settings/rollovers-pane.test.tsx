import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { RolloversPane } from './rollovers-pane';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';

afterEach(() => cleanup());

describe('RolloversPane', () => {
  it('turns rollovers on and off (off by default)', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc());
    render(<RolloversPane />);
    const toggle = await screen.findByRole('switch', { name: 'Enable rollover' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(screen.getByText(/carries into the next month/)).toBeInTheDocument();
    await user.click(toggle);
    await waitFor(async () => expect(await ipc().getSetting('budgets.rollovers')).toBe('1'));
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(async () => expect(await ipc().getSetting('budgets.rollovers')).toBe('0'));
  });

  it('spreads bills that aren\'t monthly over the year (on by default), and switches it off', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc());
    render(<RolloversPane />);
    const toggle = await screen.findByRole('switch', { name: "Spread bills that aren't monthly over the year" });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(screen.getByText(/sets aside a share each month/)).toBeInTheDocument();
    await user.click(toggle);
    await waitFor(async () => expect(await ipc().getSetting('spread_bills')).toBe('0'));
    await user.click(toggle);
    await waitFor(async () => expect(await ipc().getSetting('spread_bills')).toBe('1'));
  });
});

describe('RolloversPane: Month starts on', () => {
  const pay = (postedOn: string, n: number) => ({
    id: n, profileId: 1, sourceId: 1, postedOn, description: 'PAYCHECK', merchant: 'paycheck', amountCents: 600000, currency: 'USD',
    categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'income' as const,
  });

  it('is the 1st by default; choosing the 15th saves it', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc());
    render(<RolloversPane />);
    const select = await screen.findByRole('combobox', { name: 'Month starts on' });
    await waitFor(() => expect(select).toHaveValue('1'));
    await user.selectOptions(select, '15');
    await waitFor(async () => expect(await ipc().getSetting('month_start_day')).toBe('15'));
    expect(screen.getByText(/runs from the 15th to the 14th/)).toBeInTheDocument();
  });

  it('suggests the day your pay arrives, and uses it when you say', async () => {
    const user = userEvent.setup();
    useAnalyticsStore.setState({ today: '2026-11-21' });
    setIpc(createMemoryIpc({ transactions: ['2026-08-15', '2026-09-15', '2026-10-15', '2026-11-15'].map((d, i) => pay(d, i + 1)) }));
    render(<RolloversPane />);
    expect(await screen.findByText('Your Paycheck usually arrives on the 15th')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start on the 15th' }));
    await waitFor(async () => expect(await ipc().getSetting('month_start_day')).toBe('15'));
    expect(screen.queryByRole('button', { name: 'Start on the 15th' })).toBeNull();
  });
});
