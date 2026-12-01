# Spec: price-updates, V1

Status: implemented, shipped in 0.16.0 (approved 2026-12-01) · Module of [capability-map.md](capability-map.md) · Depends on `brokerage-import` (shipped
in 0.15.0)

## Objective

Investments are valued as of each file's date: a Fidelity file from Nov 30 says what you had on Nov 30, and Net worth
keeps showing that until the next file. People expect today's value, the day's movers and a price chart, as Copilot's
Investments tab shows them. This module fetches **daily closing prices** for the tickers you hold, if you turn it on,
and values your holdings with them: the quantities still come from your latest file, the price from the latest close.
It is the base the investments view (allocation, holdings across accounts, movers, charts; its own spec next) builds on.

## What a price source gives (researched 2026-12-01)

- **Yahoo Finance's chart endpoint** (`query1.finance.yahoo.com/v8/finance/chart/<SYMBOL>?range=1y&interval=1d`): no
  key or account; daily closes for a year or more; stocks, ETFs, mutual funds (FXAIX) and crypto (`BTC-USD`), each with
  its currency and **type** (EQUITY, ETF, MUTUALFUND, CRYPTOCURRENCY, MONEYMARKET), which the investments view uses for
  allocation. Unofficial: it can change or limit requests without notice.
- **Kraken's public OHLC API** (`api.kraken.com/0/public/OHLC`): documented, no key, daily crypto candles. The fallback
  for crypto if Yahoo fails.
- Stooq (no longer serves scripts: a JavaScript check), Alpha Vantage and Finnhub (need your own API key): not used.

## New Behavior

**1. Off until you turn it on.** Net worth → Investments shows "Values are from your files. **Get daily prices**" with
what it does: "Sends only ticker symbols (like VOO or BTC) to Yahoo Finance, once a day. Never your accounts, amounts or
anything else." The same switch is in Settings → Privacy → **Daily prices**. Off again stops all requests; prices already
fetched stay (they're public).

**2. What is fetched, and when.** For each symbol held in any latest snapshot that is a ticker, fund with a ticker, or
crypto (not cash, options or CUSIP-only funds): a year of daily closes the first time, then the days since, when the app
opens and once a day after 6 pm New York time while it's open. One request per symbol, a second apart; in the background,
never blocking a screen. Crypto symbols ask for `<SYM>-USD`. A request that fails is retried the next time; offline, the
app just shows the last prices.

**3. Values.** A holding's value is its quantity (from its latest file) × the latest close on or before today; its day
change is against the close before. A holding without a price (no ticker, the source doesn't know it, options) keeps
its file value. An account's value is the sum, and says where it comes from: "Prices from Dec 1 close · shares from your
Nov 30 file". The net worth chart uses, for each day after the file, that day's closes. A newer file still wins for
quantities, and for the day of the file its own values are used.

**4. Coinbase and other estimates.** Holdings marked as estimates (Coinbase's last-transaction price) are revalued at
daily prices once they're on, and lose the "price from Oct 3" mark.

**5. Its type.** Each symbol stores the type the source reports (ETF, stock, mutual fund, crypto, money market); a money
market symbol counts as cash and isn't priced (its price is $1).

**6. Shown.** Each holding row: price with its date ("$672.84 · Dec 1"), day change (+0.46%), value, gain since cost.
The Investments header: total, day change, "Prices from Dec 1 close". A symbol the source doesn't know is listed once:
"No price for XYZ123; using your file's value".

## Tech Stack

Rust core: a `prices` module (table, valuation, which symbols, parsing Yahoo's and Kraken's responses). Fetching goes
through **Tauri's http plugin** (`tauri-plugin-http`), called from the frontend: a scheduler asks the core which symbols
are due, fetches each response's text, and hands it to a core command that parses and saves it. The plugin's capability
allows only `https://query1.finance.yahoo.com/v8/finance/chart/*` and `https://api.kraken.com/0/public/OHLC*`, so the
app can reach nothing else. Tests use a fake fetch, so they never touch the network. Migration 28: `prices(symbol, day, close_micros)`, `price_symbols(symbol, kind,
currency, last_fetched, failed_at)`, the setting `daily_prices` (off). Memory IPC mirrors valuation with fixed prices.

## Commands

`cargo test -p slaybudget-core`, `npm test`, `npm run check`; benchmarks `core.net_worth` (with a year of prices for 50
symbols) and `core.prices_store` (saving a year for 50 symbols).

## Testing Strategy

- Parsing: a saved Yahoo response per type (ETF, mutual fund, crypto, money market, an error, an empty one), made up in
  its shape; Kraken's OHLC the same.
- Valuation: quantities × close, the day before a file and the day of it, a weekend (Friday's close), a symbol with no
  price, an option, cash, Coinbase estimates revalued, the chart's daily series.
- Fetching: a fake source; off sends nothing (asserted), on sends only symbols (the request list is checked), failures
  are retried later, offline changes nothing, a sold holding's symbol is no longer fetched.
- Page: the switch and its wording, the source line, day change, "No price for …".

## Boundaries

- **Always:** only ticker symbols leave the Mac; off by default; every price shows its date; the app works the same
  offline.
- **Ask first:** adding a source that needs an API key, or any host beyond the two allowed; fetching more than daily closes (intraday prices).
- **Never:** send accounts, quantities, amounts or names; fetch while off; block or fail a screen on the network; trade
  or link to a brokerage.

## Success Criteria

- With prices off, no request is ever made (a test fails on any call to the fetcher).
- With prices on, Net worth values a Fidelity account at quantity × the latest close, with its price date and day change,
  and the chart follows daily closes from the file's date on.
- A symbol the source doesn't know, an option and a CUSIP fund keep their file values; money market counts as cash.
- Offline or with Yahoo failing, the app shows the last prices and their date; nothing errors.
- Everything existing passes unchanged; `core.net_worth` stays within 20% with a year of prices.

## Out of Scope (Deferred)

- The investments view itself (allocation, holdings across accounts, movers, per-holding and per-account pages): its
  own spec, next.
- Intraday prices; non-USD listings; prices for bonds and CUSIP-only funds; dividends.
- Inferring trades after a file from bank transfers.

## Open Questions

None. Settled on 2026-12-01: Yahoo's chart endpoint, with Kraken as the crypto fallback (Settings names the source);
fetched through Tauri's http plugin (`tauri-plugin-http` and `@tauri-apps/plugin-http`), scoped to those two hosts;
off by default with a one-click "Get daily prices" on Net worth.
