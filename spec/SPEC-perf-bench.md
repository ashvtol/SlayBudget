# Spec: perf-bench, V1

Status: implemented 2026-11-30 (not yet released) · Not in the original capability map; taken up next at your request

## Objective

You want to see how fast SlayBudget is, and whether it got slower, release to release. Today nothing measures it: a
slow spot is noticed by hand ("opening a transaction from Recurrings takes 3–4 seconds the first time"), and nobody
can say whether 0.12 is slower than 0.11.

Add a **benchmark suite** with a **history**:

1. **Core benchmarks:** the app's database work, timed in the optimized (release) build against generated data of
   three sizes: S 2,000, M 20,000 and L 100,000 transactions.
2. **Screen benchmarks:** what you feel, timed in a headless browser on generated data: the first time each page opens,
   opening a transaction from Recurrings, typing a search, scrolling Transactions, opening an import review.
3. **History and report:** every run is appended to `bench/history.jsonl` (version, commit, date, machine, each
   benchmark's median and slowest). `npm run bench:report` writes `bench/REPORT.md`: each benchmark this run against
   the last release and the release before, with a trend. Every comparison shows the change both ways, in time and in
   percent: "41 ms, was 38 ms: +3 ms (+8%)", or "280 ms, was 1,900 ms: −1,620 ms (−85%)".
4. **A rule that keeps it growing** (your instruction): every new feature adds benchmarks for what it does, and every
   "this is slow" fix starts with a benchmark that shows the slowness (seen slow first, like a failing test), then the
   fix, then the benchmark shows it fast and stays in the suite.

User stories:

- Before releasing, I run `npm run bench` and see "Open a transaction from Recurrings (M): 41 ms, was 38 ms in 0.11:
  +3 ms (+8%)".
- I say "the Dashboard feels slow"; the fix adds "Dashboard first open (L)" showing 1,900 ms, then 280 ms after.
- In a year I can open `bench/REPORT.md` and see each benchmark's line across every release.

## How it works today

- No benchmarks. `npm run check` runs tests only. The release rehearsal builds and checks the app but times nothing.
- The web preview runs the real React app on the in-memory IPC (TypeScript), so it measures screens, not Rust.
- A screenshot script (headless Chrome over the DevTools protocol) already drives the preview; screen benchmarks reuse
  that approach, checked into `scripts/`.
- The first measurement (2026-11-29): the database calls behind opening a transaction take 15 ms in the dev build, 5 ms
  optimized, for 1,909 transactions; the time you see is on the screen side.

## Approach

Plain timing harnesses, no new dependencies: a Rust binary (`crates/core/benches/run.rs`, run with `--release`) that
builds each data size once into a temporary database and times each operation 7 times (median and slowest of the last
5, after 2 warm-ups); and a Node script that starts the preview, drives headless Chrome and times each screen action
the same way. Both write JSON lines; one report script reads the history.

Alternatives considered: Criterion (a Rust benchmarking library: precise, but a new dependency, and its output is
per-function, not per-release); Playwright for screens (a large new dependency; the DevTools protocol already works
here).

## Benchmarks in V1

Core (each at S, M and L):

| Id | What |
|---|---|
| `core.open` | Open and migrate a database |
| `core.transactions.all` | List every transaction (the Transactions page's first load) |
| `core.transactions.filtered` | A category and month filter |
| `core.search.text` / `core.search.amount` | Search "starbucks"; search "42.50" |
| `core.dashboard` | Everything the Dashboard loads |
| `core.recurrings` | Recurrings list, suggestions and price checks |
| `core.habits` | Money habits (with the insight-card data) |
| `core.import.csv500` | Import a 500-row CSV into a known account |
| `core.import.review500` | Preview the same file for review (the rolled-back import) |
| `core.change_category` | Change one row's category with 200 of the merchant's rows moving |
| `core.notifications` | The notifications refresh |

Screen (on M; the app's own code, the in-memory IPC):

| Id | What |
|---|---|
| `screen.start` | Start to the Dashboard drawn |
| `screen.first_open.<page>` | First open of Transactions, Cash flow, Categories, Recurrings, Insights, Import |
| `screen.recurring_to_transaction` | Open a transaction from Recurrings, first time and again (your 3–4 s report) |
| `screen.search_type` | Type "starbucks" in search until results show |
| `screen.transactions_scroll` | Scroll Transactions top to bottom: frames slower than 50 ms counted |
| `screen.import_review500` | Drop a 500-row file for a new account until the review shows |

## Tech Stack

Rust (release build) for core; Node and headless Chrome (already installed for screenshots) for screens; plain JSON
lines for history. No new dependencies.

## Commands

```
npm run bench            # core and screen, appends to bench/history.jsonl, writes bench/REPORT.md
npm run bench:core       # core only (cargo run --release -p slaybudget-core --bin bench)
npm run bench:screen     # screen only (starts the preview itself)
npm run bench:report     # rewrite bench/REPORT.md from the history
npm run bench -- --only screen.recurring_to_transaction   # one benchmark, for a fix
```

## Project Structure

```
crates/core/src/bench_data.rs            → NEW deterministic data at S, M, L (seeded: the same rows every run)
crates/core/src/bin/bench.rs             → NEW core harness (release build), JSON lines out
src/lib/bench-seed.ts                    → NEW the same data shape for the in-memory IPC (screens)
scripts/bench-screen.mjs                 → NEW headless Chrome driver for screen benchmarks
scripts/bench.ts, scripts/bench-report.ts → NEW run both, append history, write the report
bench/history.jsonl, bench/REPORT.md     → NEW committed: the record across releases
README.md (Development section)          → how to run it and the "every feature adds a benchmark" rule
```

## Testing Strategy

The harnesses are tested like any code: the data generator (same seed gives the same rows; the sizes are right), the
statistics (median and slowest of 5 after 2 warm-ups), the history line format, and the report (a benchmark new this
run, one removed, one 20% slower against the last release). Benchmarks themselves are not unit tests: they don't run in
`npm run check` (too slow), only in `npm run bench` and the release rehearsal.

Edge cases (each is a test):

1. The same seed gives byte-identical data; a different size gives exactly that many transactions.
2. Median and slowest come from the timed runs only, never the warm-ups.
3. A history line has version, commit, date, machine, benchmark id, size, median, slowest; an unknown field is ignored
   when reading.
4. The report compares only runs from the same machine (a laptop against a desktop means nothing), and says so when
   there's no earlier run to compare.
5. A benchmark 20% or more slower than the last release on the same machine is marked "slower"; 20% faster is marked
   "faster". Every comparison shows the change in time and in percent ("+3 ms (+8%)", "−1,620 ms (−85%)"), the sign
   always written, and 0 when nothing changed ("±0 ms (0%)").
6. A failing benchmark (an error, or a screen action that never finishes in 30 s) is recorded as failed, not as a time,
   and the run carries on.
7. `--only <id>` runs just that benchmark and still appends to the history.

## Boundaries

- **Always:** add benchmarks with each feature and each performance fix (slow first, then fast); compare like with like
  (same machine, same size); keep the history committed.
- **Ask first:** making a slower benchmark block a release (V1 only warns); adding a dependency.
- **Never:** use your real data (generated only); send results anywhere.

## Success Criteria

- `npm run bench` runs every V1 benchmark at its sizes, appends to the history and writes the report.
- `screen.recurring_to_transaction` reproduces your 3–4 s first open on M, so its fix shows the before and after.
- The release rehearsal runs the benchmarks and prints any that are 20% slower than the last release.

## Out of Scope (Deferred)

- Benchmarks of the installed app itself (driving the Tauri window); V1 times Rust and screens separately.
- A chart in the app; the report is a Markdown file.
- Memory use and app size over time.

## Decisions

1. A slower benchmark at release time **warns only** (2026-11-29, user).
2. The report shows every change **in time and in percent** (2026-11-29, user).
3. L stays at **100,000 transactions** as the stress size (my ruling on the open question, 2026-11-29).

## Open Questions

None.
