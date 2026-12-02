import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useNavStore } from '@/lib/stores/nav-store';
import type { Grade } from './plan-grades';
import { PlanGradesCard } from './plan-grades-card';

afterEach(cleanup);

const grades: Grade[] = [
  { id: 'emergency', name: 'Emergency fund', value: '1.8 months', level: 'fair', why: 'Why fund.', next: 'Next fund.', link: 'net-worth' },
  { id: 'savings', name: 'Savings rate', value: '18%', level: 'good', why: 'Why savings.', next: 'Next savings.', link: 'suggested-budget' },
  { id: 'categorized', name: 'Categorized', value: '', level: null, why: '', next: '', missing: 'Needs spending in your statements.', link: 'clean-up-other' },
];

describe('Plan grades card', () => {
  it('shows each grade as a word (not color alone) with why, next and a link to act', () => {
    render(<PlanGradesCard grades={grades} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['Emergency fund: Fair', 'Savings rate: Good', 'Categorized: Not graded']);
    const fund = within(rows[0]);
    expect(fund.getByText('1.8 months')).toBeInTheDocument();
    expect(fund.getByText('Fair')).toBeInTheDocument();
    expect(fund.getByText('Why fund.')).toBeInTheDocument();
    expect(fund.getByText('Next fund.')).toBeInTheDocument();
    fireEvent.click(fund.getByRole('button', { name: 'Net worth' }));
    expect(useNavStore.getState().section).toBe('networth');
    expect(within(rows[2]).getByText('Needs spending in your statements.')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Not graded')).toBeInTheDocument();
  });
});
