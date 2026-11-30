import { describe, expect, it } from 'vitest';
import { cycleLabel, cycleOf, cycleRange, readStartDay } from './cycle';

const everyDay = (year: number) => {
  const out: string[] = [];
  for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};

describe('cycleOf: the month whose cycle holds a day', () => {
  it('starting on the 1st is the calendar month, every day of a leap and a common year', () => {
    for (const day of [...everyDay(2024), ...everyDay(2026)]) expect(cycleOf(day, 1)).toBe(day.slice(0, 7));
  });

  it('starting on the 15th: Nov 20 is November, Nov 10 is October, Jan 3 is last December', () => {
    expect(cycleOf('2026-11-20', 15)).toBe('2026-11');
    expect(cycleOf('2026-11-15', 15)).toBe('2026-11');
    expect(cycleOf('2026-11-14', 15)).toBe('2026-10');
    expect(cycleOf('2026-11-10', 15)).toBe('2026-10');
    expect(cycleOf('2027-01-03', 15)).toBe('2026-12');
  });

  it('starting on the 28th through February, leap or not', () => {
    expect(cycleOf('2026-02-28', 28)).toBe('2026-02');
    expect(cycleOf('2026-03-27', 28)).toBe('2026-02');
    expect(cycleOf('2026-03-28', 28)).toBe('2026-03');
    expect(cycleOf('2024-02-29', 28)).toBe('2024-02');
    expect(cycleOf('2024-03-27', 28)).toBe('2024-02');
  });
});

describe('cycleRange: a cycle\'s first and last day', () => {
  it('the 1st is the calendar month', () => {
    expect(cycleRange('2026-02', 1)).toEqual({ first: '2026-02-01', last: '2026-02-28', days: 28 });
    expect(cycleRange('2024-02', 1)).toEqual({ first: '2024-02-01', last: '2024-02-29', days: 29 });
  });
  it('the 15th: November is Nov 15 to Dec 14; December runs into January', () => {
    expect(cycleRange('2026-11', 15)).toEqual({ first: '2026-11-15', last: '2026-12-14', days: 30 });
    expect(cycleRange('2026-12', 15)).toEqual({ first: '2026-12-15', last: '2027-01-14', days: 31 });
  });
  it('the 28th: February is Feb 28 to Mar 27', () => {
    expect(cycleRange('2026-02', 28)).toEqual({ first: '2026-02-28', last: '2026-03-27', days: 28 });
    expect(cycleRange('2024-02', 28)).toEqual({ first: '2024-02-28', last: '2024-03-27', days: 29 });
  });
});

describe('cycleLabel and readStartDay', () => {
  it('a plain month name on the 1st; its dates otherwise', () => {
    expect(cycleLabel('2026-11', 1)).toBe('November');
    expect(cycleLabel('2026-11', 15)).toBe('November · Nov 15 – Dec 14');
  });
  it('reads the setting: absent, invalid or out of range is the 1st', () => {
    expect(readStartDay(null)).toBe(1);
    expect(readStartDay('15')).toBe(15);
    expect(readStartDay('28')).toBe(28);
    expect(readStartDay('29')).toBe(1);
    expect(readStartDay('0')).toBe(1);
    expect(readStartDay('x')).toBe(1);
  });
});
