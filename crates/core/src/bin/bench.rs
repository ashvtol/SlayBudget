//! Core benchmarks (npm run bench:core): the app's database work on generated data, in the release build. Prints one
//! JSON line per benchmark and size to stdout (progress to stderr).
//!
//!   cargo run --release -p slaybudget-core --features bench --bin bench -- [--sizes S,M,L] [--only <id>] [--seed 42]
//!
//! Add a benchmark here with each feature, and before fixing anything reported slow (see README, Development).

use chrono::NaiveDate;
use rusqlite::Connection;
use slaybudget_core::accounts::Choice;
use slaybudget_core::analytics::{aggregate, budgets, cashflow, recurring};
use slaybudget_core::bench_data::{self, Size};
use slaybudget_core::bench_stats::{line, time_runs_limited, Outcome};
use slaybudget_core::categorize::recategorize;
use slaybudget_core::import::pipeline::{import_file, StatementFile};
use slaybudget_core::import::review::{import_with, ImportOptions, ReviewMode};
use slaybudget_core::transactions::{self, TransactionFilter};
use slaybudget_core::{db, habits, notifications, price_changes, recurrings, search};
use std::path::{Path, PathBuf};
use std::time::Instant;

/// One benchmark: run it, get its outcome.
type Bench<'a> = Box<dyn Fn() -> Outcome + 'a>;

const WARMUPS: usize = 2;
/// One run slower than this stops that benchmark as failed ("too slow"), so the suite carries on.
const LIMIT_MS: f64 = 60_000.0;
const RUNS: usize = 5;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 11, 28).unwrap()
}

/// Time `f` on the base database (read-only work).
fn read(base: &Path, f: impl Fn(&Connection) -> slaybudget_core::error::Result<()>) -> Outcome {
    // As the app opens it: its SQL functions (display_cents, …) registered.
    let conn = db::open_db(base).expect("open base");
    time_runs_limited(WARMUPS, RUNS, LIMIT_MS, || {
        let t = Instant::now();
        f(&conn).map_err(|e| e.to_string())?;
        Ok(t.elapsed().as_secs_f64() * 1000.0)
    })
}

/// Time `f` on a fresh copy of the base database each run (work that changes data); the copy isn't timed.
fn write(
    base: &Path,
    scratch: &Path,
    f: impl Fn(&Connection) -> slaybudget_core::error::Result<()>,
) -> Outcome {
    time_runs_limited(WARMUPS, RUNS, LIMIT_MS, || {
        std::fs::copy(base, scratch).map_err(|e| e.to_string())?;
        let conn = db::open_db(scratch).map_err(|e| e.to_string())?;
        let t = Instant::now();
        f(&conn).map_err(|e| e.to_string())?;
        Ok(t.elapsed().as_secs_f64() * 1000.0)
    })
}

/// A 500-row card statement after the generated history (new purchases at known merchants).
fn statement_500() -> String {
    let mut s = String::from("Date,Description,Amount\n");
    for i in 0..500 {
        let day = 1 + i % 28;
        s.push_str(&format!(
            "2026-12-{day:02},GOLDEN CAFE #{} SEATTLE WA,-{}.{:02}\n",
            100 + i,
            3 + i % 40,
            i % 100
        ));
    }
    s
}

fn card(conn: &Connection) -> i64 {
    conn.query_row("SELECT id FROM sources WHERE name = 'Visa'", [], |r| {
        r.get(0)
    })
    .unwrap()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let arg = |name: &str| {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let sizes: Vec<Size> = arg("--sizes")
        .unwrap_or_else(|| "S,M,L".into())
        .split(',')
        .filter_map(Size::parse)
        .collect();
    let only = arg("--only");
    let seed: u64 = arg("--seed").and_then(|s| s.parse().ok()).unwrap_or(42);
    let dir = std::env::temp_dir().join(format!("slaybudget-bench-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();

    for size in sizes {
        let name = match size {
            Size::S => "S",
            Size::M => "M",
            Size::L => "L",
        };
        let base: PathBuf = dir.join(format!("base-{name}.db"));
        let scratch: PathBuf = dir.join(format!("scratch-{name}.db"));
        eprintln!("bench: generating {name} ({} transactions)…", size.count());
        {
            let conn = db::open_db(&base).unwrap();
            bench_data::generate(&conn, size, seed).unwrap();
        }
        // What the app does on its first open after an import: bills found, charges linked.
        drop(db::open_db(&base).unwrap());

        let statement = statement_500();
        let benches: Vec<(&str, Bench)> = vec![
            (
                "core.open",
                Box::new(|| {
                    time_runs_limited(WARMUPS, RUNS, LIMIT_MS, || {
                        let t = Instant::now();
                        db::open_db(&base).map_err(|e| e.to_string())?;
                        Ok(t.elapsed().as_secs_f64() * 1000.0)
                    })
                }),
            ),
            (
                "core.transactions.all",
                Box::new(|| {
                    read(&base, |c| {
                        transactions::list(c, &TransactionFilter::default()).map(|_| ())
                    })
                }),
            ),
            (
                "core.transactions.filtered",
                Box::new(|| {
                    read(&base, |c| {
                        let groceries: i64 = c.query_row(
                            "SELECT id FROM categories WHERE name = 'Groceries'",
                            [],
                            |r| r.get(0),
                        )?;
                        let f = TransactionFilter {
                            category_ids: vec![groceries],
                            months: vec!["2026-10".into()],
                            ..Default::default()
                        };
                        transactions::list(c, &f).map(|_| ())
                    })
                }),
            ),
            (
                "core.search.text",
                Box::new(|| {
                    read(&base, |c| {
                        search::search(c, None, &search::parser::parse("golden", today()), 200)
                            .map(|_| ())
                    })
                }),
            ),
            (
                "core.search.amount",
                Box::new(|| {
                    read(&base, |c| {
                        search::search(c, None, &search::parser::parse("42.50", today()), 200)
                            .map(|_| ())
                    })
                }),
            ),
            (
                "core.dashboard",
                Box::new(|| {
                    read(&base, |c| {
                        aggregate::monthly_totals(
                            c,
                            None,
                            aggregate::TimeRange::Year.range(today()),
                        )?;
                        aggregate::category_totals(
                            c,
                            None,
                            aggregate::TimeRange::Month.range(today()),
                        )?;
                        budgets::month_status(c, None, today())?;
                        cashflow::cash_flow(c, None, aggregate::TimeRange::Month.range(today()))?;
                        recurring::list_recurring(c, None)?;
                        transactions::list(
                            c,
                            &TransactionFilter {
                                reviewed: Some(false),
                                ..Default::default()
                            },
                        )?;
                        Ok(())
                    })
                }),
            ),
            (
                "core.recurrings",
                Box::new(|| {
                    read(&base, |c| {
                        recurring::list_recurring(c, None)?;
                        recurrings::suggestions(c, None)?;
                        price_changes::open_checks(c)?;
                        price_changes::latest_changes(c)?;
                        Ok(())
                    })
                }),
            ),
            (
                "core.habits",
                Box::new(|| {
                    read(&base, |c| {
                        habits::money_habits(c, None, "2026-11-28").map(|_| ())
                    })
                }),
            ),
            (
                "core.import.csv500",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        let choice = Some(Choice::Existing {
                            source_id: card(c),
                            remember: false,
                        });
                        import_file(
                            c,
                            1,
                            "Statements/Visa/dec.csv",
                            StatementFile::Csv(&statement),
                            choice,
                        )
                        .map(|_| ())
                    })
                }),
            ),
            (
                "core.import.review500",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        let choice = Some(Choice::Existing {
                            source_id: card(c),
                            remember: false,
                        });
                        let opts = ImportOptions {
                            review: ReviewMode::Always,
                            ..Default::default()
                        };
                        import_with(
                            c,
                            1,
                            "Statements/Visa/dec.csv",
                            StatementFile::Csv(&statement),
                            choice,
                            &opts,
                        )
                        .map(|_| ())
                    })
                }),
            ),
            (
                "core.change_category",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        // The merchant with the most rows, moved to another category.
                        let (id, cat): (i64, i64) = c.query_row(
                        "SELECT max(t.id), (SELECT id FROM categories WHERE kind = 'expense' AND id IS NOT t.category_id LIMIT 1)
                         FROM transactions t WHERE type = 'regular' GROUP BY merchant ORDER BY count(*) DESC LIMIT 1",
                        [],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )?;
                        recategorize::change_category(c, id, cat).map(|_| ())
                    })
                }),
            ),
            (
                "core.notifications",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        notifications::producers::refresh(c, today(), "2026-11-28T09:00:00Z", false)
                            .map(|_| ())
                    })
                }),
            ),
        ];
        for (id, run) in &benches {
            if only.as_deref().is_some_and(|o| o != *id) {
                continue;
            }
            eprintln!("bench: {id} ({name})");
            println!("{}", line(id, name, &run()));
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}
