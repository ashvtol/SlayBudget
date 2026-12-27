import { useEffect, type RefObject } from 'react';
import { useScreen } from './screen';

const AIR = 8;

/** Scroll `box` just enough to show `row` (scrollIntoView would also scroll the app's own frame). */
function reveal(row: Element, box: HTMLElement) {
  const r = row.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  if (r.top < b.top + AIR) box.scrollTop += r.top - b.top - AIR;
  else if (r.bottom > b.bottom - AIR) box.scrollTop += r.bottom - b.bottom + AIR;
}

/**
 * ↑ and ↓ open the previous or next row of a list, as in a Mac app's source list. A page marks each row that opens
 * something on click with `data-nav-row` ("current" on the open one); rows go in the order they're shown, so a closed
 * section's are skipped. Past either end the page scrolls as usual, to reach what's above or below the rows.
 */
export function useRowKeys(list: RefObject<HTMLElement | null>) {
  const { active } = useScreen();
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return;
      // An open menu or dialog owns the keyboard; one left open on a screen in the background doesn't.
      const over = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
      if ([...over].some((o) => !o.closest('[inert]'))) return;
      const box = list.current;
      const rows = [...(box?.querySelectorAll<HTMLElement>('[data-nav-row]') ?? [])];
      const at = rows.findIndex((r) => r.dataset.navRow === 'current');
      const next = rows[at === -1 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!box || !next) return;
      e.preventDefault();
      // The row clicked last keeps the focus: move it along, so Enter doesn't open the old one again.
      if (rows.includes(document.activeElement as HTMLElement)) next.focus({ preventScroll: true });
      next.click();
      reveal(next, box);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, list]);
}
