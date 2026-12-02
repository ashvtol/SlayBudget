import { describe, expect, it } from 'vitest';
import { checklist, type ChecklistFacts, type ChecklistPrefs } from './checklist-model';

const facts = (over: Partial<ChecklistFacts> = {}): ChecklistFacts => ({
  imports: 3,
  categorizedPct: 95,
  budgets: true,
  billsToReview: 0,
  balances: true,
  toReview: 0,
  lastMonthOther: 0,
  lookedBack: false,
  budgetsSeen: false,
  ...over,
});
const prefs = (over: Partial<ChecklistPrefs> = {}): ChecklistPrefs => ({ startHidden: false, monthHidden: null, monthly: true, ...over });
const ids = (c: ReturnType<typeof checklist>) => c?.steps.map((s) => [s.id, s.done]);

describe('Get started', () => {
  it('a fresh install: 0 of 5, Import first', () => {
    const c = checklist(facts({ imports: 0, categorizedPct: null, budgets: false, balances: false }), prefs(), '2026-12-10', 1);
    expect(c?.kind).toBe('start');
    expect(c?.title).toBe('Get started');
    expect([c?.done, c?.total]).toEqual([0, 5]); // bills need a statement before there's anything to confirm
    expect(ids(c)).toEqual([
      ['import', false],
      ['categories', false],
      ['budgets', false],
      ['bills', false],
      ['balances', false],
    ]);
  });

  it('each step ticks from the data: 90% categorized is done, 89% is not; bills to review show their count', () => {
    const c = checklist(facts({ categorizedPct: 89, billsToReview: 4 }), prefs(), '2026-12-10', 1)!;
    expect(c.steps.find((s) => s.id === 'categories')!.done).toBe(false);
    expect(c.steps.find((s) => s.id === 'bills')).toMatchObject({ done: false, label: 'Confirm your bills', count: '4 to review' });
    expect(checklist(facts({ categorizedPct: 90, billsToReview: 4 }), prefs(), '2026-12-10', 1)!.steps.find((s) => s.id === 'categories')!.done).toBe(true);
  });

  it('all five done: "You\'re set up" until hidden (outside a check-in); hidden for good', () => {
    const c = checklist(facts(), prefs(), '2026-12-10', 1)!;
    expect([c.kind, c.allDone, c.title]).toEqual(['start', true, "You're set up"]);
    expect(checklist(facts(), prefs({ startHidden: true }), '2026-12-10', 1)).toBeNull();
  });

  it('hidden before it is done: gone, and no check-in outside its days', () => {
    expect(checklist(facts({ budgets: false }), prefs({ startHidden: true }), '2026-12-10', 1)).toBeNull();
  });
});

describe('This month', () => {
  it('shows on the month\'s first 7 days, named for the month, once Get started is done', () => {
    const c = checklist(facts({ toReview: 12, lastMonthOther: 3 }), prefs(), '2026-12-01', 1)!;
    expect([c.kind, c.title]).toEqual(['month', 'December check-in']);
    expect(c.steps.map((s) => [s.label, s.count ?? null, s.done])).toEqual([
      ['Review new transactions', '12', false],
      ["Clean up last month's Other", '3', false],
      ['Answer bill questions', null, true],
      ['Look back at November', null, false],
      ["Check December's budgets", null, false],
    ]);
    expect([c.done, c.total]).toEqual([1, 5]);
    expect(checklist(facts(), prefs(), '2026-12-07', 1)?.kind).toBe('month');
    expect(checklist(facts(), prefs(), '2026-12-08', 1)?.kind).toBe('start'); // day 8: back to "You're set up"
  });

  it('with "Month starts on the 15th": the 15th to the 21st', () => {
    expect(checklist(facts(), prefs(), '2026-12-14', 15)?.kind).toBe('start');
    const c = checklist(facts(), prefs(), '2026-12-15', 15)!;
    expect([c.kind, c.title]).toEqual(['month', 'December check-in']);
    expect(checklist(facts(), prefs(), '2026-12-21', 15)?.kind).toBe('month');
    expect(checklist(facts(), prefs(), '2026-12-22', 15)?.kind).toBe('start');
  });

  it('never while Get started still has steps left', () => {
    expect(checklist(facts({ balances: false }), prefs(), '2026-12-01', 1)?.kind).toBe('start');
  });

  it('shows after Get started was hidden, even with steps left there', () => {
    expect(checklist(facts({ balances: false }), prefs({ startHidden: true }), '2026-12-01', 1)?.kind).toBe('month');
  });

  it('opened screens tick their steps; every step done says so', () => {
    const c = checklist(facts({ lookedBack: true, budgetsSeen: true }), prefs(), '2026-12-02', 1)!;
    expect([c.kind, c.allDone, c.done]).toEqual(['month', true, 5]);
  });

  it('Hide for this month hides it until next month', () => {
    expect(checklist(facts(), prefs({ startHidden: true, monthHidden: '2026-12' }), '2026-12-02', 1)).toBeNull();
    expect(checklist(facts(), prefs({ startHidden: true, monthHidden: '2026-11' }), '2026-12-02', 1)?.kind).toBe('month');
  });

  it('"Monthly check-in" off: never shows', () => {
    expect(checklist(facts(), prefs({ startHidden: true, monthly: false }), '2026-12-01', 1)).toBeNull();
  });

  it('January looks back at December of the year before', () => {
    expect(checklist(facts(), prefs(), '2027-01-03', 1)!.steps.find((s) => s.id === 'look-back')!.label).toBe('Look back at December');
  });
});

describe('canShow: whether any card could show today, before reading the data', () => {
  it('Get started not hidden: yes; hidden: only on a check-in day that is on and not hidden', async () => {
    const { canShow } = await import('./checklist-model');
    expect(canShow(prefs(), '2026-12-20', 1)).toBe(true);
    expect(canShow(prefs({ startHidden: true }), '2026-12-20', 1)).toBe(false);
    expect(canShow(prefs({ startHidden: true }), '2026-12-03', 1)).toBe(true);
    expect(canShow(prefs({ startHidden: true, monthly: false }), '2026-12-03', 1)).toBe(false);
    expect(canShow(prefs({ startHidden: true, monthHidden: '2026-12' }), '2026-12-03', 1)).toBe(false);
  });
});
