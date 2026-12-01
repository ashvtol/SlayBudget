import { create } from 'zustand';
import { ipc } from '../ipc';
import { setFormatAmountsHidden } from '../format';
import { shortcutKey } from '../platform';

const SIGNS_KEY = 'display.signs';
const ROLLING_KEY = 'display.rolling';
const HIDE_KEY = 'display.hide_amounts';

interface DisplayState {
  /** Settings > Accessibility: show - for money out and + for money in on transaction amounts. */
  signs: boolean;
  /** Settings > Accessibility: amounts that change roll digit by digit (never with Reduce motion). */
  rolling: boolean;
  /** Hide amounts: every amount reads ••• (for sharing your screen or using the app in public). Remembered. */
  amountsHidden: boolean;
  load(): Promise<void>;
  setAmountsHidden(on: boolean): Promise<void>;
  setSigns(on: boolean): Promise<void>;
  setRolling(on: boolean): Promise<void>;
}

export const useDisplayStore = create<DisplayState>((set) => ({
  signs: false,
  rolling: true,
  amountsHidden: false,
  async load() {
    const [signs, rolling, hidden] = await Promise.all([ipc().getSetting(SIGNS_KEY), ipc().getSetting(ROLLING_KEY), ipc().getSetting(HIDE_KEY)]);
    setFormatAmountsHidden(hidden === '1');
    set({ signs: signs === '1', rolling: rolling !== '0', amountsHidden: hidden === '1' });
  },
  async setAmountsHidden(on) {
    setFormatAmountsHidden(on);
    set({ amountsHidden: on });
    await ipc().setSetting(HIDE_KEY, on ? '1' : '0');
  },
  async setSigns(on) {
    set({ signs: on });
    await ipc().setSetting(SIGNS_KEY, on ? '1' : '0');
  },
  async setRolling(on) {
    set({ rolling: on });
    await ipc().setSetting(ROLLING_KEY, on ? '1' : '0');
  },
}));

/** One ⇧⌘H may reach both the page and the View menu: the menu skips a press the page just took. */
const SAME_PRESS_MS = 400;
let keyedAt = -Infinity;

function toggleAmounts() {
  const store = useDisplayStore.getState();
  void store.setAmountsHidden(!store.amountsHidden);
}

/** The View menu's Hide Amounts (and its ⇧⌘H, which in the Mac app reaches the menu, not the page). */
export function menuToggleAmounts(now = performance.now()) {
  if (now - keyedAt < SAME_PRESS_MS) return;
  toggleAmounts();
}

/** ⌘⇧H shows or hides every amount, from anywhere in the app (the keyboard, and in the Mac app the View menu).
 *  Returns how to stop listening. */
export function toggleAmountsOnShortcut(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!shortcutKey(e) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== 'h') return;
    e.preventDefault();
    keyedAt = performance.now();
    toggleAmounts();
  };
  globalThis.addEventListener('keydown', onKey);
  let stopMenu: (() => void) | undefined;
  let stopped = false;
  if ('__TAURI_INTERNALS__' in globalThis) {
    void import('@tauri-apps/api/event').then(({ listen }) =>
      listen('menu-hide-amounts', () => menuToggleAmounts()).then((stop) => (stopped ? stop() : (stopMenu = stop))),
    );
  }
  return () => {
    stopped = true;
    globalThis.removeEventListener('keydown', onKey);
    stopMenu?.();
  };
}
