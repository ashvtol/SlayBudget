import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach } from 'vitest';
import { useState } from 'react';
import { SplitPage } from './page';
import { KeptScreen } from './screen';

afterEach(() => cleanup());
beforeEach(() => localStorage.clear());

const page = () => render(<SplitPage title="Recurrings" list={<p>list</p>} detail={<p>detail</p>} />);
const divider = () => screen.getByRole('separator', { name: 'Resize the list' });
const listWidth = () => (screen.getByText('list').closest('section') as HTMLElement).style.width;

describe('SplitPage divider', () => {
  it('drags to resize the list, and remembers the width for that page', () => {
    page();
    expect(divider()).toHaveAttribute('aria-valuenow', '564');
    fireEvent.pointerDown(divider(), { clientX: 564, pointerId: 1 });
    fireEvent.pointerMove(divider(), { clientX: 700, pointerId: 1 });
    fireEvent.pointerUp(divider(), { clientX: 700, pointerId: 1 });
    expect(listWidth()).toBe('700px');
    cleanup();
    page();
    expect(listWidth()).toBe('700px');
    cleanup();
    render(<SplitPage title="Transactions" list={<p>list</p>} detail={<p>detail</p>} />);
    expect(listWidth()).toBe('564px');
  });

  it('gives way in a narrow window so the details keep room (the list shrinks to its minimum first)', () => {
    page();
    const list = screen.getByText('list').closest('section') as HTMLElement;
    const details = screen.getByRole('region', { name: 'Details' });
    expect(list.style.flexShrink).toBe('1');
    expect(list.style.minWidth).toBe('360px');
    expect(details.style.minWidth).toBe('360px');
  });

  it('keeps the list between its limits', () => {
    page();
    fireEvent.pointerDown(divider(), { clientX: 564, pointerId: 1 });
    fireEvent.pointerMove(divider(), { clientX: 50, pointerId: 1 });
    fireEvent.pointerUp(divider(), { clientX: 50, pointerId: 1 });
    expect(listWidth()).toBe('360px');
  });

  it('moves with the arrow keys and resets on double-click', async () => {
    const user = userEvent.setup();
    page();
    divider().focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(listWidth()).toBe('596px');
    await user.dblClick(divider());
    expect(listWidth()).toBe('564px');
    expect(localStorage.getItem('split-width:Recurrings')).toBeNull();
  });
});

function Rows({ names, start = null, extra }: { names: string[]; start?: string | null; extra?: React.ReactNode }) {
  const [at, setAt] = useState(start);
  return (
    <SplitPage
      title="Recurrings"
      list={
        <div>
          {names.map((n) => (
            <button key={n} type="button" data-nav-row={at === n ? 'current' : ''} onClick={() => setAt(n)}>
              {n}
            </button>
          ))}
          <input aria-label="Name" />
          {extra}
        </div>
      }
      detail={<p>{`open: ${at}`}</p>}
    />
  );
}

describe('SplitPage arrow keys', () => {
  it('open the next and previous row, in the order shown', async () => {
    const user = userEvent.setup();
    render(<Rows names={['a', 'b', 'c']} start="a" />);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByText('open: c')).toBeInTheDocument();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByText('open: b')).toBeInTheDocument();
  });

  it('start from the row you clicked, and Enter afterwards opens the row they moved to', async () => {
    const user = userEvent.setup();
    render(<Rows names={['a', 'b', 'c']} start="a" />);
    await user.click(screen.getByRole('button', { name: 'b' }));
    await user.keyboard('{ArrowDown}');
    expect(screen.getByText('open: c')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByText('open: c')).toBeInTheDocument();
  });

  it('open the first row when none is open', async () => {
    const user = userEvent.setup();
    render(<Rows names={['a', 'b']} />);
    await user.keyboard('{ArrowDown}');
    expect(screen.getByText('open: a')).toBeInTheDocument();
  });

  it('past either end leave the row alone and let the page scroll', () => {
    render(<Rows names={['a', 'b']} start="a" />);
    expect(fireEvent.keyDown(document.body, { key: 'ArrowUp' })).toBe(true); // not prevented
    expect(screen.getByText('open: a')).toBeInTheDocument();
    expect(fireEvent.keyDown(document.body, { key: 'ArrowDown' })).toBe(false);
    expect(fireEvent.keyDown(document.body, { key: 'ArrowDown' })).toBe(true);
    expect(screen.getByText('open: b')).toBeInTheDocument();
  });

  it('do nothing while typing, with a modifier held, or while a menu is open', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Rows names={['a', 'b']} start="a" />);
    await user.click(screen.getByRole('textbox', { name: 'Name' }));
    await user.keyboard('{ArrowDown}');
    screen.getByRole('textbox', { name: 'Name' }).blur();
    await user.keyboard('{Meta>}{ArrowDown}{/Meta}');
    rerender(<Rows names={['a', 'b']} start="a" extra={<div role="menu" />} />);
    await user.keyboard('{ArrowDown}');
    expect(screen.getByText('open: a')).toBeInTheDocument();
  });

  it('do nothing on a screen kept in the background', async () => {
    const user = userEvent.setup();
    render(<KeptScreen id="recurring" active={false}><Rows names={['a', 'b']} start="a" /></KeptScreen>);
    await user.keyboard('{ArrowDown}');
    expect(screen.getByText('open: a')).toBeInTheDocument();
  });

  it('scroll the list just enough to show the row', () => {
    render(<Rows names={['a', 'b']} start="a" />);
    const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;
    const b = screen.getByRole('button', { name: 'b' });
    const scroller = b.closest<HTMLElement>('.overflow-y-auto')!;
    scroller.getBoundingClientRect = rect(50, 450);
    b.getBoundingClientRect = rect(460, 484);
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(scroller.scrollTop).toBe(42); // 34 to reach its bottom edge, and 8 of air
  });
});
