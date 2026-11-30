//! "Month starts on": budgets, budget alerts and the monthly recap run from payday to the day before it.

use chrono::NaiveDate;
use slaybudget_core::analytics::budgets::month_status;
use slaybudget_core::analytics::recurring::Cadence;
use slaybudget_core::db::open_in_memory;
use slaybudget_core::notifications::{producers, Kind, Notification};
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::recurrings::{self, MatchKind, NewRecurring};
use slaybudget_core::transactions::{self, InsertOutcome, NewTransaction};
use slaybudget_core::{budgets, categories, cycle, settings};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

struct Db {
    conn: rusqlite::Connection,
    p: i64,
    s: i64,
    groceries: i64,
}

impl Db {
    /// Groceries with a $450 budget; the month starts on `start`.
    fn setup(start: Option<&str>) -> Db {
        let conn = open_in_memory().unwrap();
        let p = profiles::create(&conn, "Alex", None).unwrap();
        let s = profiles::find_or_create_source(&conn, p, "Amex", SourceKind::Csv).unwrap();
        let groceries = categories::find_or_create_by_legacy_name(&conn, "Groceries").unwrap();
        budgets::set_budget(&conn, groceries, None, Some(45000)).unwrap();
        if let Some(day) = start {
            settings::set(&conn, cycle::MONTH_START_SETTING, day).unwrap();
        }
        Db {
            conn,
            p,
            s,
            groceries,
        }
    }
    fn spend(&self, date: &str, what: &str, cents: i64) -> i64 {
        let tx = NewTransaction {
            profile_id: self.p,
            source_id: self.s,
            posted_on: d(date),
            description: what.into(),
            amount_cents: -cents,
            currency: "USD".into(),
            occurrence: 0,
            category_id: Some(self.groceries),
            import_id: None,
        };
        match transactions::insert(&self.conn, &tx).unwrap() {
            InsertOutcome::Inserted(id) => id,
            _ => panic!("duplicate"),
        }
    }
    fn run(&self, today: &str, baseline: bool) -> Vec<Notification> {
        producers::refresh(
            &self.conn,
            d(today),
            &format!("{today}T12:00:00Z"),
            baseline,
        )
        .unwrap()
    }
}

#[test]
fn a_cycle_is_named_by_the_month_it_starts_in() {
    assert_eq!(cycle::key(d("2026-11-20"), 15), "2026-11");
    assert_eq!(cycle::key(d("2026-11-15"), 15), "2026-11");
    assert_eq!(cycle::key(d("2026-11-14"), 15), "2026-10");
    assert_eq!(cycle::key(d("2027-01-03"), 15), "2026-12");
    assert_eq!(
        cycle::bounds(d("2026-11-20"), 15),
        (d("2026-11-15"), d("2026-12-14"))
    );
    assert_eq!(
        cycle::bounds(d("2026-03-27"), 28),
        (d("2026-02-28"), d("2026-03-27"))
    );
    assert_eq!(
        cycle::bounds(d("2024-02-29"), 1),
        (d("2024-02-01"), d("2024-02-29"))
    );
    for day in ["2026-01-01", "2026-02-28", "2026-12-31", "2024-02-29"] {
        assert_eq!(cycle::key(d(day), 1), day[..7]);
    }
}

#[test]
fn the_start_day_is_read_from_settings_1_to_28() {
    for (stored, want) in [
        (None, 1),
        (Some("15"), 15),
        (Some("28"), 28),
        (Some("29"), 1),
        (Some("0"), 1),
        (Some("x"), 1),
    ] {
        let db = Db::setup(stored);
        assert_eq!(cycle::start_day(&db.conn).unwrap(), want, "{stored:?}");
    }
}

#[test]
fn budget_status_counts_from_payday() {
    let db = Db::setup(Some("15"));
    db.spend("2026-11-10", "WHOLE FOODS 1", 30000); // the October cycle
    db.spend("2026-11-16", "WHOLE FOODS 2", 10000);
    let status = month_status(&db.conn, Some(db.p), d("2026-11-20")).unwrap();
    let g = status
        .iter()
        .find(|b| b.category_id == db.groceries)
        .unwrap();
    assert_eq!(g.spent_cents, 10000);
    // Day 6 of a 30-day cycle: 100 × 30 / 6.
    assert_eq!(g.projected_cents, 50000);
}

#[test]
fn budget_status_says_what_bills_charged_this_cycle() {
    let db = Db::setup(Some("15"));
    let bill = recurrings::create(
        &db.conn,
        &NewRecurring {
            name: "Box".into(),
            category_id: Some(db.groceries),
            match_kind: MatchKind::Merchant,
            pattern: "veggie box".into(),
            min_cents: 1000,
            max_cents: 9000,
            frequency: Cadence::Monthly,
            day_of_month: Some(17),
            also_matches: Vec::new(),
            paid_back_by: None,
            schedule: Default::default(),
        },
    )
    .unwrap();
    let early = db.spend("2026-10-17", "VEGGIE BOX", 4000);
    let now = db.spend("2026-11-17", "VEGGIE BOX", 4000);
    for id in [early, now] {
        db.conn
            .execute(
                "UPDATE transactions SET recurring_id = ?1 WHERE id = ?2",
                [bill, id],
            )
            .unwrap();
    }
    let status = month_status(&db.conn, Some(db.p), d("2026-11-20")).unwrap();
    let g = status
        .iter()
        .find(|b| b.category_id == db.groceries)
        .unwrap();
    assert_eq!(g.bill_cents, 4000);
}

#[test]
fn over_budget_counts_only_this_cycle() {
    let db = Db::setup(Some("15"));
    db.run("2026-11-01", true);
    db.spend("2026-11-10", "WHOLE FOODS 1", 30000); // the October cycle
    db.spend("2026-11-16", "WHOLE FOODS 2", 20000);
    assert!(
        db.run("2026-11-17", false)
            .iter()
            .all(|n| !n.key.starts_with("over:")),
        "$200 of $450 this cycle"
    );
    db.spend("2026-11-18", "WHOLE FOODS 3", 30000);
    let got: Vec<_> = db
        .run("2026-11-19", false)
        .into_iter()
        .filter(|n| n.key.starts_with("over:"))
        .collect();
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].key, format!("over:{}:2026-11", db.groceries));
    assert_eq!(got[0].body, "$500.00 of $450.00 spent in November");
}

#[test]
fn the_recap_comes_on_the_cycles_first_days_for_the_cycle_before() {
    let db = Db::setup(Some("15"));
    db.spend("2026-10-20", "WHOLE FOODS 1", 10000);
    db.spend("2026-11-10", "WHOLE FOODS 2", 20000);
    db.spend("2026-11-15", "WHOLE FOODS 3", 99900); // the November cycle: not in October's recap
    db.run("2026-10-30", true);
    assert!(
        db.run("2026-11-02", false)
            .iter()
            .all(|n| n.kind != Kind::MonthlyRecap),
        "Nov 2 is day 19 of the October cycle"
    );
    let got: Vec<_> = db
        .run("2026-11-16", false)
        .into_iter()
        .filter(|n| n.kind == Kind::MonthlyRecap)
        .collect();
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].key, "recap:2026-10");
    assert_eq!(got[0].title, "Your October recap");
    assert_eq!(
        got[0].body,
        "Spent $300.00 of $450.00 budgeted ($150.00 under). Top category: Groceries."
    );
}

#[test]
fn starting_on_the_1st_is_the_calendar_month() {
    let db = Db::setup(None);
    db.spend("2026-11-10", "WHOLE FOODS 1", 30000);
    db.spend("2026-11-16", "WHOLE FOODS 2", 10000);
    let status = month_status(&db.conn, Some(db.p), d("2026-11-20")).unwrap();
    assert_eq!(
        status
            .iter()
            .find(|b| b.category_id == db.groceries)
            .unwrap()
            .spent_cents,
        40000
    );
}
