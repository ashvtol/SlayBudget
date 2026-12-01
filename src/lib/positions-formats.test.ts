import { describe, expect, it } from 'vitest';
import formats from '../../crates/core/tests/fixtures/positions_formats.json';
import fidelityVariant from '../../crates/core/tests/fixtures/positions/fidelity_variant.csv?raw';
import schwabOne from '../../crates/core/tests/fixtures/positions/schwab_individual.csv?raw';
import schwabAll from '../../crates/core/tests/fixtures/positions/schwab_all_accounts.csv?raw';
import vanguard from '../../crates/core/tests/fixtures/positions/vanguard.csv?raw';
import etrade from '../../crates/core/tests/fixtures/positions/etrade.csv?raw';
import merrill from '../../crates/core/tests/fixtures/positions/merrill.csv?raw';
import kraken from '../../crates/core/tests/fixtures/positions/kraken_balances.csv?raw';
import coinbaseNew from '../../crates/core/tests/fixtures/positions/coinbase_new.csv?raw';
import coinbaseOld from '../../crates/core/tests/fixtures/positions/coinbase_old.csv?raw';
import activity from '../../crates/core/tests/fixtures/positions/robinhood_activity.csv?raw';
import amex from '../../crates/core/tests/fixtures/amex.csv?raw';
import generic from '../../crates/core/tests/fixtures/generic.csv?raw';
import { createMemoryIpc } from './ipc';
import { csvRows, detectCsv, readPositionsCsv } from './positions';

// Edge case 18 for every CSV format: the memory IPC reads them as the Rust core does
// (crates/core/tests/brokerage_import_more_test.rs writes and checks positions_formats.json).
const TEXT: Record<string, string> = {
  'positions/fidelity_variant.csv': fidelityVariant,
  'positions/schwab_individual.csv': schwabOne,
  'positions/schwab_all_accounts.csv': schwabAll,
  'positions/vanguard.csv': vanguard,
  'positions/etrade.csv': etrade,
  'positions/merrill.csv': merrill,
  'positions/kraken_balances.csv': kraken,
  'positions/coinbase_new.csv': coinbaseNew,
  'positions/coinbase_old.csv': coinbaseOld,
};

describe('positions formats: memory IPC and Rust agree', () => {
  for (const want of formats) {
    it(want.file, () => {
      const text = TEXT[want.file];
      expect(detectCsv(text)).toBe(want.format);
      const p = readPositionsCsv(text)!;
      expect({ asOf: p.asOf, accounts: p.accounts.map((a) => ({ number: a.number, name: a.name, note: a.note ?? null, holdings: a.holdings })) }).toEqual({ asOf: want.asOf, accounts: want.accounts });
    });
  }

  it('bank statements are none, Robinhood activity is its own', () => {
    expect(detectCsv(amex)).toBeNull();
    expect(detectCsv(generic)).toBeNull();
    expect(detectCsv(activity)).toBe('Robinhood activity');
  });

  it('a quoted cell can span lines (as Robinhood writes descriptions)', () => {
    const rows = csvRows(activity);
    expect(rows[1][4]).toBe('Example Co\nCUSIP: 000000AA0\nDividend Reinvestment');
    expect(rows[1][8]).toBe('($0.12)');
  });
});

describe('positions formats in the memory IPC: refusals', () => {
  it('Robinhood activity is refused with where to get holdings; nothing is saved', async () => {
    const ipc = createMemoryIpc();
    await expect(ipc.importCsvText(1, 'activity.csv', activity)).rejects.toThrow("This is Robinhood's account activity, not your holdings");
    expect(await ipc.listTransactions({})).toEqual([]);
  });

  it('an unknown CSV says what works', async () => {
    await expect(createMemoryIpc().importCsvText(1, 'x.csv', 'Name,Color\nA,red\n')).rejects.toThrow('Not a statement or holdings file SlayBudget knows');
  });

  it('a Coinbase file reviews with its note and its format', async () => {
    const preview = (await createMemoryIpc().importCsvText(1, 'cb.csv', coinbaseNew)).needsPositions!;
    expect(preview.format).toBe('Coinbase history');
    expect(preview.accounts[0].note).toContain('last transaction price');
  });
});
