import { describe, expect, it } from 'vitest';
import { createMemoryIpc } from './ipc';

describe('coverBudgets (memory)', () => {
  it('changes budgets this month, total and all, as one undo step with its own name', async () => {
    const ipc = createMemoryIpc();
    const cats = await ipc.listCategories();
    const food = cats.find((c) => c.name === 'Groceries')!.id;
    await ipc.setBudget(food, null, 40000);
    await ipc.coverBudgets('Cover Groceries from savings', [{ categoryId: food, amountCents: 48000 }], 'thisMonth', '2026-11');
    const plan = await ipc.getBudgetPlan();
    expect(plan.months).toContainEqual({ categoryId: food, month: '2026-11', amountCents: 48000 });
    expect((await ipc.undoState()).undo).toBe('Cover Groceries from savings');
    await ipc.undo();
    expect((await ipc.getBudgetPlan()).months.some((m) => m.categoryId === food && m.month === '2026-11')).toBe(false);
  });

  it('from now on sets the default and clears later overrides', async () => {
    const ipc = createMemoryIpc();
    const food = (await ipc.listCategories()).find((c) => c.name === 'Groceries')!.id;
    await ipc.setBudget(food, '2026-12', 1000);
    await ipc.coverBudgets('Set Groceries Budget to $520', [{ categoryId: food, amountCents: 52000 }], 'fromNowOn', '2026-11');
    expect((await ipc.listCategories()).find((c) => c.id === food)!.budgetCents).toBe(52000);
    expect((await ipc.getBudgetPlan()).months.some((m) => m.categoryId === food && m.month === '2026-12')).toBe(false);
  });

  it('refuses a bad amount and changes nothing', async () => {
    const ipc = createMemoryIpc();
    const food = (await ipc.listCategories()).find((c) => c.name === 'Groceries')!.id;
    await expect(ipc.coverBudgets('X', [{ categoryId: food, amountCents: -1 }], 'thisMonth', '2026-11')).rejects.toThrow();
    expect((await ipc.getBudgetPlan()).months).toEqual([]);
  });
});
