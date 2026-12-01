import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useNavStore } from '@/lib/stores/nav-store';
import { KeptScreen, useScreen } from './screen';

function Probe({ name }: { name: string }) {
  const { activation } = useScreen();
  return <span data-testid={name}>{activation}</span>;
}

describe('KeptScreen refresh', () => {
  it('a refresh re-runs the shown screen only', () => {
    render(
      <>
        <KeptScreen id="a" active>
          <Probe name="a" />
        </KeptScreen>
        <KeptScreen id="b" active={false}>
          <Probe name="b" />
        </KeptScreen>
      </>,
    );
    act(() => useNavStore.getState().refresh());
    expect(screen.getByTestId('a')).toHaveTextContent('1');
    expect(screen.getByTestId('b')).toHaveTextContent('0');
  });
});

describe('KeptScreen: a page that fails to draw', () => {
  it('shows what happened with a Reload, keeps the other screens, and Reload draws it again', async () => {
    let broken = true;
    function Fragile() {
      if (broken) throw new Error('boom');
      return <span>Drawn</span>;
    }
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <>
        <KeptScreen id="a" active>
          <Fragile />
        </KeptScreen>
        <KeptScreen id="b" active={false}>
          <span>Other screen</span>
        </KeptScreen>
      </>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong on this page');
    expect(screen.getByText('Other screen')).toBeInTheDocument();
    broken = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }));
    expect(screen.getByText('Drawn')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    quiet.mockRestore();
  });
});
