import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecurringForm } from './recurring-form';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { useProfileStore } from '@/lib/stores/profile-store';

afterEach(() => cleanup());

const initial = { name: 'Netflix', categoryId: null, matchKind: 'merchant' as const, pattern: 'netflix', minCents: 1500, maxCents: 2000, frequency: 'monthly' as const, dayOfMonth: 5 };

describe('RecurringForm amounts', () => {
  it('will not save with an empty or negative amount', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<RecurringForm initial={initial} categories={[]} onSave={onSave} onCancel={() => {}} />);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeEnabled();
    await user.clear(screen.getByLabelText('Minimum amount'));
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Minimum amount'), '-5');
    expect(save).toBeDisabled();
    await user.clear(screen.getByLabelText('Minimum amount'));
    await user.type(screen.getByLabelText('Minimum amount'), '12');
    expect(save).toBeEnabled();
    await user.clear(screen.getByLabelText('Maximum amount'));
    expect(save).toBeDisabled();
  });
});

describe('RecurringForm fields', () => {
  it('gives text boxes and dropdowns the same fixed height', () => {
    render(<RecurringForm initial={initial} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    const fields = [...screen.getAllByRole('textbox'), ...screen.getAllByRole('combobox'), screen.getByRole('button', { name: 'Category' })];
    expect(fields.length).toBeGreaterThanOrEqual(7);
    for (const f of fields) expect(f).toHaveClass('h-[34px]');
  });
});

describe('RecurringForm category', () => {
  it('finds a category by typing and saves it', async () => {
    const { createMemoryIpc, setIpc } = await import('@/lib/ipc');
    setIpc(createMemoryIpc({}));
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    const categories = [
      { id: 7, groupId: 1, name: 'Restaurants', emoji: '🍜', color: null, budgetCents: null, excluded: false, kind: 'expense' as const, sortOrder: 1, archived: false },
      { id: 8, groupId: 1, name: 'Subscriptions', emoji: '📺', color: null, budgetCents: null, excluded: false, kind: 'expense' as const, sortOrder: 2, archived: false },
    ];
    render(<RecurringForm initial={initial} categories={categories} onSave={onSave} onCancel={() => {}} />);
    expect(screen.getByRole('button', { name: 'Category' })).toHaveTextContent('From its transactions');
    await user.click(screen.getByRole('button', { name: 'Category' }));
    await user.type(screen.getByRole('textbox', { name: 'Search categories' }), 's{Enter}');
    expect(screen.getByRole('button', { name: 'Category' })).toHaveTextContent('📺 Subscriptions');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 8 }), []);
  });
});

describe('RecurringForm frequency', () => {
  it('offers bills paid every 2, 3 or 4 years', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<RecurringForm initial={initial} categories={[]} onSave={onSave} onCancel={() => {}} />);
    const frequency = screen.getByRole('combobox', { name: 'Frequency' });
    const options = [...frequency.querySelectorAll('option')].map((o) => o.textContent);
    expect(options).toEqual(['Weekly', 'Every 2 weeks', 'Monthly', 'Quarterly', 'Annually', 'Every 2 years', 'Every 3 years', 'Every 4 years', 'Once']);
    await user.selectOptions(frequency, 'Every 3 years');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ frequency: 'triennial' }), []);
  });
});

describe('RecurringForm duplicates', () => {
  it('warns before saving a new bill with the same rule as one you already have', async () => {
    const user = userEvent.setup();
    setIpc(createMemoryIpc({}));
    await ipc().createRecurring({ ...initial, name: 'Netflix Premium', pattern: 'NETFLIX' });
    render(<RecurringForm initial={initial} categories={[]} preview onSave={async () => {}} onCancel={() => {}} />);
    expect(await screen.findByText('You already have Netflix Premium with this rule. Saving makes a second bill.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.clear(screen.getByLabelText('Match text'));
    await user.type(screen.getByLabelText('Match text'), 'hulu');
    expect(screen.queryByText(/You already have/)).not.toBeInTheDocument();
  });

  it('does not warn when editing a bill', async () => {
    setIpc(createMemoryIpc({}));
    await ipc().createRecurring(initial);
    render(<RecurringForm initial={initial} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/You already have/)).not.toBeInTheDocument();
  });
});

describe('RecurringForm matching transactions', () => {
  const charge = (id: number, postedOn: string) => ({
    id, profileId: 1, sourceId: 1, postedOn, description: 'NETFLIX.COM', merchant: 'netflix', amountCents: -1799, currency: 'USD',
    categoryId: null, categoryLocked: false, reviewed: true, notes: null, refundOf: null,
  });
  const seed = () => {
    setIpc(createMemoryIpc({ transactions: [charge(1, '2026-08-05'), charge(2, '2026-09-05'), charge(3, '2026-10-05')] }));
    return ipc().listRecurring(null).then(async (rs) => {
      for (const r of rs) if (r.saved) await ipc().deleteRecurring(r.saved.id);
    });
  };

  it('lists what it would claim behind an ⓘ, all ticked, and saves leaving out what you untick', async () => {
    await seed();
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<RecurringForm initial={initial} categories={[]} preview onSave={onSave} onCancel={() => {}} />);
    await screen.findByText('Matches 3 transactions');
    await user.click(screen.getByRole('button', { name: 'Show the matching transactions' }));
    expect(screen.getByText('3 of 3 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Include NETFLIX.COM on 2026-09-05' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ pattern: 'netflix' }), [2]);
  });

  it('Select none leaves every match out; Select all brings them back', async () => {
    await seed();
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<RecurringForm initial={initial} categories={[]} preview onSave={onSave} onCancel={() => {}} />);
    await screen.findByText('Matches 3 transactions');
    await user.click(screen.getByRole('button', { name: 'Show the matching transactions' }));
    await user.click(screen.getByRole('button', { name: 'Select none' }));
    expect(screen.getByText('0 of 3 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.anything(), []);
  });

  it('editing a bill shows no list', () => {
    render(<RecurringForm initial={initial} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    expect(screen.queryByText(/^Matches \d+ transaction/)).toBeNull();
  });
});

describe('RecurringForm: one-time bills and installments (set-aside)', () => {
  const blank = { name: 'IRS', categoryId: null, matchKind: 'contains' as const, pattern: 'irs usataxpymt', minCents: 100000, maxCents: 140000, frequency: 'monthly' as const, dayOfMonth: null };

  it('Once shows Due date and Start saving from, hides the day of month, and saves them', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<RecurringForm initial={blank} categories={[]} onSave={onSave} onCancel={() => {}} />);
    await user.selectOptions(screen.getByLabelText('Frequency'), 'once');
    expect(screen.queryByLabelText('Day of month')).toBeNull();
    expect(screen.queryByLabelText('Ends on')).toBeNull();
    // 17. A one-time bill needs a due date.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText('A one-time bill needs a due date.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2027-04-15' } });
    fireEvent.change(screen.getByLabelText('Start saving from'), { target: { value: '2026-11-01' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ frequency: 'once', dueOn: '2027-04-15', saveFrom: '2026-11-01', dayOfMonth: null, endsOn: null }), []);
  });

  it('15. calculates the end date from a number of payments: monthly from Dec 1 × 12 ends Nov 1', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<RecurringForm initial={{ ...blank, name: 'Laptop', pattern: 'affirm', dayOfMonth: 1 }} categories={[]} onSave={onSave} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText('First payment'), { target: { value: '2026-12-01' } });
    await user.type(screen.getByLabelText('Number of payments'), '12');
    expect(screen.getByLabelText('Ends on')).toHaveValue('2027-11-01');
    expect(screen.getByText('12 payments, the last on Nov 1, 2027')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ firstDue: '2026-12-01', endsOn: '2027-11-01', dueOn: null }), []);
  });

  it('15b. quarterly × 4 ends 9 months on', async () => {
    const user = userEvent.setup();
    render(<RecurringForm initial={{ ...blank, frequency: 'quarterly', dayOfMonth: 1 }} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText('First payment'), { target: { value: '2026-12-01' } });
    await user.type(screen.getByLabelText('Number of payments'), '4');
    expect(screen.getByLabelText('Ends on')).toHaveValue('2027-09-01');
  });

  it('17b. an end before the first payment is refused with a clear message', () => {
    render(<RecurringForm initial={{ ...blank, dayOfMonth: 1 }} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText('First payment'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Ends on'), { target: { value: '2026-11-01' } });
    expect(screen.getByText("The last payment can't be before the first.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('20. the match name stays required for a one-time bill', async () => {
    const user = userEvent.setup();
    render(<RecurringForm initial={{ ...blank, frequency: 'once', dueOn: '2027-04-15' }} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    await user.clear(screen.getByLabelText('Match text'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('asks whose bill it is when there are profiles, starting with the one being viewed', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    useProfileStore.setState({
      profiles: [{ id: 1, name: 'Alex', color: '#5b8cff', sortOrder: 0 }, { id: 2, name: 'Sam', color: '#ff8c5b', sortOrder: 1 }],
      activeProfileId: 2,
    });
    render(<RecurringForm initial={blank} categories={[]} onSave={onSave} onCancel={() => {}} />);
    expect(screen.getByLabelText('Profile')).toHaveValue('2');
    await user.selectOptions(screen.getByLabelText('Profile'), '1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ profileId: 1 }), []);
    useProfileStore.setState({ profiles: [], activeProfileId: null });
  });

  it('with one profile there is no Profile field', () => {
    useProfileStore.setState({ profiles: [{ id: 1, name: 'Me', color: '#5b8cff', sortOrder: 0 }], activeProfileId: null });
    render(<RecurringForm initial={blank} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    expect(screen.queryByLabelText('Profile')).toBeNull();
  });

  it('refuses a start-saving date after the due date', async () => {
    const user = userEvent.setup();
    render(<RecurringForm initial={blank} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    await user.selectOptions(screen.getByLabelText('Frequency'), 'once');
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2027-04-15' } });
    fireEvent.change(screen.getByLabelText('Start saving from'), { target: { value: '2027-05-01' } });
    expect(screen.getByText("Saving can't start after the due date.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('a changed first payment clears the number of payments, so the two never disagree', async () => {
    const user = userEvent.setup();
    render(<RecurringForm initial={{ ...blank, dayOfMonth: 1 }} categories={[]} onSave={async () => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText('First payment'), { target: { value: '2026-12-01' } });
    await user.type(screen.getByLabelText('Number of payments'), '12');
    fireEvent.change(screen.getByLabelText('First payment'), { target: { value: '2027-02-01' } });
    expect(screen.getByLabelText('Number of payments')).toHaveValue(null);
  });
});

describe('Modal', () => {
  it('keeps to the window, and whatever it holds scrolls inside it (a long form keeps Save reachable)', async () => {
    const { Modal } = await import('./recurring-form');
    render(
      <Modal label="Long" onClose={() => {}}>
        <p>Lots of fields</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Long' });
    expect(dialog.style.maxHeight).toBe('85vh');
    expect(screen.getByText('Lots of fields').parentElement!.className).toMatch(/overflow-y-auto/);
  });
});
