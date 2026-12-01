import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import type { Category, Transaction } from '@/lib/types';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { MoneyHabits } from './money-habits';
import { useHabitsStore } from './habits-store';

afterEach(() => cleanup());

const cat = (id: number, name: string, extra: Partial<Category> = {}): Category => ({
  id, groupId: 1, name, emoji: null, color: null, budgetCents: null, excluded: false, kind: 'expense', sortOrder: id, archived: false, ...extra,
});
let nextId = 1;
const tx = (postedOn: string, amountCents: number, categoryId: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: nextId++, profileId: 1, sourceId: 1, postedOn, description: 'X', merchant: 'x', amountCents, currency: 'USD',
  categoryId, categoryLocked: false, reviewed: true, notes: null, refundOf: null, txType: 'regular', ...extra,
});

beforeEach(() => {
  // Restaurants is usually $700 a month; this November it's $700 plus a $900 dinner tagged Trip.
  const rows: Transaction[] = [];
  for (let i = 0; i < 6; i++) {
    const m = new Date(Date.UTC(2026, 5 + i, 1)).toISOString().slice(0, 7);
    rows.push(tx(`${m}-01`, 620000, 4, { txType: 'income' }), tx(`${m}-02`, -200000, 1), tx(`${m}-05`, -70000, 2));
  }
  rows.push(tx('2026-11-10', -90000, 2, { tagIds: [5] }));
  setIpc(createMemoryIpc({
    categories: [cat(1, 'Rent', { essential: true }), cat(2, 'Restaurants'), cat(4, 'Salary', { kind: 'income' })],
    transactions: rows,
    tags: [{ id: 5, name: 'Trip', color: '#4F8EF7' }],
  }));
  useProfileStore.setState({ activeProfileId: null });
  useAnalyticsStore.setState({ today: '2026-11-21' });
  useHabitsStore.setState(useHabitsStore.getInitialState());
});

const tips = () => screen.findByRole('region', { name: 'Tips for you' });
/** What to watch, opened (it starts folded: one line and a Choose button). */
async function watch() {
  const w = await screen.findByRole('region', { name: 'What to watch' });
  const choose = within(w).getByRole('button', { name: /^(Choose|Done)/ });
  if (choose.getAttribute('aria-expanded') === 'false') fireEvent.click(choose);
  return w;
}

describe('What to watch', () => {
  it('starts folded: a summary line and Choose, no switches until opened', async () => {
    render(<MoneyHabits />);
    const w = await screen.findByRole('region', { name: 'What to watch' });
    await waitFor(() => expect(w).toHaveTextContent(/Watching all \d+ categories/));
    expect(within(w).queryByRole('switch')).toBeNull();
    const choose = within(w).getByRole('button', { name: /^Choose/ });
    expect(choose).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(choose);
    expect(await within(w).findByRole('switch', { name: 'Watch Restaurants' })).toBeChecked();
  });

  it('lists every spending category, all watched, and every tag, none ignored', async () => {
    render(<MoneyHabits />);
    const w = await watch();
    expect(await within(w).findByRole('switch', { name: 'Watch Restaurants' })).toBeChecked();
    expect(within(w).getByRole('switch', { name: 'Watch Rent' })).toBeChecked();
    expect(within(w).queryByRole('switch', { name: 'Watch Salary' })).not.toBeInTheDocument();
    expect(within(w).getByRole('switch', { name: 'Ignore Trip' })).not.toBeChecked();
  });

  it('a starter tag says what it is for', async () => {
    setIpc(createMemoryIpc({ categories: [cat(2, 'Restaurants')], transactions: [tx('2026-10-02', -3000, 2)], tags: [{ id: 7, name: 'Trip', color: '#4F8EF7' }, { id: 8, name: 'Work', color: '#4F8EF7' }] }));
    render(<MoneyHabits />);
    const w = await watch();
    await within(w).findByRole('switch', { name: 'Ignore Trip' });
    expect(w).toHaveTextContent('Flights, hotels and meals on a vacation');
  });

  it('18. a category switched off gets no higher-than-usual card; on again brings it back', async () => {
    const user = userEvent.setup();
    render(<MoneyHabits />);
    const t = await tips();
    await within(t).findByRole('article', { name: 'Restaurants is higher than usual' });
    await user.click(within(await watch()).getByRole('switch', { name: 'Watch Restaurants' }));
    await waitFor(() => expect(within(t).queryByRole('article', { name: 'Restaurants is higher than usual' })).not.toBeInTheDocument());
    expect(await ipc().getSetting('insights_unwatched_categories')).toBe('[2]');
    await user.click(within(await watch()).getByRole('switch', { name: 'Watch Restaurants' }));
    await within(t).findByRole('article', { name: 'Restaurants is higher than usual' });
  });

  it('19. ignoring a tag leaves its transactions out: the Trip dinner no longer makes November unusual', async () => {
    const user = userEvent.setup();
    render(<MoneyHabits />);
    const t = await tips();
    await within(t).findByRole('article', { name: 'Restaurants is higher than usual' });
    await user.click(within(await watch()).getByRole('switch', { name: 'Ignore Trip' }));
    await waitFor(() => expect(within(t).queryByRole('article', { name: 'Restaurants is higher than usual' })).not.toBeInTheDocument());
    expect(await ipc().getSetting('insights_ignored_tags')).toBe('[5]');
  });

  it('20. "Stop watching" in the why switches the category off; Undo brings it back', async () => {
    const user = userEvent.setup();
    render(<MoneyHabits />);
    const t = await tips();
    const card = await within(t).findByRole('article', { name: 'Restaurants is higher than usual' });
    await user.click(within(card).getByRole('button', { name: 'Why am I seeing this?' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Why am I seeing this?' })).getByRole('button', { name: 'Stop watching Restaurants' }));
    await waitFor(() => expect(within(t).queryByRole('article', { name: 'Restaurants is higher than usual' })).not.toBeInTheDocument());
    expect(within(await watch()).getByRole('switch', { name: 'Watch Restaurants' })).not.toBeChecked();
    expect(within(t).getByText('Stopped watching Restaurants.')).toBeInTheDocument();
    await user.click(within(t).getByRole('button', { name: 'Undo' }));
    await within(t).findByRole('article', { name: 'Restaurants is higher than usual' });
    expect(within(await watch()).getByRole('switch', { name: 'Watch Restaurants' })).toBeChecked();
  });
});
