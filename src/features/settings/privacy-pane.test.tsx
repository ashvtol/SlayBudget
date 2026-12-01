import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { usePriceStore } from '@/features/prices/price-store';
import { PrivacyPane } from './privacy-pane';

afterEach(() => cleanup());

describe('Settings › Privacy', () => {
  it('Daily prices is off, says what it sends and where, and turns on and off', async () => {
    setIpc(createMemoryIpc({ settings: { recurrings_seeded: '1' } }));
    usePriceStore.setState({ enabled: false, loaded: false });
    render(<PrivacyPane />);
    const sw = await screen.findByRole('switch', { name: 'Daily prices' });
    expect(sw).not.toBeChecked();
    expect(screen.getByRole('region', { name: 'Privacy' })).toHaveTextContent('Sends only ticker symbols (like VOO or BTC) to Yahoo Finance');
    expect(screen.getByRole('region', { name: 'Privacy' })).toHaveTextContent('Kraken for crypto');
    const user = userEvent.setup();
    await user.click(sw);
    expect(await ipc().getSetting('daily_prices')).toBe('1');
    expect(screen.getByRole('switch', { name: 'Daily prices' })).toBeChecked();
    await user.click(screen.getByRole('switch', { name: 'Daily prices' }));
    expect(await ipc().getSetting('daily_prices')).toBe('0');
  });
});
