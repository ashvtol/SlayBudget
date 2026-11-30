import { describe, expect, it } from 'vitest';
import { createMemoryIpc } from './ipc';
import type { AccountChoice, Category } from './types';

// The memory IPC's importer is a simple CSV one (for tests and the web preview); its review follows the same rules as
// crates/core/src/import/review.rs.
const cat = (id: number, name: string): Category => ({ id, groupId: 1, name, emoji: null, color: null, budgetCents: null, excluded: false, kind: 'expense', sortOrder: id, archived: false });
const csv = (rows: [string, string, string][]) => ['Date,Description,Amount', ...rows.map((r) => r.join(','))].join('\n');
const FIRST: [string, string, string][] = [
  ['2026-11-02', 'BLUE BOTTLE COFFEE', '-6.50'],
  ['2026-11-03', 'TRADER JOES 130', '-41.77'],
  ['2026-11-05', 'TRADER JOES 130', '-12.10'],
  ['2026-11-09', 'PARKING METER', '-2.00'],
  ['2026-11-09', 'PARKING METER', '-2.00'],
];
const newCard: AccountChoice = { kind: 'new', account: { name: 'Ally Card', institution: null, accountType: 'card', color: null, defaultTagId: null }, remember: true };

describe('memory IPC import review', () => {
  it('a new account is reviewed and the preview saves nothing', async () => {
    const ipc = createMemoryIpc({ transactions: [] });
    const r = await ipc.importCsvText(1, 'Statements/Ally/nov.csv', csv(FIRST), newCard);
    expect(r.needsReview?.rows.map((x) => [x.place, x.status])).toEqual([[0, 'new'], [1, 'new'], [2, 'new'], [3, 'new'], [4, 'new']]);
    expect(r.needsReview?.sourceId).toBeNull();
    expect([r.needsReview?.first, r.needsReview?.last]).toEqual(['2026-11-02', '2026-11-09']);
    expect(await ipc.listTransactions({})).toEqual([]);
    expect((await ipc.listSources()).some((s) => s.name === 'Ally Card')).toBe(false);
    expect(await ipc.listImports()).toEqual([]);
  });

  it('import with choices: rows left out are not saved, a set category is yours and the merchant follows', async () => {
    const ipc = createMemoryIpc({ transactions: [], categories: [cat(7, 'Groceries')] });
    const text = csv(FIRST);
    const p = (await ipc.importCsvText(1, 'nov.csv', text, newCard)).needsReview!;
    const r = await ipc.importCsvText(1, 'nov.csv', text, newCard, { reviewedHash: p.fileHash, leaveOut: [4, 0], categories: [{ place: 1, categoryId: 7 }] });
    expect(r.needsReview ?? null).toBeNull();
    expect(r.inserted).toBe(3);
    const rows = await ipc.listTransactions({});
    expect(rows.filter((t) => t.description === 'PARKING METER')).toHaveLength(1);
    expect(rows.filter((t) => t.description === 'TRADER JOES 130').map((t) => t.categoryId)).toEqual([7, 7]);
  });

  it('a known account goes straight in; Review every import or Always reviews it; Never never does', async () => {
    const ipc = createMemoryIpc({ transactions: [] });
    const first = await ipc.importCsvText(1, 'nov.csv', csv(FIRST), newCard, { review: 'never' });
    const known: AccountChoice = { kind: 'existing', sourceId: first.sourceId!, remember: true };
    const dec = csv([['2026-12-01', 'UBER TRIP', '-12.00']]);
    // Picked just now: reviewed.
    expect((await ipc.importCsvText(1, 'dec.csv', dec, known)).needsReview).toBeTruthy();
    await ipc.setSetting('import_review_all', '1');
    expect((await ipc.importCsvText(1, 'dec.csv', dec, known, { review: 'never' })).inserted).toBe(1);
  });

  it('already-imported rows show as such; a changed file is reviewed again', async () => {
    const ipc = createMemoryIpc({ transactions: [] });
    const first = await ipc.importCsvText(1, 'nov.csv', csv(FIRST.slice(0, 2)), newCard, { review: 'never' });
    const known: AccountChoice = { kind: 'existing', sourceId: first.sourceId!, remember: true };
    const p = (await ipc.importCsvText(1, 'nov2.csv', csv(FIRST), known)).needsReview!;
    expect(p.rows.map((x) => x.status)).toEqual(['alreadyImported', 'alreadyImported', 'new', 'new', 'new']);
    const r = await ipc.importCsvText(1, 'nov2.csv', csv(FIRST.slice(0, 4)), known, { reviewedHash: p.fileHash });
    expect(r.needsReview).toBeTruthy();
    expect(r.inserted).toBe(0);
  });
});

describe('memory IPC statement balance', () => {
  it('reads a Balance column like the app: the day’s last transaction, either file order', async () => {
    const ipc = createMemoryIpc({ transactions: [] });
    const oldest = 'Date,Description,Amount,Balance\n2026-11-01,PAY,100.00,1100.00\n2026-11-02,TEA,-4.00,1096.00\n2026-11-02,BUS,-2.50,1093.50';
    expect((await ipc.importCsvText(1, 'a.csv', oldest, newCard)).needsReview?.balance).toEqual({ cents: 109350, on: '2026-11-02' });
    const newest = 'Date,Description,Amount,Balance\n2026-11-02,BUS,-2.50,1093.50\n2026-11-02,TEA,-4.00,1096.00\n2026-11-01,PAY,100.00,1100.00';
    expect((await ipc.importCsvText(1, 'b.csv', newest, newCard)).needsReview?.balance).toEqual({ cents: 109350, on: '2026-11-02' });
    expect((await ipc.importCsvText(1, 'c.csv', csv(FIRST), newCard)).needsReview?.balance).toBeNull();
  });
});
