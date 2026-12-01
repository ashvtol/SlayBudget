import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildIncomeFlow } from '@/features/analytics/income-flow';
import { IncomeFlowChart } from './income-flow-chart';

afterEach(() => cleanup());

const flow = buildIncomeFlow({ incomeCents: 100000, items: [{ key: 'a', name: 'Home', color: '#000', cents: 50000 }, { key: 'b', name: 'Food', color: '#000', cents: 20000 }] });

describe('IncomeFlowChart: the fan-out plays in', () => {
  it('wipes the ribbons in from the left, then names show', async () => {
    const { container } = render(<IncomeFlowChart label="Where your income went" sourceName="Income" flow={flow} />);
    const reveal = () => Number(container.querySelector('[data-part="reveal"]')!.getAttribute('width'));
    const svgWidth = () => Number(container.querySelector('svg')!.getAttribute('width'));
    // It starts narrow and opens up to the whole chart.
    expect(reveal()).toBeLessThan(svgWidth() / 2);
    expect((container.querySelector('ul') as HTMLElement).style.opacity).toBe('0');
    await waitFor(() => expect(reveal()).toBeGreaterThanOrEqual(svgWidth()), { timeout: 2000 });
    // Names stay hidden while the ribbons play, then fade in once (never re-set every frame, which made them jitter).
    await waitFor(() => expect((container.querySelector('ul') as HTMLElement).style.opacity).toBe('1'));
    expect((container.querySelector('ul') as HTMLElement).style.transition).toContain('opacity');
  });
});
