# Spec: brokerage-import, V1

Status: implemented, shipped in 0.15.0 · Module of [capability-map.md](capability-map.md) · Depends on `net-worth-core` (shipped
in 0.15.0) and `import-review` (shipped). Built from a real Fidelity positions file and a real Robinhood monthly
statement (their layouts only; no names, account numbers or figures from them appear in code or tests).

## Objective

Net worth knows your bank accounts, cards, home and loans, but not your investments, which for many people are most of
it. Brokerages let you download what you hold. This reads those files: each investment account becomes a line on Net
worth (under **Investments**) with its holdings, valued as of the file's date, and each newer file adds a dated
snapshot, so the chart shows your investments over time. Nothing is fetched from the internet (daily prices are the
next module, `price-updates`, off by default).

User stories:

- I download Fidelity's positions CSV and drop it in. It holds two accounts, my brokerage account and my employer's
  401(k). The first time, SlayBudget asks which SlayBudget account each one is (or makes them), then remembers. Net
  worth shows both under Investments, "From your Nov 30 positions file", with their holdings in the detail.
- A month later I drop in a new file: the values update, the old ones stay as history, the 1-year chart includes them.
- My 401(k) funds have no ticker (a CUSIP like `123456789`). They keep the value the file gives.

## What the Fidelity positions CSV says (the layout this is built from)

- Header: `Account number, Account name, Symbol, Description, Quantity, Last price, Last price change, Current value,
  Today's gain/loss dollar, Today's gain/loss percent, Total gain/loss dollar, Total gain/loss percent, Percent of
  account, Cost basis total, Average cost basis, Type`, and a trailing empty field on every row.
- **Several accounts in one file**, each row naming its account (number and name). A workplace 401(k) row's account
  name is the employer and its number is short.
- **Cash:** a money-market core position, its symbol ending in `**` (e.g. `FZFXX**`), description "HELD IN MONEY
  MARKET", with only a current value. It's cash in the account, not a fund.
- **Funds without a ticker:** the symbol is a 9-character CUSIP.
- Amounts like `$1234.56`, `+$250.10`, `-$0.42`; prices with up to 4 decimals (`$12.3456`); quantities with up to 3
  decimals; percents; an empty `Type` for plan accounts.
- After a blank line: disclaimer paragraphs in quotes, then **`"Date downloaded Nov-30-2026 9:05 a.m ET"`**: the as-of
  date for every value in the file (read from the text, as the "8 OF 12" rule reads plans).

## What the Robinhood monthly statement (PDF) says

- Page 1: the period ("10/01/2026 to 10/31/2026"; its last day is the as-of date), "Individual Account #:*****1234"
  (the last four digits match the account next time), and **Account Summary** with Opening and Closing columns for
  Net Account Balance (cash), Total Securities and Portfolio Value. The opening values are the account's value on the
  day before the period: a second dated point from the same file.
- Page 2, **Portfolio Summary**: per holding, the name on one line and "Estimated Yield: …" on the next, then Sym/Cusip,
  Acct Type (Margin / Cash), Qty (up to 6 decimals), Price (5 decimals, `$123.45000`), Mkt Value, Est. Dividend, % of
  Total Portfolio; then **Total Securities**, **Brokerage Cash Balance** and **Total Priced Portfolio**. No cost basis.
- Page 3, Account Activity (dividend reinvestments, buys, sells): not read in V1. Page 4 and after: notices.

## Rules in detail

**Recognizing the file.** A CSV whose header has `Account number`, `Symbol`, `Quantity`, `Current value` (and the
Fidelity set above) is a **positions file**, not a statement: it creates no transactions. Its as-of date is the
"Date downloaded" line; without one, the file's own date isn't guessed: the import asks for it ("As of which day?",
default today).

**Robinhood monthly statements** (PDF) are recognized by "Robinhood" and a "Portfolio Summary" with "Securities Held in
Account"; they save the closing snapshot (holdings, cash, total) as of the period's last day, and a total-only point for
the day before the period from the opening Portfolio Value (no holdings). A later statement's closing never changes an
earlier one's.

**OFX/QFX investment statements** (the standard any brokerage's "Quicken" download uses): `<INVPOSLIST>` with
`<POSSTOCK>`, `<POSMF>`, `<POSOPT>`, `<POSOTHER>` (`<SECID><UNIQUEID>` CUSIP, `<UNITS>`, `<UNITPRICE>`, `<MKTVAL>`,
`<DTPRICEASOF>`), `<SECLIST>` for names and tickers, `<INVBAL><AVAILCASH>` for cash, `<DTASOF>` in `<INVPOSLIST>` for the
date. One account per file (`<INVACCTFROM><ACCTID>`). Investment transactions in the file are not imported in V1.

**Accounts.** Each account in a file is matched to a SlayBudget account by a clue on its account number (the existing
account clues, kind `number`), so the second file needs no question. The first time, the review step lists each
account in the file ("Individual - TOD ·· 1234", "ACME CORP ·· 12345") with "New account" (named from the file:
"Fidelity Individual - TOD", "ACME CORP 401(k)" when the number is short and the name isn't a registration;
editable) or an existing one. An account that holds positions is an **investment account**: Net worth reads its
snapshots instead of rolling transactions.

**Snapshots.** Each account in each file saves one **snapshot**: as-of date, total value (sum of current values, cash
included), cost basis total (sum of the rows that have one), and its holdings: symbol, description, kind (cash / with a
ticker / without a ticker), quantity (exact, in millionths), price (exact, in millionths of a dollar: Robinhood gives
5 decimals), value, cost basis. A second file for the same account and the same day replaces that day's snapshot; an
older file adds history without changing today's value. The same file twice is "already imported" (the file-hash rule).
Undo Import removes its snapshots.

**On Net worth.** Investment accounts group under **Investments**: value = the latest snapshot on or before the day
(none before the first), "From your Nov 30 positions file". The detail shows its holdings: name and symbol, quantity,
price, value, gain (value − cost, in color and words: "+$1,250 (25%)"), share of the account, and "Cash" for the
money market. History uses each snapshot as a step (as asset values do). Accounts with no snapshot keep today's rules.

**Currency.** Values are in the account's currency (Fidelity: USD; OFX `<CURDEF>`), converted for display as balances
are.

## Tech Stack

Rust: the parsers (CSV and OFX), storage, matching and net worth's reading; one migration (26: `holdings_snapshots`,
`holdings`; backed up first); the memory IPC mirrors the parser and storage on a shared fixture. React: the review step
for positions files and the holdings detail on Net worth. No new dependency.

## Commands

```
Full check (gate for every commit): npm run check
Rust tests:                         cargo test -p slaybudget-core --test brokerage_import_test
Model tests:                        npx vitest run src/features/net-worth
Benchmarks:                         npm run bench -- --only <id>
Sample-data preview:                npm run dev   (Import a positions file; Net worth → Investments)
```

## Project Structure

```
crates/core/migrations/0026_holdings.sql       → holdings_snapshots, holdings
crates/core/src/import/positions.rs            → NEW: Fidelity positions CSV, Robinhood statement PDF, OFX positions → Positions
crates/core/src/net_worth/holdings.rs          → NEW: save snapshots, latest on a day, history steps
crates/core/src/import/{pipeline,review}.rs    → route positions files; review lists the file's accounts
crates/core/tests/brokerage_import_test.rs     → NEW tests; fixtures/positions_fidelity.csv (made-up values),
                                                 fixtures/positions.ofx, fixtures/positions.json (shared with TS)
src/lib/positions.ts (+ ipc.ts, types.ts)     → memory IPC mirror
src/features/import/…                          → the review step for a positions file
src/features/net-worth/…                       → Investments group and the holdings detail
README, CHANGELOG, site FAQ                    → "Can SlayBudget show my investments?", screenshot
```

## Code Style

As net-worth-core: integer cents; quantities in millionths and prices in millionths of a dollar, so nothing is a
float; pure parsing functions returning plain structs:

```rust
/// A positions file: what each account held, and when.
pub struct Positions { pub as_of: Option<NaiveDate>, pub accounts: Vec<PositionsAccount> }
```

## Testing Strategy

Rust tests for both parsers (on fixtures shaped exactly like the real files, with made-up numbers), storage, matching
and net worth; vitest for the memory mirror (shared fixture), the review step and the holdings detail. Every test is
seen failing first. Benchmarks (the rule): `core.import_positions` (a 3-account, 200-holding CSV, and a Robinhood PDF) and
`screen.first_open.net_worth` re-timed with investment accounts in the bench data.

Edge cases (each is a test):

1. The Fidelity layout is recognized as positions, not transactions; a bank CSV is not.
2. Two accounts in one file become two accounts; each row lands in its own.
3. The money-market `FZFXX**` row is cash: value only, counted in the account's total, kind cash.
4. A CUSIP symbol (`123456789`) is a fund without a ticker: it keeps the file's value; a ticker (`VOO`) is marked as one.
5. Amounts with `$`, `+`, `-` and percents parse exactly; a 4-decimal price and a 3-decimal quantity are kept exactly.
6. The trailing empty field and an empty `Type` don't break a row; the disclaimer paragraphs and blank lines are ignored.
7. "Date downloaded Nov-30-2026 9:05 a.m ET" gives Nov 30, 2026; without it, the review asks for the date.
8. An account's total is the sum of its current values (cash included); cost basis sums only rows that have one.
9. First import: the review lists each account with a suggested name; the second file is matched by account number
   with no question.
10. The same file twice: already imported. A new file the same day replaces that day's snapshot; an older file adds
    history and today's value stays.
11. Undo Import removes the snapshots it saved (and nothing else).
12. Net worth: an investment account's value is its latest snapshot on or before the day; none before the first; it
    groups under Investments with "From your Nov 30 positions file".
13. History steps at each snapshot; the 1-year chart includes investments.
14. Holdings detail: gain = value − cost ("+$1,250 (25%)", "-$1" in words and color), share of account, cash shown as
    Cash; a row without cost basis shows no gain.
15. OFX: `INVPOSLIST` stocks and mutual funds with `SECLIST` names and tickers, `AVAILCASH` as cash, `DTASOF` as the
    date, `CURDEF` as currency.
16. A positions file creates no transactions, bills or categories.
17. Migration 26 on a database at 25: backed up, nothing else changed.
18. The memory IPC agrees with Rust on the shared fixture.
19. Robinhood PDF: the period's last day is the as-of date; the holdings table across its two-line rows (name, then
    "Estimated Yield"); a 6-decimal quantity and a 5-decimal price kept exactly; Brokerage Cash Balance as cash; Total
    Priced Portfolio equals the holdings plus cash; the opening Portfolio Value saves a total-only point the day
    before the period; no cost basis, so no gain shown.
20. Robinhood: "Account #:*****1234" matches the account next month by its last four digits.
21. A Robinhood statement's Account Activity creates no transactions.
22. No figure from your real files appears in the repository (the fixtures are made up; checked by a test that the
    fixture's account numbers are the made-up ones).

## Boundaries

- **Always:** test first; benchmarks with the feature; README, changelog and site; the dev window for your review.
- **Ask first:** importing investment transactions (buys, sells, dividends) into Transactions; fetching prices.
- **Never:** put anything from your real statements in the repository or a test; send anything off the Mac; give
  investment advice (a concentration or allocation note is information, not advice, and is deferred anyway).

## Success Criteria

- Dropping in a Robinhood monthly statement gives its account's holdings as of the period's last day, and a point for
  the day before it; next month's statement is matched with no question.
- Dropping in your Fidelity positions file gives two investment accounts on Net worth with their holdings, valued as of
  Nov 30, 2026; a second file is matched with no question and adds history.
- An OFX/QFX positions download from any brokerage that offers one imports the same way.
- All edge cases are tests that pass; `npm run check` and clippy pass; new benchmarks recorded.

## Out of Scope (Deferred)

- **Schwab, Vanguard and E*TRADE positions CSVs**: each needs a real file to build its layout; OFX covers them meanwhile.
- Investment transactions (buys, sells, dividends, contributions) and returns over time.
- Daily prices (`price-updates`, opt-in).
- Allocation, concentration ("one holding is most of this account") and fee notes: later insight cards.
- Options and crypto positions beyond showing their file value.

## Open Questions

None. Settled on 2026-11-30: V1 is the Fidelity positions CSV, Robinhood statement PDFs and OFX/QFX positions. Not
answered, so the default stands: it ships in the same release as net-worth-core.
