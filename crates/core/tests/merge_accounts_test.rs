//! Merging one account into another from Settings › Accounts (spec/SPEC-merge-accounts.md): everything attached to the
//! account goes with it, so nothing is lost when it is removed.

use chrono::NaiveDate;
use rusqlite::Connection;
use slaybudget_core::db::open_in_memory;
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::sources_merge::merge_source_into;
use slaybudget_core::transactions::{self, InsertOutcome, NewTransaction};

fn add(conn: &Connection, p: i64, s: i64, date: &str, desc: &str, cents: i64) -> i64 {
    let tx = NewTransaction {
        profile_id: p,
        source_id: s,
        posted_on: NaiveDate::parse_from_str(date, "%Y-%m-%d").unwrap(),
        description: desc.into(),
        amount_cents: cents,
        currency: "USD".into(),
        occurrence: 0,
        category_id: None,
        import_id: None,
    };
    match transactions::insert(conn, &tx).unwrap() {
        InsertOutcome::Inserted(id) => id,
        _ => panic!("duplicate"),
    }
}

fn count(conn: &Connection, sql: &str, id: i64) -> i64 {
    conn.query_row(sql, [id], |r| r.get(0)).unwrap()
}

struct Two {
    conn: Connection,
    p: i64,
    from: i64,
    into: i64,
}

fn two() -> Two {
    let conn = open_in_memory().unwrap();
    let p = profiles::create(&conn, "Alex", None).unwrap();
    let from = profiles::find_or_create_source(&conn, p, "Card (CSV)", SourceKind::Csv).unwrap();
    let into = profiles::find_or_create_source(&conn, p, "Card", SourceKind::Pdf).unwrap();
    Two {
        conn,
        p,
        from,
        into,
    }
}

#[test]
fn clues_balances_holdings_goals_and_rules_move_to_the_kept_account() {
    let t = two();
    let c = &t.conn;
    c.execute(
        "INSERT INTO account_clues (source_id, kind, value) VALUES (?1, 'last4', 'amex|1001')",
        [t.from],
    )
    .unwrap();
    // A clue both have stays once.
    c.execute(
        "INSERT INTO account_clues (source_id, kind, value) VALUES (?1, 'layout', 'L1')",
        [t.from],
    )
    .unwrap();
    c.execute(
        "INSERT INTO account_clues (source_id, kind, value) VALUES (?1, 'layout', 'L1')",
        [t.into],
    )
    .unwrap();
    // Balances: one on a day only `from` has moves; on a day both have, the kept account's wins.
    c.execute(
        "INSERT INTO account_balances (source_id, cents, on_date) VALUES (?1, -1000, '2026-10-31')",
        [t.from],
    )
    .unwrap();
    c.execute(
        "INSERT INTO account_balances (source_id, cents, on_date) VALUES (?1, -2000, '2026-11-30')",
        [t.from],
    )
    .unwrap();
    c.execute(
        "INSERT INTO account_balances (source_id, cents, on_date) VALUES (?1, -2500, '2026-11-30')",
        [t.into],
    )
    .unwrap();
    c.execute("INSERT INTO holdings_snapshots (source_id, as_of, total_cents) VALUES (?1, '2026-09-30', 500)", [t.from]).unwrap();
    c.execute("INSERT INTO goals (profile_id, name, target_cents, source_id) VALUES (?1, 'Trip', 90000, ?2)", [t.p, t.from]).unwrap();
    let cat: i64 = c
        .query_row("SELECT id FROM categories LIMIT 1", [], |r| r.get(0))
        .unwrap();
    c.execute(
        "INSERT INTO rules (name, match_kind, pattern, source_id, category_id) VALUES ('r', 'contains', 'GYM', ?1, ?2)",
        [t.from, cat],
    )
    .unwrap();

    let report = merge_source_into(c, t.from, t.into, false).unwrap();

    assert_eq!(
        count(
            c,
            "SELECT COUNT(*) FROM account_clues WHERE source_id = ?1",
            t.into
        ),
        2
    );
    assert_eq!(
        count(
            c,
            "SELECT COUNT(*) FROM account_balances WHERE source_id = ?1",
            t.into
        ),
        2
    );
    assert_eq!(
        count(
            c,
            "SELECT cents FROM account_balances WHERE source_id = ?1 AND on_date = '2026-11-30'",
            t.into
        ),
        -2500
    );
    assert_eq!(
        count(
            c,
            "SELECT COUNT(*) FROM holdings_snapshots WHERE source_id = ?1",
            t.into
        ),
        1
    );
    assert_eq!(
        count(c, "SELECT COUNT(*) FROM goals WHERE source_id = ?1", t.into),
        1
    );
    assert_eq!(
        count(c, "SELECT COUNT(*) FROM rules WHERE source_id = ?1", t.into),
        1
    );
    assert_eq!(
        count(c, "SELECT COUNT(*) FROM sources WHERE id = ?1", t.from),
        0
    );
    assert_eq!(
        (
            report.clues,
            report.balances,
            report.holdings,
            report.goals,
            report.rules
        ),
        (1, 1, 1, 1, 1)
    );
}

#[test]
fn the_merged_account_is_removed_even_when_it_still_had_nothing_but_clues() {
    let t = two();
    t.conn
        .execute(
            "INSERT INTO account_clues (source_id, kind, value) VALUES (?1, 'last4', '|1001')",
            [t.from],
        )
        .unwrap();
    let report = merge_source_into(&t.conn, t.from, t.into, false).unwrap();
    assert!(report.source_deleted);
    assert_eq!(
        count(
            &t.conn,
            "SELECT COUNT(*) FROM sources WHERE id = ?1",
            t.from
        ),
        0
    );
}

#[test]
fn refuses_the_same_account_another_currency_or_another_profile_and_changes_nothing() {
    let t = two();
    add(&t.conn, t.p, t.from, "2026-06-01", "COFFEE", -500);
    assert!(merge_source_into(&t.conn, t.from, t.from, false).is_err());

    t.conn
        .execute(
            "UPDATE sources SET currency = 'CAD' WHERE id = ?1",
            [t.from],
        )
        .unwrap();
    let err = merge_source_into(&t.conn, t.from, t.into, false)
        .unwrap_err()
        .to_string();
    assert!(err.contains("same currency"), "{err}");
    t.conn
        .execute(
            "UPDATE sources SET currency = 'USD' WHERE id = ?1",
            [t.from],
        )
        .unwrap();

    let other = profiles::create(&t.conn, "Sam", None).unwrap();
    let theirs = profiles::find_or_create_source(&t.conn, other, "Visa", SourceKind::Csv).unwrap();
    assert!(merge_source_into(&t.conn, t.from, theirs, false).is_err());

    assert_eq!(
        count(
            &t.conn,
            "SELECT COUNT(*) FROM transactions WHERE source_id = ?1",
            t.from
        ),
        1
    );
    assert_eq!(
        count(
            &t.conn,
            "SELECT COUNT(*) FROM sources WHERE id = ?1",
            t.from
        ),
        1
    );
}

#[test]
fn a_dry_run_counts_what_would_move_and_changes_nothing() {
    let t = two();
    t.conn
        .execute(
            "INSERT INTO account_clues (source_id, kind, value) VALUES (?1, 'last4', '|1001')",
            [t.from],
        )
        .unwrap();
    add(&t.conn, t.p, t.from, "2026-06-01", "COFFEE", -500);
    let report = merge_source_into(&t.conn, t.from, t.into, true).unwrap();
    assert_eq!((report.moved, report.clues), (1, 1));
    assert_eq!(
        count(
            &t.conn,
            "SELECT COUNT(*) FROM account_clues WHERE source_id = ?1",
            t.from
        ),
        1
    );
    assert_eq!(
        count(
            &t.conn,
            "SELECT COUNT(*) FROM sources WHERE id = ?1",
            t.from
        ),
        1
    );
}

#[test]
fn one_undo_step_brings_the_merged_account_back_exactly() {
    let t = two();
    let c = &t.conn;
    add(c, t.p, t.from, "2026-06-01", "COFFEE", -500);
    add(c, t.p, t.from, "2026-06-02", "GYM", -3000);
    add(c, t.p, t.into, "2026-06-02", "GYM", -3000);
    c.execute(
        "INSERT INTO account_clues (source_id, kind, value) VALUES (?1, 'last4', '|1001')",
        [t.from],
    )
    .unwrap();
    c.execute(
        "INSERT INTO account_balances (source_id, cents, on_date) VALUES (?1, -1000, '2026-10-31')",
        [t.from],
    )
    .unwrap();
    let snapshot = |c: &Connection| -> Vec<String> {
        let mut out = Vec::new();
        for sql in [
            "SELECT id || name || currency FROM sources ORDER BY id",
            "SELECT id || source_id || posted_on || amount_cents FROM transactions ORDER BY id",
            "SELECT id || source_id || value FROM account_clues ORDER BY id",
            "SELECT id || source_id || cents FROM account_balances ORDER BY id",
        ] {
            let mut stmt = c.prepare(sql).unwrap();
            out.extend(
                stmt.query_map([], |r| r.get::<_, String>(0))
                    .unwrap()
                    .map(|r| r.unwrap()),
            );
        }
        out
    };
    let before = snapshot(c);

    let mut stack = slaybudget_core::undo::UndoStack::new();
    stack
        .record(c, "Merge Card (CSV) into Card", |c| {
            merge_source_into(c, t.from, t.into, false)
        })
        .unwrap();
    assert_eq!(
        stack.state().undo.as_deref(),
        Some("Merge Card (CSV) into Card")
    );
    assert_ne!(snapshot(c), before);

    stack.undo(c).unwrap();
    assert_eq!(snapshot(c), before);
}
