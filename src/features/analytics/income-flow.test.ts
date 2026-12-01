import { describe, expect, it } from 'vitest';
import { buildIncomeFlow } from './income-flow';

const item = (key: string, cents: number) => ({ key, name: key, color: '#123456', cents });

describe('buildIncomeFlow: where the income went', () => {
  it('the biggest six by name, the rest as Other, and what was left as Saved', () => {
    const items = [item('Home', 500000), item('Food', 200000), item('Shopping', 100000), item('Transport', 50000), item('Bills', 40000), item('Fun', 30000), item('Pet', 20000), item('Gifts', 10000)];
    const f = buildIncomeFlow({ incomeCents: 1_200_000, items });
    expect(f.outs.map((o) => [o.name, o.cents, o.kind])).toEqual([
      ['Home', 500000, 'spend'],
      ['Food', 200000, 'spend'],
      ['Shopping', 100000, 'spend'],
      ['Transport', 50000, 'spend'],
      ['Bills', 40000, 'spend'],
      ['Fun', 30000, 'spend'],
      // Named for what it holds, so it can't be mistaken for a real group called Other.
      ['2 more', 30000, 'other'],
      ['Saved', 250000, 'saved'],
    ]);
    expect(f.fromSavingsCents).toBe(0);
    // Both sides add up.
    expect(f.outs.reduce((s, o) => s + o.cents, 0)).toBe(f.incomeCents + f.fromSavingsCents);
  });

  it('spending more than came in: no Saved, the rest came from savings', () => {
    const f = buildIncomeFlow({ incomeCents: 100000, items: [item('Home', 120000), item('Food', 30000)] });
    expect(f.outs.map((o) => o.name)).toEqual(['Home', 'Food']);
    expect(f.fromSavingsCents).toBe(50000);
    expect(f.outs.reduce((s, o) => s + o.cents, 0)).toBe(f.incomeCents + f.fromSavingsCents);
  });

  it('no income at all: everything came from savings', () => {
    const f = buildIncomeFlow({ incomeCents: 0, items: [item('Home', 1000)] });
    expect(f.fromSavingsCents).toBe(1000);
  });

  it('nothing spent and nothing earned: no flow', () => {
    expect(buildIncomeFlow({ incomeCents: 0, items: [] }).outs).toEqual([]);
  });
});

describe('buildIncomeFlow colors', () => {
  it('every flow has its own color, even when the items share one (a group\'s categories)', () => {
    const items = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((k, i) => item(k, 10000 - i * 1000));
    const f = buildIncomeFlow({ incomeCents: 200000, items });
    const colors = f.outs.map((o) => o.color);
    expect(new Set(colors).size).toBe(colors.length);
    expect(f.outs.find((o) => o.kind === 'saved')!.color).toBe('var(--pos)');
  });
});
