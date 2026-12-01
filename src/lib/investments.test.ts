import fixture from '../../crates/core/tests/fixtures/investments.json';
import { describe, expect, it } from 'vitest';
import { holdingDetail, investmentsHistory, investmentsSummary } from './investments';
import { emptyNetWorthStore, type NetWorthData } from './net-worth-memory';
import type { SavedSnapshot, Source } from './types';

// The memory IPC combines investments as crates/core/src/investments.rs does
// (crates/core/tests/investments_test.rs writes and checks investments.json).
function data(on: boolean): NetWorthData {
  return {
    store: { ...emptyNetWorthStore(), snapshots: (fixture.snapshots as SavedSnapshot[]).map((s) => ({ ...s, importId: null })) },
    sources: fixture.sources.map((s) => ({ ...s, kind: 'csv', institution: null }) as Source),
    transactions: [],
    statements: [],
    toDisplay: (cents) => cents,
    startDay: 1,
    prices: { prices: fixture.prices, symbols: fixture.symbols },
    pricesOn: on,
  };
}

describe('investments: memory IPC and Rust agree', () => {
  for (const [key, want] of Object.entries(fixture.answers)) {
    it(key, () => {
      const [what, mode, a, b] = key.split(':');
      const d = data(mode === 'on');
      if (what === 'summary') expect(investmentsSummary(d, a === 'me' ? fixture.me : null, b)).toEqual(want);
      else if (what === 'history') expect(investmentsHistory(d, null, '2026-10-30', '2026-12-03', 3)).toEqual(want);
      else expect(holdingDetail(d, null, a, '2026-12-02')).toEqual(want);
    });
  }
});
