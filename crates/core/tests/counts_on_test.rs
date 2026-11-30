//! A bill paid a few days before or after the month it's for (rent due on the 1st, paid on the 31st) counts in the
//! month of the due date it pays: in Recurrings, Cash flow, Categories and budgets alike.

use chrono::NaiveDate;
use slaybudget_core::analytics::aggregate::{category_totals, monthly_totals, DateRange};
use slaybudget_core::analytics::recurring::Cadence;
use slaybudget_core::db::open_in_memory;
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::recurrings::{self, MatchKind, NewRecurring};
use slaybudget_core::transactions::{self, InsertOutcome, NewTransaction};
use slaybudget_core::upkeep;

struct Db {
    conn: rusqlite::Connection,
    p: i64,
    s: i64,
}

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

fn setup() -> Db {
    let conn = open_in_memory().unwrap();
    let p = profiles::create(&conn, "Alex", None).unwrap();
    let s = profiles::find_or_create_source(&conn, p, "Checking", SourceKind::Csv).unwrap();
    Db { conn, p, s }
}

impl Db {
    fn add(&self, date: &str, description: &str, cents: i64) -> i64 {
        let tx = NewTransaction {
            profile_id: self.p,
            source_id: self.s,
            posted_on: d(date),
            description: description.into(),
            amount_cents: cents,
            currency: "USD".into(),
            occurrence: 0,
            category_id: None,
            import_id: None,
        };
        let InsertOutcome::Inserted(id) = transactions::insert(&self.conn, &tx).unwrap() else {
            panic!("duplicate")
        };
        id
    }
    fn rent(&self, day: Option<u32>) -> i64 {
        recurrings::create(
            &self.conn,
            &NewRecurring {
                name: "Rent".into(),
                category_id: None,
                match_kind: MatchKind::Contains,
                pattern: "rent llc".into(),
                min_cents: 160000,
                max_cents: 175000,
                frequency: Cadence::Monthly,
                day_of_month: day,
                also_matches: Vec::new(),
                paid_back_by: None,
                schedule: Default::default(),
            },
        )
        .unwrap()
    }
    fn counts_on(&self, id: i64) -> Option<NaiveDate> {
        transactions::get(&self.conn, id).unwrap().counts_on
    }
    fn link(&self, tx: i64, bill: i64) {
        self.conn
            .execute(
                "UPDATE transactions SET recurring_id = ?1 WHERE id = ?2",
                [bill, tx],
            )
            .unwrap();
    }
}

#[test]
fn rent_paid_a_day_early_or_late_counts_in_the_month_it_is_for() {
    let db = setup();
    let aug = db.add("2026-08-01", "RENT LLC ACH", -167500);
    let sep = db.add("2026-08-31", "RENT LLC ACH", -167500); // a day early
    let oct = db.add("2026-10-02", "RENT LLC ACH", -167500); // a day late, same month
    let nov = db.add("2026-10-31", "RENT LLC ACH", -167500);
    let jan = db.add("2026-12-31", "RENT LLC ACH", -167500); // across the year
    let bill = db.rent(Some(1));
    for t in [aug, sep, oct, nov, jan] {
        db.link(t, bill);
    }
    upkeep::after_change(&db.conn).unwrap();
    assert_eq!(db.counts_on(aug), None, "already in its month");
    assert_eq!(db.counts_on(sep), Some(d("2026-09-01")));
    assert_eq!(db.counts_on(oct), None);
    assert_eq!(db.counts_on(nov), Some(d("2026-11-01")));
    assert_eq!(db.counts_on(jan), Some(d("2027-01-01")));
    // The date you see stays the real one.
    assert_eq!(
        transactions::get(&db.conn, nov).unwrap().posted_on,
        d("2026-10-31")
    );
}

#[test]
fn a_due_day_past_the_end_of_a_short_month_uses_its_last_day() {
    let db = setup();
    // Due on the 30th; February has no 30th, so it's due Feb 28, and a Mar 1 payment is a day late for February.
    let late = db.add("2026-03-01", "RENT LLC ACH", -167500);
    let bill = db.rent(Some(30));
    db.link(late, bill);
    upkeep::after_change(&db.conn).unwrap();
    assert_eq!(db.counts_on(late), Some(d("2026-02-28")));
}

#[test]
fn more_than_7_days_from_a_due_date_keeps_its_own_date() {
    let db = setup();
    let early = db.add("2026-10-24", "RENT LLC ACH", -167500); // 8 days before Nov 1
    let bill = db.rent(Some(1));
    db.link(early, bill);
    upkeep::after_change(&db.conn).unwrap();
    assert_eq!(db.counts_on(early), None);
}

#[test]
fn a_bill_without_a_due_day_or_a_charge_without_a_bill_keeps_its_own_date() {
    let db = setup();
    let any_day = db.add("2026-10-31", "RENT LLC ACH", -167500);
    let bill = db.rent(None);
    db.link(any_day, bill);
    let loose = db.add("2026-09-30", "SOMETHING ELSE", -167500);
    upkeep::after_change(&db.conn).unwrap();
    assert_eq!(db.counts_on(any_day), None);
    assert_eq!(db.counts_on(loose), None);
}

#[test]
fn unlinking_a_charge_or_changing_the_due_day_updates_it() {
    let db = setup();
    let a = db.add("2026-10-31", "RENT LLC ACH", -167500);
    let b = db.add("2026-11-30", "RENT LLC ACH", -167500);
    let bill = db.rent(Some(1));
    db.link(a, bill);
    db.link(b, bill);
    upkeep::after_change(&db.conn).unwrap();
    assert_eq!(db.counts_on(a), Some(d("2026-11-01")));
    recurrings::unlink(&db.conn, a).unwrap();
    // Now due on the 28th: Nov 30 is two days late for November, in November.
    db.conn
        .execute(
            "UPDATE recurrings SET day_of_month = 28 WHERE id = ?1",
            [bill],
        )
        .unwrap();
    upkeep::after_change(&db.conn).unwrap();
    assert_eq!(db.counts_on(a), None);
    assert_eq!(db.counts_on(b), None);
}

#[test]
fn monthly_totals_and_category_totals_count_it_in_the_month_it_is_for() {
    let db = setup();
    let mut ids = Vec::new();
    // Paid on the 31st some months and the 1st others: one rent a month, not two then none.
    for day in [
        "2026-07-31",
        "2026-09-01",
        "2026-09-30",
        "2026-10-31",
        "2026-12-01",
    ] {
        ids.push(db.add(day, "RENT LLC ACH", -167500));
    }
    let bill = db.rent(Some(1));
    for t in &ids {
        db.link(*t, bill);
    }
    upkeep::after_change(&db.conn).unwrap();
    let months: Vec<(String, i64)> = monthly_totals(
        &db.conn,
        Some(db.p),
        DateRange {
            from: None,
            to: None,
        },
    )
    .unwrap()
    .into_iter()
    .map(|m| (m.month, m.expense_cents))
    .collect();
    assert_eq!(
        months,
        vec![
            ("2026-08".into(), 167500),
            ("2026-09".into(), 167500),
            ("2026-10".into(), 167500),
            ("2026-11".into(), 167500),
            ("2026-12".into(), 167500),
        ]
    );
    // November, by its own dates: the Oct 31 payment is in, the Dec 1 one isn't... it's December's.
    let nov = DateRange {
        from: Some(d("2026-11-01")),
        to: Some(d("2026-11-30")),
    };
    let total: i64 = category_totals(&db.conn, Some(db.p), nov)
        .unwrap()
        .iter()
        .map(|c| c.total_cents)
        .sum();
    assert_eq!(total, 167500);
}

#[test]
fn opening_the_app_and_importing_keep_it_current() {
    let db = setup();
    db.rent(Some(1));
    let csv = "Date,Description,Amount\n10/01/2026,RENT LLC ACH,-1675.00\n10/31/2026,RENT LLC ACH,-1675.00\n";
    slaybudget_core::import::pipeline::import_csv(&db.conn, db.p, "Checking/oct.csv", csv).unwrap();
    let rows = transactions::list(
        &db.conn,
        &transactions::TransactionFilter {
            profile_id: Some(db.p),
            ..Default::default()
        },
    )
    .unwrap();
    let late = rows
        .iter()
        .find(|t| t.posted_on == d("2026-10-31"))
        .unwrap();
    assert!(late.recurring_id.is_some(), "linked to Rent");
    assert_eq!(late.counts_on, Some(d("2026-11-01")));
}

#[test]
fn money_habits_count_it_in_the_month_it_is_for_too() {
    let db = setup();
    let mut ids = Vec::new();
    for day in ["2026-07-31", "2026-09-01", "2026-09-30", "2026-10-31"] {
        ids.push(db.add(day, "RENT LLC ACH", -167500));
    }
    let bill = db.rent(Some(1));
    for t in &ids {
        db.link(*t, bill);
    }
    upkeep::after_change(&db.conn).unwrap();
    let habits = slaybudget_core::habits::money_habits(&db.conn, Some(db.p), "2026-11-20").unwrap();
    let spend: Vec<(String, i64)> = habits
        .months
        .iter()
        .filter(|m| m.spend_cents > 0)
        .map(|m| (m.month.clone(), m.spend_cents))
        .collect();
    assert_eq!(
        spend,
        vec![
            ("2026-08".into(), 167500),
            ("2026-09".into(), 167500),
            ("2026-10".into(), 167500),
            ("2026-11".into(), 167500),
        ]
    );
}
