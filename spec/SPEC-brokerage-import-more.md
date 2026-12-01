# Spec Delta: brokerage-import, more sources (V2)

Status: implemented, shipped in 0.15.0 (amended 2026-11-30 with Robinhood activity, item 9) · Delta to [SPEC-brokerage-import.md](SPEC-brokerage-import.md)

## Objective

Brokerage import reads Fidelity's positions CSV, Robinhood's monthly PDF and OFX/QFX. People also hold accounts at
Schwab, Vanguard, E*TRADE and Merrill, and crypto at exchanges like Kraken and Coinbase. This adds their exports, makes
the Fidelity reader tolerant of the variants others have seen, and makes
Import handle a drop of mixed files (statements, positions, unknown ones) smoothly, saying what each file is.

## Where the layouts come from (researched 2026-11-30)

Every layout below is taken from a public source; every fixture we write is made up in that shape (no real data):

- **Schwab positions CSV** (individual and "All accounts"): exact header and rows from FINporterChuck's tests (Apache
  2.0, <https://github.com/open-portfolio/FINporterChuck>) and gloomberb's fixtures (MIT,
  <https://github.com/gloom-sh/gloomberb>, `src/portfolio/positions-import/fixtures/`).
- **Vanguard, E*TRADE, Merrill positions CSVs, a Fidelity variant**: gloomberb's fixtures (as above).
- **Kraken Balance Export** (crypto holdings on a date: Currency/Symbol, Wallet, Quantity, Price (USD), Total Value
  (USD), a total): Kraken's help page <https://support.kraken.com/articles/balance-export>. The CSV's exact header
  text isn't published; matching is by those field names, loosely.
- **Coinbase transaction history CSV** (Timestamp, Transaction Type, Asset, Quantity Transacted, Price Currency /
  Spot Price Currency, Price at Transaction / Spot Price at Transaction, Subtotal, Total, Fees and/or Spread, Notes;
  the header changed over the years): BittyTax's parser (<https://github.com/BittyTax/BittyTax>,
  `src/bittytax/conv/parsers/coinbase.py`). Coinbase offers no holdings export, only transactions.

## Current Behavior

See SPEC-brokerage-import: Fidelity positions CSV (exact header match, "Account number" lowercase n), Robinhood PDF,
OFX/QFX; one review per positions file on Import; holdings kinds cash / ticker / fund.

## New Behavior

**1. Fidelity, tolerant.** Header matched ignoring case and spacing ("Account Number" and "Account number"); option rows
(a symbol with a leading space or dash, negative quantity and value) kept as holdings with their sign; a "Pending
Activity" row kept as cash named "Pending activity"; values like `$-250.00` (sign after the dollar).

**2. Schwab positions CSV.** Individual (`"Positions for account Individual ...234 as of 12:52 PM ET, 2023/04/23"`)
and All accounts (`"Positions for CUSTACCS as of 04:10 PM ET, 01/15/2025"`, then a block per account starting with
its title line `"Individual ...111"`). Header `Symbol, Description, Quantity, Price, …, Market Value, …, Cost Basis, …,
Security Type`. "Cash & Cash Investments" is cash; "Account Total" is the check (holdings must add up to it). The as-of
date is the "as of" date (both `YYYY/MM/DD` and `MM/DD/YYYY` appear). Account: title and last digits ("...234").

**3. Vanguard CSV.** A holdings section `Account Number, Investment Name, Symbol, Shares, Share Price, Total Value`
(rows grouped by account number, blank lines between accounts), then a transactions section (ignored). No date in the
file: the review asks ("As of", default today). Money-market funds (Settlement Fund, VMFXX) count as cash.

**4. E*TRADE CSV.** An "Account Summary" section names the account (`"Individual Brokerage -0000"`); "View Summary -
All Positions" lists `Symbol, Last Price $, …, Quantity, Price Paid $, …, Total Gain $, Total Gain %, Value $`;
`CASH` and `TOTAL` rows (cash, and the check); "Generated at Jan 15 2025 04:33 PM ET" is the date. Cost = Price Paid ×
Quantity.

**5. Merrill CSV.** One row per holding with `COB Date` (the as-of date), `Account #`, `Account Registration`,
`Symbol`, `CUSIP #`, `Security Description`, `Quantity`, `Price ($)`, `Value ($)`, `Unrealized Gain/Loss ($)`; `--`
means empty; a bank deposit program row is cash; a bond without a symbol is a fund-like holding by its CUSIP.

**6. Crypto: Kraken Balance Export (CSV).** Each asset with its quantity, price and value in USD on the export's date
(Spot and Earn wallets of one asset add up into one holding, the wallets listed in its description); fiat (USD, EUR…)
is cash. A new holding kind **crypto**: valued from the file, and kept apart from stock tickers (BTC the coin is not a
stock ticker) for daily prices later. The date: from the file when it says, else asked.

**7. Crypto: Coinbase transaction history (CSV).** Quantities per asset worked out from the whole history (buys,
receives and rewards add; sells, sends and fees subtract; a Convert moves from one asset to another), as of the last
transaction's date, each valued at its **last transaction price**, marked "price from Oct 3" (an estimate, until daily
prices). A file that starts after the account opened would give wrong quantities, so the review says "Coinbase files
list transactions; quantities assume this file starts when the account opened" and shows each quantity to confirm.

**9. Robinhood account activity (CSV): recognized, not imported as a statement.** Header `Activity Date, Process
Date, Settle Date, Instrument, Description, Trans Code, Quantity, Price, Amount` (seen in a real file, 2026-11-30);
descriptions can span lines inside quotes; outflows in parentheses (`($0.41)`); codes like Buy, Sell, CDIV; a footer
saying it excludes Robinhood Crypto. It lists transactions, often not from the account's start, so it can't give
holdings, and today it would import as a bank statement (Date, Description, Amount): about a hundred "Buy −$0.41" rows.
It is recognized and refused with: "This is Robinhood's account activity, not your holdings. For holdings, drop a
monthly statement (Account → Statements, PDF)." (Importing its dividends as income is deferred, below.)

**8. Import, smoothly across sources.**
- One drop can mix statements, positions files, PDFs and unsupported files; each file's line says what it was
  recognized as ("Schwab positions · 2 accounts", "Coinbase history · 4 assets", "Citi Costco statement · 12 added").
- Reviews queue one at a time (statements and positions alike), with "Import the rest without review" for statements
  and a "Skip" for each.
- An unsupported file says why and what to do: `.xlsx`/`.xls` "Save it as CSV and drop it again"; a CSV nobody
  recognizes "Not a statement or holdings file SlayBudget knows. These work: …" (the list below).
- Import gets a **What can I import?** list: banks and cards (CSV, PDF, OFX/QFX/QBO, QIF), brokerages (Fidelity,
  Schwab, Vanguard, E*TRADE, Merrill, Robinhood PDF, any OFX/QFX) and crypto (Kraken balances, Coinbase history),
  each with where to download it. A CSV SlayBudget doesn't recognize is refused (no guessing at columns).

## Success Criteria

- Robinhood activity: a made-up fixture in its layout (multi-line quoted descriptions, parentheses) is recognized,
  refused with the message, and never reaches the statement parser (no transactions).
- A **detection matrix** test: every fixture (each layout above, plus the existing bank fixtures) is recognized as
  exactly its own format and no other.
- Each format: accounts, holdings (kinds, exact quantities and prices), cash, the as-of date (or asked), and the total
  check, each a test on a made-up fixture in the researched layout, in Rust; the memory IPC mirrors the CSV formats on
  a shared fixture.
- Coinbase: buys, sells, sends, receives, rewards, fees and a Convert give the right quantities; prices are the last
  transaction's, marked as estimates.
- Import page tests: a drop of five mixed files (a bank CSV, a Fidelity positions CSV, a Schwab one, an `.xlsx` and an
  unknown CSV) gives five correct result lines, two reviews in turn, and nothing saved for the two it can't read.
- Migration 27 (backed up first) lets holdings be crypto; nothing else changes.
- What already works keeps working: every existing test passes unchanged.
- Benchmarks: `core.import_positions` per format; no screen 20% slower.

## Boundaries

Inherits SPEC-brokerage-import's. Added: **Never** fetch a price to value crypto (that's `price-updates`, opt-in);
Coinbase values stay marked as estimates. **Ask first:** importing crypto or brokerage transactions as transactions.

## Out of Scope (Deferred)

- Interactive Brokers (Flex queries), Ally, SoFi, Wealthfront, Betterment exports: each when a real or documented
  layout is in hand (OFX/QFX covers them meanwhile).
- Coinbase Pro / Advanced, Binance, Gemini and wallet exports.
- Crypto and brokerage transactions (buys, sells, rewards) as transactions; cost basis from Coinbase history.
- `.xlsx` reading (no new dependency): the message asks to save as CSV.
- Robinhood activity's dividends (CDIV) as income transactions, and its "N shares at" facts as holdings checks.
- A generic holdings CSV (any Symbol / Quantity / Value columns): left out by choice; unknown CSVs are refused.

## Open Questions

None. Settled on 2026-11-30: Coinbase holdings are valued at their last transaction price, marked as estimates; no
generic holdings CSV (unknown CSVs stay refused); everything ships with net worth and brokerage import as 0.15.0.
