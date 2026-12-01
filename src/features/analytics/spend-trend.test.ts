import { describe, expect, it } from 'vitest';
import { trendFrom } from './spend-trend';

describe('trendFrom: when history starts late', () => {
  const entries = [
    { day: '2025-11-05', cents: 30000 },
    { day: '2025-12-05', cents: 40000 },
    { day: '2026-11-05', cents: 50000 },
  ];

  it('knows where history starts and averages only the months it covers', () => {
    const t = trendFrom(entries, '2026-12-01', '2025-11-01');
    expect(t.historyStart).toBe('2025-11-01');
    // The 12 months before December 2026 are Dec 2025 – Nov 2026, all covered.
    expect(t.avgMonths).toBe(12);
    const short = trendFrom(entries, '2026-01-15', '2025-11-01');
    // Before January 2026: Jan 2025 – Dec 2025, of which Nov and Dec are covered.
    expect(short.avgMonths).toBe(2);
    expect(short.monthlyAvgCents).toBe(Math.round(70000 / 2));
  });

  it('without a start it behaves as before', () => {
    const t = trendFrom(entries, '2026-01-15');
    expect(t.historyStart).toBeNull();
    expect(t.avgMonths).toBe(12);
    expect(t.monthlyAvgCents).toBe(Math.round(70000 / 12));
  });
});
