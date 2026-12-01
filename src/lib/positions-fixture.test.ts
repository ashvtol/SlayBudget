import { describe, expect, it } from 'vitest';
import fixture from '../../crates/core/tests/fixtures/positions.json';
import csv from '../../crates/core/tests/fixtures/positions_fidelity.csv?raw';
import { createMemoryIpc } from './ipc';
import { isPositionsCsv, parseFidelityCsv } from './positions';

// Edge case 18: the memory IPC reads Fidelity's positions CSV as the Rust core does
// (crates/core/tests/brokerage_import_test.rs reads the same fixture).
describe('positions: memory IPC and Rust agree', () => {
  it('reads the shared fixture', () => {
    expect(isPositionsCsv(csv)).toBe(true);
    expect(isPositionsCsv('Date,Description,Amount\n2026-11-01,COFFEE,-4.00\n')).toBe(false);
    const p = parseFidelityCsv(csv);
    expect(p.asOf).toBe(fixture.asOf);
    expect(p.accounts.map((a) => ({ number: a.number, holdings: a.holdings }))).toEqual(fixture.accounts.map((a) => ({ number: a.number, holdings: a.holdings })));
  });
});

const choice = (name: string) => ({ kind: 'new' as const, account: { name, institution: 'Fidelity', accountType: null, color: null, defaultTagId: null }, remember: true });

describe('positions in the memory IPC: importing a positions file', () => {
  it('asks the first time, saves snapshots, shows them on Net worth, and matches the next file', async () => {
    const ipc = createMemoryIpc({ settings: { recurrings_seeded: '1' } });
    const first = await ipc.importCsvText(1, 'Portfolio_Positions_Nov-30-2026.csv', csv);
    const preview = first.needsPositions!;
    expect(preview.asOf).toBe('2026-11-30');
    expect(preview.accounts.map((a) => [a.ending, a.suggestedName, a.matchedSource, a.totalCents])).toEqual(
      fixture.accounts.map((a) => [a.number.slice(-4), a.suggestedName, null, a.totalCents]),
    );
    const done = await ipc.importCsvText(1, 'Portfolio_Positions_Nov-30-2026.csv', csv, undefined, {
      reviewedHash: preview.fileHash,
      positions: [
        { number: 'Z99990001', choice: choice('Fidelity Individual') },
        { number: '12345', choice: choice('ACME 401(k)') },
      ],
    });
    expect(done.positions!.accounts.map((a) => [a.name, a.totalCents])).toEqual([['Fidelity Individual', 2377698], ['ACME 401(k)', 2500015]]);
    expect(await ipc.listTransactions({})).toEqual([]);

    const nw = await ipc.netWorth(null, '2026-12-01');
    const line = nw.accounts.find((a) => a.name === 'Fidelity Individual')!;
    expect(line.investment).toMatchObject({ asOf: '2026-11-30', totalCents: 2377698, displayCents: 2377698, fromStatement: false });
    // Only the memory IPC's default account (no balance) is missing one; investment accounts never are.
    expect(nw.missingBalances).toBe(1);
    expect(nw.accounts.filter((a) => !a.balance && !a.investment).map((a) => a.name)).toEqual(['Imported']);
    const snaps = await ipc.accountSnapshots(line.sourceId);
    expect(snaps.map((s) => s.holdings.length)).toEqual([4]);

    const next = await ipc.importCsvText(1, 'Portfolio_Positions_Dec-31-2026.csv', csv.replace('Nov-30-2026', 'Dec-31-2026'));
    expect(next.needsPositions ?? null).toBeNull();
    expect((await ipc.accountSnapshots(line.sourceId)).map((s) => s.asOf)).toEqual(['2026-11-30', '2026-12-31']);

    const again = await ipc.importCsvText(1, 'x.csv', csv);
    expect(again.alreadyImported).toBe(true);
  });
});

describe('positions in the memory IPC: names told apart', () => {
  it('two accounts with the same name, or a name you already have, add their last four (as Rust)', async () => {
    const head = csv.split('\n')[0];
    const file = `${head}\nZ99990001,Individual - TOD,AAPL,APPLE INC,1,$10.00,,$10.00,,,,,,,,Cash,\nZ99990002,Individual - TOD,VOO,VOO ETF,1,$20.00,,$20.00,,,,,,,,Cash,\n12345,ACME CORP,DOXFX,FUND,1,$5.00,,$5.00,,,,,,,,,\n"Date downloaded Nov-30-2026 9:05 a.m ET"\n`;
    const ipc = createMemoryIpc({ sources: [{ id: 1, profileId: 1, name: 'ACME CORP 401(k)', kind: 'csv', institution: null, currency: 'USD' }], settings: { recurrings_seeded: '1' } });
    const preview = (await ipc.importCsvText(1, 'p.csv', file)).needsPositions!;
    expect(preview.accounts.map((a) => a.suggestedName)).toEqual(['Fidelity Individual - TOD ••0001', 'Fidelity Individual - TOD ••0002', 'ACME CORP 401(k) ••2345']);
  });
});
