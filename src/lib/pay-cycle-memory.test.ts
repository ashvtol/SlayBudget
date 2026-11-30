import { describe, expect, it } from 'vitest';
import { createMemoryIpc } from './ipc';
import type { Category, Transaction } from './types';

// Mirrors crates/core/tests/pay_cycle_test.rs for the in-memory IPC (tests and the browser preview).
let id = 1;
const groceries: Category = { id: 50, groupId: 1, name: 'Groceries', emoji: null, color: null, budgetCents: 45000, excluded: false, kind: 'expense', sortOrder: 0, archived: false };
const spend = (postedOn: string, cents: number, over: Partial<Transaction> = {}): Transaction => ({
  id: id++, profileId: 1, sourceId: 1, postedOn, description: `WHOLE FOODS ${id}`, merchant: 'whole foods', amountCents: -cents, currency: 'USD',
  categoryId: 50, categoryLocked: false, reviewed: true, notes: null, refundOf: null, ...over,
});
async function setup(rows: Transaction[], start: string | null = '15') {
  const ipc = createMemoryIpc({ transactions: rows, categories: [groceries] });
  if (start) await ipc.setSetting('month_start_day', start);
  return ipc;
}

describe('memory IPC on a pay cycle (Month starts on the 15th)', () => {
  it('budget status counts from payday, with what bills charged', async () => {
    const ipc = await setup([spend('2026-11-10', 30000), spend('2026-11-16', 10000), spend('2026-11-17', 4000, { recurringId: 9 }), spend('2026-10-17', 4000, { recurringId: 9 })]);
    const g = (await ipc.analyticsBudgets(null, '2026-11-20')).find((b) => b.categoryId === 50)!;
    expect(g.spentCents).toBe(14000);
    expect(g.projectedCents).toBe(70000);
    expect(g.billCents).toBe(4000);
  });

  it('starting on the 1st is the calendar month', async () => {
    const ipc = await setup([spend('2026-11-10', 30000), spend('2026-11-16', 10000)], null);
    expect((await ipc.analyticsBudgets(null, '2026-11-20')).find((b) => b.categoryId === 50)!.spentCents).toBe(40000);
  });

  it('over budget counts only this cycle', async () => {
    const ipc = await setup([spend('2026-11-10', 30000), spend('2026-11-16', 20000), spend('2026-11-18', 30000)]);
    await ipc.notificationsRefresh('2026-11-01', true); // the first look is a baseline, as in Rust
    const over = (await ipc.notificationsRefresh('2026-11-19', false)).filter((n) => n.key.startsWith('over:'));
    expect(over).toHaveLength(1);
    expect(over[0]).toMatchObject({ key: 'over:50:2026-11', body: '$500.00 of $450.00 spent in November' });
  });

  it('the recap comes on the cycle\'s first days, for the cycle before', async () => {
    const ipc = await setup([spend('2026-10-20', 10000), spend('2026-11-10', 20000), spend('2026-11-15', 99900)]);
    expect((await ipc.notificationsRefresh('2026-11-02', false)).filter((n) => n.kind === 'monthlyRecap')).toEqual([]);
    const recap = (await ipc.notificationsRefresh('2026-11-16', false)).filter((n) => n.kind === 'monthlyRecap');
    expect(recap).toHaveLength(1);
    expect(recap[0]).toMatchObject({
      key: 'recap:2026-10',
      title: 'Your October recap',
      body: 'Spent $300.00 of $450.00 budgeted ($150.00 under). Top category: Groceries.',
    });
  });
});
