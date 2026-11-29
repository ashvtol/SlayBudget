import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RecurringOutlookStrip } from './recurring-outlook-strip';
import { buildOutlook, type OutlookBill } from './recurring-outlook';

const bill = (over: Partial<OutlookBill>): OutlookBill => ({
  key: 'b', name: 'Bill', cadence: 'monthly', nextDate: '2026-12-01', dayOfMonth: 1,
  chargeCents: 1000, creditCents: 0, state: 'active', paidOn: null, ...over,
});

describe('Next 30 days: bills due on the same day', () => {
  // Spotify is listed first on purpose: the biggest bill still sits at the bottom.
  const outlook = buildOutlook(
    [bill({ key: 'spot', name: 'Spotify', chargeCents: 1199 }), bill({ key: 'rent', name: 'Rent', chargeCents: 220000 })],
    '2026-11-28',
  );

  it('stack as one block each, biggest at the bottom, each colored by its own amount', () => {
    render(<RecurringOutlookStrip outlook={outlook} currency="USD" onOpen={() => {}} />);
    const day = screen.getByRole('button', { name: 'Tue, Dec 1: Rent, $2,200.00; Spotify, $11.99' });
    const blocks = [...day.querySelectorAll<HTMLElement>('[data-part="segment"]')];
    expect(blocks.map((b) => b.dataset.bill)).toEqual(['rent', 'spot']);
    expect(blocks.map((b) => b.style.height)).toEqual(['51px', '4px']);
    expect(blocks[0].style.background).toContain('var(--neg)');
    expect(blocks[1].style.background).toContain('var(--pos)');
  });

  it('a day with one bill has one block', () => {
    const one = buildOutlook([bill({ key: 'rent', name: 'Rent', chargeCents: 220000 })], '2026-11-28');
    render(<RecurringOutlookStrip outlook={one} currency="USD" onOpen={() => {}} />);
    const day = screen.getByRole('button', { name: 'Tue, Dec 1: Rent, $2,200.00' });
    expect(within(day).queryAllByText('', { selector: '[data-part="segment"]' })).toHaveLength(1);
  });
});
