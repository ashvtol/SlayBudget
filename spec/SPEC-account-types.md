# Spec: Investment accounts and guessed account types — V1

Status: approved 2026-12-06

## Objective

An account's type (Card, Checking, Savings) decides how its CSVs are read, whether a payment to it is a transfer, and
which savings habits count. Most accounts never get one: it's asked only when a statement's account is new, and
brokerage files make accounts with none. Investment accounts can't be given a type at all. So:

- **Investment** becomes a fourth type.
- An account without a type shows what it **looks like** and why, with one click to set it, and one click to set every
  guess at once. Nothing is set without you.

Source: the user's request on 2026-12-06 after seeing three accounts with no type selected in Settings › Accounts.

## Current behavior

- `sources.account_type` is `CHECK (account_type IN ('card', 'checking', 'savings'))` (migration 13).
- Positions files create accounts with no type; Settings › Accounts shows the Type control with nothing selected.

## New behavior

### Core
1. Migration 29 rebuilds `sources` with `'investment'` allowed (SQLite's 12-step rebuild: foreign keys off during it,
   `foreign_key_check` before commit, every row and every row pointing at an account kept). The database is backed up
   first (`before-investment-type`).
2. `AccountType::Investment` ("investment").
3. `accounts::type_guesses(conn, profile) -> Vec<TypeGuess { source_id, account_type, reason }>` for accounts with no
   type, most certain rule first:
   1. It has holdings snapshots → Investment, "it holds investments".
   2. Its name or bank says so → "from its name": checking/chequing → Checking; saving → Savings; card, credit, visa,
      mastercard, amex, american express, discover → Card; brokerage, ira, 401k, roth, invest → Investment.
   3. At least 2 credits that are card payments (description has PAYMENT and THANK YOU, or AUTOPAY, or AUTO-PMT) →
      Card, "it gets card payments (“PAYMENT THANK YOU”)" quoting the most common one.
   4. At least 2 credits that are pay (PAYROLL or DIRECT DEP) → Checking, "your pay goes into it (“…”)".
   No rule: no guess.
4. Positions files make accounts typed Investment.

### App
- Settings › Accounts: the Type control gains **Investment**. An account with no type and a guess shows, under the
  control, "Looks like a card: it gets card payments (“PAYMENT THANK YOU”)." and a **Set as Card** button.
- When 2 or more accounts have guesses, the top of the pane says "3 accounts have no type. SlayBudget can tell from
  their names and statements." with **Set all 3** (one undo step, "Set Account Types").
- Commands `account_type_guesses(profileId)` and `apply_type_guesses(profileId)`; the memory IPC mirrors both.
- README (features row text, FAQ) and CHANGELOG. Benchmark `core.type_guesses` at S/M/L (types and telling names cleared). First run: 0.45 ms (S), 4.6 ms (M), 22 ms (L).

## Success criteria (tests first)
1. A database at version 28 with accounts, transactions, clues, balances, snapshots, goals and rules migrates with
   every row kept and `foreign_key_check` clean; an account can then be Investment.
2. Each rule guesses as above, in that order; an account with a type gets no guess; one stray credit isn't enough.
3. Applying the guesses sets exactly the guessed types, is one undo step, and undo clears them.
4. The memory IPC gives the same guesses for the same data.
5. The pane shows the guess with its reason and Set as…, and Set all N; both save and the guess line goes away.

## Boundaries
- Never set a type without a click; never change an account that has a type.
- Never match one transaction alone (a single refund labelled PAYMENT isn't a card).

## Out of scope (deferred)
- Loan accounts as a type (loans are added on Net worth).
- Asking for the type during a positions import (it's always Investment).
