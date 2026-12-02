# Spec: Get started and Monthly tasks — V1

Status: approved 2026-12-01

## Objective

A new setup has no path: you drop in a statement and then have to find Categories, budgets, bills and Net worth on your
own. And once set up, there's no rhythm: nothing says "it's a new month, here's the five-minute check-in". A checklist
on the Dashboard gives both: **Get started** until the app is set up, then **This month** at the start of each month.
Every row opens the screen where you do it, and ticks itself when the app sees it's done; you never tick by hand.

Source: the Liquify research ("Get started and Monthly tasks", approved for the backlog 2026-11-29, picked 2026-12-01).

### Get started (once)

| Step | Opens | Done when |
|---|---|---|
| Import a statement | Import | at least one import |
| Check your categories | Categories › Clean up Other | 90% or more of the last 12 months' spending is outside Other (Plan grades' "Good") |
| Set budgets | Categories | at least one category has a budget |
| Confirm your bills | Recurrings | Recurrings has nothing to review (no suggested bills, look-alikes or "New price?" questions) |
| Add your account balances | Net worth | a checking or savings account has a balance, or there's a Cash asset (what Plan grades' emergency fund needs) |

- Header: **Get started · 3 of 5 done**, with a thin progress bar.
- A done row stays in place with **Done** in green and its text muted; nothing moves when it's done (no layout shift).
- When all five are done, the card says "You're set up" with **Hide** and goes away for good once hidden. Before that,
  **Hide** (in the header) hides it too; Settings › Notifications and reminders › "Show Get started" brings it back.
- Existing users (who already have imports, budgets and bills): the same rules, so for most it's already 4 or 5 of 5
  done; it shows once with what's left, and Hide removes it.

### This month (every month)

Shown from the first day of a month (the 1st, or payday with "Month starts on") for 7 days, or until every row is done:

| Step | Opens | Done when |
|---|---|---|
| Review new transactions (N) | Transactions › To review | no transactions to review |
| Clean up last month's Other (N) | Categories › Clean up Other | last month has no transactions in Other |
| Answer bill questions (N) | Recurrings | Recurrings has nothing to review |
| Look back at October | Cash flow | you opened Cash flow (or Copy for AI) this month |
| Check November's budgets | Categories | you opened Categories this month |

- Header: **November check-in · 2 of 5 done**. A step with nothing to do at the start (no new transactions) shows as
  Done from the start, so the count is honest.
- **Hide for this month** in the header; next month brings a new one.
- **Settings › Notifications and reminders › "Monthly check-in"** (on by default) turns This month off for good, and back on.
- Get started comes first: This month shows only once Get started is done or hidden.

### Where

A full-width card at the top of the Dashboard, above Monthly spending. Light and short: five rows of one line each,
the step, a count when there is one, and **Done** (green) or an arrow (›) to open it.

```
Get started · 3 of 5 done                                              Hide
▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬
Import a statement                                                      Done
Check your categories                                                   Done
Set budgets                                                             Done
Confirm your bills · 4 to review                                          ›
Add your account balances                                                 ›
```

## Tech stack

React/TS: a pure model (`checklist-model.ts`) from counts the app already has (`listImports`, budgets, the Recurrings
"To review" count, Net worth's accounts and assets, Other counts, to-review count) and a few settings for what's hidden
and which screens you opened this month. No Rust change.

## Commands

```
Test:     npx vitest run src/features/checklist
All:      npm run check
Bench:    npm run bench -- --only screen.start
Dev app:  npm run tauri dev   (browser preview: http://localhost:1420)
```

## Project structure

```
src/features/checklist/checklist-model.ts       → pure: steps, done rules, which list shows and when
src/features/checklist/checklist-model.test.ts  → every done rule, the 7-day window, pay-cycle months, hiding
src/features/checklist/checklist-store.ts       → loads the counts and settings; records "opened this month"
src/features/checklist/checklist-card.tsx       → the card
src/features/checklist/checklist-card.test.tsx  → rows open their screens; Hide; nothing moves when a row is done
src/features/analytics/dashboard-page.tsx       → places the card first
src/features/settings/…                         → "Show Get started" and "Monthly check-in"
```

## Code style

```ts
export interface Step {
  id: 'import' | 'categories' | 'budgets' | 'bills' | 'balances' | 'review' | 'other' | 'answer' | 'look-back' | 'budgets-month';
  label: string;          // "Confirm your bills"
  count?: number;         // "· 4 to review"
  done: boolean;
  open: () => void;       // the screen where you do it
}
```

## Testing strategy

Test first (vitest). Pure model tests for every rule; one card test; one store test with the memory IPC:

- Each Get started rule, done and not done (e.g. 89% outside Other is not done, 90% is).
- This month: shows on day 1 to day 7 of the month and not on day 8; with "Month starts on the 15th", on the 15th to
  the 21st. After day 7 it waits for next month, even with steps left.
- A step with nothing to do at the start counts as done; "opened Cash flow" is remembered per month and resets next
  month.
- Hide: Get started hides for good (until Settings brings it back); This month hides until next month.
- "Monthly check-in" off: This month never shows, on any day; back on, it shows again in its window.
- This month never shows while Get started is showing.
- Edge: no data at all (fresh install) shows Get started 0 of 5 with Import first; a profile switch recounts.
- Edge: done rows keep their height and place (no layout shift).
- Benchmark: screen.start before and after (the card loads with the Dashboard).

## Boundaries

- **Always:** rows tick themselves from real data; every row opens its screen; Done in color and words.
- **Ask first:** adding or removing a step; showing anything outside the Dashboard (a notification, a badge).
- **Never:** nagging (one card, hidden in one click, no popups or notifications); ticking by hand.

## Success criteria

- A fresh install shows Get started 0 of 5; doing each step in the app ticks it with no reload.
- With your data, it shows what's left and Hide removes it; on the next month's first day, This month shows.
- All tests and the full check pass; the card matches the Dashboard's cards in the browser and the Mac app.
- README: a feature row line and a screenshot update if the Dashboard screenshot changes.

## Out of scope (deferred)

- A notification on the first of the month ("Your November check-in is ready"): ask first; V1 stays on the Dashboard.
- Custom steps of your own.
- A history of past check-ins.

## Decisions (2026-12-01)

1. Pick your currency is left out: most people never change it, and Settings has it.
2. This month shows for 7 days from the month's first day, and Settings can turn the monthly check-in off for good.
3. Settings has no General section: both switches are in Notifications and reminders (a check-in is a reminder).
4. Speed: the Dashboard reads nothing for the checklist on days no card can show; otherwise it loads alongside the
   Dashboard's data and both draw together (nothing moves). Opening the app with Get started showing costs about 75 ms
   (screen.start M: 612 ms without, 687 ms with; 707 ms once it also counts "Do they pay it back?").
5. "Confirm your bills" and "Answer bill questions" count exactly what Recurrings' To review asks (look-alikes,
   "Do they pay it back?", "New price?") plus suggested bills, through one shared function.
