# Capability Map: Net worth and a smarter money picture

Status: approved 2026-11-28

SlayBudget grows from "where did my money go" to "where do I stand": what you own and owe, including investments from
brokerage statements, plus the everyday improvements from the mockups. It stays local-first: nothing leaves the Mac
unless you turn on daily prices, which sends ticker symbols only.

| Module id | Responsibility | Depends on |
|---|---|---|
| `perf-bench` | Benchmarks with a history: core operations (release build, generated data at 2k/20k/100k transactions) and screen timings (headless browser), each run appended to `bench/history.jsonl` with a report against earlier releases; grows with every feature and every slowness fix | none |
| `recurring-outlook` | Recurrings: a next 30 days strip of expected charges, and each bill's yearly cost with monthly and yearly totals | none |
| `insight-cards` | Dashboard cards (budget over, overlapping subscriptions, unusual spending; later debts) with "Why am I seeing this?" and one action. Shipped in 0.11.0; **follow-up (its own delta spec, [SPEC-no-shame-overspending.md](SPEC-no-shame-overspending.md), approved 2026-12-02): no-shame overspending**: the over-budget card's action says how to cover it ("Dining is $80 over. Take it from Fun ($120 left) or from savings"), and the second time in 3 months it offers to raise the budget to the real spend ("Set the budget to $520?"); no warning tone | none (gains net worth cards after `net-worth-core`) |
| `import-review` | Review a statement before saving: new, already imported, possible duplicate, category, untick; skippable for known accounts | none |
| `set-aside` | Set money aside for bills that aren't monthly: each bill's monthly share (yearly cost after credits / 12), Free to spend sets aside shares instead of this month's charges (with a setting to switch back and a one-line explanation), "about $X should be saved by now", a "Set aside each month" total; plus one-time dated bills ("Once") and installments with an end date ("· 9 left", Ended), with a Profile field on hand-added bills | none |
| `left-to-plan` | ([spec](SPEC-left-to-plan.md), shipped in 0.14.0) **Left to plan, with pay-cycle months**: Budgets gets an income line (expected take-home, suggested from detected paychecks) minus budgets, bills, set-aside shares and savings = Left to plan, green at $0 and red when the plan spends more than income; savings is a line, so $0 never means "spend it all"; the month can start on payday (suggested from paychecks) for budgets, Cash flow and Free to spend | `set-aside` |
| `net-worth-core` | ([spec](SPEC-net-worth-core.md)) Shipped in 0.15.0. Accounts with balances (closing balance read from statements, or set by hand), assets (home, car, metals, cash), debts (rate, payment, payoff, linked to the bill or transfer that pays them), dated snapshots, history, debt-to-asset ratio, "paid down this month"; **savings goals**: a target and a date ("Emergency fund $9,000 by next December": $640/mo, 42%), progress by hand or linked to an account balance, a suggested emergency fund of 6× monthly spending | `import-review` (statement balances arrive through it) |
| `brokerage-import` | ([spec](SPEC-brokerage-import.md), [more sources](SPEC-brokerage-import-more.md)) Shipped in 0.15.0. Holdings from brokerage and crypto files: Fidelity, Schwab, Vanguard, E*TRADE and Merrill CSVs, Kraken and Coinbase, OFX/QFX investment statements (positions), Robinhood statements; quantity, price, value, cost basis, as-of date; funds without a ticker keep their statement value | `net-worth-core`, `import-review` |
| `price-updates` | ([spec](SPEC-price-updates.md)) Shipped in 0.16.0. Opt-in (off by default) daily closing prices for held tickers; sends ticker symbols only; values shown with their price date; never blocks or fails the app when offline | `brokerage-import` |
| `investments-view` | ([spec](SPEC-investments-view.md)) Shipped in 0.16.0. An Investments page: total and day change, a chart, allocation by type, holdings combined across accounts, top movers, and a page per holding with its price chart and changes since the previous file; fetches and sends nothing new | `brokerage-import`, `price-updates` |
| `ask-local` | **Copy for AI** built (2026-12-01): one button on the Dashboard (and "copy" in ⌘K) copies this month so far or last month as plain text (totals, categories against budgets, bills, biggest changes, top merchants) to paste into any chatbot; the app sends nothing. **The question box is parked** (later or maybe): not sure it serves what's wanted. Later, maybe, an opt-in local stdio MCP server reading the database, no network | none |

Build order:

0. `perf-bench` next (asked for 2026-11-29), then the list below
1. `recurring-outlook`, `insight-cards`, `import-review`, then `set-aside`, then `left-to-plan` (each ships on its own;
   `left-to-plan` needs `set-aside`)
2. `net-worth-core`
3. `brokerage-import`
4. `price-updates`, then `investments-view`
5. `ask-local`: Copy for AI only (built); the question box is parked
6. The picks from the backlog (yes, 2026-12-01), each with a short spec when its turn comes (the FX tolerance check is
   done, no change needed): Plan grades, Get started checklist, Budget from a pasted list, Projected month-end, Overspending without shame

`set-aside` (added 2026-11-29, approved in another chat): its approved design is
[docs/superpowers/specs/2026-11-29-set-aside-for-bills-design.md](../docs/superpowers/specs/2026-11-29-set-aside-for-bills-design.md);
converted to [SPEC-set-aside.md](SPEC-set-aside.md), approved and built; shipped in 0.13.0.

Anytime (small jobs, no spec needed):

- **Hide amounts:** one switch and a shortcut that mask every amount as "•••". Shipped in 0.20.0.
- **FX tolerance in bill matching:** checked on real data 2026-12-01, no change needed. A saved bill takes charges within
  ±35% of its usual amount (at least $5), so a foreign subscription whose converted amount drifts (a CAD plan moving
  by cents) joins every month, and "New price?" only asks outside that range. Only a range narrowed by hand could miss
  one.

Later or maybe (moved into the build order as step 6, 2026-12-01):

- **Plan grades:** Weak, Fair, Good or Excellent on each Money habits number, with a why and a next step.
- **Get started and Monthly tasks checklist:** "3 of 5 done", then a monthly list; each row opens the right screen.
- **Budget from a pasted list:** "Rent 1200, Groceries 450, Car insurance 600 yearly" becomes budgets and bills,
  reviewed before saving; plain parsing, no AI.
- **Projected month-end:** a dashed pace line on the Dashboard and Cash flow, marked as an estimate.

Source for these: the Liquify research (`docs/launch/competitors/liquify.md`, "Ideas worth taking"), approved 2026-11-29.

Each module gets its own spec in `spec/SPEC-<module id>.md`, written and approved one at a time, in this order. Every
spec carries test-first edge cases.
