import { afterEach, describe, expect, it } from 'vitest';
import { installReturnFocus } from './return-focus';

// Typing in a field, opening quick search (⌘K) and pressing Escape dropped focus on the page, so the next key went
// nowhere. When Escape closes a popup (a dialog, menu or list) and focus would be lost, it goes back to where it was.
const tick = () => new Promise((r) => setTimeout(r, 0));
const escape = (target: Element) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  document.body.innerHTML = '';
});

/** A field on the page with the caret after "Lun"; then a popup opens and takes focus. */
function typingThenPopup(role = 'dialog') {
  document.body.innerHTML = `<textarea id="notes">Lunch with Sam</textarea><div id="popup" role="${role}"><input id="q"></div>`;
  const notes = document.getElementById('notes') as HTMLTextAreaElement;
  notes.focus();
  notes.setSelectionRange(3, 3);
  (document.getElementById('q') as HTMLInputElement).focus();
  return notes;
}

describe('installReturnFocus', () => {
  it('Escape closing a popup puts focus and the caret back in the field you were typing in', async () => {
    stop = installReturnFocus(document);
    const notes = typingThenPopup();
    const q = document.getElementById('q')!;
    q.addEventListener('keydown', () => document.getElementById('popup')!.remove());
    escape(q);
    await tick();
    expect(document.activeElement).toBe(notes);
    expect([notes.selectionStart, notes.selectionEnd]).toEqual([3, 3]);
  });

  it('works for menus, lists and alert dialogs, and for popups closed by a window listener', async () => {
    for (const role of ['menu', 'listbox', 'alertdialog']) {
      stop?.();
      stop = installReturnFocus(document);
      const notes = typingThenPopup(role);
      const close = (e: KeyboardEvent) => e.key === 'Escape' && document.getElementById('popup')?.remove();
      window.addEventListener('keydown', close);
      escape(document.getElementById('q')!);
      await tick();
      window.removeEventListener('keydown', close);
      expect(document.activeElement, role).toBe(notes);
    }
  });

  it('returns through nested popups one at a time: a dialog over a drawer goes back to the drawer field', async () => {
    stop = installReturnFocus(document);
    document.body.innerHTML = '<div role="dialog" id="drawer"><input id="name"></div><div role="alertdialog" id="confirm"><button id="cancel">Cancel</button></div>';
    document.getElementById('name')!.focus();
    document.getElementById('cancel')!.focus();
    document.getElementById('cancel')!.addEventListener('keydown', () => document.getElementById('confirm')!.remove());
    escape(document.getElementById('cancel')!);
    await tick();
    expect(document.activeElement).toBe(document.getElementById('name'));
  });

  it('leaves focus alone when it is not lost: the popup kept it, or Escape closed something that never held it', async () => {
    stop = installReturnFocus(document);
    const notes = typingThenPopup();
    const q = document.getElementById('q')!;
    escape(q); // nothing closes
    await tick();
    expect(document.activeElement).toBe(q);

    // A menu that never took focus: the field keeps it all along.
    notes.focus();
    escape(notes);
    await tick();
    expect(document.activeElement).toBe(notes);
  });

  it('does not pull focus back after you clicked away, or when Escape cancels an inline edit outside any popup', async () => {
    stop = installReturnFocus(document);
    document.body.innerHTML = '<textarea id="notes"></textarea><span id="title"><input id="rename"></span>';
    const notes = document.getElementById('notes')!;
    notes.focus();
    notes.blur(); // clicked on the page: focus is on the page, on purpose
    escape(document.body);
    await tick();
    expect(document.activeElement).toBe(document.body);

    notes.focus();
    const rename = document.getElementById('rename')!;
    rename.focus();
    rename.addEventListener('keydown', () => rename.remove()); // Escape cancels the rename
    escape(rename);
    await tick();
    expect(document.activeElement).toBe(document.body);
  });

  it('skips a field that is gone: picking a search result that replaced the page leaves focus to the new page', async () => {
    stop = installReturnFocus(document);
    typingThenPopup();
    const q = document.getElementById('q')!;
    q.addEventListener('keydown', () => {
      document.getElementById('notes')!.remove();
      document.getElementById('popup')!.remove();
    });
    escape(q);
    await tick();
    expect(document.activeElement).toBe(document.body);
  });
});
