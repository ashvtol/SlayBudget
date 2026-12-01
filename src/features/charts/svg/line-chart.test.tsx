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

  it('a single point is a dot, not an empty chart', () => {
    render(<LineChart points={points.slice(0, 1)} label="Net worth over time" width={480} height={140} />);
    expect(screen.getByRole('img', { name: 'Net worth over time' }).querySelector('[data-part="dot"]')).not.toBeNull();
  });
});
