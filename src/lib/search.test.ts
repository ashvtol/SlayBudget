import { describe, expect, it } from 'vitest';
import { parseQuery, runSearch, parseAmount, splitAmount } from './search';
import type { Transaction } from './types';

const TODAY = '2026-11-17';

function tx(over: Partial<Transaction> & Pick<Transaction, 'id' | 'postedOn' | 'amountCents' | 'description'>): Transaction {
  return { profileId: 1, sourceId: 1, merchant: over.description!.toLowerCase(), currency: 'USD', categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null, ...over };
}

describe('parseQuery', () => {
  it('extracts amounts, periods, sign and leftover text', () => {
    expect(parseQuery('starbucks over $5 last month', TODAY)).toMatchObject({ text: 'starbucks', minAbsCents: 500, from: '2026-10-01', to: '2026-10-31' });
    expect(parseQuery('groceries in january', TODAY)).toMatchObject({ text: 'groceries', from: '2026-01-01', to: '2026-01-31' });
    expect(parseQuery('income in 2025', TODAY)).toMatchObject({ incomeOnly: true, from: '2025-01-01', to: '2025-12-31' });
    expect(parseQuery('under $20 ytd', TODAY)).toMatchObject({ maxAbsCents: 2000, from: '2026-01-01', to: '2026-11-17', text: '' });
  });
});

describe('runSearch', () => {
  const rows = [
    tx({ id: 1, postedOn: '2026-10-04', amountCents: -650, description: 'STARBUCKS STORE 123' }),
    tx({ id: 2, postedOn: '2026-10-20', amountCents: -1200, description: 'STARBUCKS RESERVE' }),
    tx({ id: 3, postedOn: '2026-11-01', amountCents: -5000, description: 'WHOLE FOODS' }),
    tx({ id: 4, postedOn: '2026-11-02', amountCents: 500000, description: 'PAYROLL', txType: 'income' }),
  ];
  it('matches text prefixes and filters', () => {
    expect(runSearch(rows, parseQuery('starb', TODAY), 50).map((t) => t.id)).toEqual([2, 1]);
    expect(runSearch(rows, parseQuery('starbucks over $10', TODAY), 50).map((t) => t.id)).toEqual([2]);
    expect(runSearch(rows, parseQuery('in october', TODAY), 50)).toHaveLength(2);
    expect(runSearch(rows, parseQuery('income', TODAY), 50).map((t) => t.id)).toEqual([4]);
  });
});

describe('runSearch by type', () => {
  it('finds income and spending by transaction type, not by sign', () => {
    const rows = [
      tx({ id: 1, postedOn: '2026-11-01', amountCents: 500000, description: 'ACME PAYROLL', txType: 'income' }),
      tx({ id: 2, postedOn: '2026-11-02', amountCents: 120000, description: 'ONLINE PAYMENT THANK YOU', txType: 'transfer' }),
      tx({ id: 3, postedOn: '2026-11-03', amountCents: 2500, description: 'AMAZON REFUND', txType: 'regular' }),
      tx({ id: 4, postedOn: '2026-11-04', amountCents: -650, description: 'BLUE BOTTLE COFFEE', txType: 'regular' }),
      tx({ id: 5, postedOn: '2026-11-05', amountCents: -100000, description: 'TRANSFER TO SAVINGS', txType: 'transfer' }),
    ];
    expect(runSearch(rows, parseQuery('income', TODAY), 50).map((t) => t.id)).toEqual([1]);
    expect(runSearch(rows, parseQuery('spending', TODAY), 50).map((t) => t.id)).toEqual([4]);
  });
});


describe('amounts', () => {
  it('reads amounts like the core: exact, close within 10% (at least $1), whole dollars any cents', () => {
    expect(parseAmount('42.50')).toEqual({ target: 4250, exactLo: 4250, exactHi: 4250, nearLo: 3825, nearHi: 4675 });
    expect(parseAmount('$42.5')).toEqual(parseAmount('42.50'));
    expect(parseAmount('-42.50')).toEqual(parseAmount('42.50'));
    expect(parseAmount('42')).toEqual({ target: 4200, exactLo: 4200, exactHi: 4299, nearLo: 3780, nearHi: 4719 });
    expect(parseAmount('1,675')).toEqual({ target: 167500, exactLo: 167500, exactHi: 167599, nearLo: 150750, nearHi: 184349 });
    expect(parseAmount('5')).toEqual({ target: 500, exactLo: 500, exactHi: 599, nearLo: 400, nearHi: 699 });
    expect(parseAmount('0.99')).toEqual({ target: 99, exactLo: 99, exactHi: 99, nearLo: 0, nearHi: 199 });
    for (const not of ['', 'abc', '12a', '4.5.6', '42.505', '1,67', '1,6750', ',675', '$', '0', '0.00', '-', '$-', '1.', '.5']) {
      expect(parseAmount(not), not).toBeNull();
    }
    expect(splitAmount('venmo 40 sam')).toEqual([parseAmount('40'), 'venmo sam']);
    expect(splitAmount('12 and 30')).toEqual([parseAmount('12'), 'and 30']);
  });

  const at = (id: number, postedOn: string, description: string, cents: number) =>
    tx({ id, postedOn, description, merchant: description.toLowerCase(), amountCents: cents });
  const rows = [
    at(1, '2026-11-01', 'COFFEE ROASTERS', -4250),
    at(2, '2026-10-01', 'BOOKSTORE', -4300),
    at(3, '2026-09-01', 'PHARMACY', -4000),
    at(4, '2026-08-01', 'RESTAURANT', -4600),
    at(5, '2026-07-01', 'REFUND FROM STORE', 4250),
    at(6, '2026-06-01', 'GROCERIES', -5000),
    at(7, '2026-05-01', 'TAXI', -3700),
    at(8, '2026-04-01', 'SR 520 TOLL', -425),
  ];
  const find = (query: string) => runSearch(rows, parseQuery(query, '2026-11-28'), 100).map((t) => t.id);

  it('finds exact amounts first, then the closest; money in too', () => {
    expect(find('42.50')).toEqual([1, 5, 2, 3, 4]);
    expect(find('$42.50')).toEqual(find('42.50'));
  });
  it('with words, dates and over/under', () => {
    expect(find('coffee 42')).toEqual([1]);
    expect(find('42.50 this month')).toEqual([1]);
    expect(find('42.50 over 43')).toEqual([2, 4]);
  });
  it('a number that matches no amount is a word', () => {
    expect(find('sr 520')).toEqual([8]);
  });
  it('a foreign row matches its own amount as well', () => {
    const euro = { ...at(9, '2026-11-02', 'CAFE PARIS', -4400), originalAmountCents: -4000, originalCurrency: 'EUR' };
    expect(runSearch([euro], parseQuery('40', '2026-11-28'), 10).map((t) => t.id)).toEqual([9]);
  });
});
