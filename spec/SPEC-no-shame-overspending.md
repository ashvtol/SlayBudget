# Spec: Overspending without shame — V1

Status: approved 2026-12-02

A delta on [SPEC-insight-cards.md](SPEC-insight-cards.md) (the over-budget card). Everything not named here inherits
from it.

## Objective

Today the Dashboard's over-budget card says "Dining is $80 over budget" in amber with one action, **Review budget**,
which opens Categories and leaves the working out to you. Going over isn't a failure, it's a plan meeting real life. The
card should say **how to cover it** and fix it in one click, and when the same category keeps going over, say that the
budget is the thing to change, not you.

Source: the capability map's insight-cards follow-up ("no-shame overspending"), picked for the build order 2026-12-01.

### Stories

- Dining is $80 over on Dec 18. The card says "Dining is $80 over this month. Fun has $120 left." I click **Take $80
  from Fun**: this month Dining's budget goes up $80 and Fun's down $80, the total stays the same, the card goes away,
  and an Undo toast brings it back.
- Groceries went over in October and is over again in December. The card says "Groceries has gone over 2 of the last 3
  months. You usually spend about $520." I click **Set the budget to $520**: Groceries' budget is $520 from now on.
- Nothing else has $80 left. The card offers **Cover from savings** instead.

### Current behavior (what changes)

- `budgetCards()` in `src/features/habits/insight-cards.ts`: over card, `tone: 'warn'`, title "X is $N over budget",
  one action `Review budget` → Categories.
- Rebalancing already exists (`applyRebalance(changes, 'thisMonth' | 'fromNowOn', month)`), keeps the total, is one undo
  step. This spec reuses it; no new storage.

## New behavior

### 1. Neutral tone and words

- The over card's tone becomes `info` (the app's neutral color), not `warn`. Words state the fact and the fix:
  "Dining is $80 over this month" — never "overspent", "blew", "careful", or an exclamation mark.
- The on-pace card keeps its wording and tone (it is a heads-up, not a cover).

### 2. Take it from another budget (first choice)

A **donor** is a category, other than the over one, that:

- has its own budget this month (not under a shared group budget, not excluded),
- has **room** at least the overrun: room = budget − the larger of spent so far and its month-end pace (`paceCents`, from
  day 7; days 1–6 use spent + bills still due), so taking from it won't push it over later,
- isn't itself over or on pace to go over.

The donor with the most room is offered. Card detail: "Fun has $120 left." Primary button: **Take $80 from Fun**. It
calls `applyRebalance` with scope `thisMonth`: over category +overrun, donor −overrun, total unchanged, one undo step
named "Cover Dining from Fun", with an Undo toast.

### 3. Cover from savings (when no donor can)

When no donor has enough room, the detail says "No other budget has $80 left this month." and the button is **Cover
from savings**: this month's budget for the category rises to what's spent (a `thisMonth` override), named "Cover Dining
from savings", one undo step. The app moves no money; the why popover says so: "This raises December's Dining budget to
$480. Move $80 from savings in your bank if you need to."

### 4. The second time in 3 months: raise the budget

When the category was also over (by the card's own threshold, `worthIt`) in at least one of the **previous 2 complete
months**, the card leads with the budget, not the cover:

- Title: "Groceries is $64 over this month". Detail: "It has gone over 2 of the last 3 months. You usually spend about
  $520."
- **Usual spend** = the middle (median) of the category's last 3 months including this month's pace, rounded up to the
  next $10. "About" because it's an estimate.
- Primary button: **Set the budget to $520**: `applyRebalance` with scope `fromNowOn` for that one category (the total
  goes up; Left to plan shows the effect). Undo toast.
- Offered only when the usual spend is above the current budget.

### 5. Other ways (always there)

A small **Other ways** link on the over card opens a menu (same popover as "Why am I seeing this?"), so the card keeps
one main button:

- Take from … — each donor with enough room, most room first, with its room ("Fun · $120 left").
- Cover from savings.
- Set the budget to $X (only in the repeat case).
- Review budget (today's action, still opens Categories).

The menu is a fixed size list; opening it doesn't move the page (no layout shift).

### 6. After acting

The card goes away because the category is no longer over. Undo restores the budgets and the card. Hiding a card (✕)
works as today.

### Not covered by this card

- Categories under a shared group budget: the card keeps today's single **Review budget** action.
- Rollover categories: the cover works the same (it changes this month's budget, so less negative carries forward); the
  why popover adds "Dining rolls over: covering it now means nothing carries into January."

## Tech stack

React/TS only. Pure rules in `insight-cards.ts`; the card UI in `money-habits.tsx` (`TipCard`); the existing
`applyRebalance` IPC. No Rust change, no migration.

## Commands

```
Test:     npx vitest run src/features/habits/insight-cards src/features/habits/money-habits
All:      npm run check
Bench:    npm run bench -- --only screen.start
Dev app:  npm run tauri dev   (browser preview: http://localhost:1420)
```

## Project structure

```
src/features/habits/insight-cards.ts         → coverFor(): donor, savings, repeat; over card tone and words
src/features/habits/insight-cards.test.ts    → the rules below
src/features/habits/habits-model.ts          → TipAction gains 'rebalance' ({ changes, scope, month, undoLabel }); Tip gains `otherWays: TipAction[]`
src/features/habits/money-habits.tsx         → TipCard: primary button runs the rebalance; Other ways menu; Undo toast
src/features/habits/money-habits.test.tsx    → clicks, undo, no layout shift
scripts/bench-screen.ts                      → screen.start with 40 budgeted categories, some over
README.md, CHANGELOG.md                      → Dashboard row, an FAQ "What happens when I go over a budget?"
```

## Code style

```ts
/** How to cover an overrun this month: take it from the budget with the most room, or from savings; after a
 *  second over month in three, raise the budget to the usual spend instead. */
export function coverFor(input: {
  overCategoryId: number;
  overCents: number;
  budgets: BudgetStatus[];
  history: { categoryId: number; month: string; spentCents: number; budgetCents: number }[];
  today: string;
}): Cover { … }

export type Cover =
  | { kind: 'take'; fromCategoryId: number; roomCents: number }
  | { kind: 'savings' }
  | { kind: 'raise'; toCents: number; overMonths: number };
```

## Testing strategy

Test first (vitest), each seen failing before the code:

1. Dining $80 over, Fun $120 room, Travel $90 room: offers Fun (most room).
2. Fun has $120 budget left but its pace ends at $70 room: Fun has $70 room, not enough; Travel ($90) is offered.
3. A category on pace to go over, a group-budget category, an excluded one, and the over category itself are never
   donors.
4. No donor with enough room: Cover from savings.
5. Over in October and December (November under): raise, to the median of Oct, Nov, December's pace, rounded up to $10.
6. Over only in December: no raise; over in September and December: no raise (September is 3 months back).
7. A usual spend at or below the budget: no raise offered.
8. Take: one rebalance, `thisMonth`, two changes, total unchanged, undo label "Cover Dining from Fun"; Undo restores
   both budgets and the card.
9. Savings: one `thisMonth` change to the spend; the why says the app moves no money.
10. Raise: one `fromNowOn` change.
11. The over card's tone is `info`; its words contain none of "overspent", "careful", "!".
12. Other ways lists every donor with room, most first, plus savings, raise (repeat only) and Review budget.
13. A group-budget category's card has only Review budget.
14. Opening Other ways or the why popover moves nothing else on the page.
15. Hide amounts: amounts in the card, buttons and menu show •••.
16. Pay cycles ("Month starts on the 15th"): "this month" and "the previous 2 months" are pay cycles.
17. Benchmark: screen.start with 40 budgeted categories, before and after.

## Boundaries

- **Always:** keep the total budget when taking from another; one undo step per click; state facts in neutral words
  and color; say the app moves no money.
- **Ask first:** changing the on-pace card or the over-budget notification's wording; covering from a savings goal
  (`net-worth-core` goals) instead of a plain budget change.
- **Never:** move money or touch an account; change a budget without a click; judge ("you overspent!"); offer a donor
  that the move would push over.

## Success criteria

- On real data in the dev app, an over category shows a cover that works in one click and Undo restores it.
- A category over twice in 3 months offers a budget near what it really costs.
- The card reads neutral next to the others (color and words), matching the app's cards in the browser and Mac app.
- All tests, the full check and the benchmark pass; README and CHANGELOG updated.

## Out of scope (deferred)

- Covering an on-pace card before it goes over ("Move $40 from Fun now?").
- Covering a shared group budget.
- Linking "from savings" to a savings goal's progress (needs a decision on goals).
- The same suggestions in the over-budget notification.

## Decisions (2026-12-02)

1. **Cover from savings** only raises this month's budget to the spend and says to move the money in your bank; Left to
   plan's savings is not touched.
2. **Repeat window:** over in at least 1 of the previous 2 complete months (2 of the last 3), not only 2 in a row.
3. **Raise to:** the median of the last 3 months (this month at its pace), rounded up to the next $10.

## As built (2026-12-02)

1. The card says what a budget **can spare** ("Fun can spare $140 this month"; in Other ways "Take from Fun · can spare
   $140"), not "left": room counts where the budget is heading, so it can be less than what's left today.
2. Before day 7, a budget's room counts its **usual month** (the middle of its last 6 complete months, from 3) rather
   than "spent + bills still due": bills aren't linked to categories, and a usual month already covers rent not yet paid.
3. A rebalance must keep the total, so covers go through a new `cover_budgets` command (`budgets::set_budgets`, the
   total free to change) with the undo step's name passed in, instead of `apply_rebalance` with a label. Taking from
   another budget still keeps the total, by its two changes.
4. Categories under a shared group budget never get a budget card (the budget status leaves them out), so no special
   case was needed.
5. Benchmark `screen.cover_overrun`: sample data with `?over=Groceries` (a preview-only option setting that budget to
   $1), timing the click to a settled Dashboard: 69 ms. `screen.start`: 706 ms before, 708 ms after.
