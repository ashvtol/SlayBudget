# Spec: investments-view, V1

Status: implemented, shipped in 0.16.0 (approved 2026-12-01) · Module of [capability-map.md](capability-map.md) · Depends on `brokerage-import` (shipped
in 0.15.0) and `price-updates` (built, unreleased)

## Objective

Investments now sit inside Net worth, one account at a time: open the Fidelity account to see what it holds. People with
two or three brokerages and a crypto exchange can't answer the questions Copilot's Investments tab answers at a glance:
what all of it is worth today and how that moved, what it's made of (stocks, funds, crypto, cash), how much VOO they own
across every account, and what moved most today. This module adds an **Investments** page that answers those, from the
holdings already imported and, when daily prices are on, from the closes already stored. It fetches nothing new and
sends nothing.

## New Behavior

**1. Its own page.** "Investments" in the sidebar under Net worth (⌘9). With no investment account yet, the page says
"Import a positions file from your brokerage or exchange" with a button to Import and the list of supported files.

**2. The header.** Total value of every investment account, the day's change when daily prices are on ("+$412 · +0.8%
today · Prices from Dec 1 close"), or "Values from your files · latest Nov 30" when they're off, with the one-click
"Get daily prices" from Net worth. Below it, a chart of the total over 1M, 3M, YTD, 1Y and All (the same ranges and
control as Net worth): daily points from each file's date when prices are on, steps at each file when off. The range's
change reads "+$1,240 (+3.1%) in 1 year, including money you added or took out", since the app can't tell growth from
deposits.

**3. Allocation.** One bar, split by type, with a legend of value and share: Stocks, ETFs, Mutual funds, Crypto,
Options, Cash, Other. The type comes from the price source when it's known (EQUITY, ETF, MUTUALFUND, CRYPTOCURRENCY,
MONEYMARKET counts as Cash), else from the file: crypto → Crypto, option → Options, cash → Cash, a fund → Mutual funds,
a ticker → "Stocks and ETFs" (one slice, with "Turn on daily prices to tell stocks from ETFs" under the legend). Options
count at their file value, which may be negative (a short option): a negative slice isn't drawn and is listed in the
legend as negative. Clicking a slice filters the holdings list below to that type.

**4. Holdings across accounts.** One row per holding, summed across accounts: symbol and name, quantity, price with its
date, today's change (prices on), value, gain since cost and share of the total, largest first, cash last. A holding
in two accounts shows "2 accounts" under its name. Holdings without a symbol (a CUSIP-only fund) are one row per
description. Cost and gain are summed only where every account knows the cost; else gain reads "—" with "Cost
unknown in 1 account". Sort by value (default), today's change or gain.

**5. Top movers.** With prices on, the three biggest gainers and three biggest losers today by percent, among priced
holdings, each with its change and value; a holding moving 0% isn't listed; hidden with prices off.

**6. A holding's page.** Clicking a row opens it: its price chart from stored closes (1M, 3M, 1Y, all stored), or
"Turn on daily prices to see this price over time" when off; quantity, value, cost and gain, per account; and what
changed since each account's previous file ("+3 shares since your Oct 31 file", "New since Oct 31", or "Sold since Oct
31" for a holding in the previous file and not the latest, with its value then). Back returns to the list where it was.

**7. Net worth stays as it is.** Its Investments group and each account's holdings detail keep working; the group gets a
"See all investments" link to the new page.

## Tech Stack

Rust core: an `investments` module reading what already exists (`holdings`, `prices`, `price_symbols`, the net worth
valuation). Commands: `investments_summary(day)` → total, day change, allocation, combined holdings, movers, priced-on
and as-of dates; `investments_history(from, to)` → the investment accounts' total per point, reusing net worth's history
(so the two pages never disagree); `holding_detail(key, day)` → closes, per-account rows, changes since previous files.
No migration. The memory IPC mirrors all three, checked on a shared JSON fixture like `prices_valuation.json`. Frontend:
`src/features/investments/` (page, allocation bar, holdings table, holding page), the nav entry, and charts from
`src/features/charts`.

## Commands

`cargo test -p slaybudget-core`, `npm test`, `npm run check`; benchmark `core.investments_summary` (5 accounts, 50
symbols, a year of closes) and the Investments page in the screen timings.

## Testing Strategy

- Core: combining one symbol across two accounts (quantities, values, costs; cost unknown in one); a CUSIP fund by
  description; allocation with types known and unknown, money market as cash, a short option; movers with ties, zero
  change and an unpriced symbol; history equal to the Net worth history's investment part on the same days; changes
  since the previous file (added, sold, new, a first file with no previous).
- Mirror: the same fixture through Rust and the memory IPC.
- Page: empty state, prices off (no movers, "Values from your files", the allocation note) and on, filtering by a slice,
  sorting, the holding page and Back, the "See all investments" link.

## Boundaries

- **Always:** integers only (cents, millionths); every price shows its date; the page works the same offline; the
  Investments total equals the sum of investment accounts on Net worth on the same day.
- **Ask first:** new sources or fetching anything beyond the daily closes price-updates already stores; a new table.
- **Never:** send anything; call a change "return" or "performance" when it includes deposits; trade or link to a
  brokerage.

## Success Criteria

- With two accounts holding VOO, the page shows one VOO row with the summed quantity and value, and "2 accounts".
- Allocation shares add up to 100% of the positive slices; the type matches the price source when known.
- The Investments total and history equal Net worth's investment accounts on every day of the range.
- With prices off nothing on the page asks the network and no movers appear; with prices on, movers and the holding's
  price chart use stored closes.
- `core.investments_summary` under 20 ms on the benchmark data; everything existing passes unchanged.

## Out of Scope (Deferred)

- Returns that separate growth from deposits (time-weighted or money-weighted): needs transfers matched to accounts.
- Target allocation and rebalancing hints; sectors, regions and fund look-through.
- Dividends and income; realized gains and tax lots.
- Benchmarks against an index (S&P 500) on the chart.
- The sidebar listing investment accounts under "spent this month" (a separate small fix).

## Open Questions

None. Settled on 2026-12-01: its own sidebar page under Net worth (⌘9); with prices off, tickers are one "Stocks and
ETFs" slice with a note.
