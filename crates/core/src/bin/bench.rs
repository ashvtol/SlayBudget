//! Core benchmarks (npm run bench:core): the app's database work on generated data, in the release build. Prints one
//! JSON line per benchmark and size to stdout (progress to stderr).
//!
//!   cargo run --release -p slaybudget-core --features bench --bin bench -- [--sizes S,M,L] [--only <id>] [--seed 42]
//!
//! Add a benchmark here with each feature, and before fixing anything reported slow (see README, Development).

use chrono::NaiveDate;
use rusqlite::Connection;
use slaybudget_core::accounts::{self, Choice};
use slaybudget_core::analytics::{aggregate, budgets, cashflow, recurring};
use slaybudget_core::bench_data::{self, Size};
use slaybudget_core::bench_stats::{line, time_runs_limited, Outcome};
use slaybudget_core::categorize::recategorize;
use slaybudget_core::import::pipeline::{import_file, StatementFile};
use slaybudget_core::import::review::{import_with, ImportOptions, ReviewMode};
use slaybudget_core::net_worth;
use slaybudget_core::sources_merge;
use slaybudget_core::transactions::{self, TransactionFilter};
use slaybudget_core::{db, habits, import, notifications, price_changes, recurrings, search};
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
        // The same, with an investment account of 50 symbols and a year of their daily closes, prices on.
        let priced: PathBuf = dir.join(format!("priced-{name}.db"));
        std::fs::copy(&base, &priced).unwrap();
        {
            let conn = db::open_db(&priced).unwrap();
            add_priced_investments(&conn);
        }
        // Five such accounts holding the same 50 symbols (investments-view combines them).
        let invest: PathBuf = dir.join(format!("invest-{name}.db"));
        std::fs::copy(&priced, &invest).unwrap();
        {
            let conn = db::open_db(&invest).unwrap();
            for n in 2..=5 {
                add_bench_account(&conn, &format!("Brokerage Bench {n}"));
            }
        }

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
                // Charges from before a bill's first one at an older price (runs each time the app opens).
                "core.join_earlier_prices",
                Box::new(|| {
                    read(&base, |c| {
                        price_changes::join_earlier_prices(c)?;
                        Ok(())
                    })
                }),
            ),
            (
                "core.net_worth",
                Box::new(|| {
                    read(&base, |c| {
                        // The page: where you stand today and a year of history, a point a week.
                        net_worth::summary(c, None, today())?;
                        net_worth::history(
                            c,
                            None,
                            today() - chrono::Duration::days(365),
                            today(),
                            7,
                        )?;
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
                // Settings › Accounts › Merge into…: the generated Checking account into Visa (every row moves, the
                // slowest case: nothing combines).
                "core.merge_accounts",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        let checking: i64 = c.query_row(
                            "SELECT id FROM sources WHERE name = 'Checking'",
                            [],
                            |r| r.get(0),
                        )?;
                        sources_merge::merge_source_into(c, checking, card(c), false)?;
                        Ok(())
                    })
                }),
            ),
            (
                // Settings › Accounts: what each account with no type looks like. Types and telling names cleared, so
                // every rule runs, down to reading each account's credits (the slowest case).
                "core.type_guesses",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        c.execute_batch(
                            "UPDATE sources SET account_type = NULL, institution = NULL, name = 'Account ' || id",
                        )?;
                        accounts::type_guesses(c, None)?;
                        Ok(())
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
                // A positions file: 3 accounts of 200 holdings each, read and saved into accounts it knows.
                "core.import_positions",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        let csv = positions_csv(3, 200);
                        let profile: i64 =
                            c.query_row("SELECT id FROM profiles LIMIT 1", [], |r| r.get(0))?;
                        let opts = import::review::ImportOptions {
                            review: import::review::ReviewMode::Never,
                            ..Default::default()
                        };
                        let first = import::review::import_with(
                            c,
                            profile,
                            "positions.csv",
                            import::pipeline::StatementFile::Csv(&csv),
                            None,
                            &opts,
                        )?;
                        let Some(preview) = first.needs_positions else {
                            return Ok(());
                        };
                        let answered = import::review::ImportOptions {
                            reviewed_hash: Some(preview.file_hash),
                            positions: preview
                                .accounts
                                .iter()
                                .map(|a| import::review::PositionsChoice {
                                    number: a.number.clone(),
                                    choice: slaybudget_core::accounts::Choice::New {
                                        account: slaybudget_core::accounts::NewAccount {
                                            name: a.suggested_name.clone(),
                                            institution: None,
                                            account_type: None,
                                            color: None,
                                            default_tag_id: None,
                                        },
                                        remember: true,
                                    },
                                })
                                .collect(),
                            ..Default::default()
                        };
                        import::review::import_with(
                            c,
                            profile,
                            "positions.csv",
                            import::pipeline::StatementFile::Csv(&csv),
                            None,
                            &answered,
                        )
                        .map(|_| ())
                    })
                }),
            ),
            (
                // Net worth with prices on: a 50-symbol account valued at each week's closes for a year.
                "core.net_worth_priced",
                Box::new(|| {
                    read(&priced, |c| {
                        net_worth::summary(c, None, today())?;
                        net_worth::history(
                            c,
                            None,
                            today() - chrono::Duration::days(365),
                            today(),
                            7,
                        )?;
                        Ok(())
                    })
                }),
            ),
            (
                // The Investments page: 5 accounts of 50 symbols combined at today's closes, with movers.
                "core.investments_summary",
                Box::new(|| {
                    read(&invest, |c| {
                        slaybudget_core::investments::summary(c, None, today()).map(|_| ())
                    })
                }),
            ),
            (
                // Saving a year of daily closes for 50 symbols, as a first fetch does.
                "core.prices_store",
                Box::new(|| {
                    write(&base, &scratch, |c| {
                        let now = "2026-11-28T23:30:00Z".parse().unwrap();
                        for (i, f) in year_of_closes().iter().enumerate() {
                            slaybudget_core::prices::save(c, &format!("SYM{i}"), f, now)?;
                        }
                        Ok(())
                    })
                }),
            ),
            (
                // Every statement CSV is checked against the holdings formats first: a 50,000-row bank file.
                "core.detect_positions",
                Box::new(|| {
                    let csv = bank_csv(50_000);
                    read(&base, |_| {
                        let found = import::positions::detect(&StatementFile::Csv(&csv));
                        assert!(found.is_none());
                        Ok(())
                    })
                }),
            ),
            (
                // A Coinbase history of 20,000 transactions read into holdings.
                "core.read_coinbase",
                Box::new(|| {
                    let csv = coinbase_csv(20_000);
                    read(&base, |_| {
                        import::positions::read(&StatementFile::Csv(&csv)).map(|_| ())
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

/// A made-up Fidelity positions CSV: `accounts` accounts of `holdings` holdings each.
/// 50 symbols' daily closes for the year to `today()`.
fn year_of_closes() -> Vec<slaybudget_core::prices::Fetched> {
    (0..50)
        .map(|i| slaybudget_core::prices::Fetched {
            kind: Some("EQUITY".into()),
            currency: Some("USD".into()),
            closes: (0..365)
                .map(|d| {
                    (
                        today() - chrono::Duration::days(365 - d),
                        (100 + i + d % 30) * 1_000_000,
                    )
                })
                .collect(),
        })
        .collect()
}

/// A Fidelity account holding 50 symbols as of a year ago, with a year of their closes, and daily prices on.
fn add_priced_investments(conn: &Connection) {
    add_bench_account(conn, "Fidelity Bench");
    let now = "2026-11-28T23:30:00Z".parse().unwrap();
    for (i, f) in year_of_closes().iter().enumerate() {
        slaybudget_core::prices::save(conn, &format!("SYM{i}"), f, now).unwrap();
    }
    slaybudget_core::prices::set_enabled(conn, true).unwrap();
}

/// An investment account holding the 50 bench symbols as of a year ago.
fn add_bench_account(conn: &Connection, name: &str) {
    use slaybudget_core::net_worth::holdings::{save_snapshot, Holding, HoldingKind, Snapshot};
    let profile: i64 = conn
        .query_row("SELECT id FROM profiles LIMIT 1", [], |r| r.get(0))
        .unwrap();
    let source = slaybudget_core::profiles::find_or_create_source(
        conn,
        profile,
        name,
        slaybudget_core::profiles::SourceKind::Csv,
    )
    .unwrap();
    let holdings = (0..50)
        .map(|i| Holding {
            symbol: format!("SYM{i}"),
            description: format!("HOLDING {i}"),
            kind: HoldingKind::Ticker,
            quantity_micros: Some(10_000_000),
            price_micros: Some(100_000_000),
            value_cents: 100_000,
            cost_cents: Some(90_000),
        })
        .collect();
    let snap = Snapshot {
        as_of: today() - chrono::Duration::days(365),
        opening: false,
        total_cents: None,
        holdings,
    };
    save_snapshot(conn, source, &snap, None).unwrap();
}

/// A bank statement of `rows` rows, quoted descriptions with commas.
fn bank_csv(rows: usize) -> String {
    let mut s = String::from("Date,Description,Amount\n");
    for i in 0..rows {
        s.push_str(&format!(
            "2026-11-{:02},\"SHOP #{i}, SEATTLE WA\",-{}.{:02}\n",
            1 + i % 28,
            1 + i % 90,
            i % 100
        ));
    }
    s
}

/// A Coinbase transaction history: buys, sends and rewards over four assets.
fn coinbase_csv(rows: usize) -> String {
    let mut s = String::from("ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes\n");
    let assets = ["BTC", "ETH", "SOL", "USDC"];
    let kinds = ["Buy", "Buy", "Staking Income", "Send"];
    for i in 0..rows {
        let a = assets[i % 4];
        let k = kinds[(i / 4) % 4];
        s.push_str(&format!(
            "id{i},2026-{:02}-{:02} 10:00:00 UTC,{k},{a},0.00{},USD,${}.50,$1.00,$1.01,$0.01,\n",
            1 + (i / 28) % 11,
            1 + i % 28,
            1 + i % 9,
            100 + i % 50
        ));
    }
    s
}

fn positions_csv(accounts: usize, holdings: usize) -> String {
    let mut out = String::from("Account number,Account name,Symbol,Description,Quantity,Last price,Last price change,Current value,Today's gain/loss dollar,Today's gain/loss percent,Total gain/loss dollar,Total gain/loss percent,Percent of account,Cost basis total,Average cost basis,Type\n");
    for a in 0..accounts {
        for h in 0..holdings {
            let qty = 1 + h % 50;
            let price = 10 + h % 300;
            out.push_str(&format!(
                "Z9999{a:04},Individual - TOD,SYM{h},HOLDING {h},{qty}.125,${price}.00,+$0.10,${}.12,+$1.00,+0.10%,+$10.00,+1.00%,0.50%,${}.00,${price}.00,Cash,\n",
                qty * price,
                qty * price
            ));
        }
    }
    out.push_str("\n\"Date downloaded Nov-28-2026 9:05 a.m ET\"\n");
    out
}
