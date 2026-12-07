import { describe, expect, it } from 'vitest';
import { createMemoryIpc } from './ipc';
import type { Source, Transaction } from './types';

// Mirrors crates/core/tests/account_types_test.rs (spec/SPEC-account-types.md).
const src = (id: number, name: string, institution: string | null = null): Source => ({ id, profileId: 1, name, kind: 'csv', institution, currency: 'USD' });
let n = 1;
const credit = (sourceId: number, postedOn: string, description: string): Transaction => ({
  id: n++, profileId: 1, sourceId, postedOn, description, merchant: description.toLowerCase(), amountCents: 50000, currency: 'USD',
  categoryId: null, categoryLocked: false, reviewed: false, notes: null, refundOf: null,
});
const setup = () =>
  createMemoryIpc({
    sources: [
      src(1, 'Individual', 'Fidelity'), src(2, 'Citi-Checking', 'Citi'), src(3, 'Joint Savings'), src(4, 'Gold', 'American Express'),
      src(5, 'Roth IRA'), src(6, 'Citi-Costco', 'Citi'), src(7, 'Everyday', 'Chase'), src(8, 'Household'),
      { ...src(9, 'Visa Signature'), accountType: 'checking' },
    ],
    transactions: [
      credit(6, '2026-10-03', 'PAYMENT THANK YOU'), credit(6, '2026-11-03', 'PAYMENT THANK YOU'), credit(6, '2026-11-09', 'AUTOPAY 2310 AUTO-PMT'),
      credit(7, '2026-10-15', 'ACME CORP PAYROLL'), credit(7, '2026-10-31', 'ACME CORP PAYROLL'),
      credit(2, '2026-10-03', 'PAYMENT THANK YOU'), credit(2, '2026-11-03', 'PAYMENT THANK YOU'),
      credit(8, '2026-11-03', 'PAYMENT THANK YOU'),
    ],
    netWorth: {
      setBalances: [], assets: [], debts: [], goals: [],
      snapshots: [{ id: 1, sourceId: 1, asOf: '2026-11-28', importId: null, totalCents: 500000, costCents: null, opening: false, fromStatement: false, holdings: [] }],
    },
  });

describe('memory IPC: account type guesses', () => {
  it('guesses as the core does, most certain rule first, with its reason', async () => {
    const guesses = await setup().accountTypeGuesses(null);
    expect(Object.fromEntries(guesses.map((g) => [g.sourceId, [g.accountType, g.reason]]))).toEqual({
      1: ['investment', 'it holds investments'],
      2: ['checking', 'from its name'],
      3: ['savings', 'from its name'],
      4: ['card', 'from its name'],
      5: ['investment', 'from its name'],
      6: ['card', 'it gets card payments (“PAYMENT THANK YOU”)'],
      7: ['checking', 'your pay goes into it (“ACME CORP PAYROLL”)'],
    });
  });

  it('sets every guess in one undo step, and undo clears them', async () => {
    const ipc = setup();
    expect(await ipc.applyTypeGuesses(null)).toBe(7);
    const types = async () => Object.fromEntries((await ipc.listSources()).map((s) => [s.id, s.accountType ?? null]));
    expect(await types()).toMatchObject({ 1: 'investment', 6: 'card', 8: null, 9: 'checking' });
    expect(await ipc.accountTypeGuesses(null)).toEqual([]);
    expect((await ipc.undoState()).undo).toBe('Set Account Types');
    await ipc.undo();
    expect(await types()).toMatchObject({ 1: null, 6: null, 9: 'checking' });
  });
});
