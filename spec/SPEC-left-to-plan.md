# Spec: left-to-plan, V1

Status: implemented 2026-11-30 (0.14.0) · Module of [capability-map.md](capability-map.md) · From the Liquify research
(`docs/launch/competitors/liquify.md`, ideas 2 and 3). Depends on `set-aside` (shipped in 0.13.0).

## Objective

SlayBudget knows what you spend and what you budgeted, but it never asks whether the plan fits your pay. You can budget
$5,000 a month on $4,500 of take-home and nothing tells you. And the month always starts on the 1st, while many people
are paid on the 15th or every other Friday, so the first half of every month looks broke and the second half looks rich.

Two parts, built in order (A, then B) and shipped together in one release:

- **A. Left to plan.** Categories (where budgets live; the map calls it "Budgets") gets a **Plan** block: your expected
  take-home for the month, minus budgets, minus bills that no budget covers, minus what you save, equals **Left to
  plan**. "All planned" in green at $0, "$X left to plan" while money is unassigned, "Over-planned by $X" in red when
  the plan spends more than you earn. Savings is its own line, so $0 never means "spend it all".
- **B. Pay-cycle months.** A setting **Month starts on** (day 1 to 28, suggested from your paychecks). With the 15th,
  "November" runs Nov 15 to Dec 14 for budgets, Cash flow and Free to spend.

User stories:

- I'm paid $3,950 on the 1st and the 15th. Categories says "Take-home $7,900 a month (from your Paycheck deposits)"
  and offers to use it. My budgets are $4,687, bills outside them $310, I save $1,500: "$1,403 left to plan".
- I raise Groceries by $1,500 and the block turns red: "Over-planned by $97".
- I'm paid on the 15th. I set Month starts on to the 15th; on Nov 20 the Dashboard's Monthly spending runs Nov 15 to
  Dec 14, Free to spend counts from the 15th, and Categories' November budget is for that stretch.

## How it works today (what this builds on)

- **Budgets** are per category (`categories.budget_cents`), with per-month overrides and shared group budgets
  (`category_budget_months`, migration 10, keyed `YYYY-MM`). The month's total is worked out in `buildDashboard`
  (`src/features/analytics/dashboard-model.ts`: counting expense categories + shared group budgets) and in
  `categories-model.ts` for Categories. Income categories are never budgeted.
- **Free to spend** = budget − bills − flexible spending, where bills = monthly bills paid and due + set-aside shares
  (`set-aside.ts`). Bills are assumed to sit inside the budget.
- **Income** is any row of type `income` (`txTypeOf`), refunds excluded. Nothing detects a paycheck's cadence; the
  "Paycheck arrived" notification just fires on income rows. Money habits works out an average monthly income
  (`avgIncome`, last 12 complete months) and has a savings-rate target per style.
- **Months** are calendar months everywhere: about 22 non-test files cut dates with `slice(0, 7)`, and Rust stores
  per-month budgets by `YYYY-MM`. Sample data: two Paycheck deposits of $3,950 on the 1st and the 15th.

## Rules in detail

### A. Left to plan

**Take-home (income line).** One number a month, stored in settings (`plan_income_cents`); empty until you set it.
Beside it, a **suggestion** you can accept with one click ("Use $7,900"), never filled in silently:

- *Paycheck sources:* income rows (not refunds, not transfers) grouped by merchant; a merchant that paid in at least 2
  of the last 3 complete months is a source. Its cadence comes from the gaps between deposits: about 7 days weekly,
  about 14 every 2 weeks, two a month on steady days twice a month, about a month monthly.
- *Per source a month:* median deposit × 4 weekly, × 2 every 2 weeks (on purpose low: the extra paychecks in 3-payday
  months become a cushion), × 2 twice a month, × 1 monthly. The suggestion is the sum, with its reason ("from your
  Paycheck deposits, twice a month").
- *No paycheck source* (irregular income): the average income of the last 3 complete months, labelled as such ("your
  average income over 3 months"). No income at all: no suggestion, just the empty field.

**Planned.** For the month shown:

- *Budgets:* the month's budget total, exactly as Free to spend counts it (overrides and shared groups included).
- *Bills outside budgets:* active bills whose category has no budget that month (or no category): monthly and more
  often at their yearly cost after credits ÷ 12; spread bills at their set-aside share for that month (`monthlyShareCents`,
  so a once bill counts only in its saving months). Paused, archived and ended bills: nothing. A bill in a budgeted
  category is covered by that budget and never counted twice.
- *Savings:* "Save each month" (`plan_savings_cents`), empty until set; suggested from your Money habits target
  (target % × take-home, rounded to $10).

**Left to plan** = take-home − budgets − bills outside budgets − savings. States, in color and words:

| Left to plan | Shows |
|---|---|
| more than $0 | "$1,403 left to plan" (neutral) |
| $0 (within 50¢) | "All planned" (green) |
| less than $0 | "Over-planned by $97" (red, `--warn`) |
| no take-home set | "Add your take-home pay to plan the month", with the suggestion if there is one |

**Where it shows.** A Plan block at the top of Categories, beside the budget summary: four lines (Take-home, Budgets,
Bills outside budgets, Savings) and the result. Each number opens its source: Budgets scrolls to the list, Bills
opens Recurrings filtered to those bills, Take-home and Savings are edited in place. Nothing else changes: Free to
spend, the Dashboard and Cash flow keep their numbers.

### B. Pay-cycle months

**The setting.** Settings → Budgets (the pane with the spread-bills switch): **Month starts on** [1 to 28], default 1.
Days 29 to 31 aren't offered (no month would be short). A suggestion when paychecks show one: the day the biggest
monthly or twice-a-month source most often lands ("Your Paycheck usually arrives on the 15th"); for weekly or
every-2-weeks pay, no suggestion (the day drifts), with a line saying why.

**A cycle month.** With start day *d*, the cycle named **November** runs Nov *d* to Dec *d*−1 (named by the month it
starts in). Day 1 is exactly today's calendar month: every existing test must pass unchanged with the default.

**What follows the cycle:**

- Budgets on Categories (spent vs budget, per-month overrides keyed by the cycle's month, rollovers month to month).
- Dashboard: Monthly spending's chart (days of the cycle), Free to spend, bills due "this month", set-aside shares and
  catch-up, and Net this month (vs the same days of the previous cycle).
- Cash flow's months.
- Everything that compares against a budget: the over-budget insight card and budget notifications.
- Left to plan (part A) for the cycle shown.

**What stays on calendar months:** Transactions' date groups, Recurrings (next dates, Next 30 days, yearly cost),
Money habits and Insights history, statements and imports. Month labels on followed screens add the dates when the
start day isn't 1 ("November · Nov 15 – Dec 14").

**Changing the day.** Takes effect at once for every month, past ones included (they're recomputed, nothing stored is
rewritten). Per-month budget overrides keep their `YYYY-MM` key and now mean the cycle starting that month.

## Tech Stack

TypeScript and React for the maths and screens (vitest); Rust only for the two settings keys (existing settings table,
no migration) and, in part B, wherever Rust cuts by month (budget notifications); the memory IPC mirrors both. No new
dependency.

## Commands

```
Full check (gate for every commit): npm run check
Plan maths:                         npx vitest run src/features/analytics/plan.test.ts
Paycheck detection:                 npx vitest run src/lib/paychecks.test.ts
Pay-cycle months:                   npx vitest run src/lib/cycle.test.ts
Benchmarks:                         npm run bench -- --only <id>
Sample-data preview:                npm run dev   (Categories, Dashboard, Cash flow)
```

## Project Structure

```
src/lib/paychecks.ts(+test)                → NEW: paycheck sources, cadence, take-home suggestion, payday suggestion
src/features/analytics/plan.ts(+test)       → NEW: planned lines and Left to plan for a month
src/features/analytics/plan-block.tsx(+test) → NEW: the Plan block on Categories
src/features/analytics/categories-page.tsx  → places the block
src/lib/cycle.ts(+test)                     → NEW (B): cycle month of a date, cycle range, label; day 1 = calendar
src/features/analytics/{dashboard,categories,cashflow}-model.ts → (B) cut by cycle instead of slice(0, 7)
src/features/settings/rollovers-pane.tsx    → (B) Month starts on
crates/core/src/notifications/producers.rs  → (B) budget notifications by cycle
src/lib/ipc.ts, src/lib/sample-data.ts      → mirror; settings keys
README.md, CHANGELOG.md, site FAQ           → Categories row, "What is Left to plan?", "Can my month start on payday?", screenshot
```

## Code Style

Pure functions over plain data, cents as integers, dates as `YYYY-MM-DD` strings, as in `set-aside.ts`:

```ts
/** What's left to plan this month: take-home minus budgets, bills no budget covers, and savings. */
export function leftToPlan(p: { takeHomeCents: number; budgetsCents: number; billsCents: number; savingsCents: number }) {
  return p.takeHomeCents - p.budgetsCents - p.billsCents - p.savingsCents;
}
```

Copy is plain and never judges ("Over-planned by $97", not "You're overspending").

## Testing Strategy

Vitest for the pure maths (paychecks, plan, cycles) and the block and setting; Rust tests for budget notifications by
cycle; the memory IPC checked against Rust where both cut by month. Every test is written and seen failing first.
Benchmarks (the rule): `screen.first_open.categories` gains the Plan block; a new `plan.paychecks` times paycheck
detection on the 20k generated transactions; in part B, `screen.start` and Cash flow's first open are re-timed with a
start day of 15 (none may get 20% slower).

Edge cases (each is a test):

*Part A*

1. Two $3,950 deposits on the 1st and 15th for 3 months: one source, twice a month, suggestion $7,900.
2. Every 2 weeks, $2,000: suggestion $4,000 (× 2), even in a 3-payday month.
3. Weekly $500: $2,000 (× 4). Monthly $6,000 on the 28th: $6,000.
4. Two sources (a salary and a side job monthly): the sum, each named in the reason.
5. One-off income (a $1,200 tax refund once) is not a source; irregular income gives the 3-month average, labelled.
6. Refunds and transfers in never count as income for the suggestion.
7. No income at all: no suggestion; the block asks for take-home.
8. The suggestion is never saved by itself; accepting stores it; clearing the field removes it.
9. Budgets line equals the month's budget total that Free to spend uses (overrides and shared groups included).
10. A bill in a budgeted category is not in "Bills outside budgets"; one in an unbudgeted category or none is, at its
    monthly cost after credits; a yearly $600 one counts $50; a once bill counts only in its saving months.
11. Paused, archived and ended bills count nothing.
12. Savings suggestion = Money habits target × take-home, rounded to $10; none without a take-home.
13. States: +$1,403 "left to plan"; 30¢ "All planned"; −$97 "Over-planned by $97" in `--warn`; each in words, not
    just color.
14. Free to spend, the Dashboard and Cash flow numbers are unchanged by part A (existing tests pass as they are).
15. Editing take-home or savings in place moves nothing else on screen (no layout shift).

*Part B*

16. Start day 1: every existing test passes unchanged.
17. Start day 15: Nov 20 is in "November" (Nov 15 – Dec 14); Nov 10 is in "October".
18. Start day 28 in February: Feb 28 – Mar 27; a leap year changes nothing else.
19. Free to spend on Nov 20 with start 15: flexible spending counts from Nov 15; bills due run to Dec 14.
20. A November budget override applies to Nov 15 – Dec 14; rollover carries from the October cycle.
21. Set-aside shares and catch-up use cycle months (a once bill due Dec 10 with start 15 is due in the November
    cycle).
22. Net this month compares with the same days of the previous cycle.
23. Cash flow's months are cycles, labelled with their dates.
24. Budget notifications and the over-budget card use the cycle (Rust and memory IPC agree on a shared fixture).
25. Transactions, Recurrings and Money habits still group by calendar month.
26. Payday suggestion: paid on the 15th each month → 15; paid on the 1st and 15th → 1; every 2 weeks → none, with
    the reason; a payday of the 30th → no suggestion, with "Month starts on can be the 1st to the 28th".
27. Changing the day recomputes past months; nothing stored changes.

## Boundaries

- **Always:** test first; benchmarks with the feature; check in Navy and Daylight; Apple HIG (state in color and
  words); the dev window for your review; README, changelog and site updated.
- **Ask first:** changing what Free to spend means; moving Transactions, Recurrings or Money habits to cycles; storing
  income anywhere but settings.
- **Never:** fill in take-home or savings without your click; claim to know your bank balance; wording that judges;
  send anything off the Mac.

## Success Criteria

- On the sample data, Categories shows the Plan block with the $7,900 suggestion; accepting it and setting savings
  shows Left to plan in the right state; raising a budget past it turns it red.
- With Month starts on the 15th, the Dashboard, Categories and Cash flow run 15th to 14th; with the 1st, everything is
  as today.
- All edge cases are tests that pass; `npm run check` and clippy on the Tauri crate pass; no benchmark 20% slower.

## Out of Scope (Deferred)

- Savings goals and an emergency-fund goal (`net-worth-core`).
- Funding steps, "move $X to savings" reminders, or a Monthly tasks checklist (backlog).
- Plan per profile (budgets are shared today; a profile's own plan comes with per-profile budgets, if ever).
- Pay-cycle months for Transactions, Recurrings, Money habits and Insights history.
- "Received less this month?" guidance and plan grades (backlog).
- A Left to plan line on the Dashboard (Categories first; the Dashboard can follow once it's used).

## Open Questions

None. Settled on 2026-11-30:

1. **No paychecks detected:** the field starts empty and suggests the 3-month average income, labelled as an average.
2. **Savings:** a single "Save each month" number (`plan_savings_cents`), not a category.
3. **One release:** parts A and B ship together.
4. **The block's home:** Categories only (not answered; the proposal stands, the Dashboard line stays deferred).
