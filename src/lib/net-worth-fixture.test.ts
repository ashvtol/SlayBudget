import { describe, expect, it } from 'vitest';
import fixture from '../../crates/core/tests/fixtures/net_worth.json';
import { createMemoryIpc } from './ipc';
import type { Transaction } from './types';

// Edge case 19: the memory IPC gives the same net worth as the Rust core on the shared fixture
// (crates/core/tests/net_worth_test.rs runs it too).
async function seed() {
  const transactions: Transaction[] = fixture.transactions.map((t, i) => ({
    id: i + 1, profileId: 1, sourceId: t.sourceId, postedOn: t.postedOn, description: t.description, merchant: t.description.toLowerCase(),
    amountCents: t.amountCents, currency: 'USD', categoryId: null, categoryLocked: false, reviewed: false, notes: null, refundOf: null,
    txType: t.amountCents > 0 ? 'income' : 'regular', recurringId: 'bill' in t ? t.bill : null,
  }));
  const ipc = createMemoryIpc({
    profiles: [{ id: 1, name: 'Alex', color: '#5b8cff', sortOrder: 0 }],
    sources: fixture.sources.map((s) => ({ id: s.id, profileId: 1, name: s.name, kind: 'csv' as const, institution: null, currency: 'USD', accountType: s.accountType as 'card' | 'checking' | 'savings' })),
    transactions,
    imports: fixture.statements.map((s, i) => ({ id: i + 1, sourceId: s.sourceId, sourceName: '', fileName: 'x.ofx', importedAt: '2026-11-28T00:00:00Z', importedRows: 0, skippedRows: 0, transactionIds: [], balanceCents: s.cents, balanceOn: s.on })),
    settings: { recurrings_seeded: '1' },
  });
  await ipc.createRecurring({ name: 'Mortgage', categoryId: null, matchKind: 'merchant', pattern: 'mortgage', minCents: 100000, maxCents: 300000, frequency: 'monthly', dayOfMonth: 1 });
  for (const b of fixture.setBalances) await ipc.setAccountBalance(b.sourceId, b.cents, b.on);
  const a = fixture.asset;
  await ipc.addAsset({ name: a.name, kind: 'home', profileId: null, cents: a.cents, on: a.on });
  const m = fixture.debt;
  await ipc.addDebt({ name: m.name, kind: 'mortgage', profileId: null, aprBp: m.aprBp, paymentCents: m.paymentCents, paidBy: m.paidBy, cents: m.cents, on: m.on });
  return ipc;
}

describe('net worth: memory IPC and Rust agree', () => {
  it('gives the fixture\'s numbers', async () => {
    const ipc = await seed();
    const e = fixture.expect;
    const nw = await ipc.netWorth(null, fixture.today);
    for (const want of e.accounts) {
      const line = nw.accounts.find((a) => a.sourceId === want.sourceId)!;
      if (want.cents == null) expect(line.balance).toBeNull();
      else expect(line.balance).toMatchObject({ cents: want.cents, origin: want.origin, since: want.since });
    }
    expect(nw.debts[0].balance).toMatchObject({ cents: e.debt.cents, estimate: e.debt.estimate, payments: e.debt.payments });
    expect(nw.debts[0].payoffMonths).toBe(e.debt.payoffMonths);
    expect([nw.missingBalances, nw.assetsCents, nw.debtsCents, nw.paidDownCents]).toEqual([e.missingBalances, e.assetsCents, e.debtsCents, e.paidDownCents]);
    expect(await ipc.netWorthHistory(null, '2026-11-12', fixture.today, 10)).toEqual(e.history);
  });
});

describe('net worth in the memory IPC: cleaning up after a bill', () => {
  it('deleting the bill that pays a loan keeps the loan, unlinked (as Rust)', async () => {
    const ipc = createMemoryIpc({ settings: { recurrings_seeded: '1' } });
    const bill = await ipc.createRecurring({ name: 'Mortgage', categoryId: null, matchKind: 'merchant', pattern: 'mortgage', minCents: 100000, maxCents: 300000, frequency: 'monthly', dayOfMonth: 1 });
    await ipc.addDebt({ name: 'Mortgage', kind: 'mortgage', profileId: null, aprBp: 610, paymentCents: 189000, paidBy: bill, cents: 31000000, on: '2026-11-01' });
    await ipc.deleteRecurring(bill);
    const nw = await ipc.netWorth(null, '2026-12-01');
    expect(nw.debts).toHaveLength(1);
    expect(nw.debts[0].paidBy).toBeNull();
  });
});

describe('net worth in the memory IPC: undo', () => {
  it('an asset and a balance come back off with Undo, named as in the app', async () => {
    const ipc = createMemoryIpc();
    await ipc.setAccountBalance(1, 500000, '2026-11-20');
    await ipc.addAsset({ name: 'Home', kind: 'home', profileId: null, cents: 42000000, on: '2026-11-20' });
    expect(await ipc.undo()).toBe('Add Asset');
    expect((await ipc.netWorth(null, '2026-11-21')).assets).toEqual([]);
    expect(await ipc.undo()).toBe('Set Balance');
    expect((await ipc.netWorth(null, '2026-11-21')).accounts[0].balance).toBeNull();
  });
});

describe('net worth in the memory IPC: a statement with a balance column', () => {
  it('importing a CSV with a balance saves its closing balance, which the account then uses', async () => {
    const ipc = createMemoryIpc();
    const csv = 'Date,Description,Amount,Balance\n2026-11-27,SHELL,-50.00,4262.40\n2026-11-28,CAFE,-50.00,4212.40\n';
    const first = await ipc.importCsvText(1, 'Statements/Checking/nov.csv', csv, { kind: 'existing', sourceId: 1, remember: false }, undefined);
    // A new account's first statement is reviewed, then saved.
    await ipc.importCsvText(1, 'Statements/Checking/nov.csv', csv, { kind: 'existing', sourceId: 1, remember: false }, { reviewedHash: first.needsReview!.fileHash });
    const b = (await ipc.netWorth(null, '2026-11-30')).accounts[0].balance;
    expect(b).toMatchObject({ cents: 421240, origin: 'statement', anchorOn: '2026-11-28', since: 0 });
  });
});
