# Spec: Projected month-end — V1

Status: approved 2026-12-01

## Objective

The Dashboard's Monthly spending shows where you are today against an even pace ("$37 over"). It doesn't say where the
month is heading, which is the question you actually have mid-month: **will I end over or under?** A dashed estimate
from today to the month's end, and one line of words, answer it. Cash flow's current month gets the same estimate.

Source: the Liquify research ("Projected month-end", approved for the backlog 2026-11-29, picked 2026-12-01).

### The estimate (one rule, everywhere)

The month's end = **what's spent so far** + **bills still due this month** + **everyday spending for the days left**.

- **Bills** as they are: those already charged count as charged; those due before the month ends count at their usual
  amount (the Dashboard's bills list already has both). A bill spread over the year ("set aside") counts its share.
- **Everyday spending** (everything that isn't a bill) at **this month's daily pace**, from day 7 of the month: the same
  rule as the "on pace to go over budget" insight card and notification (`paceCents`), so the chart, the card and the
  notification never disagree.
- **Days 1 to 6**: too early for this month's pace (a few early purchases make any month look heavy). The estimate uses
  **your usual month: each category's middle (median) month over your last 6 complete months, added up**, spread
  evenly over the month; with fewer than 3 complete months it shows no estimate.
- Months that start on payday ("Month starts on") work the same, on the pay cycle.
- Excluded categories, transfers and income never count (as everywhere else).

### Dashboard › Monthly spending

```
                    $1,728 left
         $4,687 budgeted − $2,912 bills − $47 spent
   On track to end around $4,450 · about $237 under budget     ← new line, in green
   ┌─────────────────────────────────────────────┐
   │      ___                                ┄┄┄ │  ← dashed: the estimate, from today's ring to the month's end
   │  ___/                              ┄┄┄┄     │
   │ /                     ┄┄┄┄┄┄┄┄┄┄┄┄          │  ← dotted: the even pace (as today)
   └─────────────────────────────────────────────┘
```

- **The line of words**, under the sum line: "On track to end around $4,450 · about $237 under budget". Green when
  under, amber when within 5% of the budget, red when over ("about $310 over budget"). Without a budget: "On track to
  spend around $4,450 this month". On days 1 to 6: "…based on your usual month".
- **The dashed estimate** on the chart, from today's ring to the last day, in the line's color, a lighter weight than
  the solid line so it reads as an estimate. Hovering a future day shows "Estimate: about $X by Dec 20".
- It never moves anything else: the chart's scale grows to fit the estimate when it's above the budget line.

### Cash flow

The current month's bar is drawn half-strength today (partial). Above it, an outlined segment up to the estimate,
labelled **Projected** in the bar's hover card ("Spent so far $2,959 · projected $4,450"). Income isn't projected
(paychecks are lumpy); only spending.

## Tech stack

React/TS: a pure `projectMonth()` in `src/features/analytics/month-projection.ts` built on `paceCents`, fed by the
Dashboard model (spent, bills paid and due, daily everyday spending) and Money habits' monthly history. No Rust change.

## Commands

```
Test:     npx vitest run src/features/analytics/month-projection
All:      npm run check
Bench:    npm run bench -- --only screen.start   (and screen.first_open.cashflow)
Dev app:  npm run tauri dev   (browser preview: http://localhost:1420)
```

## Project structure

```
src/features/analytics/month-projection.ts        → pure: projectMonth(input) → { endCents, from: 'pace' | 'usual' } | null
src/features/analytics/month-projection.test.ts   → the rule, days 1–6, no history, pay cycles, bills spread
src/features/analytics/dashboard-model.ts         → the projection in DashboardModel.month
src/features/analytics/spending-sum.tsx           → the line of words
src/features/charts/svg/pace-line.tsx             → the dashed estimate and its hover
src/features/charts/svg/bar-chart.tsx             → Cash flow's projected segment
```

## Code style

```ts
export interface MonthProjection {
  /** Where the month is heading: spent so far + bills still due + everyday spending for the days left. */
  endCents: number;
  /** This month's pace (day 7 on), or your usual month (days 1–6). */
  from: 'pace' | 'usual';
  /** The estimate for each day left, for the chart. */
  daily: number[];
}
```

## Testing strategy

Test first (vitest):

- The rule: $300 everyday spent by day 10 of 30 projects $900 everyday; plus bills paid ($2,000) and due ($200) =
  $3,100. It equals `paceCents` for the everyday part.
- Day 6 uses the usual month (the median of 6 months); day 7 switches to this month's pace.
- Fewer than 3 complete months, on day 3: no estimate (and no line, no dashed segment).
- A bill set aside over the year counts its monthly share, not its charge.
- Pay cycles: "Month starts on the 15th", today the 20th: day 6 of the cycle.
- The words: under, within 5% (amber), over, no budget; Hide amounts shows •••.
- The chart: the dashed segment starts at today's ring and ends on the month's last day; hovering a future day says
  "Estimate".
- Cash flow: only the current month gets a projected segment; past months don't.
- Benchmarks: screen.start and screen.first_open.cashflow before and after.

## Boundaries

- **Always:** labelled as an estimate (dashed, "around", "about"); one rule shared with the insight card.
- **Ask first:** projecting income; projecting categories one by one on Categories.
- **Never:** a projection presented as a fact; a projection from fewer than 3 months of history in days 1 to 6.

## Success criteria

- With your data on the Dashboard: the line of words and the dashed estimate, consistent with any "on pace" card.
- Cash flow's current month shows the projected segment in its hover card.
- All tests and the full check pass; it matches the app's charts in the browser and the Mac app.
- README: the Dashboard and Cash flow rows mention the estimate.

## Out of scope (deferred)

- A projection per category on Categories ("Groceries: on track for $520 of $450").
- Projecting income or net for the month.
- A projection notification ("You'll end the month $300 over"): the "on pace" notification already covers budgets.

## Decisions (2026-12-01)

1. Days 1 to 6 use your usual month (the median of the last 6 complete months' everyday spending), so the first week
   isn't blank; with fewer than 3 complete months, no estimate.
2. Amber within 5% of the budget, so it scales with the budget.
3. The usual month is per category (each category's middle month, added up), not the middle of monthly totals: on real
   data, trips, a wedding and gifts in a few months made the monthly-total median $6,600 against $3,868 per category.
4. Cash flow's projection shows only in its usual view (not with excluded spend shown or categories hidden), and counts
   a bill spread over the year by its charge (money as it moves), where the Dashboard counts its share.

