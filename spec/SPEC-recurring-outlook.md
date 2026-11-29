# Spec: recurring-outlook, V1

Status: implemented 2026-11-28 (not yet released) · Module of [capability-map.md](capability-map.md)

## Objective

Recurrings tells you what bills cost this month and how that compares, but not **when money leaves next** or **what each
bill costs over a year**. People plan around the next few weeks ("rent and GEICO both land before payday") and decide
what to cancel by the yearly figure ("$15.49 is $186 a year").

Add to the top of the Recurrings list:

1. **Next 30 days:** a strip of the 30 days from today, with a bar on each day a bill is expected, sized by amount, and
   the total due in those 30 days.
2. **Yearly cost:** each bill row shows what it costs a year, and the strip's header shows the monthly and yearly total
   of all active bills.

Both are **after credits**, as everywhere else in Recurrings: a bill a card pays back in full costs $0 a year.

User stories:

- As a renter, I see rent on Dec 1 and Dec 30 in the strip, so I know two rents land in the next 30 days.
- As someone trimming subscriptions, I see "$186/yr" beside Netflix and "$1,862 a month · $22,344 a year" for all bills.
- I hover or focus a day and see which bills are due that day, and click one to open it.

## Tech Stack

React 19 and TypeScript (strict), Vitest with Testing Library, plain SVG and CSS (no chart library), Zustand stores,
the memory IPC for tests. No Rust or database change: everything derives from data the Recurrings model already has
(`Recurring.nextDate`, `cadence`, `typicalAmountCents`, saved status, credits).

## Commands

```
Full check (gate for every commit): npm run check
Unit tests for this module:        npx vitest run src/features/analytics/recurring-outlook.test.ts src/features/analytics/recurring-page.test.tsx
Types:                              npm run typecheck
Sample-data preview:                npm run dev   (http://localhost:1420, Recurrings)
```

## Project Structure

```
src/features/analytics/recurring-outlook.ts       → NEW pure model: occurrences in a window, yearly cost, totals
src/features/analytics/recurring-outlook.test.ts  → NEW unit tests (the edge cases below)
src/features/analytics/recurrings-model.ts         → expose what the outlook needs (credited amounts per bill)
src/features/analytics/recurring-page.tsx          → render the strip above "This month"; the yearly column in rows
src/features/analytics/recurring-page.test.tsx     → screen tests
README.md, CHANGELOG.md, site FAQ                  → describe it (README rule: every feature)
```

## Code Style

Pure functions over plain data, dates as `YYYY-MM-DD` strings, money as integer cents, one doc comment per export:

```ts
/** Each day a bill is expected from `from` through `to` (inclusive), stepping its cadence from its next due date. */
export function occurrencesIn(bill: OutlookBill, from: string, to: string): string[] { … }

/** What a bill costs a year after credits, in cents: its usual charge less its usual credit, times charges a year. */
export function yearlyCostCents(bill: OutlookBill): number { … }
```

Copy follows the app's rules: sentence case, no em dashes, words and color over icons (Apple HIG), "a year" not "/yr"
in sentences.

## Rules (what "correct" means)

- **Window:** today through today + 29 days (30 days, inclusive), in local dates.
- **Which bills:** active saved bills and detected bills. Not paused, archived or "Not seen lately".
- **Occurrences:** start at the bill's next due date and step by its cadence (weekly 7 days, every 2 weeks 14 days,
  monthly, quarterly, yearly, every 2, 3 or 4 years), keeping those inside the window. A due day past the end of a short
  month falls on its last day (the 31st becomes Feb 28 or 29).
- **Already paid this cycle:** a bill paid this month whose next due date is next month starts from that next date. A
  late bill ("Not seen yet") isn't drawn for its overdue charge (that's before today) but its next charge is.
- **Amount per occurrence:** the bill's usual charge (`typicalAmountCents`) less its usual credit (the credit paired with
  its latest charge), never below $0.
- **Yearly cost:** amount per occurrence × charges a year (weekly 52, every 2 weeks 26, monthly 12, quarterly 4, yearly
  1, every 2 years 1/2, every 3 years 1/3, every 4 years 1/4), rounded to whole cents.
- **Totals:** "due in the next 30 days" is the sum of the strip; "a month" is the sum of yearly costs ÷ 12; "a year" is
  the sum of yearly costs. All in the display currency.
- **Bars:** height proportional to that day's total, with a minimum so a $5 bill is visible. A day with several bills
  shows one bar (their total). The largest day gets full height. Days with nothing show a faint baseline.
- **Interaction:** hovering or keyboard-focusing a day shows its date and each bill with its amount; clicking a bill
  selects it in the list. Each day is a focusable element with an accessible label ("Dec 1: Rent, $1,675.00").
- **Empty state:** with no active bills, the strip says "No bills expected in the next 30 days."

## Testing Strategy

Test-first (strict TDD): each test is written and seen failing before the code. Pure-model tests carry the edge cases;
screen tests prove the wiring.

**Model tests (`recurring-outlook.test.ts`):**

1. A monthly bill due on the 1st, with today Nov 21: occurrences are Dec 1 only (Nov 1 is past).
2. Today is Nov 28: a monthly bill due on the 1st shows Dec 1 and is not repeated; one due on the 28th shows today
   (Nov 28) and Dec 28 is outside the window (window ends Dec 27).
3. Weekly: 4 or 5 occurrences depending on the weekday; every 2 weeks: 2 or 3.
4. A due day of the 31st in February is Feb 28, and Feb 29 in a leap year; a window crossing Dec 31 into January.
5. Quarterly, yearly and every-2-years bills appear only when their next date falls in the window.
6. Paused, archived and "Not seen lately" bills are left out; a late ("Not seen yet") bill shows its next charge only.
7. A bill paid this month is drawn from its next due date, not twice.
8. Fully credited bill: $0 per occurrence and $0 a year; partly credited: charge less credit; a credit larger than the
   charge clamps to $0.
9. Yearly cost per cadence: weekly ×52, every 2 weeks ×26, monthly ×12, quarterly ×4, yearly ×1, every 2/3/4 years ÷2/3/4,
   with rounding to whole cents (e.g. $10.00 every 3 years = $3.33 a year).
10. Totals: the 30-day total equals the sum of the drawn occurrences; monthly total = yearly ÷ 12, rounded.
11. Several bills on one day add up into one day.
12. No bills: no occurrences, totals $0.

**Screen tests (`recurring-page.test.tsx`):**

13. The strip renders 30 days with the header "Next 30 days" and "$X due · $Y a month · $Z a year".
14. Focusing a day lists its bills and amounts; its accessible label names them.
15. Clicking a bill in a day's list selects that bill in the list and opens its details.
16. Each row in This month and In the future shows its yearly cost; a fully credited bill shows $0.
17. The empty state appears with no bills.

Verification beyond tests: the sample-data preview, checked visually against the app's style (Copilot-like, both
Navy and Daylight themes).

## Boundaries

- **Always:** test first; `npm run check` before every commit; display currency everywhere; README, changelog and the
  site FAQ updated; dev window shown before release.
- **Ask first:** any database or Rust change (none expected); moving or removing existing Recurrings sections; a new
  dependency.
- **Never:** network calls; changing how bills are detected or paid-back pairing; em dashes in copy.

## Success Criteria

- All 17 tests pass, plus the full `npm run check`.
- On the sample data, the strip shows the expected rent on the 1st, and the yearly totals match a hand sum of the bills.
- A fully credited bill (Walmart+ in the sample, once linked) shows $0 a year and adds $0 to the totals.
- Keyboard users can reach every day and hear its bills.
- No change to the existing Recurrings numbers ("paid", "left to pay", the 12-month chart).

## Out of Scope (Deferred)

- A full month calendar view: the strip covers the planning need; a calendar is a bigger UI.
- Notifications for bills due tomorrow: the notifications module already has bill reminders.
- Projected balance ("you'll have $X after these bills"): needs account balances from `net-worth-core`.
- Income in the strip (paychecks): Cash flow's territory; revisit with net worth.
- Cancel links for subscriptions: no reliable source, and it's outside local-first.

## Decisions

1. Yearly cost is shown **after credits only**; the row's "$14.28 back" already shows the credit.
2. Late bills ("Not seen yet") are **not** drawn again for their overdue charge; This month already flags them.
   Ruling during build: their **next** charge still appears (Hulu due Nov 13 and not seen still shows Dec 13), so the
   overdue one simply falls before today. Cost if wrong: a late bill's next charge would be hidden from the outlook.
3. Each day is colored green → yellow → amber → red by its weight against the heaviest day (theme colors, blended in
   OKLCH; square root so mid-sized days aren't all green). Bills due the same day stack as one block each, biggest at
   the bottom, each at least 4px and colored by its own amount; the day lists them biggest first (2026-11-28, user).
