import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { useNavStore } from '@/lib/stores/nav-store';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import type { Transaction } from '@/lib/types';
import { useChecklistStore, trackCheckInVisits, markLookedBack } from './checklist-store';

const tx = (id: number, postedOn: string, amountCents: number, categoryId: number | null, reviewed = true): Transaction => ({
  id, profileId: 1, sourceId: 1, postedOn, description: 'X', merchant: 'x', amountCents, currency: 'USD', categoryId, categoryLocked: false, reviewed, notes: null, refundOf: null,
});

beforeEach(() => {
  useChecklistStore.setState({ card: null });
  useAnalyticsStore.setState({ today: '2026-12-02' });
});

describe('Get started and This month, from the data', () => {
  it('a fresh install shows Get started at 0 of 5', async () => {
    // A real install starts with categories but no budgets.
    setIpc(createMemoryIpc({ transactions: [], sources: [], categories: [] }));
    await act(() => useChecklistStore.getState().load(null, '2026-12-10'));
    const card = useChecklistStore.getState().card!;
    expect([card.kind, card.done, card.total]).toEqual(['start', 0, 5]);
  });

  it('counts to review, last month in Other, and remembers the screens opened this month', async () => {
    setIpc(
      createMemoryIpc({
        settings: { 'checklist.start_hidden': '1' },
        transactions: [tx(1, '2026-11-05', -2000, null), tx(2, '2026-11-06', -3000, null), tx(3, '2026-12-01', -500, null, false)],
      }),
    );
    const off = trackCheckInVisits();
    await act(() => useChecklistStore.getState().load(null, '2026-12-02'));
    let card = useChecklistStore.getState().card!;
    expect(card.kind).toBe('month');
    expect(card.steps.find((s) => s.id === 'review')).toMatchObject({ count: '1', done: false });
    expect(card.steps.find((s) => s.id === 'other')).toMatchObject({ count: '2', done: false });
    act(() => useNavStore.getState().go('cashflow'));
    await act(async () => {});
    await act(() => markLookedBack());
    act(() => useNavStore.getState().go('categories'));
    await act(async () => {});
    await act(() => useChecklistStore.getState().load(null, '2026-12-02'));
    card = useChecklistStore.getState().card!;
    expect(card.steps.find((s) => s.id === 'look-back')!.done).toBe(true);
    expect(card.steps.find((s) => s.id === 'budgets-month')!.done).toBe(true);
    off();
  });

  it('Hide (Get started) is for good; Hide for this month is for this month', async () => {
    setIpc(createMemoryIpc({ transactions: [] }));
    await act(() => useChecklistStore.getState().load(null, '2026-12-10'));
    await act(() => useChecklistStore.getState().hide());
    expect(await ipc().getSetting('checklist.start_hidden')).toBe('1');
    expect(useChecklistStore.getState().card).toBeNull();
    await act(() => useChecklistStore.getState().load(null, '2026-12-02'));
    expect(useChecklistStore.getState().card?.kind).toBe('month');
    await act(() => useChecklistStore.getState().hide());
    expect(await ipc().getSetting('checklist.month_hidden')).toBe('2026-12');
    expect(useChecklistStore.getState().card).toBeNull();
  });

  it('"Monthly check-in" off in Settings: no check-in', async () => {
    setIpc(createMemoryIpc({ transactions: [], settings: { 'checklist.start_hidden': '1', 'checklist.monthly': '0' } }));
    await act(() => useChecklistStore.getState().load(null, '2026-12-02'));
    expect(useChecklistStore.getState().card).toBeNull();
  });
});

it('a failed load never holds up the Dashboard: no card, but loaded', async () => {
  const broken = createMemoryIpc({ transactions: [] });
  broken.netWorth = () => Promise.reject(new Error('disk'));
  setIpc(broken);
  useChecklistStore.setState({ card: null, loaded: false });
  await act(() => useChecklistStore.getState().load(null, '2026-12-10'));
  expect(useChecklistStore.getState()).toMatchObject({ card: null, loaded: true });
});
