import { describe, expect, it } from 'vitest';
import fixture from '../../crates/core/tests/fixtures/set_aside_bills.json';
import { createMemoryIpc } from './ipc';
import type { NewRecurring, Transaction } from './types';

// Test 21: the memory IPC gives the same bills as the Rust core on the shared fixture
// (crates/core/tests/set_aside_bills_test.rs runs it too).
function seed() {
  const transactions: Transaction[] = fixture.transactions.map((t, i) => ({
    id: i + 1,
    profileId: t.profile,
    sourceId: t.profile,
    postedOn: t.postedOn,
    description: t.description,
    merchant: t.description.toLowerCase(),
    amountCents: t.amountCents,
    currency: 'USD',
    categoryId: null,
    categoryLocked: false,
    reviewed: false,
    notes: null,
    refundOf: null,
    txType: t.amountCents > 0 ? 'income' : 'regular',
  }));
  return createMemoryIpc({
    profiles: [
      { id: 1, name: 'Alex', color: '#5b8cff', sortOrder: 0 },
      { id: 2, name: 'Sam', color: '#ff8c5b', sortOrder: 1 },
    ],
    sources: [
      { id: 1, profileId: 1, name: 'Checking', kind: 'csv', institution: null, currency: 'USD' },
      { id: 2, profileId: 2, name: 'Card', kind: 'csv', institution: null, currency: 'USD' },
    ],
    transactions,
    // Rust's test database never detects bills on its own (`seed_if_needed` runs on open).
    settings: { recurrings_seeded: '1' },
  });
}

describe('set-aside bills: memory IPC and Rust agree', () => {
  for (const bill of fixture.bills) {
    it(bill.rule.name, async () => {
      const ipc = seed();
      const id = await ipc.createRecurring(bill.rule as NewRecurring);
      const e = bill.expect;
      const linked = (await ipc.listTransactions({})).filter((t) => t.recurringId === id).map((t) => t.id).sort((a, b) => a - b);
      expect(linked).toEqual(e.linked);
      const view = (p: number | null) => ipc.listRecurring(p).then((all) => all.find((r) => r.saved?.id === id));
      const v = (await view(null))!;
      expect([v.nextDate, v.occurrences, v.previousDate ?? null, v.creditCents ?? 0]).toEqual([e.nextDate, e.occurrences, e.previousDate, e.creditCents]);
      for (const p of e.shownFor) expect(await view(p), `shown for ${p}`).toBeDefined();
      for (const p of e.hiddenFor) expect(await view(p), `hidden for ${p}`).toBeUndefined();
    });
  }

  it('17. refuses a once bill without a due date and an end before the first payment', async () => {
    const ipc = seed();
    const once = fixture.bills[0].rule as NewRecurring;
    await expect(ipc.createRecurring({ ...once, dueOn: null })).rejects.toThrow('a one-time bill needs a due date');
    const laptop = fixture.bills[1].rule as NewRecurring;
    await expect(ipc.createRecurring({ ...laptop, endsOn: '2026-11-01' })).rejects.toThrow("the last payment can't be before the first");
  });

  it('a once bill with no start-saving date saves from the day it was added; saving can\'t start after the due date', async () => {
    const ipc = seed();
    const once = fixture.bills[0].rule as NewRecurring;
    const id = await ipc.createRecurring({ ...once, saveFrom: null });
    const saved = (await ipc.listRecurring(null)).find((r) => r.saved?.id === id)!.saved!;
    expect(saved.saveFrom).toBe(saved.createdOn);
    await expect(ipc.createRecurring({ ...once, saveFrom: '2027-05-01' })).rejects.toThrow("saving can't start after the due date");
  });

  it('a paid one-time bill never asks "new price?"; before its payment, Yes makes that charge its one payment', async () => {
    const irs = { ...(fixture.bills[0].rule as NewRecurring), saveFrom: '2027-04-01' };
    const charge = (id: number, postedOn: string, amountCents: number): Transaction => ({
      id, profileId: 1, sourceId: 1, postedOn, description: 'IRS USATAXPYMT', merchant: 'irs usataxpymt', amountCents, currency: 'USD',
      categoryId: null, categoryLocked: false, reviewed: false, notes: null, refundOf: null, txType: 'regular',
    });
    const paid = createMemoryIpc({ settings: { recurrings_seeded: '1' }, transactions: [charge(1, '2027-04-10', -120000), charge(2, '2027-04-14', -150000)] });
    await paid.createRecurring(irs);
    expect(await paid.priceChecks()).toEqual([]);

    // As in Rust: the payment arrives after the bill is saved, with an import, which asks about its price.
    const unpaid = createMemoryIpc({ settings: { recurrings_seeded: '1' }, transactions: [] });
    const id = await unpaid.createRecurring(irs);
    const csv = 'Transaction Date,Description,Amount\n2027-04-10,IRS USATAXPYMT,-1500.00\n';
    await unpaid.importCsvText(1, 'checking.csv', csv, { kind: 'existing', sourceId: 1, remember: false }, { review: 'never' });
    const [check] = await unpaid.priceChecks();
    await unpaid.answerPriceCheck(check.id, 'new_price');
    const bill = (await unpaid.listRecurring(null)).find((r) => r.saved?.id === id)!;
    expect([bill.occurrences, bill.saved?.dayOfMonth]).toEqual([1, null]);
  });

  it('a plan that says "8 OF 12" ends with its last payment, as in Rust', async () => {
    const plan = (id: number, postedOn: string, n: number): Transaction => ({
      id, profileId: 1, sourceId: 1, postedOn, description: `MONTHLY INSTALLMENTS (${n} OF 12)`, merchant: 'monthly installments', amountCents: -24783,
      currency: 'USD', categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'regular',
    });
    const ipc = createMemoryIpc({ settings: { recurrings_seeded: '1' }, transactions: [plan(1, '2026-09-30', 7), plan(2, '2026-10-31', 8)] });
    const id = await ipc.createRecurring({ name: 'Apple Card installments', categoryId: null, matchKind: 'contains', pattern: 'monthly installments', minCents: 20000, maxCents: 30000, frequency: 'monthly', dayOfMonth: null });
    expect((await ipc.listRecurring(null)).find((r) => r.saved?.id === id)?.saved?.endsOn).toBe('2027-02-28');
  });

  it('a charge that says "N OF M" becomes a bill on its own, as in Rust', async () => {
    const t = (id: number, postedOn: string, description: string, amountCents: number): Transaction => ({
      id, profileId: 1, sourceId: 1, postedOn, description, merchant: description.toLowerCase().replace(/\s*\(\d+ of \d+\)/, ''), amountCents,
      currency: 'USD', categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'regular',
    });
    // On first open (as after an import in the app), with nothing else to detect.
    const ipc = createMemoryIpc({ transactions: [t(1, '2026-10-31', 'MONTHLY INSTALLMENTS (8 OF 12)', -24783), t(2, '2026-10-12', 'STORE 12 OF MAIN ST', -2000)] });
    const bills = await ipc.listRecurring(null);
    expect(bills).toHaveLength(1);
    expect(bills[0].saved).toMatchObject({ frequency: 'monthly', endsOn: '2027-02-28', dayOfMonth: 31 });
    expect(bills[0].occurrences).toBe(1);
  });

  it('each payment plan is its own bill, even when every plan is written the same way (as in Rust)', async () => {
    const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const txs: Transaction[] = [];
    const plan = (y: number, startMonth: number, from: number, to: number) => {
      for (let n = from; n <= to; n++) {
        const total = startMonth - 1 + (n - 1);
        txs.push({
          id: txs.length + 1, profileId: 1, sourceId: 1, postedOn: monthEnd(y + Math.floor(total / 12), (total % 12) + 1), description: `MONTHLY INSTALLMENTS (${n} OF 12)`,
          merchant: 'monthly installments', amountCents: -24783, currency: 'USD', categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'regular',
        });
      }
    };
    plan(2024, 1, 1, 12);
    plan(2025, 3, 1, 8);
    const ipc = createMemoryIpc({ transactions: txs });
    const bills = (await ipc.listRecurring(null)).filter((r) => r.merchant === 'monthly installments');
    expect(bills.map((b) => [b.saved?.endsOn, b.occurrences]).sort()).toEqual([['2024-12-31', 12], ['2026-02-28', 8]]);
  });

  it('the last payment at a different amount and a count that jumps ahead stay in their plan (as in Rust)', async () => {
    const t = (id: number, postedOn: string, n: number, m: number, cents: number): Transaction => ({
      id, profileId: 1, sourceId: 1, postedOn, description: `MONTHLY INSTALLMENTS (${n} OF ${m})`, merchant: 'monthly installments', amountCents: -cents,
      currency: 'USD', categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'regular',
    });
    const ipc = createMemoryIpc({
      transactions: [
        t(1, '2024-11-30', 21, 24, 3454), t(2, '2024-12-31', 22, 24, 3454), t(3, '2025-01-31', 23, 24, 3454), t(4, '2025-02-28', 24, 24, 3073),
        t(5, '2026-01-31', 3, 24, 4870), t(6, '2026-02-28', 4, 24, 4870), t(7, '2026-03-31', 22, 24, 4870),
      ],
    });
    const bills = await ipc.listRecurring(null);
    expect(bills.map((b) => [b.occurrences, b.saved?.endsOn]).sort()).toEqual([[3, '2026-05-31'], [4, '2025-02-28']]);
  });
});
