import { describe, expect, it } from 'vitest';
import { planEnd } from './plan-end';

describe('planEnd (mirrors recurrings::plan_end)', () => {
  it('8 OF 12 on Oct 31, monthly: the last payment on Feb 28', () => {
    expect(planEnd('MONTHLY INSTALLMENTS (8 OF 12)', '2026-10-31', 'monthly')).toBe('2027-02-28');
    expect(planEnd('PAYMENT 3 of 4', '2026-10-31', 'monthly')).toBe('2026-11-30');
    expect(planEnd('GYM 2 OF 4', '2026-10-01', 'weekly')).toBe('2026-10-15');
  });

  it('ordinary numbers are not a plan', () => {
    for (const text of ['STORE 12 OF MAIN ST', 'SPOTIFY P1234 OF 5678', 'PLAN (13 OF 12)', 'NETFLIX']) expect(planEnd(text, '2026-10-31', 'monthly')).toBeNull();
    expect(planEnd('TAX (1 OF 2)', '2026-10-31', 'once')).toBeNull();
  });

  it('a plan paid at month end ends at a month end', () => {
    expect(planEnd('MONTHLY INSTALLMENTS (4 OF 24)', '2026-02-28', 'monthly')).toBe('2027-10-31');
    expect(planEnd('PAYMENT 3 of 4', '2026-10-15', 'monthly')).toBe('2026-11-15');
  });
});
