import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryIpc, setIpc } from '@/lib/ipc';
import { useAnalyticsStore } from './analytics-store';
import { CopyForAI } from './copy-for-ai-button';

let copied: string[] = [];
beforeEach(() => {
  copied = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async (t: string) => void copied.push(t)) } });
  useAnalyticsStore.setState({ today: '2026-11-05' });
});
afterEach(cleanup);

describe('Copy for AI button', () => {
  it('offers this month so far or last month, copies the pick and says which month it copied', async () => {
    setIpc(createMemoryIpc({}));
    render(<CopyForAI />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy for AI' }));
    expect(screen.getByRole('menuitem', { name: /This month so far/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /Last month/ }));
    await act(async () => {});
    expect(copied).toEqual(['No spending or income in October 2026.']);
    expect(screen.getByRole('status')).toHaveTextContent('Copied October for AI');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
