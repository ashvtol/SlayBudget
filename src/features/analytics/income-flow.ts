// Where the income went (Insights' Flow view): a period's income on the left flowing into what it was spent on, the
// biggest by name and the rest together ("5 more"), and what was left as Saved. When more was spent than came in, the difference
// came from savings, so both sides always add up.

export interface FlowItem {
  key: string;
  name: string;
  color: string;
  cents: number;
}

export interface FlowOut extends FlowItem {
  kind: 'spend' | 'other' | 'saved';
}

export interface IncomeFlow {
  incomeCents: number;
  /** Spent beyond the income: it came from savings (0 when income covered everything). */
  fromSavingsCents: number;
  /** Largest first, then Other, then Saved. Their sum is income plus what came from savings. */
  outs: FlowOut[];
}

export const OTHER_COLOR = '#8c9aa8';
export const SAVED_COLOR = 'var(--pos)';
/** One distinct hue per named flow, in order (none green or gray: those are Saved and Other). */
export const FLOW_COLORS = ['#4f86f7', '#f2994a', '#b06ce0', '#26b8c2', '#eb5757', '#e8c547', '#e05fa8'];

/** The flow for a period: `items` (groups, or a group's categories) by what was spent on them. */
export function buildIncomeFlow({ incomeCents, items, named = 6 }: { incomeCents: number; items: FlowItem[]; named?: number }): IncomeFlow {
  const spent = items.filter((i) => i.cents > 0).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
  const total = spent.reduce((s, i) => s + i.cents, 0);
  if (total === 0 && incomeCents <= 0) return { incomeCents: 0, fromSavingsCents: 0, outs: [] };
  // Seven or fewer: all by name; more: the biggest six and Other.
  const shown = spent.length > named + 1 ? spent.slice(0, named) : spent;
  const rest = spent.slice(shown.length).reduce((s, i) => s + i.cents, 0);
  // Each its own color, so no two flows look alike (a group's categories all share the group's).
  const outs: FlowOut[] = shown.map((i, n) => ({ ...i, color: FLOW_COLORS[n % FLOW_COLORS.length], kind: 'spend' as const }));
  // Named for what it holds ("2 more"), so it can't be mistaken for a real group called Other.
  if (rest > 0) outs.push({ key: 'other', name: `${spent.length - shown.length} more`, color: OTHER_COLOR, cents: rest, kind: 'other' });
  const income = Math.max(0, incomeCents);
  if (income > total) outs.push({ key: 'saved', name: 'Saved', color: SAVED_COLOR, cents: income - total, kind: 'saved' });
  return { incomeCents: income, fromSavingsCents: Math.max(0, total - income), outs };
}
