import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { ChecklistSettings } from './checklist-settings';

afterEach(cleanup);

it('Settings turns the monthly check-in off and on, and brings Get started back', async () => {
  setIpc(createMemoryIpc({ settings: { 'checklist.start_hidden': '1' } }));
  render(<ChecklistSettings />);
  const monthly = await screen.findByRole('switch', { name: 'Monthly check-in' });
  const start = screen.getByRole('switch', { name: 'Show Get started' });
  expect(monthly).toHaveAttribute('aria-checked', 'true');
  expect(start).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(monthly);
  fireEvent.click(start);
  await act(async () => {});
  expect(await ipc().getSetting('checklist.monthly')).toBe('0');
  expect(await ipc().getSetting('checklist.start_hidden')).toBe('0');
});
