//! net-worth-core: account balances, assets and loans by hand, history, paid down, and savings goals.

use chrono::NaiveDate;
use slaybudget_core::analytics::recurring::Cadence;
use slaybudget_core::db::{open_at_version, open_db, open_in_memory};
use slaybudget_core::net_worth::storage::{
    self, AssetKind, DebtDetails, DebtKind, NewAsset, NewDebt, NewGoal,
};
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::recurrings::{self, MatchKind, NewRecurring};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

struct Db {
    conn: rusqlite::Connection,
    p: i64,
}

impl Db {
    fn setup() -> Db {
        let conn = open_in_memory().unwrap();
        let p = profiles::create(&conn, "Alex", None).unwrap();
        Db { conn, p }
    }
    fn account(&self, name: &str) -> i64 {
        profiles::find_or_create_source(&self.conn, self.p, name, SourceKind::Csv).unwrap()
    }
    fn bill(&self, name: &str) -> i64 {
        recurrings::create(
            &self.conn,
            &NewRecurring {
                name: name.into(),
                category_id: None,
                match_kind: MatchKind::Merchant,
                pattern: name.to_lowercase(),
                min_cents: 100_000,
                max_cents: 300_000,
                frequency: Cadence::Monthly,
                day_of_month: Some(1),
                also_matches: Vec::new(),
                paid_back_by: None,
                schedule: Default::default(),
            },
        )
        .unwrap()
    }
}

fn home() -> NewAsset {
    NewAsset {
        name: "Home".into(),
        kind: AssetKind::Home,
        profile_id: None,
        cents: 42_000_000,
        on: d("2026-11-01"),
    }
}
fn mortgage(paid_by: Option<i64>) -> NewDebt {
    NewDebt {
        details: DebtDetails {
            name: "Mortgage".into(),
            kind: DebtKind::Mortgage,
            profile_id: None,
            apr_bp: Some(610),
            payment_cents: Some(189_000),
            paid_by,
        },
        cents: 31_000_000,
        on: d("2026-11-01"),
    }
}

mod storage_and_migration {
    use super::*;

    #[test]
    fn edge_17_an_older_database_is_backed_up_and_gains_the_tables() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("slaybudget.db");
        drop(open_at_version(&path, 24).unwrap());
        let conn = open_db(&path).unwrap();
        for table in [
            "account_balances",
            "assets",
            "asset_values",
            "debts",
            "debt_balances",
            "goals",
        ] {
            let n: i64 = conn
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(n, 1, "{table}");
        }
        let backups = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .filter(|n| n.contains("before-net-worth"))
            .count();
        assert_eq!(backups, 1);
    }

    #[test]
    fn balances_assets_debts_and_goals_are_saved_and_listed() {
        let db = Db::setup();
        let checking = db.account("Citi Checking");
        storage::set_balance(&db.conn, checking, 421_240, d("2026-11-28")).unwrap();
        let set = storage::set_balances(&db.conn).unwrap();
        assert_eq!(set.len(), 1);
        assert_eq!(
            (set[0].source_id, set[0].cents, set[0].on),
            (checking, 421_240, d("2026-11-28"))
        );

        let a = storage::add_asset(&db.conn, &home()).unwrap();
        storage::set_asset_value(&db.conn, a, 43_000_000, d("2026-12-01")).unwrap();
        let assets = storage::assets(&db.conn).unwrap();
        assert_eq!(
            assets[0].values.iter().map(|v| v.cents).collect::<Vec<_>>(),
            [42_000_000, 43_000_000]
        );

        let m = storage::add_debt(&db.conn, &mortgage(None)).unwrap();
        storage::set_debt_balance(&db.conn, m, 30_900_000, d("2026-12-01")).unwrap();
        let debts = storage::debts(&db.conn).unwrap();
        assert_eq!(debts[0].details.apr_bp, Some(610));
        assert_eq!(debts[0].balances.len(), 2);

        let g = storage::add_goal(
            &db.conn,
            &NewGoal {
                name: "Emergency fund".into(),
                target_cents: 900_000,
                by_date: Some(d("2027-12-31")),
                have_cents: Some(378_000),
                source_id: None,
                profile_id: None,
            },
        )
        .unwrap();
        assert_eq!(storage::goals(&db.conn).unwrap()[0].id, g);
    }

    #[test]
    fn edge_18_deleting_an_account_or_a_bill_cleans_up_after_it() {
        let db = Db::setup();
        let savings = db.account("Savings");
        storage::set_balance(&db.conn, savings, 500_000, d("2026-11-01")).unwrap();
        storage::add_goal(
            &db.conn,
            &NewGoal {
                name: "Trip".into(),
                target_cents: 300_000,
                by_date: None,
                have_cents: None,
                source_id: Some(savings),
                profile_id: None,
            },
        )
        .unwrap();
        db.conn
            .execute("DELETE FROM sources WHERE id = ?1", [savings])
            .unwrap();
        assert!(storage::set_balances(&db.conn).unwrap().is_empty());
        assert_eq!(
            storage::goals(&db.conn).unwrap()[0].goal.source_id,
            None,
            "the goal stays, unlinked"
        );

        let bill = db.bill("Mortgage");
        storage::add_debt(&db.conn, &mortgage(Some(bill))).unwrap();
        recurrings::delete(&db.conn, bill).unwrap();
        let debts = storage::debts(&db.conn).unwrap();
        assert_eq!(debts.len(), 1, "the loan stays");
        assert_eq!(debts[0].details.paid_by, None);
    }

    #[test]
    fn nonsense_is_refused() {
        let db = Db::setup();
        assert!(storage::add_asset(
            &db.conn,
            &NewAsset {
                name: "  ".into(),
                ..home()
            }
        )
        .is_err());
        assert!(storage::add_asset(
            &db.conn,
            &NewAsset {
                cents: -1,
                ..home()
            }
        )
        .is_err());
        let mut bad = mortgage(None);
        bad.details.apr_bp = Some(-5);
        assert!(storage::add_debt(&db.conn, &bad).is_err());
        let mut no_payment = mortgage(None);
        no_payment.details.payment_cents = Some(0);
        assert!(storage::add_debt(&db.conn, &no_payment).is_err());
        assert!(storage::add_goal(
            &db.conn,
            &NewGoal {
                name: "X".into(),
                target_cents: 0,
                by_date: None,
                have_cents: None,
                source_id: None,
                profile_id: None
            }
        )
        .is_err());
    }

    #[test]
    fn deleting_an_asset_debt_or_goal_takes_its_history_with_it() {
        let db = Db::setup();
        let a = storage::add_asset(&db.conn, &home()).unwrap();
        let m = storage::add_debt(&db.conn, &mortgage(None)).unwrap();
        storage::delete_asset(&db.conn, a).unwrap();
        storage::delete_debt(&db.conn, m).unwrap();
        let left: i64 = db
            .conn
            .query_row(
                "SELECT (SELECT count(*) FROM asset_values) + (SELECT count(*) FROM debt_balances)",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);
    }
}

mod account_balances {
    use super::*;
    use slaybudget_core::net_worth::balances::{account_balance, Origin};
    use slaybudget_core::transactions::{self, InsertOutcome, NewTransaction};

    impl Db {
        fn tx(&self, source: i64, date: &str, what: &str, cents: i64) -> i64 {
            self.tx_in(source, date, what, cents, "USD")
        }
        fn tx_in(&self, source: i64, date: &str, what: &str, cents: i64, currency: &str) -> i64 {
            let t = NewTransaction {
                profile_id: self.p,
                source_id: source,
                posted_on: d(date),
                description: what.into(),
                amount_cents: cents,
                currency: currency.into(),
                occurrence: 0,
                category_id: None,
                import_id: None,
            };
            match transactions::insert(&self.conn, &t).unwrap() {
                InsertOutcome::Inserted(id) => id,
                _ => panic!("duplicate"),
            }
        }
        /// A statement whose file said its closing balance.
        fn statement(&self, source: i64, cents: i64, on: &str) {
            self.conn
                .execute(
                    "INSERT INTO imports (source_id, file_name, file_hash, balance_cents, balance_on) VALUES (?1, 'x.ofx', ?2, ?3, ?4)",
                    rusqlite::params![source, format!("h{cents}{on}"), cents, on],
                )
                .unwrap();
        }
    }

    #[test]
    fn edge_1_and_2_a_statement_balance_rolls_forward_with_later_rows_only() {
        let db = Db::setup();
        let a = db.account("Citi Checking");
        db.tx(a, "2026-11-28", "ALREADY IN IT", -9_999);
        db.statement(a, 421_240, "2026-11-28");
        db.tx(a, "2026-11-29", "SHELL", -5_000);
        db.tx(a, "2026-11-30", "CAFE", -2_000);
        db.tx(a, "2026-12-01", "PAYROLL", 100_000);
        let b = account_balance(&db.conn, a, d("2026-12-02"))
            .unwrap()
            .unwrap();
        assert_eq!(b.cents, 514_240);
        assert_eq!(b.since, 3);
        assert_eq!(b.origin, Origin::Statement);
        assert_eq!(b.anchor_on, d("2026-11-28"));
    }

    #[test]
    fn edge_3_the_newer_of_a_statement_and_a_balance_you_set_wins() {
        let db = Db::setup();
        let a = db.account("Checking");
        db.statement(a, 100_000, "2026-11-28");
        storage::set_balance(&db.conn, a, 200_000, d("2026-12-02")).unwrap();
        let b = account_balance(&db.conn, a, d("2026-12-05"))
            .unwrap()
            .unwrap();
        assert_eq!((b.cents, b.origin), (200_000, Origin::Set));
        db.statement(a, 300_000, "2026-12-10");
        let b = account_balance(&db.conn, a, d("2026-12-11"))
            .unwrap()
            .unwrap();
        assert_eq!((b.cents, b.origin), (300_000, Origin::Statement));
        // On the same day, the balance you set wins.
        storage::set_balance(&db.conn, a, 310_000, d("2026-12-10")).unwrap();
        assert_eq!(
            account_balance(&db.conn, a, d("2026-12-11"))
                .unwrap()
                .unwrap()
                .cents,
            310_000
        );
    }

    #[test]
    fn edge_4_a_card_owes_more_with_a_charge_and_less_with_a_payment() {
        let db = Db::setup();
        let amex = db.account("Amex");
        storage::set_balance(&db.conn, amex, -124_000, d("2026-11-20")).unwrap();
        db.tx(amex, "2026-11-21", "WHOLE FOODS", -30_000);
        assert_eq!(
            account_balance(&db.conn, amex, d("2026-11-21"))
                .unwrap()
                .unwrap()
                .cents,
            -154_000
        );
        db.tx(amex, "2026-11-22", "PAYMENT THANK YOU", 100_000);
        assert_eq!(
            account_balance(&db.conn, amex, d("2026-11-22"))
                .unwrap()
                .unwrap()
                .cents,
            -54_000
        );
    }

    #[test]
    fn edge_5_no_balance_no_number() {
        let db = Db::setup();
        let a = db.account("Checking");
        db.tx(a, "2026-11-21", "SHELL", -5_000);
        assert!(account_balance(&db.conn, a, d("2026-11-30"))
            .unwrap()
            .is_none());
    }

    #[test]
    fn edge_6_a_day_before_the_balance_rolls_back() {
        let db = Db::setup();
        let a = db.account("Checking");
        db.tx(a, "2026-11-10", "SHELL", -5_000);
        db.tx(a, "2026-11-20", "PAYROLL", 100_000);
        storage::set_balance(&db.conn, a, 400_000, d("2026-11-25")).unwrap();
        // Nov 15: before the paycheck, after the Shell charge.
        assert_eq!(
            account_balance(&db.conn, a, d("2026-11-15"))
                .unwrap()
                .unwrap()
                .cents,
            300_000
        );
        assert_eq!(
            account_balance(&db.conn, a, d("2026-11-05"))
                .unwrap()
                .unwrap()
                .cents,
            305_000
        );
    }

    #[test]
    fn edge_7_an_account_in_euros_shows_in_your_currency_at_the_days_rate() {
        let db = Db::setup();
        let a = db.account("N26");
        db.conn
            .execute("UPDATE sources SET currency = 'EUR' WHERE id = ?1", [a])
            .unwrap();
        storage::set_balance(&db.conn, a, 100_000, d("2026-10-15")).unwrap();
        let b = account_balance(&db.conn, a, d("2026-10-20"))
            .unwrap()
            .unwrap();
        assert_eq!(b.currency, "EUR");
        assert_eq!(b.cents, 100_000);
        let rate = slaybudget_core::fx::builtin()
            .rate("EUR", "USD", "2026-10")
            .unwrap();
        assert_eq!(b.display_cents, (100_000_f64 * rate).round() as i64);
    }

    #[test]
    fn a_split_counts_once_and_a_removed_row_stops_counting() {
        let db = Db::setup();
        let a = db.account("Checking");
        storage::set_balance(&db.conn, a, 100_000, d("2026-11-01")).unwrap();
        let parent = db.tx(a, "2026-11-02", "COSTCO", -10_000);
        let part = db.tx(a, "2026-11-02", "COSTCO PART", -4_000);
        db.conn
            .execute(
                "UPDATE transactions SET parent_id = ?1 WHERE id = ?2",
                [parent, part],
            )
            .unwrap();
        assert_eq!(
            account_balance(&db.conn, a, d("2026-11-03"))
                .unwrap()
                .unwrap()
                .cents,
            90_000
        );
        db.conn
            .execute("DELETE FROM transactions WHERE id = ?1", [part])
            .unwrap();
        db.conn
            .execute("DELETE FROM transactions WHERE id = ?1", [parent])
            .unwrap();
        assert_eq!(
            account_balance(&db.conn, a, d("2026-11-03"))
                .unwrap()
                .unwrap()
                .cents,
            100_000
        );
    }

    #[test]
    fn a_balance_set_for_a_later_day_waits_for_it() {
        let db = Db::setup();
        let a = db.account("Checking");
        storage::set_balance(&db.conn, a, 100_000, d("2026-11-01")).unwrap();
        storage::set_balance(&db.conn, a, 999_000, d("2026-12-25")).unwrap();
        assert_eq!(
            account_balance(&db.conn, a, d("2026-12-01"))
                .unwrap()
                .unwrap()
                .cents,
            100_000
        );
    }
}

mod loans {
    use super::*;
    use slaybudget_core::net_worth::loans::{debt_balance, first_month_interest, payoff_months};

    #[test]
    fn edge_9_payoff_months_and_a_payment_that_does_not_cover_the_interest() {
        assert_eq!(payoff_months(31_000_000, 610, 189_000), Some(354));
        assert_eq!(first_month_interest(31_000_000, 610), 157_583);
        assert_eq!(payoff_months(31_000_000, 610, 150_000), None);
        // No interest: the balance over the payment, rounded up.
        assert_eq!(payoff_months(1_000_000, 0, 30_000), Some(34));
        assert_eq!(payoff_months(0, 610, 189_000), Some(0));
    }

    fn pay(db: &Db, bill: i64, date: &str, cents: i64) {
        let source = db.account("Checking");
        let t = slaybudget_core::transactions::NewTransaction {
            profile_id: db.p,
            source_id: source,
            posted_on: d(date),
            description: format!("MORTGAGE {date}"),
            amount_cents: -cents,
            currency: "USD".into(),
            occurrence: 0,
            category_id: None,
            import_id: None,
        };
        let id = match slaybudget_core::transactions::insert(&db.conn, &t).unwrap() {
            slaybudget_core::transactions::InsertOutcome::Inserted(id) => id,
            _ => panic!("duplicate"),
        };
        db.conn
            .execute(
                "UPDATE transactions SET recurring_id = ?1 WHERE id = ?2",
                [bill, id],
            )
            .unwrap();
    }

    #[test]
    fn edge_10_a_loan_paid_by_a_bill_goes_down_with_each_payment_less_its_interest() {
        let db = Db::setup();
        let bill = db.bill("Mortgage");
        let m = storage::add_debt(&db.conn, &mortgage(Some(bill))).unwrap();
        pay(&db, bill, "2026-11-01", 189_000); // on the balance's own day: already in it
        pay(&db, bill, "2026-12-01", 189_000);
        pay(&db, bill, "2027-01-01", 189_000);
        let b = debt_balance(&db.conn, m, d("2027-01-15")).unwrap().unwrap();
        assert_eq!(b.cents, 30_937_007);
        assert!(b.estimate);
        assert_eq!(b.payments, 2);
        // Setting the balance again resets it.
        storage::set_debt_balance(&db.conn, m, 30_900_000, d("2027-01-10")).unwrap();
        let b = debt_balance(&db.conn, m, d("2027-01-15")).unwrap().unwrap();
        assert_eq!((b.cents, b.estimate, b.payments), (30_900_000, false, 0));
    }

    #[test]
    fn edge_11_with_no_rate_each_payment_comes_off_whole() {
        let db = Db::setup();
        let bill = db.bill("Car payment");
        let mut car = mortgage(Some(bill));
        car.details.apr_bp = None;
        car.cents = 1_000_000;
        let c = storage::add_debt(&db.conn, &car).unwrap();
        pay(&db, bill, "2026-11-15", 189_000);
        assert_eq!(
            debt_balance(&db.conn, c, d("2026-11-30"))
                .unwrap()
                .unwrap()
                .cents,
            811_000
        );
    }

    #[test]
    fn a_loan_never_goes_below_zero_and_unpaid_loans_stay_as_set() {
        let db = Db::setup();
        let bill = db.bill("Mortgage");
        let mut small = mortgage(Some(bill));
        small.cents = 100_000;
        let s = storage::add_debt(&db.conn, &small).unwrap();
        pay(&db, bill, "2026-11-15", 189_000);
        assert_eq!(
            debt_balance(&db.conn, s, d("2026-11-30"))
                .unwrap()
                .unwrap()
                .cents,
            0
        );
        let plain = storage::add_debt(&db.conn, &mortgage(None)).unwrap();
        let b = debt_balance(&db.conn, plain, d("2026-11-30"))
            .unwrap()
            .unwrap();
        assert_eq!((b.cents, b.estimate), (31_000_000, false));
        assert!(
            debt_balance(&db.conn, plain, d("2026-10-01"))
                .unwrap()
                .is_none(),
            "before the loan was known"
        );
    }
}

mod summary_and_history {
    use super::*;
    use slaybudget_core::net_worth::{history, summary};

    impl Db {
        fn charge(&self, source: i64, date: &str, what: &str, cents: i64) -> i64 {
            let t = slaybudget_core::transactions::NewTransaction {
                profile_id: self.p,
                source_id: source,
                posted_on: d(date),
                description: what.into(),
                amount_cents: cents,
                currency: "USD".into(),
                occurrence: 0,
                category_id: None,
                import_id: None,
            };
            match slaybudget_core::transactions::insert(&self.conn, &t).unwrap() {
                slaybudget_core::transactions::InsertOutcome::Inserted(id) => id,
                _ => panic!("duplicate"),
            }
        }
    }

    #[test]
    fn edge_8_assets_debts_and_accounts_add_up_and_missing_balances_are_counted() {
        let db = Db::setup();
        let checking = db.account("Checking");
        let amex = db.account("Amex");
        db.account("Savings"); // no balance
        storage::set_balance(&db.conn, checking, 500_000, d("2026-11-01")).unwrap();
        storage::set_balance(&db.conn, amex, -124_000, d("2026-11-01")).unwrap();
        let a = storage::add_asset(&db.conn, &home()).unwrap();
        storage::set_asset_value(&db.conn, a, 43_000_000, d("2026-12-01")).unwrap();
        storage::add_debt(&db.conn, &mortgage(None)).unwrap();

        let nw = summary(&db.conn, None, d("2026-11-20")).unwrap();
        assert_eq!(
            nw.assets_cents,
            500_000 + 42_000_000,
            "the home's Dec value isn't known on Nov 20"
        );
        assert_eq!(nw.debts_cents, 124_000 + 31_000_000);
        assert_eq!(nw.missing_balances, 1);
        assert_eq!(nw.accounts.len(), 3);
        let later = summary(&db.conn, None, d("2026-12-02")).unwrap();
        assert_eq!(later.assets_cents, 500_000 + 43_000_000);
    }

    #[test]
    fn edge_13_paid_down_this_month_is_what_debts_owed_on_the_first_less_what_they_owe_now() {
        let db = Db::setup();
        let checking = db.account("Checking");
        let amex = db.account("Amex");
        storage::set_balance(&db.conn, amex, -100_000, d("2026-10-20")).unwrap();
        let bill = db.bill("Mortgage");
        let mut m = mortgage(Some(bill));
        m.on = d("2026-10-15");
        storage::add_debt(&db.conn, &m).unwrap();
        // This month: one mortgage payment (less its interest) and $200 more on the card.
        let pay = db.charge(checking, "2026-11-01", "MORTGAGE", -189_000);
        db.conn
            .execute(
                "UPDATE transactions SET recurring_id = ?1 WHERE id = ?2",
                [bill, pay],
            )
            .unwrap();
        db.charge(amex, "2026-11-05", "WHOLE FOODS", -20_000);
        // A loan added this month isn't paid down.
        let mut new = mortgage(None);
        new.details.name = "Car".into();
        new.on = d("2026-11-10");
        storage::add_debt(&db.conn, &new).unwrap();
        let nw = summary(&db.conn, None, d("2026-11-20")).unwrap();
        assert_eq!(nw.paid_down_cents, (189_000 - 157_583) - 20_000);
    }

    #[test]
    fn transfers_between_your_accounts_leave_net_worth_as_it_was() {
        let db = Db::setup();
        let checking = db.account("Checking");
        let amex = db.account("Amex");
        storage::set_balance(&db.conn, checking, 500_000, d("2026-11-01")).unwrap();
        storage::set_balance(&db.conn, amex, -100_000, d("2026-11-01")).unwrap();
        let before = summary(&db.conn, None, d("2026-11-02")).unwrap();
        db.charge(checking, "2026-11-05", "AMEX PAYMENT", -100_000);
        db.charge(amex, "2026-11-05", "PAYMENT THANK YOU", 100_000);
        let after = summary(&db.conn, None, d("2026-11-06")).unwrap();
        assert_eq!(
            after.assets_cents - after.debts_cents,
            before.assets_cents - before.debts_cents
        );
        assert_eq!(after.debts_cents, 0);
    }

    #[test]
    fn edge_16_a_profile_shows_its_own_and_the_combined_view_sums_everything_once() {
        let db = Db::setup();
        let other = profiles::create(&db.conn, "Sam", None).unwrap();
        let mine = db.account("Checking");
        let theirs =
            profiles::find_or_create_source(&db.conn, other, "Sam Checking", SourceKind::Csv)
                .unwrap();
        storage::set_balance(&db.conn, mine, 100_000, d("2026-11-01")).unwrap();
        storage::set_balance(&db.conn, theirs, 50_000, d("2026-11-01")).unwrap();
        storage::add_asset(
            &db.conn,
            &NewAsset {
                profile_id: Some(other),
                ..home()
            },
        )
        .unwrap();
        storage::add_asset(
            &db.conn,
            &NewAsset {
                name: "Cash".into(),
                kind: AssetKind::Cash,
                cents: 20_000,
                ..home()
            },
        )
        .unwrap();
        let all = summary(&db.conn, None, d("2026-11-20")).unwrap();
        assert_eq!(all.assets_cents, 100_000 + 50_000 + 42_000_000 + 20_000);
        let me = summary(&db.conn, Some(db.p), d("2026-11-20")).unwrap();
        assert_eq!(
            me.assets_cents, 100_000,
            "an item with no profile shows in the combined view only"
        );
        let sam = summary(&db.conn, Some(other), d("2026-11-20")).unwrap();
        assert_eq!(sam.assets_cents, 50_000 + 42_000_000);
    }

    #[test]
    fn history_rolls_each_account_back_and_steps_asset_values() {
        let db = Db::setup();
        let checking = db.account("Checking");
        db.charge(checking, "2026-11-10", "PAYROLL", 100_000);
        storage::set_balance(&db.conn, checking, 400_000, d("2026-11-20")).unwrap();
        let a = storage::add_asset(
            &db.conn,
            &NewAsset {
                on: d("2026-11-05"),
                ..home()
            },
        )
        .unwrap();
        storage::set_asset_value(&db.conn, a, 43_000_000, d("2026-11-15")).unwrap();
        let h = history(&db.conn, None, d("2026-11-01"), d("2026-11-20"), 5).unwrap();
        let days: Vec<_> = h.iter().map(|p| p.on).collect();
        assert_eq!(
            days,
            [
                d("2026-11-01"),
                d("2026-11-06"),
                d("2026-11-11"),
                d("2026-11-16"),
                d("2026-11-20")
            ]
        );
        let assets: Vec<_> = h.iter().map(|p| p.assets_cents).collect();
        assert_eq!(
            assets,
            [
                300_000 + 42_000_000, // the home isn't known yet: its first value, carried back
                300_000 + 42_000_000,
                400_000 + 42_000_000,
                400_000 + 43_000_000,
                400_000 + 43_000_000
            ]
        );
    }
    /// An account added today isn't growth: before its first value the line carries that value back (marked as an
    /// estimate) rather than counting it as $0. Days nothing at all is known stay empty.
    #[test]
    fn an_account_is_carried_back_to_before_its_first_value_as_an_estimate() {
        let db = Db::setup();
        let checking = db.account("Checking");
        let brokerage = db.account("Brokerage");
        storage::set_balance(&db.conn, checking, 50_000, d("2026-11-05")).unwrap();
        db.conn
            .execute(
                "INSERT INTO holdings_snapshots (source_id, as_of, total_cents) VALUES (?1, '2026-11-28', 33600000)",
                [brokerage],
            )
            .unwrap();
        let h = history(&db.conn, None, d("2026-10-29"), d("2026-12-06"), 7).unwrap();
        let got: Vec<_> = h
            .iter()
            .map(|p| (p.on, p.assets_cents, p.estimated))
            .collect();
        assert_eq!(
            got,
            [
                (d("2026-10-29"), 50_000 + 33_600_000, true),
                (d("2026-11-05"), 50_000 + 33_600_000, true),
                (d("2026-11-12"), 50_000 + 33_600_000, true),
                (d("2026-11-19"), 50_000 + 33_600_000, true),
                (d("2026-11-26"), 50_000 + 33_600_000, true),
                (d("2026-12-03"), 50_000 + 33_600_000, false),
                (d("2026-12-06"), 50_000 + 33_600_000, false),
            ]
        );
    }
}

/// Edge case 19: the shared fixture, which the memory IPC runs too (src/lib/net-worth-fixture.test.ts).
mod shared_fixture {
    use super::*;
    use serde_json::Value;
    use slaybudget_core::net_worth::{history, summary};

    #[test]
    fn rust_gives_the_fixtures_numbers() {
        let f: Value = serde_json::from_str(include_str!("fixtures/net_worth.json")).unwrap();
        let db = Db::setup();
        for s in f["sources"].as_array().unwrap() {
            let id = db.account(s["name"].as_str().unwrap());
            assert_eq!(id, s["id"].as_i64().unwrap());
            db.conn
                .execute(
                    "UPDATE sources SET account_type = ?1 WHERE id = ?2",
                    rusqlite::params![s["accountType"].as_str(), id],
                )
                .unwrap();
        }
        let bill = db.bill("Mortgage");
        assert_eq!(bill, 1);
        for s in f["statements"].as_array().unwrap() {
            db.conn
                .execute(
                    "INSERT INTO imports (source_id, file_name, file_hash, balance_cents, balance_on) VALUES (?1, 'x.ofx', 'h', ?2, ?3)",
                    rusqlite::params![s["sourceId"].as_i64(), s["cents"].as_i64(), s["on"].as_str()],
                )
                .unwrap();
        }
        for b in f["setBalances"].as_array().unwrap() {
            storage::set_balance(
                &db.conn,
                b["sourceId"].as_i64().unwrap(),
                b["cents"].as_i64().unwrap(),
                d(b["on"].as_str().unwrap()),
            )
            .unwrap();
        }
        for t in f["transactions"].as_array().unwrap() {
            let tx = slaybudget_core::transactions::NewTransaction {
                profile_id: db.p,
                source_id: t["sourceId"].as_i64().unwrap(),
                posted_on: d(t["postedOn"].as_str().unwrap()),
                description: t["description"].as_str().unwrap().into(),
                amount_cents: t["amountCents"].as_i64().unwrap(),
                currency: "USD".into(),
                occurrence: 0,
                category_id: None,
                import_id: None,
            };
            let id = match slaybudget_core::transactions::insert(&db.conn, &tx).unwrap() {
                slaybudget_core::transactions::InsertOutcome::Inserted(id) => id,
                _ => panic!("duplicate"),
            };
            if let Some(b) = t["bill"].as_i64() {
                db.conn
                    .execute(
                        "UPDATE transactions SET recurring_id = ?1 WHERE id = ?2",
                        [b, id],
                    )
                    .unwrap();
            }
        }
        let a = &f["asset"];
        storage::add_asset(
            &db.conn,
            &NewAsset {
                name: a["name"].as_str().unwrap().into(),
                kind: AssetKind::Home,
                profile_id: None,
                cents: a["cents"].as_i64().unwrap(),
                on: d(a["on"].as_str().unwrap()),
            },
        )
        .unwrap();
        let m = &f["debt"];
        storage::add_debt(
            &db.conn,
            &NewDebt {
                details: DebtDetails {
                    name: m["name"].as_str().unwrap().into(),
                    kind: DebtKind::Mortgage,
                    profile_id: None,
                    apr_bp: m["aprBp"].as_i64(),
                    payment_cents: m["paymentCents"].as_i64(),
                    paid_by: m["paidBy"].as_i64(),
                },
                cents: m["cents"].as_i64().unwrap(),
                on: d(m["on"].as_str().unwrap()),
            },
        )
        .unwrap();

        let today = d(f["today"].as_str().unwrap());
        let e = &f["expect"];
        let nw = summary(&db.conn, None, today).unwrap();
        for want in e["accounts"].as_array().unwrap() {
            let line = nw
                .accounts
                .iter()
                .find(|a| a.source_id == want["sourceId"].as_i64().unwrap())
                .unwrap();
            match want["cents"].as_i64() {
                None => assert!(line.balance.is_none()),
                Some(c) => {
                    let b = line.balance.as_ref().unwrap();
                    assert_eq!(b.cents, c);
                    assert_eq!(serde_json::to_value(b.origin).unwrap(), want["origin"]);
                    assert_eq!(i64::from(b.since), want["since"].as_i64().unwrap());
                }
            }
        }
        let debt = nw.debts[0].balance.as_ref().unwrap();
        assert_eq!(debt.cents, e["debt"]["cents"].as_i64().unwrap());
        assert_eq!(debt.estimate, e["debt"]["estimate"].as_bool().unwrap());
        assert_eq!(
            i64::from(debt.payments),
            e["debt"]["payments"].as_i64().unwrap()
        );
        assert_eq!(
            nw.debts[0].payoff_months.map(i64::from),
            e["debt"]["payoffMonths"].as_i64()
        );
        assert_eq!(
            i64::from(nw.missing_balances),
            e["missingBalances"].as_i64().unwrap()
        );
        assert_eq!(nw.assets_cents, e["assetsCents"].as_i64().unwrap());
        assert_eq!(nw.debts_cents, e["debtsCents"].as_i64().unwrap());
        assert_eq!(nw.paid_down_cents, e["paidDownCents"].as_i64().unwrap());
        let h = history(&db.conn, None, d("2026-11-12"), today, 10).unwrap();
        let got: Vec<Value> = h.iter().map(|p| serde_json::to_value(p).unwrap()).collect();
        assert_eq!(Value::Array(got), e["history"]);
    }
}
