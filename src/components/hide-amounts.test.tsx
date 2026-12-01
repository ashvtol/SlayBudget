import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { formatMoney, formatSignedMoney, formatWholeMoney } from '@/lib/format';
import { createMemoryIpc, ipc, setIpc } from '@/lib/ipc';
import { useDisplayStore } from '@/lib/stores/display-store';
import { Money } from './money';

afterEach(async () => {
  cleanup();
  await act(() => useDisplayStore.getState().setAmountsHidden(false));
});

describe('Hide amounts', () => {
  it('masks every amount as ••• (the component and the formatters), and shows them again', async () => {
    setIpc(createMemoryIpc({}));
    render(<Money cents={123456} />);
    expect(screen.getByText('234.56', { exact: false })).toBeInTheDocument();
    await act(() => useDisplayStore.getState().setAmountsHidden(true));
    expect(document.body.textContent).toBe('•••');
    expect(document.body.textContent).not.toContain('1,234');
    expect(formatMoney(123456, 'USD')).toBe('•••');
    expect(formatWholeMoney(123456, 'USD')).toBe('•••');
    expect(formatSignedMoney(123456, 'USD')).toBe('•••');
    expect(await ipc().getSetting('display.hide_amounts')).toBe('1');
    await act(() => useDisplayStore.getState().setAmountsHidden(false));
    expect(formatMoney(123456, 'USD')).toBe('$1,234.56');
  });

  it('is remembered: loading the settings brings it back', async () => {
    setIpc(createMemoryIpc({ settings: { 'display.hide_amounts': '1' } }));
    await act(() => useDisplayStore.getState().load());
    expect(useDisplayStore.getState().amountsHidden).toBe(true);
    expect(formatMoney(100, 'USD')).toBe('•••');
  });

  it('⌘⇧H toggles it', async () => {
    setIpc(createMemoryIpc({}));
    const { toggleAmountsOnShortcut } = await import('@/lib/stores/display-store');
    const off = toggleAmountsOnShortcut();
    fireEvent.keyDown(window, { key: 'H', metaKey: true, shiftKey: true });
    await act(async () => {});
    expect(useDisplayStore.getState().amountsHidden).toBe(true);
    fireEvent.keyDown(window, { key: 'h', metaKey: true, shiftKey: true });
    await act(async () => {});
    expect(useDisplayStore.getState().amountsHidden).toBe(false);
    off();
  });

  it("the View menu's Hide Amounts (its ⇧⌘H works in the Mac app) toggles it, but not twice for one press the page already took", async () => {
    setIpc(createMemoryIpc({}));
    const { toggleAmountsOnShortcut, menuToggleAmounts } = await import('@/lib/stores/display-store');
    await act(async () => menuToggleAmounts(10_000));
    expect(useDisplayStore.getState().amountsHidden).toBe(true);
    const off = toggleAmountsOnShortcut();
    fireEvent.keyDown(window, { key: 'h', metaKey: true, shiftKey: true });
    await act(async () => menuToggleAmounts(performance.now()));
    expect(useDisplayStore.getState().amountsHidden).toBe(false);
    off();
  });
});

describe('Hide amounts in the sidebar', () => {
  it('an eye button in the Settings row (bottom left) hides and shows amounts; the title bar keeps only Refresh, Back and Forward', async () => {
    setIpc(createMemoryIpc({}));
    const { Sidebar } = await import('@/app/shell/sidebar');
    render(<Sidebar />);
    const eye = await screen.findByRole('button', { name: 'Hide amounts' });
    const settingsRow = screen.getByRole('link', { name: /Settings/ }).parentElement!;
    expect(settingsRow).toContainElement(eye);
    const titleBar = screen.getByRole('button', { name: 'Refresh' }).parentElement!;
    expect(titleBar).not.toContainElement(eye);
    expect(eye).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(eye);
    await act(async () => {});
    expect(useDisplayStore.getState().amountsHidden).toBe(true);
    expect(screen.getByRole('button', { name: 'Hide amounts' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Hide amounts covers every amount', () => {
  it('no code formats a currency itself: every amount goes through formatCurrency, which hides it', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [];
      });
    const offenders = walk('src').filter((f) => !f.endsWith(join('lib', 'format.ts')) && /style:\s*'currency'/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
