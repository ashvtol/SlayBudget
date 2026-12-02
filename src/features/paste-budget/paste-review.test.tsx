import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { setFormatAmountsHidden } from '@/lib/format';
import { PasteReview } from './paste-review';

afterEach(() => {
  cleanup();
  setFormatAmountsHidden(false);
});

async function open(onDone: (n: number) => void = () => {}) {
  setIpc(createMemoryIpc({ transactions: [] }));
  useAnalyticsStore.setState({ today: '2026-12-02' });
  render(<PasteReview open onClose={() => {}} onDone={onDone} />);
  const box = await screen.findByRole('textbox', { name: 'Your list' });
  return box;
}
const rowFor = (name: string) => screen.getByRole('listitem', { name: new RegExp(`^${name}`) });

describe('Paste a list: review, then Add', () => {
  it('shows what each line becomes, saves the ticked ones in one step, and one undo takes it all back', async () => {
    let added = 0;
    const box = await open((n) => (added = n));
    fireEvent.change(box, { target: { value: 'Groceries 450\nGym 30\nCar insurance 600 yearly\nbuy a car someday' } });

    expect(within(rowFor('Groceries')).getByText(/Budget/)).toBeInTheDocument();
    expect(rowFor('Groceries')).toHaveTextContent('Groceries (yours; was $600.00)');
    expect(rowFor('Gym')).toHaveTextContent('New category "Gym"');
    expect(within(rowFor('Gym')).getByRole('combobox', { name: 'Group for Gym' })).toHaveValue('1'); // no similar category and no Other group: the first group
    expect(rowFor('Car insurance')).toHaveTextContent('Bill');
    expect(rowFor('buy a car someday')).toHaveTextContent("Couldn't read");
    expect(within(rowFor('buy a car someday')).getByRole('checkbox')).not.toBeChecked();

    // Untick Gym.
    fireEvent.click(within(rowFor('Gym')).getByRole('checkbox'));
    const add = screen.getByRole('button', { name: 'Add 2 items' });
    fireEvent.click(add);
    await waitFor(() => expect(added).toBe(2));

    const cats = await ipc().listCategories();
    expect(cats.find((c) => c.name === 'Groceries')!.budgetCents).toBe(45000);
    expect(cats.some((c) => c.name === 'Gym')).toBe(false);
    expect((await ipc().listRecurring(null)).some((r) => r.saved?.name === 'Car insurance')).toBe(true);

    expect(await ipc().undo()).toBe('Paste a List');
    expect((await ipc().listCategories()).find((c) => c.name === 'Groceries')!.budgetCents).toBe(60000);
    expect((await ipc().listRecurring(null)).some((r) => r.saved?.name === 'Car insurance')).toBe(false);
  });

  it('switch a line between Budget and Bill; a new category can go in another group or be one of yours', async () => {
    const box = await open();
    fireEvent.change(box, { target: { value: 'Gym 30' } });
    const gym = () => rowFor('Gym');
    fireEvent.change(within(gym()).getByRole('combobox', { name: 'Category for Gym' }), { target: { value: '10' } });
    expect(gym()).toHaveTextContent('Groceries');
    fireEvent.click(within(gym()).getByRole('radio', { name: 'Bill' }));
    expect(within(gym()).getByRole('radio', { name: 'Bill' })).toBeChecked();
  });

  it('Add is off with nothing ticked; Hide amounts hides the amounts', async () => {
    const box = await open();
    setFormatAmountsHidden(true);
    fireEvent.change(box, { target: { value: 'Groceries 450' } });
    expect(rowFor('Groceries')).toHaveTextContent('•••');
    fireEvent.click(within(rowFor('Groceries')).getByRole('checkbox'));
    expect(screen.getByRole('button', { name: 'Add 0 items' })).toBeDisabled();
    await act(async () => {});
  });
});
