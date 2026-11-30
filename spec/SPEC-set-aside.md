# Spec: set-aside, V1

Status: implemented 2026-11-30 (0.13.0) · Module of [capability-map.md](capability-map.md) · From the approved design
[docs/superpowers/specs/2026-11-29-set-aside-for-bills-design.md](../docs/superpowers/specs/2026-11-29-set-aside-for-bills-design.md)
(the Liquify research, idea 1). Every decision below was made there; this spec puts it in the usual form, checked
against the code as it is now, with test-first edge cases and benchmarks.

## Objective

A bill that isn't monthly hits all at once. A $600 yearly car insurance makes March look like a disaster, and the other
11 months look $50 richer than they are. Free to spend sets aside only the bills due *this* month (`buildDashboard`:
`billsCents = paidBills + dueBills`), so the problem shows up in the number people watch most.

Two parts:

1. **Spread the bills you already have.** Every active bill charging less often than monthly (quarterly up to every 4
   years, and "once" below) gets a **monthly share**: its yearly cost after credits ÷ 12. Free to spend sets aside the
   shares instead of the charges that land this month, and says why in one line. Each spread bill shows "Set aside
   $50/mo" and "About $300 should be saved by now"; Recurrings shows a "Set aside each month" total. A setting switches
   Free to spend back.
2. **One-time costs and installments, as bills.** A bill can repeat **Once** (a due date and a start-saving date), and
   any repeating bill can have an **Ends on** date ("· 9 left", then Ended). Hand-added bills get a **First payment**
   date and, when profiles exist, a **Profile**.

User stories:

- My $600 car insurance is yearly. Every month Free to spend sets aside $50, and the March charge doesn't sink March.
  The dashboard says "Bills $430 this month, including $50 set aside for Car insurance (due Mar)".
- I add "IRS" as a bill: Once, $1,200, due April 15, saving from November. It's $200 a month for 6 months; when the
  payment is imported it's matched and shown paid.
- I add my laptop: $100 monthly, first payment Dec 1, 12 payments. It shows "· 12 left", counts down, and after the
  last payment shows Ended and stops counting.

## How it works today (what this builds on)

- `buildDashboard` (`src/features/analytics/dashboard-model.ts`): bills = paid bill charges this month + `dueCharges`
  for the rest of the month; `freeLeftCents = budget − bills − flexible spending`.
- `yearlyCostCents` and `buildOutlook` (`recurring-outlook.ts`) know every bill's cadence and cost after credits.
- `buildRecurrings` (`recurrings-model.ts`) builds the Recurrings page, including credits and the "Not seen yet" state.
- Bills live in Rust (`crates/core/src/recurrings.rs`): `Cadence` is weekly to every 4 years (no "once"); no end date,
  no first-payment date, no profile; `views()` drops a bill with no charges for a single profile.
- The bill form (`src/features/recurrings/recurring-form.tsx`): name, match, amount range, frequency, day, category,
  also matches, paid back by.
- Migrations are at 23; this adds **24** (the design said 21, written before 21 to 23 existed).

## Tech Stack

TypeScript and React for the models and screens (vitest); Rust (rusqlite) for storage, matching and next dates; the
memory IPC mirrors both. One migration (24, nullable columns only, backed up first; Once is stored as yearly with a due
date, as migration 17 stored every 2 to 4 years). No new dependency.

## Commands

```
Full check (gate for every commit): npm run check
Rust tests:                         cargo test -p slaybudget-core --test set_aside_bills_test
Model tests:                        npx vitest run src/features/analytics/set-aside.test.ts
Benchmarks (spread maths, form):    npm run bench -- --only <id>
Sample-data preview:                npm run dev   (Dashboard, Recurrings)
```

## Project Structure

```
src/features/analytics/set-aside.ts(+test)   → NEW pure maths: monthlyShareCents, savedByNowCents, setAsideTotalCents, catch-up
src/features/analytics/dashboard-model.ts     → Free to spend with shares (setting on), the explanation line's data
src/features/analytics/recurrings-model.ts    → share, saved by now, left, Ended, Not charged yet per bill
src/features/analytics/recurring-page.tsx      → row and detail text; "Set aside each month" in the summary
src/features/analytics/dashboard-page.tsx      → the explanation line under Monthly spending
src/features/recurrings/recurring-form.tsx     → Once (due, start saving), Ends on (+ from number of payments), First payment, Profile
src/features/settings/…                        → "Spread bills that aren't monthly over the year" switch
crates/core/migrations/0024_once_and_ends.sql → due_on (set = Once), save_from, ends_on, first_due, profile_id
crates/core/src/recurrings.rs (+ analytics/recurring.rs) → Cadence::Once, validation, next due, matching, views
crates/core/tests/set_aside_bills_test.rs      → NEW Rust tests
src/lib/ipc.ts, src/lib/sample-data.ts         → mirror; sample data gains a yearly, a once and an installment bill
crates/core/src/bin/bench.rs, scripts/bench-screen.ts → new benchmarks (below)
README.md, CHANGELOG.md, site FAQ              → Recurrings and Dashboard rows, "Why did Free to spend change?", screenshot
```

## Rules in detail

**Monthly share.** 0 for weekly, every 2 weeks and monthly bills, and for paused, archived or ended ones. Quarterly
to every 4 years: `round(yearlyCostCents / 12)`. Once: its amount spread over the months from the start-saving month
to the due month, inclusive; whole cents, the last month takes the remainder so the months add up exactly; 0 outside
those months.

**Saved by now.** Monthly share × months since the bill's last charge, counting the current month (or since start
saving, or since it was added when it has never charged), capped at one charge after credits. Resets after each charge.
"Should be", because the app can't see your savings account.

**Free to spend (setting on).** Bills = the shares of spread bills + what monthly-or-more-often bills charged this
month and still have due (today's rule, limited to those) + this month's charges on bills with no share (paused,
archived, ended). Charges on spread bills stay out of flexible spending, as all bill charges do. **Catch-up:** when a
spread bill charges, the part not yet set aside since its previous charge (or since it was added, or its start-saving
date) counts that month ("…including $500 not yet set aside for Car insurance"); a bill with a previous charge a full
cycle back never catches up. Setting off: today's formula, unchanged.

**The explanation line.** Under Monthly spending's bills figure: "Bills $430 this month, including $50 set aside for
Car insurance (due Mar)"; several name the biggest and count the rest ("…and 2 others"); a catch-up says so.

**Once and installments (Rust).** `frequency = 'once'` with `due_on` and `save_from` (default: the day it's added);
`ends_on` on any repeating bill (its last charge, included); `first_due` for a bill added by hand. Before the first
charge links, dates step from `first_due` (or `due_on`); after, charges drive them, as today. "Ended" is computed (so
changing the end date undoes it): no shares after the last scheduled month, no new charges claimed after the last date
plus the matching window, and a charge that pays a scheduled date is the bill's own even if it posts late (so it's
never counted on top of the shares). A once bill claims at most one charge in the window around its due date; after
its due date it's Ended, paid or not. Validation: once needs `due_on`; `ends_on` can't be before the first payment.

**Profile.** When profiles exist, the form has a Profile field (default: the profile being viewed; none in the combined
view), stored as `recurrings.profile_id`. A bill with no charges shows for its own profile and in the combined view;
once it has charges, today's rule applies.

**Form.** Frequency gets **Once** (shows Due date and Start saving from, hides day of month). Repeating frequencies get
an optional **Ends on** with **Calculate from number of payments** (first payment + count × cadence) and a line saying
how many payments that is. The match name stays required, for once and installments too (a bill that never links its
charge would be counted twice); the form suggests one ("IRS", the store's name).

**Where it shows.** Recurrings row: "Set aside $50/mo"; "· 9 left"; **Ended**; "Not charged yet". Bill detail: set
aside, about $X should be saved by now; due and start saving (once); end date and payments left (installments).
Recurrings summary: "Set aside each month" beside "a month" and "a year". Next 30 days and notifications treat once
and installment bills like any bill (Ended ones drop out).

## Testing Strategy

Rust integration tests (storage, migration, matching, next dates, views), vitest for the pure maths, the dashboard
and Recurrings models, and the form and screens. Every test is written and seen failing before the code. Benchmarks
added (the rule): `core.recurrings` gains spread bills in the generated data; `screen.start` (the Dashboard) and
`screen.first_open.recurrings` time the set-aside maths, which runs in TypeScript.

Edge cases (each is a test):

1. A yearly $600 bill's share is $50; quarterly $90 is $30; every-2-years $480 is $20; monthly, weekly and every 2 weeks
   are 0.
2. Credits come off: a yearly bill credited in full has a share of $0 and never sets anything aside.
3. Paused, archived and ended bills have no share; their charges this month count in full in Free to spend.
4. Once: $1,200 due Apr 15, saving from Nov: $200 a month Nov to Apr, 0 in May; $1,000 over 3 months is $333.33,
   $333.33, $333.34 (exact total).
5. Once with start saving in the due month: the whole amount that month.
6. Saved by now: 6 months after the last yearly charge is $300; it never passes one charge after credits; it resets
   after the next charge.
7. Free to spend with the setting on: bills = shares + monthly bills paid and due + no-share charges; the month the
   yearly charge lands, only its share counts (no double count).
8. Catch-up: a yearly $600 bill added in February and charged in March counts $50 in February and $50 + $500 in March
   ($600 in all); one charged a full year after its previous charge counts only $50.
9. Setting off: Free to spend is exactly today's figure (the existing dashboard tests pass unchanged).
10. The explanation line: one spread bill named with its due month; three name the biggest "and 2 others"; a
    catch-up says "not yet set aside"; none, no line.
11. Migration 24 on a database at 23: backed up, every existing bill kept with its frequency, the new columns empty.
12. A once bill with no charges: Next 30 days shows it on its due date; "Not charged yet"; after the due date, Ended.
13. A once bill claims one matching charge near its due date and shows paid; a second matching charge isn't claimed.
14. A charge that pays the last scheduled date but posts 2 days after Ends on is still the bill's (no double count);
    one posting a month later is not claimed.
15. "Calculate from number of payments": monthly from Dec 1, 12 payments → ends Nov 1; quarterly 4 → 9 months on.
16. "· 9 left" counts scheduled dates not yet passed; after the end date, Ended; moving the end date later undoes it.
17. Validation: once without a due date, and an end before the first payment, are refused with a clear message.
18. A hand-added bill with no charges steps from its first payment date (not the day it was added).
19. Profile: a bill with no charges shows for its own profile and in the combined view, not for another profile; with
    charges, today's rule.
20. The match name is required for once and installment bills too.
21. The memory IPC agrees with Rust on a shared fixture (shares, next dates, Ended, matching).
22. Hovering the new row text moves nothing (no layout shift); Ended and "Not charged yet" show in color and words.

## Boundaries

- **Always:** test first; benchmarks with the feature; check in Navy and Daylight; the dev window for your review;
  README, changelog and site updated.
- **Ask first:** changing category budgets, Cash flow or Categories (out of scope); any wording that judges.
- **Never:** hide money really spent (any charge on a bill with no share counts in full); move money or claim to know
  your savings balance; guilt wording ("you're behind").

## Success Criteria

- On the sample data, Free to spend sets aside the yearly and once bills' shares, with the explanation line; switching
  the setting off gives today's number.
- A once bill and an installment bill can be added from the form, show their states, and match their charges.
- All 22 edge cases are tests that pass; `npm run check` and clippy on the Tauri crate pass; no benchmark 20% slower.

## Out of Scope (Deferred)

- Category budgets, Cash flow and Categories keep showing actual charges (a spread view there is a later question).
- Real savings or loan balances (net-worth-core).
- Reminders to move money, or a "fund it" step.
- A "Last payment made" notification for an ended installment (the design left it optional).
- Left to plan and pay-cycle months (`left-to-plan`, next in the map).

## Open Questions

None: the design settled them (Free to spend changes, with a setting to switch back; catch-up when a charge lands
early; Profile on hand-added bills; match name required). Two things differ from the design, both mechanical: the
migration is **24** (not 21), and benchmarks are added (the rule since 2026-11-29).
