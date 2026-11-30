import { describe, expect, it } from 'vitest';
import type { Transaction } from './types';
import { paycheckSources, paydaySuggestion, takeHomeSuggestion } from './paychecks';

let nextId = 1;
const tx = (postedOn: string, amountCents: number, merchant = 'paycheck', extra: Partial<Transaction> = {}): Transaction => ({
  id: nextId++, profileId: 1, sourceId: 1, postedOn, description: merchant.toUpperCase(), merchant, amountCents, currency: 'USD',
  categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'income', ...extra,
});

const TODAY = '2026-11-20';
/** Deposits on these days of Aug, Sep and Oct 2026 (the 3 complete months before TODAY), plus November so far. */
const monthly = (days: number[], cents: number, merchant = 'paycheck', months = ['2026-08', '2026-09', '2026-10', '2026-11']) =>
  months.flatMap((m) => days.filter((d) => `${m}-${String(d).padStart(2, '0')}` <= TODAY).map((d) => tx(`${m}-${String(d).padStart(2, '0')}`, cents, merchant)));
/** Every `step` days from `from` up to TODAY. */
const every = (from: string, step: number, cents: number, merchant = 'paycheck') => {
  const out: Transaction[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= TODAY; d.setUTCDate(d.getUTCDate() + step)) {
    out.push(tx(d.toISOString().slice(0, 10), cents, merchant));
  }
  return out;
};

describe('paycheckSources: who pays you, and how often', () => {
  it('the 1st and the 15th, $3,950 each, is one source paid twice a month', () => {
    const sources = paycheckSources(monthly([1, 15], 395000), TODAY);
    expect(sources).toEqual([{ merchant: 'paycheck', cadence: 'twiceMonthly', medianCents: 395000, days: [1, 15] }]);
  });

  it('every 2 weeks, weekly and monthly', () => {
    expect(paycheckSources(every('2026-07-03', 14, 200000), TODAY)[0].cadence).toBe('biweekly');
    expect(paycheckSources(every('2026-07-03', 7, 50000), TODAY)[0].cadence).toBe('weekly');
    expect(paycheckSources(monthly([28], 600000), TODAY)[0]).toMatchObject({ cadence: 'monthly', days: [28] });
  });

  it('one deposit is not a source, and refunds and transfers never count', () => {
    const txs = [
      tx('2026-09-10', 120000, 'irs treas'),
      ...monthly([5], 30000, 'store', ['2026-08', '2026-09', '2026-10']).map((t) => ({ ...t, txType: 'regular' as const, refundOf: 1 })),
      ...monthly([5], 30000, 'savings', ['2026-08', '2026-09', '2026-10']).map((t) => ({ ...t, txType: 'transfer' as const })),
    ];
    expect(paycheckSources(txs, TODAY)).toEqual([]);
  });
});

describe('takeHomeSuggestion: a month of pay, on purpose a little low', () => {
  it('twice a month is × 2', () => {
    expect(takeHomeSuggestion(monthly([1, 15], 395000), TODAY)).toEqual({ cents: 790000, reason: 'from your Paycheck deposits, twice a month' });
  });

  it('every 2 weeks is × 2, even in a month with 3 paydays', () => {
    expect(takeHomeSuggestion(every('2026-07-03', 14, 200000), TODAY)?.cents).toBe(400000);
  });

  it('weekly is × 4 and monthly × 1', () => {
    expect(takeHomeSuggestion(every('2026-07-03', 7, 50000), TODAY)?.cents).toBe(200000);
    expect(takeHomeSuggestion(monthly([28], 600000), TODAY)).toEqual({ cents: 600000, reason: 'from your Paycheck deposits, monthly' });
  });

  it('two sources add up, and the reason names both', () => {
    const s = takeHomeSuggestion([...monthly([1, 15], 395000, 'acme'), ...monthly([20], 40000, 'fiverr')], TODAY);
    expect(s).toEqual({ cents: 830000, reason: 'from your Acme and Fiverr deposits' });
  });

  it('a few dollars of monthly interest is not pay (under 3% of the biggest source)', () => {
    const s = takeHomeSuggestion([...monthly([1, 15], 395000), ...monthly([28], 4300, 'interest payment')], TODAY);
    expect(s).toEqual({ cents: 790000, reason: 'from your Paycheck deposits, twice a month' });
  });

  it('irregular income: the average of the last 3 complete months, said so', () => {
    const txs = [tx('2026-08-03', 100000, 'client a'), tx('2026-09-17', 250000, 'client b'), tx('2026-10-09', 150000, 'client c'), tx('2026-11-02', 900000, 'client d')];
    expect(takeHomeSuggestion(txs, TODAY)).toEqual({ cents: 166667, reason: 'your average income over 3 months' });
  });

  it('no income, no suggestion', () => {
    expect(takeHomeSuggestion([tx('2026-10-01', -5000, 'store', { txType: 'regular' })], TODAY)).toBeNull();
  });

  it('amounts are the display amounts (a EUR paycheck counts as converted)', () => {
    const eur = monthly([1], 300000).map((t) => ({ ...t, originalAmountCents: 280000, originalCurrency: 'EUR' }));
    expect(takeHomeSuggestion(eur, TODAY)?.cents).toBe(300000);
  });
});

describe('paydaySuggestion: the day a month could start', () => {
  it('paid on the 15th each month: 15', () => {
    expect(paydaySuggestion(monthly([15], 600000), TODAY)).toEqual({ day: 15 });
  });

  it('paid on the 1st and the 15th: 1', () => {
    expect(paydaySuggestion(monthly([1, 15], 395000), TODAY)).toEqual({ day: 1 });
  });

  it('every 2 weeks: none, the day drifts', () => {
    expect(paydaySuggestion(every('2026-07-03', 14, 200000), TODAY)).toEqual({ day: null, reason: 'Your pay comes every 2 weeks, so its day moves' });
  });

  it('paid on the 30th: none past the 28th', () => {
    expect(paydaySuggestion(monthly([30], 600000), TODAY)).toEqual({ day: null, reason: 'Month starts on can be the 1st to the 28th' });
  });

  it('no income: null', () => {
    expect(paydaySuggestion([], TODAY)).toBeNull();
  });
});
