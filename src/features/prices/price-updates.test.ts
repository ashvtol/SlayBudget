import { describe, expect, it, vi } from 'vitest';
import { runPriceUpdates, type PriceDeps } from './price-updates';
import type { PriceDue } from '@/lib/types';

const due = (symbol: string, kraken = false): PriceDue => ({
  symbol,
  yahooUrl: `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=1y&interval=1d`,
  krakenUrl: kraken ? `https://api.kraken.com/0/public/OHLC?pair=${symbol}USD&interval=1440` : null,
});

function deps(over: Partial<PriceDeps> & { list?: PriceDue[]; on?: () => boolean } = {}) {
  const saved: [string, string][] = [];
  const failed: string[] = [];
  const fetched: string[] = [];
  const waits: number[] = [];
  const d: PriceDeps = {
    isOn: async () => (over.on ? over.on() : true),
    pricesDue: async () => over.list ?? [],
    savePrices: async (symbol, source) => {
      saved.push([symbol, source]);
      return 1;
    },
    priceFailed: async (symbol) => {
      failed.push(symbol);
    },
    fetchText: async (url) => {
      fetched.push(url);
      return '{}';
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    now: () => new Date('2026-12-02T23:30:00Z'),
    ...over,
  };
  return { d, saved, failed, fetched, waits };
}

describe('runPriceUpdates', () => {
  it('off: asks for nothing and fetches nothing', async () => {
    const pricesDue = vi.fn(async () => [due('VOO')]);
    const t = deps({ on: () => false, pricesDue });
    await runPriceUpdates(t.d);
    expect(pricesDue).not.toHaveBeenCalled();
    expect(t.fetched).toEqual([]);
  });

  it('fetches each due symbol from its URL alone, a second apart, and saves the response', async () => {
    const t = deps({ list: [due('VOO'), due('FXAIX')] });
    const r = await runPriceUpdates(t.d);
    expect(t.fetched).toEqual([due('VOO').yahooUrl, due('FXAIX').yahooUrl]);
    expect(t.saved).toEqual([['VOO', 'yahoo'], ['FXAIX', 'yahoo']]);
    expect(t.waits).toEqual([1000]);
    expect(r).toEqual({ saved: ['VOO', 'FXAIX'], failed: [] });
  });

  it('crypto falls back to Kraken; anything else that fails is marked failed', async () => {
    const fetchText = async (url: string) => {
      if (url.includes('yahoo')) throw new Error('429');
      return '{}';
    };
    const t = deps({ list: [due('BTC', true), due('ZZZQ')], fetchText });
    const r = await runPriceUpdates(t.d);
    expect(t.saved).toEqual([['BTC', 'kraken']]);
    expect(t.failed).toEqual(['ZZZQ']);
    expect(r).toEqual({ saved: ['BTC'], failed: ['ZZZQ'] });
  });

  it('a response the core cannot read counts as failed', async () => {
    const savePrices = async () => {
      throw new Error('No data found');
    };
    const t = deps({ list: [due('ZZZQ')], savePrices });
    expect(await runPriceUpdates(t.d)).toEqual({ saved: [], failed: ['ZZZQ'] });
    expect(t.failed).toEqual(['ZZZQ']);
  });

  it('turned off mid-run: the rest are not fetched', async () => {
    let on = true;
    const t = deps({ list: [due('VOO'), due('FXAIX')], on: () => on });
    t.d.savePrices = async (symbol) => {
      on = false;
      t.saved.push([symbol, 'yahoo']);
      return 1;
    };
    await runPriceUpdates(t.d);
    expect(t.fetched).toEqual([due('VOO').yahooUrl]);
  });

  it('never fetches a URL outside the two price hosts', async () => {
    const t = deps({ list: [{ symbol: 'X', yahooUrl: 'https://example.com/x', krakenUrl: null }] });
    await runPriceUpdates(t.d);
    expect(t.fetched).toEqual([]);
    expect(t.failed).toEqual(['X']);
  });
});

describe('the app can reach only the two price hosts', () => {
  it('its http permission allows Yahoo\'s chart and Kraken\'s OHLC, nothing else', async () => {
    const { default: caps } = await import('../../../src-tauri/capabilities/default.json');
    const http = caps.permissions.filter((p) => typeof p === 'object' && String(p.identifier).startsWith('http:'));
    expect(http).toEqual([
      { identifier: 'http:default', allow: [{ url: 'https://query1.finance.yahoo.com/v8/finance/chart/*' }, { url: 'https://api.kraken.com/0/public/OHLC*' }] },
    ]);
  });
});
