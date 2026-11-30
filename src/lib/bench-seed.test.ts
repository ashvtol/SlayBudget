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
});
