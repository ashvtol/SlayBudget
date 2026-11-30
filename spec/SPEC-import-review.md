# Spec: import-review, V1

Status: implemented 2026-11-29 (not yet released) · Module of [capability-map.md](capability-map.md)

## Objective

Today a statement is saved the moment you drop it in. The only question asked is "Which account is this?", and only
when the file can't be recognized. You see what happened afterwards ("17 added · 298 already imported · 3 to check")
and fix it in Transactions, or undo the whole import. That's fine for the 12th Chase statement. It's risky for the
first file from a new bank: a wrong sign convention, a misread column, or a CSV with last year's rows means a mess in
your history before you've seen a single row.

Add a **review step before saving**. It shows what the file holds and what SlayBudget is about to do with each row, and
lets you change that before anything is written:

| Each row is | Shown as | Starts |
|---|---|---|
| New | Its date, name, amount and the category it would get (with "Suggested" when unsure) | Ticked |
| Already imported (the exact row is already saved) | Collapsed, "298 already imported" | Not importable (nothing to do) |
| Possible duplicate (looks like a row you have, not exactly the same) | With the reason ("Same charge, a day apart") and the row it looks like | Ticked: imported and tagged "Possible duplicate", as today; untick to leave it out |

In review you can:

- **untick** any new row to leave it out (a pending charge, last year's rows);
- **change a row's category** (the same picker as Transactions, and it teaches SlayBudget the same way);
- **untick a possible duplicate** to leave it out (left ticked, it's imported and tagged to check, as today);
- see the statement's **closing balance** when the file has one ("Balance $1,284.10 on Oct 31"), and **Import** or
  **Cancel**.

**When it shows:** for a statement going into a **new account** (or one you just picked in "Which account is this?"),
and for every statement if you turn on **Review every import**. Statements for accounts you've imported into before
go straight in, as today. The watched folder never waits for review on a known account.

User stories:

- I drop my first Ally CSV. Before anything is saved I see 64 rows, "Balance $8,412.77 on Oct 31", and that two
  pending rows are listed. I untick them and press **Import 62**.
- I drop a Chase PDF that overlaps last month's CSV. The review says "41 already imported" (collapsed), "2 possible
  duplicates: same charge, worded differently", and 9 new. I untick the two duplicates and import the 9.
- A new card's rows all say "Needs category". I set three of them before importing; the other rows from the same
  merchants follow, as when I change one in Transactions.

## How it works today (what this builds on)

- `import_file` (Rust, `import/pipeline.rs`) recognizes the account (clues), parses the rows, then `import_rows`
  categorizes each, inserts it (an exact repeat is a `Duplicate` by fingerprint), and after the loop pairs transfers,
  matches refunds, links bills and flags possible duplicates (`duplicates::detect`, which tags and explains them).
- When the account isn't recognized, it returns `needs_account` with a `Preview` (row count, first and last date,
  three sample rows), and the Import page asks "Which account is this?", one question per account for a batch.
- Every import is recorded in `imports` with its file hash (the same file twice adds nothing) and can be undone
  (only the rows it added go).
- No parser reads a statement's balance yet.

## Approach

**A dry run in a rolled-back savepoint.** `preview_file` runs the real `import_file` inside a SQLite savepoint, records
what each row would become (new, already imported, possible duplicate with its reason, its category, source and
suggestion), then rolls back. The review shows exactly what Import will do, with no second copy of the import rules to
drift apart. Import then runs `import_file` for real with your choices: rows left out (by their place in the file) and
categories you set.

Alternatives considered: a separate read-only "what would happen" path (it duplicates fingerprinting, transfer pairing
and duplicate detection, and would drift); importing first and offering a review after (it isn't "before saving", and
leaving rows out afterwards means deleting them).

## Tech Stack

Rust (rusqlite) for the dry run, the import with choices, and the balance readers; React 19 and TypeScript for the
review screen; the memory IPC mirrors both commands for tests and the web preview. One migration: `imports` gains
`balance_cents` and `balance_on` (nullable), so net-worth-core can read balances later.

## Commands

```
Full check (gate for every commit): npm run check
Rust tests:                         cargo test -p slaybudget-core --test import_review_test
Tauri crate lint:                   cargo clippy -p slaybudget -- -D warnings
Screen tests:                       npx vitest run src/features/import
Sample-data preview:                npm run dev   (http://localhost:1420, Import)
```

## Project Structure

```
crates/core/src/import/review.rs           → NEW preview_file (savepoint dry run) and ImportChoices
crates/core/src/import/pipeline.rs         → import_rows takes choices: rows left out, categories set
crates/core/src/import/{ofx,csv,pdf}.rs    → closing balance: OFX LEDGERBAL, a CSV running-balance column, PDF "New balance"
crates/core/src/db/mod.rs                  → migration: imports.balance_cents, imports.balance_on
crates/core/tests/import_review_test.rs    → NEW Rust tests
src-tauri/src/commands.rs                  → preview_import, import with choices
src/lib/ipc.ts, src/lib/types.ts           → the same in the memory IPC; ImportPreview, ImportChoices
src/features/import/review.tsx             → NEW the review screen
src/features/import/import-page.tsx, run-imports.ts → when to review; batches
src/features/settings/import-sources-pane.tsx → "Review every import" switch
README.md, CHANGELOG.md, site FAQ          → describe it; an Import review screenshot from sample data
```

## Code Style

As elsewhere: pure functions over plain data where possible, money in integer cents, dates as `YYYY-MM-DD`, one doc
comment per export.

```rust
/// What importing `file` would do, row by row, without saving anything: the real import, rolled back.
pub fn preview_file(conn: &Connection, profile_id: ProfileId, path: &str, file: StatementFile<'_>, choice: Option<Choice>) -> Result<ImportPreview>
```

## Rules in detail

**Row identity.** A row is its place in the file (0, 1, 2…), so two identical rows stay two rows. Choices refer to
places; the file can't change between review and import (the hash is checked, and a changed file goes back to review).

**What the preview holds.** The account (or "needs an account"), the statement kind, the closing balance and its date
(when the file has one), the date range, and per row: place, date, description, amount, status (`new`,
`already_imported`, `possible_duplicate`), the category it would get with its source (rule, your merchant, guessed,
bank, keyword) and any suggestion, and for a possible duplicate its reason and the row it looks like.

**Import with choices.** Rows left out aren't saved and aren't counted in "added". A category you set is saved as your
choice (locked, the same as picking it in Transactions, so the merchant's later rows learn from it). A possible
duplicate left ticked is imported and tagged "Possible duplicate" with its reason, exactly as today; unticked, it isn't
saved. Everything else is exactly today's import
(transfers, refunds, bills, upkeep, notifications).

**Left-out rows.** They aren't remembered: a later file with the same row shows it as new again, and the review is
where you'd leave it out again. (Remembering them needs a table of skipped fingerprints; deferred.)

**Balance.** OFX/QFX/QBO: `LEDGERBAL` amount and date. CSV: a column named like "Balance" or "Running balance": the
row with the latest date; on that day, the last row of an oldest-first file or the first of a newest-first one. PDF: the parsers that know a statement's layout read "New
balance" / "Ending balance" and the statement's closing date. A card balance is what you owe (shown as owed). None
found: no balance line. Saved on the import record; nothing else uses it until net-worth-core.

**When review shows.** A new account (no earlier import into it), an account just chosen in "Which account is this?",
or any import when **Review every import** (Settings > Import sources, beside the watched folder) is on. Never for the watched folder's known accounts.
For a batch of new accounts, each file's review comes in turn, with **Import all without review** for the rest.

**Cancel.** Nothing is saved, not even the import record; the file can be dropped again.

## Testing Strategy

Rust integration tests (`import_review_test.rs`) with real files from the existing fixtures, a memory-IPC test that
mirrors them, and screen tests for the review. Every test is written and seen failing before the code.

Edge cases (each is a test):

1. A preview saves nothing: transactions, imports, tags, recurrings and settings are the same before and after.
2. The preview's statuses match what Import then does with nothing changed: same added, same already imported, same
   possible duplicates.
3. Two identical rows in one file are two rows (places 4 and 5), and leaving one out imports the other.
4. Leaving rows out: they aren't saved, "added" counts only the rest, and Undo import removes only what was added.
5. A category set in review is saved as your choice and the merchant's other new rows in the same file follow it.
6. A possible duplicate starts ticked; left ticked, it's imported and tagged with its reason (as today); unticked, it
   isn't saved and nothing is tagged.
7. Already-imported rows can't be ticked and aren't counted as added.
8. A file whose every row is already imported says so and Import is off ("Nothing new in this file").
9. Leaving out every row means Import is off; Cancel saves nothing and the same file can be imported later.
10. The file changed between review and import (a different hash): Import refuses and asks to review again.
11. OFX `LEDGERBAL` is read with its date; a QFX with no balance has none.
12. A CSV with a "Balance" column gives the balance after the day's last transaction, whether the file is
    newest-first or oldest-first.
13. A card balance reads as owed, a checking balance as held.
14. A new account gets a review; a known account goes straight in; with Review every import on, it gets one too.
15. An account picked in "Which account is this?" goes to review next, with the same file.
16. The watched folder never waits for review on a known account.
17. A batch of three new-account files: reviews come one at a time; **Import all without review** imports the rest as
    today.
18. The review moves nothing as you tick and untick rows (counts change, the list doesn't jump).
19. A file with 2,000 rows previews in under a second on the test machine and the list stays scrollable.
20. The migration adds the two columns to an existing database (backed up first) and old imports have no balance.

## Boundaries

- **Always:** test first; the preview is the real import rolled back; nothing is written until Import; check in Navy
  and Daylight; README, changelog and site updated.
- **Ask first:** remembering left-out rows; any change to how rows are categorized or flagged.
- **Never:** write anything during a preview; delete or change existing rows from the review; block the watched folder.

## Success Criteria

- On the sample data, dropping a new account's statement shows the review; Import saves exactly the ticked rows with
  the chosen categories.
- All 20 edge cases are tests that pass; `npm run check` and clippy on the Tauri crate pass.
- Known accounts import exactly as they do today.

## Out of Scope (Deferred)

- Remembering left-out rows so they never come back (needs a skipped-fingerprints table).
- Editing a row's date, name or amount in review (that's a parser problem to fix, not hand-edit).
- Splitting a row or adding tags in review (do it after, in Transactions).
- Using the balance anywhere (net-worth-core).
- Balances from PDFs whose layout SlayBudget doesn't know yet.

## Decisions

1. Review shows for **new accounts** (and one just picked in "Which account is this?"), plus a **Review every import**
   switch in Settings > Import sources (2026-11-29, user).
2. Possible duplicates start **ticked**, imported and tagged as today; untick to leave one out (2026-11-29, user).
3. The closing balance is **saved now** on the import record, so net worth starts with history (2026-11-29, user).
4. **Rulings while building (2026-11-29):** statements found in folders never wait for review, including ones whose
   account you answer on the Import page (that list has no room for a review); a CSV's balance is the day's last
   transaction by the file's own order (first row of a newest-first file); a category set in review is recorded as
   yours (category source "user"), as in Transactions.

## Open Questions

None.
