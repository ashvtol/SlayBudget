# Spec: Merge two accounts — V1

Status: approved 2026-12-06

## Objective

The same card can end up as two accounts: a CSV filed under one name and the PDF of the same statements under another,
or an account made by mistake on an import. Today there's no way to put them back together. In Settings › Accounts,
any account can be **merged into** another: its transactions join the kept account (identical ones combined), and
everything else attached to it (statement clues, balances, holdings, savings goals, rules) moves too, so the next
statement still lands in the right place. Then it's removed. One step, undoable.

Source: tasks/todo.md backlog ("Merging two accounts in Settings > Accounts (the core can merge; no screen yet)",
2026-11-22), picked 2026-12-06.

### Stories

- "Amex (CSV)" and "Amex Gold" hold the same card. On Amex (CSV) I choose **Merge into… › Amex Gold**. A dialog says
  "Merge Amex (CSV) into Amex Gold? 112 transactions: 98 are already in Amex Gold and are combined (your categories,
  notes and tags are kept), 14 move over. Its balances and statement clues move too, then Amex (CSV) is removed." I
  click **Merge**; Amex (CSV) is gone, Amex Gold has its own transactions plus the 14, and the next Amex CSV is still
  recognized as Amex Gold.
- An account made by mistake has no transactions: the dialog says "It has no transactions. Its statement clues move
  too, then it is removed."
- I change my mind: ⌘Z (or Edit › Undo Merge Amex (CSV) into Amex Gold) brings Amex (CSV) back as it was.

## Current behavior

- `crates/core/src/sources_merge.rs` `merge_source_into(conn, from, into, dry_run)` pairs each top-level row of `from`
  with an identical row in `into` (same profile, day, amount, and description ignoring case and spacing; one to one),
  carries over category (lock rules), notes, reviewed, tags and refund links, deletes the copy, moves the rest (split
  transactions move whole), moves `imports`, and deletes `from` only when empty.
- It isn't reachable from the app. Deleting `from` cascades `account_clues`, `account_balances`,
  `holdings_snapshots` and account `rules`, and unlinks `goals`: all lost.

## New behavior

### Core (`sources_merge.rs`)

1. Refuses (error, nothing changes): `from == into`, the two in different profiles, or in different currencies
   ("Amex (CSV) is in CAD and Amex Gold in USD; only accounts in the same currency can be merged.").
2. Before removing `from`, moves what's attached to it to `into`:
   - `account_clues`: moved; a clue `into` already has is dropped (UNIQUE).
   - `account_balances`: moved; a balance on a day `into` already has one for is dropped (the kept account's wins).
   - `holdings_snapshots`: moved; one dated the same day as one of `into`'s is dropped.
   - `goals`: relinked to `into`.
   - `rules` scoped to `from`: rescoped to `into`.
3. `from` is always removed at the end (it's empty by then).
4. The report adds what else moved: `clues`, `balances`, `holdings`, `goals`, `rules` (counts, for the dialog).

### App

- Command `preview_merge_accounts(from, into) -> MergeReport` (a dry run, not an undo step) and
  `merge_accounts(from, into) -> MergeReport` (one undo step labelled `Merge <from> into <into>`). The memory IPC
  mirrors both, with the same label.
- Settings › Accounts: each account card gets a **⋯** button on its name row with **Merge into ›**, a submenu of the profile's other accounts in the same
  currency (hidden when there are none). Picking one opens a confirm dialog worded from the preview:
  - "Merge A into B?" then "N transactions: X are already in B and are combined (your categories, notes and tags are
    kept), Y move over." (only the parts that apply; "It has no transactions." when N is 0), then "Its balances,
    holdings, statement clues and goals move too, then A is removed." naming only what it has.
  - **Cancel** (default focus) and **Merge**. After merging, the list reloads and a status line says "Merged A into
    B." with the Undo toast as for any change.
- README: a row in the features table and an FAQ ("I have the same card twice"). CHANGELOG under Unreleased.
- Benchmark `core.merge_accounts`: the generated Checking account merged into Visa at each size (every row moves,
  the slowest case). First run: 4.7 ms (S), 41 ms (M), 289 ms (L).

## Success criteria (each a test written first)

1. Identical rows combine and keep the copy's category, notes, tags, reviewed; others move (existing core tests stay).
2. Clues, balances, holdings snapshots, goals and account rules end up on `into`; duplicates on the same day/value
   keep `into`'s.
3. `from` is removed even when every row was combined.
4. Different currency, different profile, or the same account: an error, and nothing changed.
5. A dry run reports the counts and changes nothing.
6. `merge_accounts` is one undo step; undo restores `from`, its transactions, clues and balances exactly.
7. The memory IPC gives the same counts and label as the core for the same data.
8. The Merge into… menu lists only same-currency accounts of the profile; the dialog wording matches the preview;
   Cancel changes nothing; Merge removes the account and says so.
9. After a merge, an import whose statement matched `from`'s clue is recognized as `into`.

## Boundaries

- Always: test first; one transaction for the whole merge; stage files by name; no real names or figures in tests.
- Ask first: merging across currencies (converting amounts), choosing which name survives other than "the kept one".
- Never: match on day and amount alone (two real $5 coffees the same day would combine); delete anything of `into`.

## Out of scope (deferred)

- Merging three or more accounts at once (merge twice).
- Fuzzy matching of rows worded differently by CSV and PDF: they move, and the existing duplicate check flags them as
  possible duplicates to confirm.
- Merging across currencies.
