# Capability Map: Net worth and a smarter money picture

Status: approved 2026-11-28

SlayBudget grows from "where did my money go" to "where do I stand": what you own and owe, including investments from
brokerage statements, plus the everyday improvements from the mockups. It stays local-first: nothing leaves the Mac
unless you turn on daily prices, which sends ticker symbols only.

| Module id | Responsibility | Depends on |
|---|---|---|
| `recurring-outlook` | Recurrings: a next 30 days strip of expected charges, and each bill's yearly cost with monthly and yearly totals | none |
| `insight-cards` | Dashboard cards (budget over, overlapping subscriptions, unusual spending; later debts) with "Why am I seeing this?" and one action | none (gains net worth cards after `net-worth-core`) |
| `import-review` | Review a statement before saving: new, already imported, possible duplicate, category, untick; skippable for known accounts | none |
| `net-worth-core` | Accounts with balances (closing balance read from statements, or set by hand), assets (home, car, metals, cash), debts (rate, payment, payoff, linked to the bill or transfer that pays them), dated snapshots, history, debt-to-asset ratio, "paid down this month" | `import-review` (statement balances arrive through it) |
| `brokerage-import` | Holdings from brokerage files: Fidelity, Schwab, Vanguard and E*TRADE positions CSV, OFX/QFX investment statements (positions), Robinhood statements; quantity, price, value, cost basis, as-of date; funds without a ticker keep their statement value | `net-worth-core`, `import-review` |
| `price-updates` | Opt-in (off by default) daily closing prices for held tickers; sends ticker symbols only; values shown with their price date; never blocks or fails the app when offline | `brokerage-import` |
| `ask-local` | A question box answering a fixed set of questions from the local database ("spend on X in a month", "compare two months", "my subscriptions", "biggest categories", later "my net worth"), with a chart and "Show the N transactions" | none (gains net worth questions after `net-worth-core`) |

Build order:

1. `recurring-outlook`, `insight-cards`, `import-review` (independent; each ships on its own)
2. `net-worth-core`
3. `brokerage-import`
4. `price-updates`
5. `ask-local` (independent of 2 to 4; can move earlier)

Each module gets its own spec in `spec/SPEC-<module id>.md`, written and approved one at a time, in this order. Every
spec carries test-first edge cases.
