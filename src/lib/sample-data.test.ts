import { describe, expect, it } from 'vitest';
import { sampleSeed } from './sample-data';
import { createMemoryIpc } from './ipc';
import { displayName } from '@/features/analytics/recurrings-model';

const TODAY = new Date(2026, 10, 21); // Nov 21, 2026

describe('sampleSeed', () => {
  const seed = sampleSeed(TODAY);
  const txs = seed.transactions ?? [];
  const catIds = new Set((seed.categories ?? []).map((c) => c.id));
  const groupIds = new Set((seed.groups ?? []).map((g) => g.id));
  const sourceIds = new Set((seed.sources ?? []).map((s) => s.id));

  it('is deterministic for a given day', () => {
    expect(sampleSeed(TODAY)).toEqual(seed);
  });

  it('spans more than a year up to today and never later', () => {
    const days = txs.map((t) => t.postedOn).sort();
    expect(days[0] <= '2025-11-01').toBe(true);
    expect(days[days.length - 1]).toBe('2026-11-21');
    expect(txs.length).toBeGreaterThan(400);
  });

  it('only references categories, groups and sources that exist', () => {
    for (const t of txs) {
      expect(sourceIds.has(t.sourceId)).toBe(true);
      if (t.categoryId != null) expect(catIds.has(t.categoryId)).toBe(true);
    }
    for (const c of seed.categories ?? []) expect(groupIds.has(c.groupId)).toBe(true);
  });

  it('has unique transaction ids and integer cents', () => {
    expect(new Set(txs.map((t) => t.id)).size).toBe(txs.length);
    for (const t of txs) expect(Number.isInteger(t.amountCents)).toBe(true);
  });

  it('leaves recent transactions to review and includes income', () => {
    expect(txs.filter((t) => !t.reviewed).length).toBeGreaterThanOrEqual(5);
    expect(txs.some((t) => t.amountCents > 0)).toBe(true);
  });

  it('has a few Wise transfers to people, without a category, for the payment-app offer', () => {
    const wise = txs.filter((t) => t.merchant === 'wise us inc');
    expect(wise.length).toBeGreaterThanOrEqual(4);
    expect(wise.every((t) => t.categoryId == null && t.amountCents < 0 && t.description.startsWith('WISE US INC TRANSFER TO'))).toBe(true);
    // The possible-duplicate examples stay ordinary card purchases, not these transfers.
    const flagged = new Set((seed.duplicateFlags ?? []).flatMap((f) => [f.txId, f.otherId]));
    expect(txs.filter((t) => flagged.has(t.id)).some((t) => t.merchant === 'wise us inc')).toBe(false);
  });

  it('has monthly recurring bills', () => {
    const rent = txs.filter((t) => t.merchant === 'Rent');
    expect(rent.length).toBeGreaterThanOrEqual(12);
  });

  it("gives each row its category's type, so paychecks are income and card payments transfers", () => {
    const kindOf = new Map((seed.categories ?? []).map((c) => [c.id, c.kind]));
    for (const t of txs) {
      const kind = t.categoryId == null ? 'expense' : kindOf.get(t.categoryId);
      expect(t.txType).toBe(kind === 'income' ? 'income' : kind === 'transfer' ? 'transfer' : 'regular');
    }
  });

  it('has a bill at a new price to ask about (Equinox went from $55 to $89 this month)', async () => {
    const equinox = txs.filter((t) => t.merchant === 'Equinox').sort((a, b) => a.postedOn.localeCompare(b.postedOn));
    expect(equinox.at(-1)!.amountCents).toBe(-8900);
    expect(equinox.at(-2)!.amountCents).toBe(-5500);
    const checks = await createMemoryIpc(sampleSeed(TODAY)).priceChecks();
    expect(checks.map((c) => [c.oldCents, c.newCents, c.direction])).toEqual([[5500, 8900, 'up']]);
  });
});

describe('sample smart categorization', () => {
  it('suggests a category for each uncategorized row, with a reason, and explains a model choice', () => {
    const seed = sampleSeed(new Date(2026, 10, 17));
    // Payment-app transfers (Wise) have nothing to learn from: they stay to categorize by hand.
    const open = seed.transactions!.filter((t) => t.categoryId == null && t.merchant !== 'wise us inc');
    expect(open.length).toBeGreaterThan(0);
    for (const t of open) {
      expect(t.suggestedCategoryId).not.toBeNull();
      expect(t.suggestedReason).toMatch(/^Like \d+ others you put in /);
    }
    const coffee = seed.transactions!.filter((t) => t.merchant === 'Blue Bottle' && t.categorySource === 'model');
    expect(coffee).toHaveLength(1);
    expect(coffee[0].categoryReason).toMatch(/^Like \d+ others you put in Coffee \(Blue Bottle\)$/);
  });
});

describe('sampleSeed starter tags', () => {
  it('22, 23. has the four starter tags, each ignored by "higher than usual", as the app adds them', () => {
    const seed = sampleSeed(new Date(2026, 10, 21));
    const starters = (seed.tags ?? []).filter((t) => ['Trip', 'One-off', 'Gift', 'Reimbursable'].includes(t.name));
    expect(starters.map((t) => t.name)).toEqual(['Trip', 'One-off', 'Gift', 'Reimbursable']);
    expect(JSON.parse(seed.settings?.insights_ignored_tags ?? '[]')).toEqual(starters.map((t) => t.id));
  });
});

describe('sample bills that are spread over the year (set-aside)', () => {
  it('has a yearly bill, a one-time bill and a 12-payment laptop, each as its own bill', async () => {
    const ipc = createMemoryIpc(sampleSeed(TODAY));
    const bills = await ipc.listRecurring(null);
    const by = (name: string) => bills.find((b) => b.saved?.name === name);
    // Its own name, not the merchant cleaned up.
    expect(displayName(by('Amazon Prime')!)).toBe('Amazon Prime');
    expect(by('Amazon Prime')).toMatchObject({ cadence: 'yearly', occurrences: 1, lastDate: '2026-03-18' });
    expect(by('IRS')).toMatchObject({ cadence: 'once', occurrences: 0, nextDate: '2027-03-15' });
    expect(by('IRS')?.saved).toMatchObject({ saveFrom: '2026-09-01' });
    expect(by('Laptop')).toMatchObject({ cadence: 'monthly', occurrences: 4, nextDate: '2026-12-06' });
    expect(by('Laptop')?.saved).toMatchObject({ firstDue: '2026-08-06', endsOn: '2027-07-06' });
    // Detection doesn't make a second bill for charges a saved bill has.
    expect(bills.filter((b) => b.merchant === 'affirm')).toHaveLength(1);
  });
});

describe('sample data: net worth', () => {
  it('has a statement balance, a card set by hand and rolled forward, one account to fill in, a home, a car, a loan paid by a bill and a goal', async () => {
    const today = new Date(2026, 10, 30);
    const ipc = createMemoryIpc(sampleSeed(today));
    const nw = await ipc.netWorth(null, '2026-11-30');
    const by = (name: string) => nw.accounts.find((a) => a.name === name)!;
    expect(by('Citi Checking').balance).toMatchObject({ origin: 'statement' });
    expect(by('Amex Gold').balance).toMatchObject({ origin: 'set' });
    expect(by('Amex Gold').balance!.since).toBeGreaterThan(0);
    expect(by('Citi Costco').balance).toBeNull();
    expect(nw.missingBalances).toBe(1);
    expect(nw.assets.map((a) => a.kind).sort()).toEqual(['home', 'vehicle']);
    const laptop = nw.debts.find((d) => d.name === 'Laptop')!;
    expect(laptop.paidBy).not.toBeNull();
    expect(laptop.balance!.estimate).toBe(true);
    expect((await ipc.listGoals()).map((g) => g.name)).toEqual(['Emergency fund']);
  });
});

describe('sample data: investments', () => {
  it('has a Fidelity account with holdings in two snapshots', async () => {
    const ipc = createMemoryIpc(sampleSeed(new Date(2026, 10, 30)));
    const nw = await ipc.netWorth(null, '2026-11-30');
    const fidelity = nw.accounts.find((a) => a.name === 'Fidelity Individual')!;
    expect(fidelity.investment).toMatchObject({ asOf: '2026-11-28' });
    const snaps = await ipc.accountSnapshots(fidelity.sourceId);
    expect(snaps.map((s) => s.asOf)).toEqual(['2026-10-31', '2026-11-28']);
    expect(snaps[1].holdings.map((h) => h.kind)).toContain('cash');
  });
});
