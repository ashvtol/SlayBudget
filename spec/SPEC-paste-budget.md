# Spec: Budget from a pasted list — V1

Status: approved 2026-12-01

## Objective

Setting budgets one category at a time is slow, and many people already have their budget somewhere: a note, a
spreadsheet, another app. **Paste a list** turns plain lines like "Rent 1200, Groceries 450, Car insurance 600 yearly,
Netflix 15.49 monthly" into budgets and bills in one go. Nothing is saved until you've seen exactly what each line
becomes, and ⌘Z takes the whole thing back.

Source: the Liquify research ("Budget from a pasted list", approved for the backlog 2026-11-29, picked 2026-12-01).
Plain text matching on your Mac; no AI, nothing sent anywhere.

### Reading a line

One item per line, or separated by commas or semicolons. A line is a **name**, an **amount**, and optionally **how
often**:

| You write | It reads |
|---|---|
| `Rent 1200` · `Rent: $1,200` · `Rent - 1200.00` · `1200 rent` | Rent, $1,200, a month |
| `Groceries 1.2k` · `Groceries 450/mo` · `Groceries 450 a month` | k = thousand; per month |
| `Car insurance 600 yearly` · `600/yr` · `600 a year` · `600 annually` | $600 a year |
| `Gym 30 weekly` · `Gym 30/wk` · `Gym 60 every 2 weeks` · `biweekly` | weekly, every 2 weeks |
| `Property tax 2400 quarterly` · `every 3 months` | every 3 months |
| A spreadsheet paste (name and amount in tab-separated columns) | the same |

- Amounts in your display currency; a currency symbol or code on the line is ignored if it's yours and the line is
  flagged "Different currency?" if it isn't.
- A line it can't read ("buy a car someday") is shown as **Couldn't read** with the text, never dropped silently.
- A total line ("Total 3,450") is recognized and left out.

### Budget or bill?

- **A bill** when the line says how often and it isn't monthly ("600 yearly", "30 weekly"), or its name matches a
  bill you already have (Netflix, Rent if Rent is a bill), or a merchant the app knows as a subscription (Netflix,
  Spotify). A new bill gets its name, amount, how often, and a category if one matches; its day stays empty until its
  first charge comes in.
- **A budget** otherwise: the monthly budget of the matching category.
- Every line shows what it'll become, and you can switch it (Budget ⇄ Bill) in the review.

### When the category doesn't exist

The app looks for a match in this order, and the review always says which it found:

1. **Your category, by name** (case, spaces and punctuation don't matter): "groceries" → Groceries.
2. **A close name**: singular or plural ("Pet" → Pets), "&" or "and" ("Food and Drink"), or one of your category names
   inside the line ("Car insurance" → Car Insurance, or Insurance if that's the one you have).
3. **Nothing matches**: the line becomes **New category "Car insurance"**, with an emoji and color from the ready-made
   templates when the name matches one (Gym 💪, Pets 🐶), otherwise a plain one, in a group you pick (the review
   suggests the group of a similar category, or Other). Or you pick an existing category from a menu instead, or
   untick the line.

New categories are created only when you press **Add**, together with everything else, and ⌘Z removes them along with
the budgets and bills.

### The review

A sheet opened from **Paste a list** in the Categories header (and from Get started's "Set budgets" step):

```
Paste a list                                                          ✕
┌──────────────────────────────────────────────────────────────────┐
│ Rent 1200                                                        │
│ Groceries 450                                                    │
│ Car insurance 600 yearly                                         │
│ Netflix 15.49 monthly                                            │
└──────────────────────────────────────────────────────────────────┘
☑ Rent            $1,200 a month   Budget → Rent (yours; was $1,100)
☑ Groceries         $450 a month   Budget → Groceries (yours; no budget yet)
☑ Car insurance     $600 a year    Bill   → New category "Car Insurance" in [Auto ▾]
☑ Netflix         $15.49 a month   Bill   → Netflix (your bill; was $17.99)
☐ buy a car someday                Couldn't read
                                                   Cancel   Add 4 items
```

- Each line: a checkbox, the name, the amount and how often, Budget or Bill, and what it lands on. When it changes
  something you have, it says what it was ("was $1,100").
- The list updates as you type; **Add N items** saves the ticked lines in one step (one ⌘Z).
- A budget for a category that already has one replaces it (shown as "was $X"); for one inside a shared group budget,
  the line says so and adds to the group's budget instead.

## Tech stack

React/TS: a pure parser and matcher (`paste-budget.ts`) and a review sheet. Saving goes through the existing IPC calls
(create category, set budget, create or update a bill) wrapped as one undo step. No Rust change unless one undo step
across these calls needs a batch command (decided in the plan).

## Commands

```
Test:     npx vitest run src/features/paste-budget
All:      npm run check
Dev app:  npm run tauri dev   (browser preview: http://localhost:1420)
```

## Project structure

```
src/features/paste-budget/paste-budget.ts        → pure: parseLines(text) and match(lines, categories, bills)
src/features/paste-budget/paste-budget.test.ts   → every format in the table, the match order, budget vs bill
src/features/paste-budget/paste-review.tsx       → the sheet
src/features/paste-budget/paste-review.test.tsx  → review, switch, untick, Add, ⌘Z
src/features/analytics/categories-page.tsx       → "Paste a list" in the header
```

## Code style

```ts
export interface PastedLine {
  text: string;                       // the line as written
  name: string | null;                // null: couldn't read
  cents: number | null;
  cadence: Cadence;                   // 'monthly' unless the line says otherwise
}
export type Target =
  | { kind: 'budget'; categoryId: number; wasCents: number | null }
  | { kind: 'budget-new'; name: string; groupId: number; emoji: string | null }
  | { kind: 'bill'; billId: number | null; categoryId: number | null };
```

## Testing strategy

Test first (vitest):

- Every format in the table, including "1.2k", "$1,200.50", "1200 rent", tabs, commas and semicolons as separators.
- Couldn't read, a total line, a different currency, an empty paste, 200 lines.
- Match order: exact, plural, "&"/"and", a category name inside the line, then New category with a template's emoji.
- Budget vs bill: yearly → bill; matches an existing bill → bill; known subscription merchant → bill; otherwise budget.
- Replacing a budget shows "was"; a shared group budget adds to the group.
- Add saves only ticked lines; one ⌘Z removes the budgets, bills and new categories together.
- Hide amounts: the review's amounts read •••.

## Boundaries

- **Always:** show what every line becomes before saving; one undo step; new categories only on Add.
- **Ask first:** reading files (CSV, XLSX) instead of a paste; AI.
- **Never:** save anything without the review; drop a line silently; send the text anywhere.

## Success criteria

- Pasting the example above shows four ready lines and one Couldn't read; Add creates them; ⌘Z undoes all of it.
- An unknown category becomes a New category you can place in a group, or a category you pick.
- All tests and the full check pass; the sheet matches the app's sheets in the browser and the Mac app.
- README: a feature row line and an FAQ entry with the formats it reads.

## Out of scope (deferred)

- Importing a budget file from another app (YNAB, Monarch, a CSV): later, maybe, reusing this matcher.
- Per-month budgets ("Groceries 450 in December").
- Rollovers and shared group budgets created from a paste.

## Decisions (2026-12-01)

1. Entry points: the Categories header and Get started's "Set budgets" step; not ⌘K for now.
2. New categories' group: suggested (the group of a similar category, else Other), and you can change it.
3. Saving is one Rust command (`paste_budget::apply`, run as one undo step "Paste a List"), since an undo step is one
   command's changes.
