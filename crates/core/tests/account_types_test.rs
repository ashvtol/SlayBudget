//! Investment accounts and guessed account types (spec/SPEC-account-types.md).

use rusqlite::Connection;
use slaybudget_core::db::{open_at_version, open_db};

fn count(conn: &Connection, table: &str) -> i64 {
    conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
        .unwrap()
}

/// Every table that points at an account, so the rebuild of `sources` can be checked to keep them all.
const POINTING: [&str; 7] = [
    "transactions",
    "imports",
    "rules",
    "account_clues",
    "account_balances",
    "goals",
    "holdings_snapshots",
];

#[test]
fn migrating_keeps_every_account_and_everything_pointing_at_it_and_allows_investment() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("slaybudget.db");
    {
        let c = open_at_version(&path, 28).unwrap();
        c.execute_batch(
            "INSERT INTO profiles (id, name) VALUES (1, 'Alex');
             INSERT INTO category_groups (id, name) VALUES (900, 'Health');
             INSERT INTO categories (id, group_id, name) VALUES (900, 900, 'Gym');
             INSERT INTO sources (id, profile_id, name, kind, account_type) VALUES (1, 1, 'Card', 'csv', 'card'), (2, 1, 'Brokerage', 'csv', NULL);
             INSERT INTO imports (id, source_id, file_name, file_hash) VALUES (1, 1, 'nov.csv', 'h1');
             INSERT INTO transactions (profile_id, source_id, posted_on, description, merchant, amount_cents, dedupe_hash)
               VALUES (1, 1, '2026-11-03', 'GYM', 'gym', -3000, 'd1');
             INSERT INTO rules (name, match_kind, pattern, source_id, category_id) VALUES ('r', 'contains', 'GYM', 1, 900);
             INSERT INTO account_clues (source_id, kind, value) VALUES (1, 'last4', '|1001');
             INSERT INTO account_balances (source_id, cents, on_date) VALUES (1, -1000, '2026-10-31');
             INSERT INTO goals (profile_id, name, target_cents, source_id) VALUES (1, 'Trip', 90000, 1);
             INSERT INTO holdings_snapshots (source_id, as_of, total_cents) VALUES (2, '2026-11-28', 500000);",
        )
        .unwrap();
    }
    let c = open_db(&path).unwrap();
    for table in POINTING {
        assert_eq!(count(&c, table), 1, "{table} kept");
    }
    assert_eq!(count(&c, "sources WHERE id IN (1, 2)"), 2);
    assert_eq!(
        c.query_row("SELECT account_type FROM sources WHERE id = 1", [], |r| {
            r.get::<_, String>(0)
        })
        .unwrap(),
        "card"
    );
    let problems: i64 = c
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(problems, 0);
    let on: i64 = c
        .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
        .unwrap();
    assert_eq!(on, 1, "foreign keys are back on");
    c.execute(
        "UPDATE sources SET account_type = 'investment' WHERE id = 2",
        [],
    )
    .unwrap();
    // Deleting an account still takes what points at it.
    c.execute("DELETE FROM sources WHERE id = 1", []).unwrap();
    assert_eq!(count(&c, "transactions"), 0);
    assert!(
        std::fs::read_dir(dir.path()).unwrap().any(|e| e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .contains("before-investment-type")),
        "backed up first"
    );
}

mod guesses {
    use super::*;
    use slaybudget_core::accounts::{apply_type_guesses, type_guesses, AccountType};
    use slaybudget_core::db::open_in_memory;

    fn account(c: &Connection, name: &str, institution: Option<&str>) -> i64 {
        c.execute(
            "INSERT INTO sources (profile_id, name, kind, institution) VALUES (1, ?1, 'csv', ?2)",
            rusqlite::params![name, institution],
        )
        .unwrap();
        c.last_insert_rowid()
    }

    fn credit(c: &Connection, source: i64, day: &str, what: &str) {
        c.execute(
            "INSERT INTO transactions (profile_id, source_id, posted_on, description, merchant, amount_cents, dedupe_hash)
             VALUES (1, ?1, ?2, ?3, lower(?3), 50000, ?1 || ?2 || ?3)",
            rusqlite::params![source, day, what],
        )
        .unwrap();
    }

    fn guess(c: &Connection, id: i64) -> Option<(AccountType, String)> {
        type_guesses(c, None)
            .unwrap()
            .into_iter()
            .find(|g| g.source_id == id)
            .map(|g| (g.account_type, g.reason))
    }

    #[test]
    fn holdings_then_the_name_then_card_payments_then_pay() {
        let c = open_in_memory().unwrap();
        let brokerage = account(&c, "Individual", Some("Fidelity"));
        c.execute(
            "INSERT INTO holdings_snapshots (source_id, as_of, total_cents) VALUES (?1, '2026-11-28', 500000)",
            [brokerage],
        )
        .unwrap();
        let checking = account(&c, "Citi-Checking", Some("Citi"));
        let savings = account(&c, "Joint Savings", None);
        let amex = account(&c, "Gold", Some("American Express"));
        let roth = account(&c, "Roth IRA", None);
        let costco = account(&c, "Citi-Costco", Some("Citi"));
        credit(&c, costco, "2026-10-03", "PAYMENT THANK YOU");
        credit(&c, costco, "2026-11-03", "PAYMENT THANK YOU");
        credit(&c, costco, "2026-11-09", "AUTOPAY 2310 AUTO-PMT");
        let pay = account(&c, "Everyday", Some("Chase"));
        credit(&c, pay, "2026-10-15", "ACME CORP PAYROLL");
        credit(&c, pay, "2026-10-31", "ACME CORP PAYROLL");
        // The name wins over what comes in.
        credit(&c, checking, "2026-10-03", "PAYMENT THANK YOU");
        credit(&c, checking, "2026-11-03", "PAYMENT THANK YOU");

        assert_eq!(
            guess(&c, brokerage),
            Some((AccountType::Investment, "it holds investments".into()))
        );
        assert_eq!(
            guess(&c, checking),
            Some((AccountType::Checking, "from its name".into()))
        );
        assert_eq!(
            guess(&c, savings),
            Some((AccountType::Savings, "from its name".into()))
        );
        assert_eq!(
            guess(&c, amex),
            Some((AccountType::Card, "from its name".into()))
        );
        assert_eq!(
            guess(&c, roth),
            Some((AccountType::Investment, "from its name".into()))
        );
        assert_eq!(
            guess(&c, costco),
            Some((
                AccountType::Card,
                "it gets card payments (“PAYMENT THANK YOU”)".into()
            ))
        );
        assert_eq!(
            guess(&c, pay),
            Some((
                AccountType::Checking,
                "your pay goes into it (“ACME CORP PAYROLL”)".into()
            ))
        );
    }

    #[test]
    fn one_stray_credit_is_not_enough_and_a_typed_account_gets_no_guess() {
        let c = open_in_memory().unwrap();
        let other = account(&c, "Household", None);
        credit(&c, other, "2026-11-03", "PAYMENT THANK YOU");
        assert_eq!(guess(&c, other), None);
        let typed = account(&c, "Visa Signature", None);
        c.execute(
            "UPDATE sources SET account_type = 'checking' WHERE id = ?1",
            [typed],
        )
        .unwrap();
        assert_eq!(guess(&c, typed), None);
    }

    #[test]
    fn applying_sets_exactly_the_guessed_types() {
        let c = open_in_memory().unwrap();
        let a = account(&c, "Amex", None);
        let b = account(&c, "Household", None);
        let typed = account(&c, "Visa", None);
        c.execute(
            "UPDATE sources SET account_type = 'savings' WHERE id = ?1",
            [typed],
        )
        .unwrap();
        assert_eq!(apply_type_guesses(&c, None).unwrap(), 1);
        let kind = |id: i64| -> Option<String> {
            c.query_row(
                "SELECT account_type FROM sources WHERE id = ?1",
                [id],
                |r| r.get(0),
            )
            .unwrap()
        };
        assert_eq!(kind(a).as_deref(), Some("card"));
        assert_eq!(kind(b), None);
        assert_eq!(kind(typed).as_deref(), Some("savings"));
        assert!(type_guesses(&c, None).unwrap().is_empty());
    }
}
