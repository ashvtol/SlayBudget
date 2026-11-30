import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlanBlock, type PlanBlockProps } from './plan-block';

const base = (over: Partial<PlanBlockProps> = {}): PlanBlockProps => ({
  monthName: 'November',
  takeHomeCents: 790000,
  takeHomeSuggestion: { cents: 790000, reason: 'from your Paycheck deposits, twice a month' },
  savingsCents: 150000,
  savingsSuggestionCents: 237000,
  budgetsCents: 468700,
  bills: { cents: 31000, items: [{ id: 2, name: 'Netflix', cents: 1599 }, { id: 3, name: 'Gym', cents: 29401 }] },
  onTakeHome: vi.fn(),
  onSavings: vi.fn(),
  onBudgets: vi.fn(),
  onBill: vi.fn(),
  ...over,
});

const block = () => screen.getByRole('region', { name: 'Plan' });

describe('PlanBlock: take-home minus budgets, bills outside them and savings', () => {
  it('shows the four lines and what is left to plan', () => {
    render(<PlanBlock {...base()} />);
    expect(block()).toHaveTextContent('Take-home$7,900');
    expect(block()).toHaveTextContent('Budgets−$4,687');
    expect(block()).toHaveTextContent('Bills outside budgets−$310');
    expect(block()).toHaveTextContent('Save each month−$1,500');
    expect(screen.getByRole('status')).toHaveTextContent('$1,403 left to plan');
  });

  it('all planned within 50¢, in green and in words', () => {
    render(<PlanBlock {...base({ savingsCents: 290300 - 30 })} />);
    const s = screen.getByRole('status');
    expect(s).toHaveTextContent('All planned');
    expect(s.style.color).toBe('var(--pos)');
  });

  it('over-planned, in the warning color and in words', () => {
    render(<PlanBlock {...base({ savingsCents: 300000 })} />);
    const s = screen.getByRole('status');
    expect(s).toHaveTextContent('Over-planned by $97');
    expect(s.style.color).toBe('var(--warn)');
  });

  it('no take-home: asks for it and offers the suggestion with its reason; nothing is saved without a click', () => {
    const onTakeHome = vi.fn();
    render(<PlanBlock {...base({ takeHomeCents: null, onTakeHome })} />);
    expect(block()).toHaveTextContent('Add your take-home pay to plan the month');
    expect(block()).toHaveTextContent('from your Paycheck deposits, twice a month');
    expect(screen.queryByRole('status')).toBeNull();
    expect(onTakeHome).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use $7,900' }));
    expect(onTakeHome).toHaveBeenCalledWith(790000);
  });

  it('no take-home and no suggestion: just the question', () => {
    render(<PlanBlock {...base({ takeHomeCents: null, takeHomeSuggestion: null })} />);
    expect(block()).toHaveTextContent('Add your take-home pay to plan the month');
    expect(screen.queryByRole('button', { name: /^Use/ })).toBeNull();
  });

  it('no savings yet: offers the Money habits suggestion', () => {
    const onSavings = vi.fn();
    render(<PlanBlock {...base({ savingsCents: null, onSavings })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use $2,370' }));
    expect(onSavings).toHaveBeenCalledWith(237000);
  });

  it('take-home edits in place: Enter saves, empty clears', () => {
    const onTakeHome = vi.fn();
    render(<PlanBlock {...base({ onTakeHome })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit take-home' }));
    const input = screen.getByRole('textbox', { name: 'Take-home' });
    fireEvent.change(input, { target: { value: '8,100' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTakeHome).toHaveBeenLastCalledWith(810000);
    fireEvent.click(screen.getByRole('button', { name: 'Edit take-home' }));
    const again = screen.getByRole('textbox', { name: 'Take-home' });
    fireEvent.change(again, { target: { value: '' } });
    fireEvent.blur(again);
    expect(onTakeHome).toHaveBeenLastCalledWith(null);
  });

  it('a saved amount shows its minus beside it, inside its box', () => {
    render(<PlanBlock {...base()} />);
    expect(screen.getByRole('button', { name: 'Edit savings' })).toHaveTextContent('−$1,500');
  });

  it('the amount and its editor share one fixed box (no layout shift)', () => {
    render(<PlanBlock {...base()} />);
    const button = screen.getByRole('button', { name: 'Edit take-home' });
    const width = button.className.match(/w-\[\d+px\]/)?.[0];
    expect(width).toBeTruthy();
    fireEvent.click(button);
    expect(screen.getByRole('textbox', { name: 'Take-home' }).className).toContain(width!);
  });

  it('bills outside budgets list their bills, each opening the bill', () => {
    const onBill = vi.fn();
    render(<PlanBlock {...base({ onBill })} />);
    fireEvent.click(screen.getByRole('button', { name: /Bills outside budgets/ }));
    fireEvent.click(screen.getByRole('button', { name: /Netflix/ }));
    expect(onBill).toHaveBeenCalledWith(2);
  });

  it('budgets goes to the list', () => {
    const onBudgets = vi.fn();
    render(<PlanBlock {...base({ onBudgets })} />);
    fireEvent.click(screen.getByRole('button', { name: /Budgets/ }));
    expect(onBudgets).toHaveBeenCalled();
  });
});
