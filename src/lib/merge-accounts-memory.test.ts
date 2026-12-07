import { describe, expect, it } from 'vitest';
import { createMemoryIpc } from './ipc';
import type { Source, Transaction } from './types';

// Mirrors crates/core/tests/merge_accounts_test.rs (spec/SPEC-merge-accounts.md): the web preview and the tests merge
// accounts as the app does, with the same counts and the same undo step.
const src = (id: number, name: string, currency = 'USD'): Source => ({ id, profileId: 1, name, kind: 'csv', institution: 'Amex', currency });
const tx = (id: number, sourceId: number, postedOn: string, description: string, amountCents: number, notes: string | null = null): Transaction => ({
  id, profileId: 1, sourceId, postedOn, description, merchant: description.toLowerCase(), amountCents, currency: 'USD',
  categoryId: null, categoryLocked: false, reviewed: false, notes, refundOf: null,
});
const setup = () =>
  createMemoryIpc({
    sources: [src(1, 'Card (CSV)'), src(2, 'Card'), src(3, 'Travel', 'CAD')],
    transactions: [
      tx(1, 1, '2026-11-03', 'UBER  TRIP', -1200, 'airport'),
      tx(2, 2, '2026-11-03', 'uber trip', -1200),
      tx(3, 1, '2026-11-05', 'SHELL', -4000),
    ],
    accountClues: [
      { id: 1, sourceId: 1, kind: 'last4', value: 'amex|1001' },
      { id: 2, sourceId: 1, kind: 'layout', value: 'L1' },
      { id: 3, sourceId: 2, kind: 'layout', value: 'L1' },
    ],
    netWorth: {
      setBalances: [
        { id: 1, sourceId: 1, cents: -1000, on: '2026-10-31' },
        { id: 2, sourceId: 1, cents: -2000, on: '2026-11-30' },
        { id: 3, sourceId: 2, cents: -2500, on: '2026-11-30' },
      ],
      goals: [{ id: 1, name: 'Trip', targetCents: 90000, byDate: null, haveCents: null, sourceId: 1, profileId: 1 }],
    },
  });

describe('memory IPC: merge accounts', () => {
  it('a preview counts what would happen and changes nothing', async () => {
    const ipc = setup();
    const report = await ipc.previewMergeAccounts(1, 2);
    expect(report).toEqual({ merged: 1, moved: 1, sourceDeleted: true, clues: 1, balances: 1, holdings: 0, goals: 1, rules: 0 });
    expect((await ipc.listSources()).map((s) => s.id)).toEqual([1, 2, 3]);
    expect((await ipc.undoState()).undo).toBeNull();
  });

  it('combines identical rows (keeping the copy’s notes), moves the rest and what is attached, then removes the account', async () => {
    const ipc = setup();
    await ipc.mergeAccounts(1, 2);
    expect((await ipc.listSources()).map((s) => s.id)).toEqual([2, 3]);
    const rows = (await ipc.listTransactions({})).map((t) => [t.id, t.sourceId, t.notes]);
    expect(rows.sort()).toEqual([[2, 2, 'airport'], [3, 2, null]]);
    expect((await ipc.accountClues(2)).map((c) => c.value).sort()).toEqual(['L1', 'amex|1001']);
    const goal = (await ipc.listGoals())[0];
    expect(goal?.sourceId ?? null).toBe(2);
  });

  it('is one undo step named after both accounts, and undo brings it all back', async () => {
    const ipc = setup();
    await ipc.mergeAccounts(1, 2);
    expect((await ipc.undoState()).undo).toBe('Merge Card (CSV) into Card');
    await ipc.undo();
    expect((await ipc.listSources()).map((s) => s.id)).toEqual([1, 2, 3]);
    expect((await ipc.listTransactions({})).length).toBe(3);
    expect((await ipc.accountClues(1)).length).toBe(2);
  });

  it('refuses another currency or the same account, and changes nothing', async () => {
    const ipc = setup();
    await expect(ipc.mergeAccounts(1, 3)).rejects.toThrow(/same currency/);
    await expect(ipc.mergeAccounts(1, 1)).rejects.toThrow();
    expect((await ipc.listSources()).length).toBe(3);
  });
});
