# Spec: net-worth-core, V1

Status: implemented, shipped in 0.15.0 · Module of [capability-map.md](capability-map.md) · From the Wealthi research
(`docs/launch/competitors/wealthi.md`, idea 1) and the Liquify research (idea 4, savings goals). Depends on
`import-review` (shipped: statement balances arrive through it).

## Objective

SlayBudget knows where your money went but not where you stand: what's in checking, what you owe on the cards, what the
house and the car are worth, how fast the car loan is going down. This adds a **Net worth** page, local and by hand
where a statement can't say, with savings goals on top.

User stories:

- My checking account's statement says "Ending balance $4,212.40 on Nov 28". Net worth shows Citi Checking $4,212 "from
  your Nov 28 statement", and after I import December's card charges it moves with them ("+ 6 transactions since").
- My Amex CSV has no balance. I set "I owe $1,240 today" once; after that it follows my charges and payments.
- I add my home ($420,000), my car ($18,000) and my mortgage ($310,000 at 6.1%, $1,890 a month, paid by my "Mortgage"
  bill). Net worth adds them up with a 1-year chart, says what share of my assets I owe, and "Paid down $314 this
  month" (the mortgage payment minus its interest).
- I set a goal "Emergency fund $9,000 by Dec 2027", linked to my savings account: "$640 a month · 42%". SlayBudget
  suggests $24,000 (6× what I spend a month).

## How it works today (what this builds on)

- **Accounts are sources** (`sources`: name, kind, institution, currency, `account_type` card / checking / savings,
  profile). Settings → Accounts edits them.
- **Statement balances** (migration 21): each import stores the file's closing balance when it says one
  (`imports.balance_cents`, `balance_on`; held positive, owed negative): OFX/QFX/QBO `LEDGERBAL`, a CSV balance column,
  a PDF "New/Ending/Closing balance". The import review shows it ("You owe $1,240 on Nov 28"). Nothing reads it yet.
  On your data today no import has one (the files are CSVs without a balance column, or older than migration 21), so
  balances set by hand are the main path for now.
- **Transfers** between your accounts are paired (`transfer_pair_id`), and card payments are excluded from spending.
- **Bills** (Recurrings) know a loan or mortgage payment's amount, day and charges.
- **Money habits** works out monthly spending (`avgIncome`, spending by month) and an emergency-fund idea.
- **FX**: amounts show in your display currency (`display_cents`, memory `shown()`).

## The parts

### 1. Account balances

Every account (source) has a balance **as of a date**, from the most recent of:

- a **statement balance** (the latest import that has one), or
- a **balance you set** ("Balance today", or on a date; for a card, "I owe" is entered as a positive amount and stored
  as owed).

Then it **rolls forward**: the known balance plus every transaction in that account posted after its date (a charge
lowers it, a deposit or payment raises it). The page says where the number comes from: "From your Nov 28 statement",
"Set by you on Nov 3", and "+ 6 transactions since" when it rolled. A balance set later than a statement wins, and the
other way round. An account with neither shows "Add a balance" and counts nothing.

Cards and accounts marked card are debts when they owe (negative); checking and savings are assets. An account in
another currency is converted at the rate on its date (the existing FX rule).

### 2. Assets and debts you add by hand

- **Assets:** name, kind (Home, Vehicle, Cash, Metals, Investments, Other), value, date. Updating the value adds a
  dated value (the old ones stay: that's its history). Optional profile.
- **Debts (loans):** name, kind (Mortgage, Car loan, Student loan, Personal loan, Other), balance, date, interest rate
  (APR, optional), monthly payment (optional; filled from the bill when one pays it), **paid by** (a bill, optional).
  Optional profile.
  - With a rate and a payment: **payoff date** (months = −ln(1 − r·B/P) / ln(1 + r), r = APR/12), "Paid off in Mar
    2041"; a payment that doesn't cover the interest says so ("$1,200 doesn't cover the $1,580 interest").
  - **Paid by a bill:** each charge of that bill after the balance's date lowers the balance by the payment minus a
    month's interest (rate known) or by the whole payment (no rate), shown as an estimate ("about $308,688, after 2
    payments") until you set the balance again. The bill's charges count in spending exactly as today (a mortgage
    payment is still a bill in Free to spend); net worth only reads them.

### 3. The Net worth page

A new sidebar page **Net worth** (after Cash flow):

- **Net worth** today, with the change against a month ago, and a chart: 1 month, 3 months, 1 year, All.
- **Assets** and **Debts**, grouped (Cash: checking and savings; Investments; Property; Vehicles; Other / Cards;
  Loans), each line with its amount, its source line ("From your Nov 28 statement · + 6 transactions"), and a small
  1-year sparkline. Click a line to edit it (set a balance, update a value, loan details).
- **Debt-to-asset ratio:** "Debts are 42% of assets", in words and color (green under 50%, orange to 80%, red above;
  rules of thumb, said as such).
- **Paid down this month:** how much debt balances fell since the month started (cards and loans; a new charge on a
  card counts against it).
- **History is computed, not stored:** any account's balance on any past day is its known balance rolled back or
  forward with the transactions between; an asset's value on a day is its latest value on or before it. So the chart
  goes back as far as your data, with no daily snapshots. (The capability map's "dated snapshots" are these dated
  balances and values.)
- Profiles: the combined view sums everything; a profile shows its own accounts and items (no profile: combined only).

### 4. Savings goals

On the Net worth page, **Goals**: name, target amount, by date (optional), progress **by hand** (an amount you have) or
**linked to an account** (its balance).

- Shows: "$3,780 of $9,000 · 42%", and with a date "$640 a month to reach it by Dec 2027" (what's left ÷ months left,
  rounded up to the dollar); past the date and not reached: "$5,220 to go" (no scolding); reached: "Reached" in green.
- **Emergency fund suggestion:** a goal named Emergency fund suggested at 6× your average monthly spending over the
  last 3 complete months, rounded to $100 ("Suggested: $24,000, 6 months of spending"); saved only when you click.

## Tech Stack

Rust (rusqlite) for storage, balances, rolling forward and loan maths; React/TypeScript for the page and the pure chart
and goal maths (vitest); the memory IPC mirrors Rust on a shared fixture. One migration (25, backed up first): tables
`balances` (source_id, cents, on, origin 'set'), `assets` + `asset_values`, `debts` (+ `debt_balances`), `goals`. No new
dependency (the chart reuses the existing SVG chart pieces).

## Commands

```
Full check (gate for every commit): npm run check
Rust tests:                         cargo test -p slaybudget-core --test net_worth_test
Model tests:                        npx vitest run src/features/net-worth
Benchmarks:                         npm run bench -- --only <id>
Sample-data preview:                npm run dev   (Net worth)
```

## Project Structure

```
crates/core/migrations/0025_net_worth.sql      → balances, assets, asset_values, debts, debt_balances, goals
crates/core/src/net_worth/{mod,balances,loans,goals}.rs → storage, roll-forward, history, payoff, paid down
crates/core/tests/net_worth_test.rs             → NEW Rust tests (+ fixtures/net_worth.json shared with TS)
src-tauri/src/commands.rs                       → net worth commands
src/features/net-worth/                         → NEW page, model (+tests), forms, chart, goals
src/lib/ipc.ts, src/lib/types.ts, src/lib/sample-data.ts → mirror; sample data gains balances, a home, a car loan, a goal
src/app/shell (sidebar)                         → the Net worth link
README.md, CHANGELOG.md, site FAQ               → a Net worth row, FAQs, screenshot
```

## Code Style

As in the rest of the core: integer cents, `NaiveDate`, pure functions over loaded data, plain copy that never judges:

```rust
/// Months to pay off `balance` at `apr` with `payment` a month; None when the payment doesn't cover the interest.
pub fn payoff_months(balance: i64, apr_bp: i64, payment: i64) -> Option<u32>
```

Rates are stored in basis points (6.10% = 610).

## Testing Strategy

Rust integration tests for storage, migration, rolling forward, loan estimates and history; vitest for the page model,
goals and the chart; the memory IPC checked against Rust on a shared fixture. Every test is seen failing first.
Benchmarks (the rule): `core.net_worth` (history for 1 year on the M and L generated data) and
`screen.first_open.net_worth`.

Edge cases (each is a test):

1. Statement balance $4,212.40 on Nov 28, then charges of $50 and $20 and a $1,000 deposit after: $5,142.40, "+ 3
   transactions since".
2. Transactions on the balance's own date are already in it (not added again).
3. A balance set by hand on Dec 2 beats a Nov 28 statement; a statement on Dec 10 beats both.
4. A card: "I owe $1,240" stores −$1,240; a $300 charge after makes it owe $1,540; a $1,000 payment, $540.
5. An account with no balance shows "Add a balance" and counts nothing (net worth isn't wrong, just incomplete; the
   page says "2 accounts have no balance").
6. History: the balance 30 days ago is the known balance rolled back through the transactions between.
7. An account in EUR converts at the rate on each day shown.
8. Asset values: the value on a date is the latest on or before it; none before its first value.
9. Loan payoff: $310,000 at 6.10%, $1,890 a month → 354 months (interest $1,575.83 the first month); a payment under
   the monthly interest ($1,500) → "doesn't cover the $1,576 interest", no date.
10. Loan paid by a bill: two charges of $1,890 after the balance date at 6.10% → about $309,370.07 (each month the
    payment minus a month's interest), marked an estimate; setting the balance again resets it.
11. A loan with no rate paid by a bill drops by the whole payment.
12. Debt-to-asset ratio: 42% green, 65% orange, 90% red; no assets: no ratio ("Add an asset to see the ratio").
13. Paid down this month: a loan 2 payments lower and a card $200 higher net out; a new debt added this month doesn't
    count as paid down.
14. Goals: $3,780 of $9,000 by Dec 2027 from Nov 2026 → 13 months → $402 a month (rounded up); linked to a savings
    account follows its balance; past date "$5,220 to go"; reached "Reached".
15. Emergency fund suggestion: 6 × average monthly spending of 3 complete months, rounded to $100; none with less than
    one month of spending.
16. Profiles: combined sums all; a profile shows its own; an item with no profile shows in combined only.
17. Migration 25 on a database at 24: backed up, nothing else changed.
18. Deleting an account (source) deletes its set balances; a bill deleted unlinks a loan's "paid by" (loan kept).
19. The memory IPC agrees with Rust on the shared fixture (balances, history, payoff, paid down).
20. No layout shift on hover; Navy and Daylight; amounts and states in words, not color alone.

## Boundaries

- **Always:** test first; benchmarks with the feature; the dev window for your review; README, changelog and site
  updated; Apple HIG.
- **Ask first:** changing how a loan or card payment counts in spending or Free to spend; fetching any price or value
  from the internet (that's `price-updates`, opt-in).
- **Never:** send anything off the Mac; guess a balance a statement or you didn't give (rolling forward only adds your
  own transactions to a known balance); judging copy ("you're drowning in debt").

## Success Criteria

- On the sample data, Net worth shows accounts with balances (one from a statement, one set by hand, one rolled
  forward), a home, a car loan paid by a bill, the ratio, paid down, a 1-year chart and a goal.
- On your data, setting balances on your four accounts gives a net worth that moves with your next import.
- All edge cases are tests that pass; `npm run check` and clippy on the Tauri crate pass; new benchmarks recorded.

## Out of Scope (Deferred)

- Brokerage holdings from statements (`brokerage-import`) and daily prices (`price-updates`).
- Net worth insight cards on the Dashboard ("Net worth up $2,100 this month") and Ask questions (later modules).
- Re-reading balances from files imported before migration 21 (the files aren't kept; set the balance once instead).
- Credit-card statement closing days and "statement balance vs current balance".
- Debt payoff planning (snowball/avalanche) and extra-payment what-ifs.
- Linking a goal to a budget line in the Plan block (Left to plan's savings line stays a number).

## Open Questions

None. Settled on 2026-11-30: one release (everything together). Not answered, so the proposals stand: a sidebar page
**Net worth** after Cash flow; loans paid by a bill estimate their balance from each payment (marked an estimate); the
emergency fund is 6× all monthly spending.
