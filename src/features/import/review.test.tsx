import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryIpc, setIpc } from '@/lib/ipc';
import type { Category, ImportPreview, PreviewRow } from '@/lib/types';
import { ImportReview } from './review';

afterEach(() => cleanup());
beforeEach(() => setIpc(createMemoryIpc({ categories })));

const cat = (id: number, name: string): Category => ({ id, groupId: 1, name, emoji: null, color: null, budgetCents: null, excluded: false, kind: 'expense', sortOrder: id, archived: false });
const categories = [cat(1, 'Coffee'), cat(2, 'Groceries'), cat(3, 'Parking')];
const row = (place: number, description: string, amountCents: number, over: Partial<PreviewRow> = {}): PreviewRow => ({
  place, postedOn: `2026-11-0${place + 1}`, description, merchant: description.toLowerCase(), amountCents, status: 'new', categoryId: null, categorySource: null, suggestedCategoryId: null, duplicateReason: null, duplicateOf: null, ...over,
});
const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  fileHash: 'h', sourceId: null, sourceName: 'Ally Checking', balance: { cents: 841277, on: '2026-10-31' }, first: '2026-11-01', last: '2026-11-09',
  rows: [
    row(0, 'BLUE BOTTLE COFFEE', -650, { categoryId: 1 }),
    row(1, 'TRADER JOES 130', -4177),
    row(2, 'COSTCO WHSE #0123 SEATTLE WA', -14218, { status: 'possibleDuplicate', duplicateReason: 'The same charge, worded differently', duplicateOf: { postedOn: '2026-11-02', description: 'COSTCO WHSE 0123', amountCents: -14218 } }),
    row(3, 'PARKING METER', -200, { status: 'alreadyImported' }),
    row(4, 'PARKING METER', -200, { status: 'alreadyImported' }),
  ],
  ...over,
});
const setup = (p = preview()) => {
  const onImport = vi.fn();
  const onCancel = vi.fn();
  render(<ImportReview fileName="ally-nov.csv" preview={p} categories={categories} onImport={onImport} onCancel={onCancel} />);
  return { onImport, onCancel, review: screen.getByRole('region', { name: 'Review ally-nov.csv' }) };
};

describe('ImportReview', () => {
  it('says which account, the dates and the statement balance', () => {
    const { review } = setup();
    expect(review).toHaveTextContent('Ally Checking');
    expect(review).toHaveTextContent('Nov 1 to Nov 9, 2026');
    expect(review).toHaveTextContent('Balance $8,412.77 on Oct 31');
  });

  it('says what a card owes', () => {
    const { review } = setup(preview({ balance: { cents: -120000, on: '2026-06-15' } }));
    expect(review).toHaveTextContent('You owe $1,200.00 on Jun 15');
  });

  it('6. new rows and possible duplicates start ticked; a duplicate says why and what it looks like', () => {
    const { review } = setup();
    expect(within(review).getByRole('checkbox', { name: 'Import BLUE BOTTLE COFFEE on Nov 1' })).toBeChecked();
    const dup = within(review).getByRole('checkbox', { name: 'Import COSTCO WHSE #0123 SEATTLE WA on Nov 3' });
    expect(dup).toBeChecked();
    const group = within(review).getByRole('group', { name: 'Possible duplicates' });
    expect(group).toHaveTextContent('The same charge, worded differently');
    expect(group).toHaveTextContent('Looks like COSTCO WHSE 0123 · Nov 2 · $142.18');
  });

  it('7. already-imported rows are counted, folded away and never imported', async () => {
    const user = userEvent.setup();
    const { review } = setup();
    const more = within(review).getByRole('button', { name: '2 already imported' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(within(review).getAllByText('PARKING METER')).toHaveLength(2);
    expect(within(review).queryByRole('checkbox', { name: /PARKING METER/ })).not.toBeInTheDocument();
  });

  it('unticking a row and setting a category go with Import; the count follows', async () => {
    const user = userEvent.setup();
    const { review, onImport } = setup();
    expect(within(review).getByRole('button', { name: 'Import 3' })).toBeEnabled();
    await user.click(within(review).getByRole('checkbox', { name: 'Import COSTCO WHSE #0123 SEATTLE WA on Nov 3' }));
    expect(within(review).getByText('2 of 3 to import')).toBeInTheDocument();
    await user.click(within(review).getByRole('button', { name: 'Category for TRADER JOES 130' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Choose category' })).getByRole('button', { name: /Groceries/ }));
    await user.click(within(review).getByRole('button', { name: 'Import 2' }));
    expect(onImport).toHaveBeenCalledWith({ leaveOut: [2], categories: [{ place: 1, categoryId: 2 }] });
  });

  it('a category you set follows to the other rows from that merchant, before you import', async () => {
    const user = userEvent.setup();
    const apple = (place: number, description: string, amountCents: number) => row(place, description, amountCents, { merchant: 'apple.com/bill' });
    const { review, onImport } = setup(preview({
      rows: [apple(0, 'APPLE.COM/BILL ONE APPLE PARK WA', -2157), apple(1, 'APPLE.COM/BILL ONE APPLE PARK CU', -99), apple(2, 'APPLE.COM/BILL ONE APPLE PARK TX', -2157), row(3, 'TRADER JOES 130', -4177)],
    }));
    await user.click(within(review).getByRole('button', { name: 'Category for APPLE.COM/BILL ONE APPLE PARK WA' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Choose category' })).getByRole('button', { name: /Parking/ }));
    expect(within(review).getByRole('button', { name: 'Category for APPLE.COM/BILL ONE APPLE PARK TX' })).toHaveTextContent('Parking');
    expect(within(review).getByRole('button', { name: 'Category for APPLE.COM/BILL ONE APPLE PARK CU' })).toHaveTextContent('Parking');
    expect(within(review).getByRole('button', { name: 'Category for TRADER JOES 130' })).not.toHaveTextContent('Parking');
    expect(within(review).getByText('2 more like it follow')).toBeInTheDocument();
    // The $0.99 one is something else: it and its look-alikes take that instead.
    await user.click(within(review).getByRole('button', { name: 'Category for APPLE.COM/BILL ONE APPLE PARK CU' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Choose category' })).getByRole('button', { name: /Coffee/ }));
    expect(within(review).getByRole('button', { name: 'Category for APPLE.COM/BILL ONE APPLE PARK TX' })).toHaveTextContent('Parking');
    await user.click(within(review).getByRole('button', { name: 'Import 4' }));
    expect(onImport).toHaveBeenCalledWith({
      leaveOut: [],
      categories: expect.arrayContaining([{ place: 0, categoryId: 3 }, { place: 1, categoryId: 1 }, { place: 2, categoryId: 3 }]),
    });
  });

  it('lists the rows that follow, like Transactions: untick one or choose Only this one', async () => {
    const user = userEvent.setup();
    const ach = (place: number, cents: number) => row(place, `ACH DEPOSIT ${place}`, cents, { merchant: 'ach deposit internet transfer' });
    const { review, onImport } = setup(preview({ rows: [ach(0, 24783), ach(1, 154360), ach(2, 24783), row(3, 'TRADER JOES 130', -4177)] }));
    await user.click(within(review).getByRole('button', { name: 'Category for ACH DEPOSIT 0' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Choose category' })).getByRole('button', { name: /Parking/ }));
    const note = within(review).getByRole('status', { name: 'Rows that follow' });
    expect(note).toHaveTextContent('Also in Parking: 2 other ACH DEPOSIT 0 rows');
    await user.click(within(note).getByRole('button', { name: 'Show the rows that follow' }));
    const one = within(note).getByRole('checkbox', { name: 'ACH DEPOSIT 1 on Nov 2' });
    expect(one).toBeChecked();
    await user.click(one);
    expect(within(review).getByRole('button', { name: 'Category for ACH DEPOSIT 1' })).not.toHaveTextContent('Parking');
    expect(within(review).getByRole('button', { name: 'Category for ACH DEPOSIT 2' })).toHaveTextContent('Parking');
    await user.click(within(note).getByRole('button', { name: 'Only this one' }));
    expect(within(review).getByRole('button', { name: 'Category for ACH DEPOSIT 2' })).not.toHaveTextContent('Parking');
    await user.click(within(review).getByRole('button', { name: 'Import 4' }));
    expect(onImport).toHaveBeenCalledWith({ leaveOut: [], categories: [{ place: 0, categoryId: 3 }] });
  });

  it('8. a file with nothing new says so and Import is off', () => {
    const { review } = setup(preview({ rows: [row(0, 'PARKING METER', -200, { status: 'alreadyImported' })] }));
    expect(review).toHaveTextContent('Nothing new in this file');
    expect(within(review).getByRole('button', { name: 'Import 0' })).toBeDisabled();
  });

  it('9. unticking everything turns Import off; Cancel imports nothing', async () => {
    const user = userEvent.setup();
    const { review, onCancel, onImport } = setup();
    for (const box of within(review).getAllByRole('checkbox')) await user.click(box);
    expect(within(review).getByRole('button', { name: 'Import 0' })).toBeDisabled();
    await user.click(within(review).getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
    expect(onImport).not.toHaveBeenCalled();
  });

  it('18. ticking moves nothing: every row stays, the same height', async () => {
    const user = userEvent.setup();
    const { review } = setup();
    const rows = () => within(review).getAllByRole('checkbox').map((b) => b.closest('li')!);
    const before = rows().map((r) => r.className);
    await user.click(within(review).getByRole('checkbox', { name: 'Import TRADER JOES 130 on Nov 2' }));
    expect(rows().map((r) => r.className)).toEqual(before);
    expect(before.every((c) => /\bh-\[/.test(c))).toBe(true);
  });
});
