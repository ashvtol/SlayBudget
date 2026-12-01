import { create } from 'zustand';
import { ipc } from '@/lib/ipc';
import { isTauri } from '@/lib/tauri-ipc';
import { PRICES_SETTING, runPriceUpdates, type PriceDeps } from './price-updates';

const FIRST_RUN_MS = 5_000;
const EVERY_MS = 30 * 60_000;

interface PriceState {
  enabled: boolean;
  loaded: boolean;
  /** Goes up when new prices are saved, so screens showing values reload. */
  version: number;
  running: boolean;
  load(): Promise<void>;
  setEnabled(on: boolean): Promise<void>;
  run(): Promise<void>;
  startScheduler(): () => void;
}

/** The app's fetch: Tauri's http plugin, which only reaches the two price hosts. The browser preview never fetches. */
async function fetchText(url: string): Promise<string> {
  const { fetch } = await import('@tauri-apps/plugin-http');
  const r = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

export function defaultPriceDeps(): PriceDeps {
  return {
    isOn: async () => (await ipc().getSetting(PRICES_SETTING)) === '1',
    pricesDue: (now) => ipc().pricesDue(now),
    savePrices: (symbol, source, text, now) => ipc().savePrices(symbol, source, text, now),
    priceFailed: (symbol, now) => ipc().priceFailed(symbol, now),
    fetchText,
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => new Date(),
  };
}

export const usePriceStore = create<PriceState>((set, get) => ({
  enabled: false,
  loaded: false,
  version: 0,
  running: false,
  async load() {
    set({ enabled: (await ipc().getSetting(PRICES_SETTING)) === '1', loaded: true });
  },
  async setEnabled(on) {
    await ipc().setSetting(PRICES_SETTING, on ? '1' : '0');
    // Values switch between daily prices and the files' own at once.
    set((s) => ({ enabled: on, version: s.version + 1 }));
    if (on) void get().run();
  },
  async run() {
    if (get().running || !isTauri()) return;
    set({ running: true });
    try {
      const r = await runPriceUpdates(defaultPriceDeps());
      if (r.saved.length) set((s) => ({ version: s.version + 1 }));
    } catch {
      // Offline or the database busy: the next run tries again.
    } finally {
      set({ running: false });
    }
  },
  startScheduler() {
    void get().load();
    const first = setTimeout(() => void get().run(), FIRST_RUN_MS);
    const every = setInterval(() => void get().run(), EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  },
}));
