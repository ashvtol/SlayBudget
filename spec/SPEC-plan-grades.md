# Spec: Plan grades — V1

Status: approved 2026-12-01

## Objective

Money habits (on Insights) shows numbers: a savings rate, a needs/wants/saved split, an emergency fund range. They don't
say whether a number is good. Plan grades put a level on each one — **Weak, Fair, Good or Excellent** — with one line on
why and one next step that opens the right screen, so you can see at a glance where your plan is strong and what to do
about the weakest part.

Source: the Liquify research ("Plan Analysis", approved for the backlog 2026-11-29, picked 2026-12-01). Rules of thumb,
written down and the same for everyone; never a judgement, always a next step.

### What gets a grade (four)

| Grade | Measured as | Weak | Fair | Good | Excellent |
|---|---|---|---|---|---|
| **Savings rate** | (income − spending) ÷ income, last 12 complete months with income (the number Money habits shows today) | under 10% | 10–14% | 15–24% | 25% or more |
| **Needs** | essential spending ÷ income, same months (the "needs" of the 50/30/20 split) | over 75% | 61–75% | 51–60% | 50% or less |
| **Emergency fund** | cash (checking + savings balances) ÷ a month of essentials (the last 6 complete months' average) | under 1 month | 1 to under 3 | 3 to under 6 | 6 months or more |
| **Categorized** | share of the last 12 months' spending not in Other (or uncategorized) | under 80% | 80–89% | 90–97% | 98% or more |

- **Cash** is the latest balances of accounts marked Checking or Savings (Net worth) plus Cash assets.
- **Needs + wants** (Liquify's "lifestyle") is left out: it's 100% minus the savings rate, the same grade twice.
- Thresholds live in one table in code and the README's FAQ, so a grade never comes from nowhere.

### Each row

```
Savings rate      18%     ● Good
You keep 18% of what comes in over the last 12 months.
Next: 25% is Excellent: about $410 a month more.                Suggested budget ›

Emergency fund    1.4 months    ● Fair
$6,300 in checking and savings; a month of essentials is about $4,500.
Next: 3 months is Good: $7,200 more. Setting aside $600 a month gets there by Dec 2027.   Net worth ›
```

- The level is a colored dot **and the word** (Weak red, Fair orange, Good blue, Excellent green), never color alone
  (Apple HIG). The number stays as Money habits already shows it.
- **Why** says what was measured, in plain words, with the amounts.
- **Next** names the next level and what it takes in money ("about $410 a month more", "$7,200 more"); at Excellent it
  says how to keep it ("Keep it at 25% or more"). One link to where you'd act: Suggested budget (savings rate, needs),
  Net worth (emergency fund), Transactions filtered to Other (categorized).
- **Not graded** instead of a level, with what's missing: under 3 complete months with income ("Needs 3 months of
  history"), no checking or savings balance and no Cash asset ("Add your account balances in Net worth ›"), no income ("Needs income
  in your statements").

### Where

A **Plan grades** card at the top of Your money habits (Insights), above Your money style. Four rows; the weakest one
first, then in the table's order. Hide amounts covers every amount in it (through `formatCurrency` / `Money`).

## Tech stack

React/TS, the existing habits model (`src/features/habits/habits-model.ts`) and store. No Rust change: every input is
already loaded (`HabitsData`, Net worth's accounts and assets, `otherGroups`).

## Commands

```
Test:      npx vitest run src/features/habits
All:       npm run check
Bench:     npm run bench -- --only screen.first_open.insights
Dev app:   npm run tauri dev   (browser preview: http://localhost:1420)
```

## Project structure

```
src/features/habits/plan-grades.ts        → pure: grade(metric, value), the thresholds table, why/next text
src/features/habits/plan-grades.test.ts   → every boundary, Not graded cases, the wording
src/features/habits/plan-grades-card.tsx  → the card (rows, dot + word, link)
src/features/habits/money-habits.tsx      → places the card first
src/features/habits/habits-store.ts       → also loads cash (Net worth) and the Other total
```

## Code style

```ts
export type Level = 'weak' | 'fair' | 'good' | 'excellent';
/** Lower bounds for Fair, Good, Excellent; `down` when lower is better (needs). */
export const THRESHOLDS = {
  savingsRate: { fair: 10, good: 15, excellent: 25 },
  needs: { fair: 75, good: 60, excellent: 50, down: true },
  emergencyMonths: { fair: 1, good: 3, excellent: 6 },
  categorized: { fair: 80, good: 90, excellent: 98 },
} as const;
```

## Testing strategy

Test first (vitest), pure functions for the levels and text, one render test for the card:

- Every boundary on both sides (9% Weak, 10% Fair, 14% Fair, 15% Good, 24% Good, 25% Excellent; needs 50% Excellent,
  51% Good; 2.99 months Fair, 3.0 Good).
- Not graded: 2 complete months; no checking or savings balance and no cash asset; no income.
- Next step money: savings rate from 18% to 25% on $5,900 a month of income is about $410 a month.
- Excellent says how to keep it; the weakest row comes first; Hide amounts shows ••• in Why and Next.
- Edge: income lower than spending (negative savings rate) is Weak, and Why says "more spent than came in".
- Edge: balances that add up to $0 or less grade Weak (0 months), not Not graded.

Plus a screen benchmark run before and after (Insights first open), per the benchmarks rule.

## Boundaries

- **Always:** fixed thresholds from the table; color and words; every amount through the shared formatters; a link
  for every next step.
- **Ask first:** changing a threshold; adding a fifth grade; anything that sends data anywhere.
- **Never:** a score or a single overall grade ("your plan is 62/100"); shaming words ("bad", "failing"); grading
  from fewer than 3 months.

## Success criteria

- The four rows show on Insights with your data, each with a level (or Not graded with why), a Why line, a Next line
  and a link that opens the right screen.
- Every boundary test passes; the full check passes; the card matches the app's cards in the browser and the Mac app.
- README: a feature row line and an FAQ entry with the thresholds table.

## Out of scope (deferred)

- An overall plan score: one number hides which part is weak.
- Grades that change with Money style (FIRE vs Soft saving): same thresholds for V1; FIRE's own target already shows
  on the savings rate bars.
- "Protection" (insurance) from Liquify: the app doesn't know your policies.
- Grade history over time.

## Decisions (2026-12-01)

1. Needs thresholds: 50/60/75% (the 50/30/20 rule Money habits already uses).
2. Emergency fund counts cash = checking + savings balances (plus Cash assets).
