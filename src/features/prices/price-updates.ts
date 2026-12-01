// Daily prices (spec/SPEC-price-updates.md): the core says which symbols are due; this fetches each one's public price
// page and hands the text back to be read and saved. Only the two price hosts are ever asked, with the symbol alone.

import type { PriceDue } from '@/lib/types';

export const PRICES_SETTING = 'daily_prices';
const HOSTS = ['https://query1.finance.yahoo.com/v8/finance/chart/', 'https://api.kraken.com/0/public/OHLC?'];
const GAP_MS = 1000;

export interface PriceDeps {
  isOn(): Promise<boolean>;
  pricesDue(now: string): Promise<PriceDue[]>;
  savePrices(symbol: string, source: 'yahoo' | 'kraken', text: string, now: string): Promise<number>;
  priceFailed(symbol: string, now: string): Promise<void>;
  fetchText(url: string): Promise<string>;
  wait(ms: number): Promise<void>;
  now(): Date;
}

const allowed = (url: string) => HOSTS.some((h) => url.startsWith(h));

/** Fetch every due symbol once (a second apart), stopping if prices are turned off; failures are recorded, never thrown. */
export async function runPriceUpdates(d: PriceDeps): Promise<{ saved: string[]; failed: string[] }> {
  const saved: string[] = [];
  const failed: string[] = [];
  if (!(await d.isOn())) return { saved, failed };
  const list = await d.pricesDue(d.now().toISOString());
  for (const [i, item] of list.entries()) {
    if (i > 0) await d.wait(GAP_MS);
    if (!(await d.isOn())) break;
    const tries: ['yahoo' | 'kraken', string | null][] = [
      ['yahoo', item.yahooUrl],
      ['kraken', item.krakenUrl],
    ];
    let ok = false;
    for (const [source, url] of tries) {
      if (!url || !allowed(url)) continue;
      try {
        await d.savePrices(item.symbol, source, await d.fetchText(url), d.now().toISOString());
        ok = true;
        break;
      } catch {
        // Try the next source, or mark it failed below.
      }
    }
    if (ok) saved.push(item.symbol);
    else {
      failed.push(item.symbol);
      await d.priceFailed(item.symbol, d.now().toISOString());
    }
  }
  return { saved, failed };
}
