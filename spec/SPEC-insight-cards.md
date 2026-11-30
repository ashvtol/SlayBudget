# Spec: insight-cards, V1

Status: implemented 2026-11-29 (not yet released) · Module of [capability-map.md](capability-map.md)

## Objective

The Dashboard's **Tips** card shows the two most useful money-habit tips (savings rate, 50/30/20, subscriptions…). It
doesn't warn you about things that need attention **this month** (a budget gone over, a category running far above
normal, paying for two services that do the same job), and no tip says **why** it's showing or offers a direct next
step.

Grow the Tips card into **Insights**: short cards, each with one plain sentence, a **"Why am I seeing this?"** that shows
the numbers behind it, and **one action**. Four new kinds join the existing tips:

| Kind | Shows when | Example title | Action |
|---|---|---|---|
| Over budget | A category's spending this month is above its budget | "Groceries is $82 over budget" | Review budget |
| On pace to go over | Not over yet, at least 7 days into the month, and the month's pace ends above the budget | "Dining is on pace to go over budget" | Review budget |
| Higher than usual | A spending category's total so far this month is already well above what it usually costs in a **whole** month (any category you watch, needs and bills included) | "Shopping is higher than usual" | Show the 9 transactions |
| Overlapping services | Two or more active bills in the same kind of service (video, music, cloud storage) | "You pay for 2 music services" | Review in Recurrings |

User stories:

- I open the Dashboard on Nov 20 and see "Dining is on pace to go over budget: $310 of $400 spent; at this pace about
  $465 by Nov 30". I click **Why am I seeing this?** and see the budget, what's spent, the days gone and the pace.
- I see "Shopping is higher than usual: $640 so far this month; usually about $310 for a whole month". The why lists
  the last 6 months. **Show the 9 transactions** opens Transactions filtered to Shopping this month.
- I see "You pay for 2 music services: Spotify and Apple Music, $264 a year together". **Review in Recurrings** opens
  Recurrings. If I keep both on purpose, I hide the card and it stays hidden until the cost changes.

## How it works today (what this builds on)

- `habits-model.ts` `buildTips()` makes `Tip`s (`id`, `tone` good/warn/info, `title`, `detail`, optional `link`,
  `value`), sorted warnings first. `visibleTips()` hides a tip until its `value` changes by more than 10% (3 points for
  percentages). `DashboardTips` shows the savings rate and the top 2; Insights' **Your money habits** shows them all.
- `BudgetStatus` (analytics store) already has `budgetCents`, `spentCents`, `projectedCents`, `overBudget` per
  category for the month. Notifications use the same numbers for their "over budget" and "on pace" alerts.
- `HabitsData.flexible` has spending per flexible category per month, but only wants (not needs, not bill charges).
  Higher than usual watches every spending category, so it needs a new query (below).
- The Recurrings model knows each active bill's yearly cost after credits (`recurring-outlook`).
- `insights.ts` `deriveInsights()` (top of the Insights page) separately lists "N budgets over" and "On track to
  overspend". These two move into the new cards, so the same fact isn't said twice in two ways.

## Tech Stack

React 19 and TypeScript (strict), Vitest with Testing Library, Zustand stores, the memory IPC for tests. Rust
(rusqlite) for one new read-only query: spending per category per month for every spending category (needs, wants
and bill charges), leaving out transactions with an ignored tag. It's mirrored in the memory IPC. No schema change: the
watch choices are saved in settings like other preferences. The service groups are a small built-in list in
TypeScript.

## Commands

```
Full check (gate for every commit): npm run check
Unit tests for this module:        npx vitest run src/features/habits src/features/analytics/insights
Types:                              npm run typecheck
Sample-data preview:                npm run dev   (http://localhost:1420, Dashboard and Insights)
```

## Project Structure

```
src/features/habits/insight-cards.ts        → NEW pure rules: over budget, on pace, higher than usual, overlapping services
src/features/habits/insight-cards.test.ts   → NEW unit tests (the edge cases below)
src/features/habits/service-groups.ts       → NEW built-in list: merchant name → video / music / cloud storage
src/features/habits/habits-model.ts         → Tip gains `why` and `action`; cards merge into the ranked list
src/features/habits/money-habits.tsx        → TipCard: "Why am I seeing this?" popover and the one action button
src/features/habits/dashboard-tips.tsx      → the card is titled "Insights" and shows the top 3
src/features/habits/watch-settings.tsx      → NEW "What to watch": categories to watch, tags to ignore (on Insights)
crates/core/src/habits.rs (+ tauri command) → NEW query: category spending per month, all spending categories, minus ignored tags
src/lib/memory-ipc (habits)                 → the same query for tests and the web preview
src/features/analytics/insights.ts          → drop "N budgets over" and "On track to overspend" (now cards)
README.md, CHANGELOG.md, site FAQ           → describe it; Dashboard screenshot from sample data
```

## Code Style

Pure functions over plain data, dates as `YYYY-MM-DD`, money as integer cents, one doc comment per export:

```ts
/** Cards for budgets this month: over budget, or on pace to go over (from day 7). Biggest overrun first. */
export function budgetCards(input: BudgetInput): Tip[] { … }

/** A flexible category already above its usual whole month: the median of the last 6 complete months it had spending
 *  in (at least 3 of them), by at least 50% and at least $50. */
export function unusualCards(input: UnusualInput): Tip[] { … }
```

## Rules in detail

**Card shape.** Each card has a tone (`warn` for the four new kinds), a title, a one-line detail, `why` (2 to 5 short
lines of facts, shown in a popover from a "Why am I seeing this?" link), and one `action` (`label` plus where it goes).
The existing tips gain a `why` and keep their link as the action.

**Ranking.** The new warnings first (over budget, on pace, higher than usual, overlapping services; within a kind,
bigger amount first), then the existing tips in today's order. The Dashboard shows the top 3, Insights shows all.

**Hiding.** The existing ✕ and rule: hidden until its number changes by more than 10%. Budget and higher-than-usual
cards carry the month in their id (`over:12:2026-11`), so a card hidden in November can show again in December if it's
true again.

**Over budget.** `spentCents > budgetCents` for a category with a budget above $0 this month. The title has the amount
over. Why: "Budget: $500 for November", "Spent: $582 from Nov 1 to today", "14 transactions". Action: **Review
budget** opens Categories with that category selected.

**On pace.** Not over, today is day 7 or later, and `projectedCents > budgetCents`. Detail: "$310 of $400 spent; at
this pace about $465 by Nov 30". Why adds "20 of 30 days gone". Same action.

**Higher than usual.** For each watched spending category (all of them by default, needs, wants and bills alike;
excluded categories never count): usual = the median of its spending in the last 6 complete months
that had any; at least 3 such months are needed. A card shows when this month so far ≥ 1.5 × usual **and** ≥ usual +
$50. Comparing the month so far with a whole usual month means it can't fire just because it's early in the month. Why
lists each of those months' amounts and the median. Action: **Show the N transactions** opens Transactions filtered to
that category and this month.

**What to watch.** A small section on the Insights page lists every spending category with a switch, all on by
default, and every tag with an "Ignore" switch, all off. A category switched off never gets a higher-than-usual card.
A transaction with an ignored tag (say "Trip") counts neither this month nor in the usual. The why popover also has a
**Stop watching Dining** link that switches that category off, with Undo. The choices are saved with your other
settings.

**Overlapping services.** Active bills (not paused, archived or "not seen lately") matched by name to the same group in
the built-in list, with a yearly cost above $0 after credits (a card that pays it back in full costs nothing, so it
isn't counted). Two or more in a group make a card. Groups and their names:

- Video: Netflix, Hulu, Disney+, Max (HBO Max), Paramount+, Peacock, Apple TV+, Prime Video, YouTube Premium, ESPN+
- Music: Spotify, Apple Music, YouTube Music, Amazon Music, Tidal, Pandora, SiriusXM
- Cloud storage: iCloud, Google One, Dropbox, OneDrive, Microsoft 365

Why lists each bill with its yearly cost. Action: **Review in Recurrings**.

**Starter tags.** The app has no tags of its own today besides "Possible duplicate". Four are added once (a saved
`starter_tags_added` flag means a deleted one never comes back, and an existing tag with the same name is left alone),
each with a one-line example shown in Settings > Tags and in What to watch:

| Tag | Example | Ignored by What to watch |
|---|---|---|
| Trip | "Flights, hotels and meals on a vacation" | yes |
| One-off | "A sofa, a laptop: big, rare and planned" | yes |
| Gift | "Presents for birthdays and holidays" | yes |
| Reimbursable | "Work expenses you'll be paid back for" | yes |

They start ignored because each one marks spending that's unusual on purpose. You can switch any of them back.

## Testing Strategy

Vitest. Unit tests for the rules in `insight-cards.test.ts` (pure functions, hand-built inputs), screen tests for the
card, popover and actions in `money-habits.test.tsx` and `dashboard-tips.test.tsx`. Every test is written and seen
failing before the code.

Edge cases (each is a test):

1. Over budget by $5 (or 10% of a budget under $50) shows a card; less, or exactly at budget, does not.
2. A $0 budget (or none) never makes a budget card.
3. On pace on day 6 makes no card; on day 7 it does. Over budget shows from day 1.
4. A category over budget gets the over card only, not also the on-pace one.
5. Several over-budget categories: one card each, biggest overrun first.
6. Higher than usual needs 3 months of history: 2 months makes no card.
7. Months with no spending don't count toward the median (a category used in 3 of the last 6 months has a median of
   those 3).
8. Higher than usual at exactly 1.5 × and + $50 shows; just under either does not. A small category (usual $20, now
   $45) makes no card because it's under + $50.
9. The current month never counts toward its own usual; only complete months do.
10. Overlapping services: one music bill makes no card; two do. A paused, archived or not-seen-lately bill doesn't
    count. A fully credited bill doesn't count.
11. Name matching ignores case and the bill's statement prefixes ("SPOTIFY USA", "Apple.com/bill Apple Music" → Music).
    A bill named "Max" counts as Video, "Maxwell's Pizza" does not (whole words).
12. Hiding a budget card in November doesn't hide December's; hiding an overlap card stays until the yearly cost
    changes by more than 10%.
13. The Dashboard shows at most 3 cards, warnings first; with nothing to show, the card is hidden, as today.
14. "Why am I seeing this?" opens a popover with the facts and closes on Escape or a click outside. Opening it doesn't
    move anything else on the page (the no-layout-shift rule).
15. Each action goes where it says: the category in Categories, Transactions filtered to category and month,
    Recurrings.
16. The Insights page no longer lists "N budgets over" or "On track to overspend" (the cards say it), and still lists
    the rest.
17. Needs and bills are watched too: Utilities at $280 against a usual $120 makes a card.
18. A category switched off in What to watch never makes a card; switching it back on brings the card back.
19. Transactions with an ignored tag count neither in this month nor in the usual (a $900 "Trip" dinner leaves Dining
    at its normal level). Untagged ones still count.
20. "Stop watching Dining" in the why popover switches it off and the card goes away; Undo brings both back.
21. The new query matches between Rust and the memory IPC (same fixture, same numbers), and leaves out transfers,
    excluded categories and money in.

22. Starter tags are added once: a second launch adds nothing, a deleted one stays deleted, and your own "Trip" tag
    (any case) is kept as is, not doubled.
23. The four start ignored in What to watch; a transaction tagged Trip doesn't count toward higher than usual.

## Boundaries

- **Always:** test first; derive from loaded data; plain words with real numbers; one action per card; check in Navy
  and Daylight; README, changelog and site updated.
- **Ask first:** any Rust change beyond the one read-only query above; any schema change; any new notification or banner; changing the existing tips' rules.
- **Never:** send anything off the Mac; use words that judge ("you overspent!") rather than state facts; show a card
  you can't explain in its own "why".

## Success Criteria

- On the sample data, the Dashboard's Insights card shows at least one of the new cards, with a working "Why am I
  seeing this?" and action.
- All 23 edge cases are tests that pass; `npm run check` passes.
- Hovering or opening a "why" doesn't move other content on the page.
- The Insights page says each budget fact once.

## Out of Scope (Deferred)

- Debt cards ("Card balance up 3 months in a row", "Pay this card first") come after `net-worth-core`.
- Banners or notifications for these cards: Notifications already covers budgets; nothing new is pushed.
- Learning which cards you hide most and showing fewer of them.
- A carousel; three stacked cards are easier to read and need no clicking.
- A user-editable service group list (a later version could let you add your own).

## Decisions

1. Higher than usual watches **every spending category** (needs and bills too), with a What to watch section to switch
   categories off and ignore tags (2026-11-29, user).
2. The Dashboard card is renamed **Insights** (2026-11-29, user).
3. Overlapping services: video, music and cloud storage only (2026-11-29, user approved).
4. Starter tags Trip, One-off, Gift and Reimbursable, ignored by default (proposed 2026-11-29; plan task 7, can be
   dropped).

5. **Found on the sample data (2026-11-29, my rulings):** on pace counts bill charges as paid and projects only
   everyday spending, the same rule as the "on pace" notification (rent paid in full was "on pace to go over");
   over budget needs $5 or 10% of a small budget ("Streaming is $0.97 over" is a price change, not a warning); one
   card per category (a category with a budget card gets no "higher than usual" too). `spending` gains `billCents`.

## Open Questions

None.
