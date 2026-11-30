import { describe, expect, it } from 'vitest';
import type { Recurring } from '@/lib/types';
import {
  catchUpCents,
  isEnded,
  monthlyShareCents,
  paymentsLeft,
  savedByNowCents,
  setAsideBill,
  setAsideTotalCents,
  splitCents,
  type SetAsideBill,
} from './set-aside';

const bill = (over: Partial<SetAsideBill>): SetAsideBill => ({
  name: 'Car insurance',
  cadence: 'yearly',
  chargeCents: 60000,
  lastCharge: '2026-03-10',
  previousCharge: '2025-03-10',
  createdOn: '2025-01-05',
  saveFrom: null,
  dueOn: null,
  endsOn: null,
  nextDate: '2027-03-10',
  dayOfMonth: 10,
  status: 'active',
  ...over,
});

describe('monthlyShareCents: what a bill sets aside each month', () => {
  it('1. yearly $600 is $50; quarterly $90 is $30; every 2 years $480 is $20', () => {
    expect(monthlyShareCents(bill({}), '2026-11')).toBe(5000);
    expect(monthlyShareCents(bill({ cadence: 'quarterly', chargeCents: 9000 }), '2026-11')).toBe(3000);
    expect(monthlyShareCents(bill({ cadence: 'biennial', chargeCents: 48000 }), '2026-11')).toBe(2000);
  });

  it('1b. monthly, weekly and every 2 weeks bills set nothing aside', () => {
    for (const cadence of ['monthly', 'weekly', 'biweekly'] as const) {
      expect(monthlyShareCents(bill({ cadence, chargeCents: 1500 }), '2026-11')).toBe(0);
    }
  });

  it('2. a bill credited in full has nothing to set aside', () => {
    const r = recurring({ typicalAmountCents: 60000, creditCents: 60000 });
    const b = setAsideBill(r)!;
    expect(monthlyShareCents(b, '2026-11')).toBe(0);
    expect(savedByNowCents(b, '2026-11-20')).toBe(0);
  });

  it('3. paused, archived and ended bills have no share', () => {
    expect(monthlyShareCents(bill({ status: 'paused' }), '2026-11')).toBe(0);
    expect(monthlyShareCents(bill({ status: 'archived' }), '2026-11')).toBe(0);
    expect(monthlyShareCents(bill({ endsOn: '2026-03-10' }), '2026-11')).toBe(0);
    // Up to the month of its last payment it still sets aside.
    expect(monthlyShareCents(bill({ endsOn: '2027-03-10' }), '2027-03')).toBe(5000);
  });

  it('4. once: $1,200 due Apr 15 saving from Nov is $200 a month Nov to Apr, 0 in May and before Nov', () => {
    const irs = bill({ name: 'IRS', cadence: 'once', chargeCents: 120000, lastCharge: null, previousCharge: null, dueOn: '2027-04-15', saveFrom: '2026-11-01', nextDate: '2027-04-15' });
    for (const m of ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04']) expect(monthlyShareCents(irs, m)).toBe(20000);
    expect(monthlyShareCents(irs, '2027-05')).toBe(0);
    expect(monthlyShareCents(irs, '2026-10')).toBe(0);
  });

  it('4b. $1,000 over 3 months is 333.33, 333.33, 333.34 (exact total)', () => {
    expect(splitCents(100000, 3)).toEqual([33333, 33333, 33334]);
    const b = bill({ cadence: 'once', chargeCents: 100000, lastCharge: null, previousCharge: null, dueOn: '2027-01-20', saveFrom: '2026-11-03', nextDate: '2027-01-20' });
    expect(['2026-11', '2026-12', '2027-01'].map((m) => monthlyShareCents(b, m))).toEqual([33333, 33333, 33334]);
  });

  it('4c. a once bill with no start-saving date saves from the day it was added', () => {
    const b = bill({ cadence: 'once', chargeCents: 30000, lastCharge: null, previousCharge: null, dueOn: '2027-01-20', createdOn: '2026-11-03', nextDate: '2027-01-20' });
    expect(monthlyShareCents(b, '2026-11')).toBe(10000);
  });

  it('4d. a once bill paid early sets nothing aside in the months after', () => {
    const b = bill({ cadence: 'once', chargeCents: 120000, lastCharge: '2027-02-02', previousCharge: null, dueOn: '2027-04-15', saveFrom: '2026-11-01', nextDate: '2027-04-15' });
    expect(monthlyShareCents(b, '2027-02')).toBe(20000);
    expect(monthlyShareCents(b, '2027-03')).toBe(0);
  });

  it('5. once with start saving in the due month: the whole amount that month', () => {
    const b = bill({ cadence: 'once', chargeCents: 45000, lastCharge: null, previousCharge: null, dueOn: '2026-11-28', saveFrom: '2026-11-02', nextDate: '2026-11-28' });
    expect(monthlyShareCents(b, '2026-11')).toBe(45000);
  });
});

describe('savedByNowCents: what should be saved toward the next charge', () => {
  it('6. 6 months after the last yearly charge (May to Nov) is $300', () => {
    expect(savedByNowCents(bill({ lastCharge: '2026-05-10' }), '2026-11-20')).toBe(30000);
  });

  it('6b. it never passes one charge', () => {
    expect(savedByNowCents(bill({ lastCharge: '2024-05-10' }), '2026-11-20')).toBe(60000);
  });

  it('6c. it resets in the month of a charge', () => {
    expect(savedByNowCents(bill({ lastCharge: '2026-11-04' }), '2026-11-20')).toBe(0);
  });

  it('6d. a bill never charged counts from the month it was added', () => {
    expect(savedByNowCents(bill({ lastCharge: null, previousCharge: null, createdOn: '2026-09-14' }), '2026-11-20')).toBe(15000);
  });

  it('6e. a once bill counts its months so far', () => {
    const irs = bill({ cadence: 'once', chargeCents: 120000, lastCharge: null, previousCharge: null, dueOn: '2027-04-15', saveFrom: '2026-11-01', nextDate: '2027-04-15' });
    expect(savedByNowCents(irs, '2027-01-05')).toBe(60000);
  });

  it('6f. monthly bills have nothing saved toward them', () => {
    expect(savedByNowCents(bill({ cadence: 'monthly', chargeCents: 1500 }), '2026-11-20')).toBe(0);
  });
});

describe('catchUpCents: the part not yet set aside when a charge lands early', () => {
  it('8. a yearly $600 bill added in February and charged in March: $500 more in March ($600 in all)', () => {
    const b = bill({ lastCharge: '2026-03-10', previousCharge: null, createdOn: '2026-02-12' });
    expect(monthlyShareCents(b, '2026-02') + monthlyShareCents(b, '2026-03') + catchUpCents(b, '2026-03')).toBe(60000);
    expect(catchUpCents(b, '2026-03')).toBe(50000);
  });

  it('8b. charged a full year after its previous charge: nothing more', () => {
    expect(catchUpCents(bill({ lastCharge: '2026-03-10', previousCharge: '2025-03-10' }), '2026-03')).toBe(0);
  });

  it('8c. charged late (13 months on) never goes below 0', () => {
    expect(catchUpCents(bill({ lastCharge: '2026-04-10', previousCharge: '2025-03-10' }), '2026-04')).toBe(0);
  });

  it('8d. nothing in a month with no charge', () => {
    expect(catchUpCents(bill({ lastCharge: '2026-03-10', previousCharge: null, createdOn: '2026-02-12' }), '2026-04')).toBe(0);
  });

  it('8e. a once bill paid two months early catches up the two months left', () => {
    const b = bill({ cadence: 'once', chargeCents: 120000, lastCharge: '2027-02-02', previousCharge: null, dueOn: '2027-04-15', saveFrom: '2026-11-01', nextDate: '2027-04-15' });
    expect(catchUpCents(b, '2027-02')).toBe(40000);
  });

  it('8f. monthly bills never catch up', () => {
    expect(catchUpCents(bill({ cadence: 'monthly', chargeCents: 1500, lastCharge: '2026-03-10', previousCharge: null }), '2026-03')).toBe(0);
  });
});

describe('setAsideTotalCents, isEnded, paymentsLeft', () => {
  it('sums the shares of a month', () => {
    expect(setAsideTotalCents([bill({}), bill({ cadence: 'quarterly', chargeCents: 9000 }), bill({ cadence: 'monthly' })], '2026-11')).toBe(8000);
  });

  it('16. a repeating bill ends after its end date; moving the date later undoes it', () => {
    expect(isEnded(bill({ endsOn: '2026-11-01' }), '2026-11-20')).toBe(true);
    expect(isEnded(bill({ endsOn: '2026-11-20' }), '2026-11-20')).toBe(false);
    expect(isEnded(bill({ endsOn: '2027-11-01' }), '2026-11-20')).toBe(false);
    expect(isEnded(bill({}), '2026-11-20')).toBe(false);
  });

  it('12. a once bill ends after its due date, paid or not', () => {
    const b = bill({ cadence: 'once', lastCharge: null, previousCharge: null, dueOn: '2026-11-15', nextDate: '2026-11-15' });
    expect(isEnded(b, '2026-11-15')).toBe(false);
    expect(isEnded(b, '2026-11-16')).toBe(true);
  });

  it('16b. "9 left" counts the scheduled dates not yet passed, through the end date', () => {
    const laptop = bill({ cadence: 'monthly', chargeCents: 10000, nextDate: '2027-03-01', dayOfMonth: 1, endsOn: '2027-11-01' });
    expect(paymentsLeft(laptop)).toBe(9);
    expect(paymentsLeft(bill({ cadence: 'monthly', nextDate: '2027-12-01', dayOfMonth: 1, endsOn: '2027-11-01' }))).toBe(0);
    expect(paymentsLeft(bill({}))).toBeNull();
  });
});

function recurring(over: Partial<Recurring>): Recurring {
  return {
    merchant: 'geico',
    categoryId: null,
    typicalAmountCents: 60000,
    cadence: 'yearly',
    lastDate: '2026-03-10',
    nextDate: '2027-03-10',
    occurrences: 2,
    previousDate: '2025-03-10',
    creditCents: 0,
    saved: {
      id: 1, name: 'Car insurance', categoryId: null, matchKind: 'merchant', pattern: 'geico', minCents: 50000, maxCents: 70000,
      frequency: 'yearly', dayOfMonth: 10, status: 'active', createdOn: '2025-01-05', alsoMatches: [], paidBackBy: null,
    },
    ...over,
  };
}

describe('setAsideBill: a bill view as the maths sees it', () => {
  it('takes the charge after its credit, and its dates', () => {
    const b = setAsideBill(recurring({ typicalAmountCents: 60000, creditCents: 12000 }))!;
    expect(b.chargeCents).toBe(48000);
    expect(b.lastCharge).toBe('2026-03-10');
    expect(b.previousCharge).toBe('2025-03-10');
  });

  it('a bill never charged has no last charge', () => {
    expect(setAsideBill(recurring({ occurrences: 0, previousDate: null }))!.lastCharge).toBeNull();
  });

  it('a detected suggestion (not a saved bill) is left out', () => {
    expect(setAsideBill(recurring({ saved: null }))).toBeNull();
  });

  it('reads once and end dates from the saved bill', () => {
    const r = recurring({ cadence: 'once' });
    r.saved = { ...r.saved!, frequency: 'once', dueOn: '2027-04-15', saveFrom: '2026-11-01', endsOn: null };
    const b = setAsideBill(r)!;
    expect([b.cadence, b.dueOn, b.saveFrom]).toEqual(['once', '2027-04-15', '2026-11-01']);
  });
});
