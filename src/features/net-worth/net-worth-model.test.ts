import { describe, expect, it } from 'vitest';
import type { AccountBalance, NetWorth } from '@/lib/types';
import { assetSourceLine, balanceSourceLine, debtLines, gainWords, groups, lineChanges, investmentSourceLine, paidDownWords, ratioState } from './net-worth-model';

const bal = (over: Partial<AccountBalance> = {}): AccountBalance => ({
  sourceId: 1, cents: 0, currency: 'USD', displayCents: 0, origin: 'statement', anchorOn: '2026-11-28', since: 0, ...over,
});
const nw: NetWorth = {
  accounts: [
    { sourceId: 1, name: 'Citi Checking', accountType: 'checking', profileId: 1, balance: bal({ cents: 514240, displayCents: 514240, since: 6 }) },
    { sourceId: 2, name: 'Amex', accountType: 'card', profileId: 1, balance: bal({ sourceId: 2, cents: -54000, displayCents: -54000, origin: 'set', anchorOn: '2026-11-03' }) },
    { sourceId: 3, name: 'Savings', accountType: 'savings', profileId: 1, balance: null },
    { sourceId: 4, name: 'Apple Card', accountType: 'card', profileId: 1, balance: bal({ sourceId: 4, cents: 2500, displayCents: 2500 }) },
  ],
  assets: [
    { id: 1, name: 'Home', kind: 'home', profileId: null, cents: 42000000, on: '2026-11-01' },
    { id: 2, name: 'Car', kind: 'vehicle', profileId: null, cents: 1800000, on: '2026-06-01' },
    { id: 3, name: 'Gold', kind: 'metals', profileId: null, cents: 300000, on: '2026-10-01' },
    { id: 4, name: 'Later', kind: 'cash', profileId: null, cents: null, on: null },
  ],
  debts: [
    { id: 9, name: 'Mortgage', kind: 'mortgage', profileId: null, aprBp: 610, paymentCents: 189000, paidBy: 1, balance: { cents: 30937007, anchorOn: '2026-11-01', estimate: true, payments: 2 }, payoffMonths: 352, monthInterestCents: 157423 },
  ],
  missingBalances: 1,
  assetsCents: 0,
  debtsCents: 0,
  paidDownCents: 31417,
};

describe('groups: assets and debts, grouped', () => {
  it('accounts that hold are cash (a card in credit too), cards that owe are debts, hand-added items by kind', () => {
    const g = groups(nw);
    expect(g.assets.map((x) => [x.name, x.cents])).toEqual([
      ['Property', 42000000],
      ['Vehicles', 1800000],
      ['Cash', 516740],
      ['Other', 300000],
    ]);
    expect(g.debts.map((x) => [x.name, x.cents])).toEqual([
      ['Loans', 30937007],
      ['Cards', 54000],
    ]);
    expect(g.missing.map((m) => m.name)).toEqual(['Savings']);
  });
});

describe('source lines: where a number comes from', () => {
  it('a statement, rolled forward', () => {
    expect(balanceSourceLine(bal({ since: 6 }))).toBe('From your Nov 28 statement · + 6 transactions since');
    expect(balanceSourceLine(bal({ since: 1 }))).toBe('From your Nov 28 statement · + 1 transaction since');
    expect(balanceSourceLine(bal({ origin: 'set', anchorOn: '2026-11-03' }))).toBe('Set by you on Nov 3');
  });
  it('an asset and a loan', () => {
    expect(assetSourceLine('2026-11-01')).toBe('Value on Nov 1, 2026');
    const [line] = debtLines(nw.debts[0], '2026-11-20', 'USD');
    expect(line).toBe('about $309,370, after 2 payments');
  });
  it('a loan\'s payoff, or a payment that does not cover the interest', () => {
    expect(debtLines(nw.debts[0], '2026-11-20', 'USD')[1]).toBe('Paid off in Mar 2056');
    const short = { ...nw.debts[0], payoffMonths: null, paymentCents: 150000, monthInterestCents: 157583, balance: { cents: 31000000, anchorOn: '2026-11-01', estimate: false, payments: 0 } };
    expect(debtLines(short, '2026-11-20', 'USD')).toEqual(['Set by you on Nov 1', "$1,500 doesn't cover the $1,576 interest"]);
  });
});

describe('ratioState: debts against assets, a rule of thumb', () => {
  it('green under 50%, orange to 80%, red above, always in words', () => {
    expect(ratioState(100000, 42000)).toEqual({ pct: 42, tone: 'pos', words: 'Debts are 42% of assets' });
    expect(ratioState(100000, 65000)).toMatchObject({ pct: 65, tone: 'warn' });
    expect(ratioState(100000, 90000)).toMatchObject({ pct: 90, tone: 'neg' });
  });
  it('small debts say "under 1%", not 0%; no debts say none', () => {
    expect(ratioState(45900000, 146100)).toEqual({ pct: 0, tone: 'pos', words: 'Debts are under 1% of assets' });
    expect(ratioState(45900000, 0)).toEqual({ pct: 0, tone: 'pos', words: 'No debts' });
  });
  it('no assets: no ratio', () => {
    expect(ratioState(0, 5000)).toBeNull();
  });
});

describe('paidDownWords', () => {
  it('down, up or nothing yet', () => {
    expect(paidDownWords(31417, 'USD')).toBe('Paid down $314 this month');
    expect(paidDownWords(-20000, 'USD')).toBe('Debts up $200 this month');
    expect(paidDownWords(0, 'USD')).toBe('Nothing paid down yet this month');
  });
});

describe('investments: brokerage accounts on Net worth', () => {
  const inv = (over: Partial<import('@/lib/types').InvestmentValue> = {}) => ({ asOf: '2026-11-30', totalCents: 2377698, costCents: 2000000, displayCents: 2377698, fromStatement: false, opening: false, snapshotId: 1, ...over });
  it('an investment account groups under Investments, at its snapshot value', () => {
    const g = groups({ ...nw, accounts: [...nw.accounts, { sourceId: 7, name: 'Fidelity Individual', accountType: null, profileId: 1, balance: null, investment: inv() }] });
    const investments = g.assets.find((x) => x.name === 'Investments')!;
    expect(investments.lines.map((l) => [l.key, l.name, l.cents])).toEqual([['a7', 'Fidelity Individual', 2377698]]);
    expect(g.missing.map((m) => m.name)).toEqual(['Savings']);
  });
  it('says where its value comes from', () => {
    expect(investmentSourceLine(inv())).toBe('From your Nov 30 positions file');
    expect(investmentSourceLine(inv({ asOf: '2026-10-31', fromStatement: true }))).toBe('From your Oct 31 statement');
    expect(investmentSourceLine(inv({ asOf: '2026-09-30', fromStatement: true, opening: true }))).toBe('Opening value on Sep 30, from a statement');
    expect(investmentSourceLine(inv({ asOf: '2026-11-28', pricedOn: '2026-11-30' }))).toBe('Prices from Nov 30 close · shares from your Nov 28 file');
  });
});

describe('gainWords: a holding\'s gain over its cost', () => {
  it('in words, with its sign and percent', () => {
    expect(gainWords(210000, 150000, 'USD')).toEqual({ words: '+$600 (40%)', tone: 'pos' });
    expect(gainWords(2070000, 2100000, 'USD')).toEqual({ words: '-$300 (-1%)', tone: 'neg' });
    expect(gainWords(25000, null, 'USD')).toEqual({ words: 'No cost basis in this file', tone: 'muted' });
  });

  it('under 1% either way shows a decimal, never "-0%"', () => {
    // A $335 loss on $245,088 of cost is 0.14%.
    expect(gainWords(24475335, 24508835, 'USD')).toEqual({ words: '-$335 (-0.1%)', tone: 'neg' });
    expect(gainWords(100500, 100000, 'USD')).toEqual({ words: '+$5 (0.5%)', tone: 'pos' });
    expect(gainWords(100000, 100000, 'USD')).toEqual({ words: '+$0 (0%)', tone: 'pos' });
  });
});

describe('lineChanges: each line against the start of the range', () => {
  it('in percent of what it was; nothing for a line that had nothing then', () => {
    const then: NetWorth = {
      ...nw,
      accounts: [
        { ...nw.accounts[0], balance: bal({ cents: 400000, displayCents: 400000 }) },
        { ...nw.accounts[1], balance: bal({ sourceId: 2, cents: -60000, displayCents: -60000 }) },
      ],
      assets: [{ ...nw.assets[0], cents: 40000000 }, { ...nw.assets[1], cents: null, on: null }],
      debts: [{ ...nw.debts[0], balance: { cents: 31000000, anchorOn: '2026-01-01', estimate: true, payments: 0 } }],
    };
    const c = lineChanges(nw, then);
    // Citi 4,000 → 5,142.40; Amex owed 600 → 540; Home 400k → 420k; the car had no value then.
    expect(c.get('a1')).toBeCloseTo(28.56, 2);
    expect(c.get('a2')).toBeCloseTo(-10, 5);
    expect(c.get('s1')).toBeCloseTo(5, 5);
    expect(c.has('s2')).toBe(false);
    expect(c.get('d9')).toBeCloseTo(((30937007 - 31000000) * 100) / 31000000, 5);
  });
});
