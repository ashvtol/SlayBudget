import { createMemoryIpc } from './ipc';
import { describe, expect, it } from 'vitest';
import { benchSeed, BENCH_COUNT } from './bench-seed';

describe('benchSeed: generated data for screen benchmarks', () => {
  it('gives exactly each size’s count', () => {
    expect(BENCH_COUNT).toEqual({ S: 2000, M: 20000, L: 100000 });
    expect(benchSeed('S', 7).transactions).toHaveLength(2000);
  });

  it('the same seed gives the same rows; another seed does not', () => {
    const rows = (seed: number) => benchSeed('S', seed).transactions!.map((t) => `${t.postedOn}|${t.description}|${t.amountCents}`);
    expect(rows(7)).toEqual(rows(7));
    expect(rows(7)).not.toEqual(rows(8));
  });

  it('looks like real money: bills, paychecks, transfers, many merchants, the sample accounts and categories', () => {
    const s = benchSeed('S', 7);
    const tx = s.transactions!;
    expect(tx.some((t) => t.amountCents > 100_000 && t.txType === 'income')).toBe(true);
    expect(tx.filter((t) => t.txType === 'transfer').length).toBeGreaterThanOrEqual(10);
    expect(new Set(tx.map((t) => t.merchant)).size).toBeGreaterThanOrEqual(100);
    expect(tx.filter((t) => t.merchant === 'netflix.com').length).toBeGreaterThanOrEqual(6);
    expect(s.sources!.length).toBeGreaterThanOrEqual(3);
    expect(s.categories!.length).toBeGreaterThan(10);
    expect(new Set(tx.map((t) => t.id)).size).toBe(tx.length);
  });

  it('has bills that aren\'t monthly, as the Rust bench data does: a yearly, a one-time and an installment', async () => {
    const ipc = createMemoryIpc(benchSeed('S'));
    const bills = await ipc.listRecurring(null);
    const by = (name: string) => bills.find((b) => b.saved?.name === name);
    expect(by('Car insurance')?.cadence).toBe('yearly');
    expect(by('Car insurance')!.occurrences).toBeGreaterThanOrEqual(1);
    expect(by('IRS')?.saved).toMatchObject({ frequency: 'once', dueOn: '2027-04-15', saveFrom: '2026-11-01' });
    expect(by('Laptop')?.saved?.endsOn).toBe('2027-08-06');
    expect(by('Laptop')!.occurrences).toBeGreaterThanOrEqual(2);
  });
});

describe('benchSeed: net worth, as bench_data.rs', () => {
  it('has balances a year back, a home and a loan its Laptop bill pays', async () => {
    const { createMemoryIpc } = await import('./ipc');
    const ipc = createMemoryIpc(benchSeed('S'));
    const nw = await ipc.netWorth(null, '2026-11-28');
    expect(nw.accounts.filter((a) => a.balance).length).toBe(3);
    expect(nw.assets.map((a) => a.name)).toEqual(['Home']);
    expect(nw.debts[0]).toMatchObject({ name: 'Laptop', aprBp: 1200 });
    expect(nw.debts[0].paidBy).not.toBeNull();
  });
});
