import { describe, expect, it } from 'vitest';
import type { Goal } from '@/lib/types';
import { emergencySuggestion, goalProgress } from './goals';

const goal = (over: Partial<Goal> = {}): Goal => ({ id: 1, name: 'Emergency fund', targetCents: 900000, byDate: '2027-12-31', haveCents: 378000, sourceId: null, profileId: null, ...over });

describe('goalProgress', () => {
  it('$3,780 of $9,000 by Dec 2027 from Nov 2026: 13 months, $402 a month (rounded up)', () => {
    expect(goalProgress(goal(), '2026-11-20', null, 'USD')).toEqual({ haveCents: 378000, pct: 42, words: '$3,780 of $9,000 · 42%', pace: '$402 a month to reach it by Dec 2027', reached: false });
  });
  it('linked to an account follows its balance', () => {
    expect(goalProgress(goal({ haveCents: null, sourceId: 3 }), '2026-11-20', 450000, 'USD').haveCents).toBe(450000);
  });
  it('past its date: what is left to go, no scolding', () => {
    expect(goalProgress(goal({ byDate: '2026-10-31' }), '2026-11-20', null, 'USD').pace).toBe('$5,220 to go');
  });
  it('reached', () => {
    const p = goalProgress(goal({ haveCents: 950000 }), '2026-11-20', null, 'USD');
    expect(p).toMatchObject({ pct: 100, pace: 'Reached', reached: true });
  });
  it('no date: no monthly amount', () => {
    expect(goalProgress(goal({ byDate: null }), '2026-11-20', null, 'USD').pace).toBeNull();
  });
});

describe('emergencySuggestion: 6 months of spending', () => {
  it('the average of the last 3 complete months × 6, rounded to $100', () => {
    expect(emergencySuggestion([400000, 380000, 410050])).toBe(2380000);
  });
  it('with one month, that month; none without any', () => {
    expect(emergencySuggestion([400000])).toBe(2400000);
    expect(emergencySuggestion([])).toBeNull();
  });
});
