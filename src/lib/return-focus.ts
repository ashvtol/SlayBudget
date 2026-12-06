// Typing in a field (a transaction's notes, a category's name), opening quick search with ⌘K and pressing Escape
// dropped focus on the page, so the next key went nowhere. The rule, for every popup at once: when Escape closes a
// dialog, menu or list that held focus, and focus would otherwise be lost, it goes back to what was focused before that
// popup took it. A text field gets its caret back where it was (the browser keeps a field's selection while it is
// blurred). Focus that went somewhere on purpose, an inline edit cancelled outside any popup, and a field that is gone
// are left alone.

const POPUP = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';
const KEEP = 20;

/** Start watching the document; returns a function that stops. */
export function installReturnFocus(doc: Document): () => void {
  const view = doc.defaultView ?? window;
  // What had focus, oldest first (each element once, at its latest place).
  const history: Element[] = [];

  const onFocusIn = (e: FocusEvent) => {
    const el = e.target;
    if (!(el instanceof Element)) return;
    const at = history.indexOf(el);
    if (at >= 0) history.splice(at, 1);
    history.push(el);
    if (history.length > KEEP) history.shift();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    const before = doc.activeElement;
    const popup = before && before !== doc.body ? before.closest(POPUP) : null;
    if (!popup) return;
    // After every handler has run and the popup has closed.
    view.setTimeout(() => {
      const now = doc.activeElement;
      if (now && now !== doc.body && now.isConnected) return; // still focused somewhere: not lost
      if (popup.isConnected && popup.contains(before)) return; // the popup is still open
      for (let i = history.length - 1; i >= 0; i--) {
        const el = history[i];
        if (popup.contains(el)) continue;
        if (el.isConnected && el instanceof HTMLElement) el.focus({ preventScroll: true });
        return;
      }
    }, 0);
  };

  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('keydown', onKeyDown, true);
  return () => {
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('keydown', onKeyDown, true);
  };
}
