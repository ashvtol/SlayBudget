import { describe, expect, it } from 'vitest';
import { buildOutlook, dayHeat, heatColor, stackHeights, occurrencesIn, yearlyCostCents, type OutlookBill } from './recurring-outlook';

const bill = (over: Partial<OutlookBill>): OutlookBill => ({
  key: 'b',
  name: 'Bill',
  cadence: 'monthly',
  nextDate: '2026-12-01',
  dayOfMonth: null,
  chargeCents: 1000,
  creditCents: 0,
  state: 'active',
  paidOn: null,
  ...over,
});

// Today Nov 21, 2026 (a Saturday): the window is Nov 21 to Dec 20.
const NOV21 = ['2026-11-21', '2026-12-20'] as const;

describe('occurrencesIn: when bills are due in the window', () => {
  it('1. a monthly bill due on the 1st: Dec 1 only (Nov 1 is past)', () => {
    expect(occurrencesIn(bill({ nextDate: '2026-12-01', dayOfMonth: 1 }), ...NOV21)).toEqual(['2026-12-01']);
  });

  it('1b. a next date in the past is stepped forward into the window', () => {
    expect(occurrencesIn(bill({ nextDate: '2026-10-01', dayOfMonth: 1 }), ...NOV21)).toEqual(['2026-12-01']);
  });

  it('2. today counts; the window is 30 days, so day 30 out is not in it', () => {
    const window = ['2026-11-28', '2026-12-27'] as const;
    expect(occurrencesIn(bill({ nextDate: '2026-11-28', dayOfMonth: 28 }), ...window)).toEqual(['2026-11-28']);
    expect(occurrencesIn(bill({ nextDate: '2026-12-01', dayOfMonth: 1 }), ...window)).toEqual(['2026-12-01']);
  });

  it('3. weekly is 4 or 5 times, every 2 weeks 2 or 3, depending on the day', () => {
    expect(occurrencesIn(bill({ cadence: 'weekly', nextDate: '2026-11-21' }), ...NOV21)).toEqual([
      '2026-11-21', '2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19',
    ]);
    expect(occurrencesIn(bill({ cadence: 'weekly', nextDate: '2026-11-23' }), ...NOV21)).toHaveLength(4);
    expect(occurrencesIn(bill({ cadence: 'biweekly', nextDate: '2026-11-21' }), ...NOV21)).toEqual(['2026-11-21', '2026-12-05', '2026-12-19']);
    expect(occurrencesIn(bill({ cadence: 'biweekly', nextDate: '2026-11-24' }), ...NOV21)).toEqual(['2026-11-24', '2026-12-08']);
  });

  it('4. a due day past a short month ends on its last day, Feb 29 in a leap year, and keeps the 31st after', () => {
    expect(occurrencesIn(bill({ nextDate: '2027-01-31', dayOfMonth: 31 }), '2027-02-01', '2027-03-02')).toEqual(['2027-02-28']);
    expect(occurrencesIn(bill({ nextDate: '2028-01-31', dayOfMonth: 31 }), '2028-02-10', '2028-03-10')).toEqual(['2028-02-29']);
    expect(occurrencesIn(bill({ nextDate: '2027-02-28', dayOfMonth: 31 }), '2027-03-15', '2027-04-13')).toEqual(['2027-03-31']);
  });

  it('4b. the window can cross into a new year', () => {
    const window = ['2026-12-20', '2027-01-18'] as const;
    expect(occurrencesIn(bill({ nextDate: '2027-01-05', dayOfMonth: 5 }), ...window)).toEqual(['2027-01-05']);
    expect(occurrencesIn(bill({ cadence: 'weekly', nextDate: '2026-12-28' }), ...window)).toEqual(['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18']);
  });

  it('5. quarterly, yearly and every-2-years bills only when their next date is in the window', () => {
    expect(occurrencesIn(bill({ cadence: 'quarterly', nextDate: '2026-12-10' }), ...NOV21)).toEqual(['2026-12-10']);
    expect(occurrencesIn(bill({ cadence: 'quarterly', nextDate: '2027-02-10' }), ...NOV21)).toEqual([]);
    expect(occurrencesIn(bill({ cadence: 'yearly', nextDate: '2026-12-01' }), ...NOV21)).toEqual(['2026-12-01']);
    expect(occurrencesIn(bill({ cadence: 'biennial', nextDate: '2028-11-25' }), ...NOV21)).toEqual([]);
    expect(occurrencesIn(bill({ cadence: 'biennial', nextDate: '2026-11-01' }), ...NOV21)).toEqual([]);
  });

  it('a bill with no due day uses the day of its next date', () => {
    expect(occurrencesIn(bill({ nextDate: '2026-11-25', dayOfMonth: null }), ...NOV21)).toEqual(['2026-11-25']);
  });
});

describe('buildOutlook: which bills, what they cost, and the totals', () => {
  const TODAY = '2026-11-21';
  const at = (o: ReturnType<typeof buildOutlook>, day: string) => o.days.find((d) => d.date === day)!;

  it('covers 30 days from today', () => {
    const o = buildOutlook([], TODAY);
    expect(o.days).toHaveLength(30);
    expect([o.days[0].date, o.days[29].date]).toEqual(['2026-11-21', '2026-12-20']);
  });

  it('6. paused, archived and not seen lately bills are left out', () => {
    const o = buildOutlook(
      [bill({ key: 'p', state: 'paused' }), bill({ key: 'a', state: 'archived' }), bill({ key: 's', state: 'stale' }), bill({ key: 'ok' })],
      TODAY,
    );
    expect(at(o, '2026-12-01').bills.map((b) => b.key)).toEqual(['ok']);
    expect(o.yearCents).toBe(12000);
  });

  it('6b. a late bill (due Nov 13, not seen yet) is not drawn for Nov 13, but its next charge on Dec 13 is', () => {
    const o = buildOutlook([bill({ key: 'late', nextDate: '2026-11-13', dayOfMonth: 13 })], TODAY);
    expect(o.days.filter((d) => d.bills.length).map((d) => d.date)).toEqual(['2026-12-13']);
  });

  it('7. a bill paid this month is drawn from its next due date, not again in this cycle', () => {
    // Weekly, paid on Nov 21 (today): next is Nov 28, not today again.
    const o = buildOutlook([bill({ key: 'w', cadence: 'weekly', nextDate: '2026-11-21', paidOn: '2026-11-21' })], TODAY);
    expect(o.days.filter((d) => d.bills.length).map((d) => d.date)).toEqual(['2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19']);
  });

  it('8. credits come off each charge: in full is $0, partly is the rest, never below $0', () => {
    const o = buildOutlook(
      [
        bill({ key: 'full', chargeCents: 1428, creditCents: 1428 }),
        bill({ key: 'part', chargeCents: 9839, creditCents: 7500 }),
        bill({ key: 'over', chargeCents: 500, creditCents: 900 }),
      ],
      TODAY,
    );
    expect(at(o, '2026-12-01').bills.map((b) => [b.key, b.cents])).toEqual([['part', 2339], ['full', 0], ['over', 0]]);
    expect(o.yearly.get('full')).toBe(0);
    expect(o.yearly.get('part')).toBe(2339 * 12);
  });

  it('9. yearly cost per cadence, rounded to whole cents', () => {
    const cost = (cadence: OutlookBill['cadence'], cents = 1000) => yearlyCostCents(bill({ cadence, chargeCents: cents }));
    expect([cost('weekly'), cost('biweekly'), cost('monthly'), cost('quarterly'), cost('yearly')]).toEqual([52000, 26000, 12000, 4000, 1000]);
    expect([cost('biennial'), cost('triennial'), cost('quadrennial')]).toEqual([500, 333, 250]);
    expect(cost('triennial', 1001)).toBe(334);
  });

  it('10 and 11. the 30-day total is the strip; several bills on one day add up; month is the year over 12', () => {
    const o = buildOutlook(
      [
        bill({ key: 'rent', name: 'Rent', chargeCents: 167500, dayOfMonth: 1 }),
        bill({ key: 'spot', name: 'Spotify', chargeCents: 1199, dayOfMonth: 1 }),
        bill({ key: 'gym', name: 'Gym', cadence: 'weekly', nextDate: '2026-11-23', chargeCents: 1500 }),
      ],
      TODAY,
    );
    expect(at(o, '2026-12-01').totalCents).toBe(168699);
    expect(at(o, '2026-12-01').bills.map((b) => b.name)).toEqual(['Rent', 'Spotify']);
    expect(o.dueCents).toBe(168699 + 4 * 1500);
    expect(o.yearCents).toBe(167500 * 12 + 1199 * 12 + 1500 * 52);
    expect(o.monthCents).toBe(Math.round(o.yearCents / 12));
  });

  it('bills on the same day are listed biggest first', () => {
    const o = buildOutlook([bill({ key: 'spot', chargeCents: 1199 }), bill({ key: 'rent', chargeCents: 167500 })], TODAY);
    expect(at(o, '2026-12-01').bills.map((b) => b.key)).toEqual(['rent', 'spot']);
  });

  it('keeps the bills it was built from, for the overlapping-services card', () => {
    const bills = [bill({ key: 'a' }), bill({ key: 'p', state: 'paused' })];
    expect(buildOutlook(bills, TODAY).bills).toEqual(bills);
  });

  it('12. no bills: an empty strip and zero totals', () => {
    const o = buildOutlook([], TODAY);
    expect(o.days.every((d) => d.bills.length === 0 && d.totalCents === 0)).toBe(true);
    expect([o.dueCents, o.monthCents, o.yearCents]).toEqual([0, 0, 0]);
  });
});

describe('heatColor: lighter days green, heavier days yellow, amber, then red', () => {
  it('runs from the theme green to red through yellow and amber, blended in OKLCH', () => {
    expect(heatColor(0)).toBe('var(--pos)');
    expect(heatColor(1 / 3)).toBe('var(--current)');
    expect(heatColor(2 / 3)).toBe('var(--warn)');
    expect(heatColor(1)).toBe('var(--neg)');
    expect(heatColor(1 / 6)).toBe('color-mix(in oklch, var(--current) 50%, var(--pos))');
    expect(heatColor(5 / 6)).toBe('color-mix(in oklch, var(--neg) 50%, var(--warn))');
  });

  it('keeps out-of-range shares at the ends', () => {
    expect(heatColor(-1)).toBe('var(--pos)');
    expect(heatColor(2)).toBe('var(--neg)');
  });
});

describe('dayHeat: how heavy a day is, spread so one big bill (rent) does not leave every other day green', () => {
  it('the heaviest day is red, a day a ninth as heavy is yellow (square root), an empty day is green', () => {
    expect(dayHeat(220000, 220000)).toBe('var(--neg)');
    expect(dayHeat(220000 / 9, 220000)).toBe('var(--current)');
    expect(dayHeat(0, 220000)).toBe('var(--pos)');
  });

  it('a zero maximum does not divide by zero', () => {
    expect(dayHeat(0, 0)).toBe('var(--pos)');
  });
});

describe('stackHeights: one block per bill on a day, stacked within the 56px bar', () => {
  const fits = (h: number[]) => h.reduce((a, b) => a + b, 0) + (h.length - 1) <= 56;

  it('a single bill is sized by its amount against the heaviest day', () => {
    expect(stackHeights([220000], 220000)).toEqual([56]);
    expect(stackHeights([110000], 220000)).toEqual([28]);
  });

  it('a small bill next to rent still shows (4px at least), and the pair fits the bar with a 1px gap', () => {
    expect(stackHeights([220000, 1199], 220000)).toEqual([51, 4]);
  });

  it('keeps the order it was given', () => {
    expect(stackHeights([1199, 220000], 220000)).toEqual([4, 51]);
  });

  it('two equal bills that fill the day stay equal and fit', () => {
    const h = stackHeights([110000, 110000], 220000);
    expect(h[0]).toBe(h[1]);
    expect(fits(h)).toBe(true);
  });

  it('a tiny or fully credited ($0) bill is 4px', () => {
    expect(stackHeights([50], 220000)).toEqual([4]);
    expect(stackHeights([0], 220000)).toEqual([4]);
  });

  it('a day with many bills squeezes the blocks to fit, each at least 1px', () => {
    const h = stackHeights(Array(15).fill(500), 7500);
    expect(h).toHaveLength(15);
    expect(h.every((x) => x >= 1)).toBe(true);
    expect(fits(h)).toBe(true);
  });

  it('no bills is no blocks; a zero maximum gives the 4px floor', () => {
    expect(stackHeights([], 1000)).toEqual([]);
    expect(stackHeights([0, 0], 0)).toEqual([4, 4]);
  });
});
