import fixture from '../../crates/core/tests/fixtures/prices_valuation.json';
import { describe, expect, it } from 'vitest';
import { valueOn, type PriceStore } from './prices';
import type { SavedSnapshot } from './types';

// The memory IPC values an account at daily closes as crates/core/src/prices.rs does
// (crates/core/tests/price_updates_test.rs writes and checks prices_valuation.json).
describe('daily prices: memory IPC and Rust agree', () => {
  const snap = { id: 1, sourceId: 1, asOf: fixture.asOf, totalCents: 0, costCents: null, opening: false, fromStatement: false, holdings: fixture.holdings } as SavedSnapshot;
  const store: PriceStore = { prices: fixture.prices, symbols: fixture.symbols };
  for (const [key, want] of Object.entries(fixture.days)) {
    it(key, () => {
      const [mode, day] = key.split(':');
      expect(valueOn(snap, day, store, mode === 'on')).toEqual({ ...want, snapshotId: 1 });
    });
  }
});
