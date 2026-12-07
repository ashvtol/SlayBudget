import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LineChart } from './line-chart';

afterEach(() => cleanup());

const points = [
  { on: '2026-09-01', cents: 1000000 },
  { on: '2026-10-01', cents: 1200000 },
  { on: '2026-11-01', cents: 1150000 },
];

describe('LineChart', () => {
  it('draws one line through every point, labelled, with its values in a table for VoiceOver', () => {
    render(<LineChart points={points} label="Net worth over time" width={480} height={140} />);
    const chart = screen.getByRole('img', { name: 'Net worth over time' });
    const d = chart.querySelector('[data-part="line"]')!.getAttribute('d')!;
    expect(d.match(/[ML]/g)).toHaveLength(3);
    const rows = screen.getAllByRole('row', { hidden: true }).slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(['Sep 1, 2026$10,000', 'Oct 1, 2026$12,000', 'Nov 1, 2026$11,500']);
  });

  it('estimated points are drawn dashed, say so on hover, and are marked in the table', () => {
    const marked = [{ ...points[0], estimated: true }, { ...points[1], estimated: true }, points[2]];
    render(<LineChart points={marked} label="Net worth over time" width={480} height={140} estimateNote="Estimated" />);
    const chart = screen.getByRole('img', { name: 'Net worth over time' });
    const estimate = chart.querySelector('[data-part="estimate"]')!;
    expect(estimate.getAttribute('stroke-dasharray')).toBeTruthy();
    expect(estimate.getAttribute('d')!.match(/[ML]/g)).toHaveLength(3);
    expect(estimate.querySelector('title')?.textContent).toBe('Estimated');
    // The solid line starts at the first known point, where the dashed one ends.
    expect(chart.querySelector('[data-part="line"]')!.getAttribute('d')!.match(/[ML]/g)).toHaveLength(1);
    const rows = screen.getAllByRole('row', { hidden: true }).slice(1);
    expect(rows[0].textContent).toBe('Sep 1, 2026$10,000 (estimated)');
  });

  it('a single point is a dot, not an empty chart', () => {
    render(<LineChart points={points.slice(0, 1)} label="Net worth over time" width={480} height={140} />);
    expect(screen.getByRole('img', { name: 'Net worth over time' }).querySelector('[data-part="dot"]')).not.toBeNull();
  });
});
