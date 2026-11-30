//! Payment plans ("MONTHLY INSTALLMENTS (8 OF 12)"): each plan is its own bill, even when every plan on the card is
//! written the same way.

use chrono::{Datelike, NaiveDate};
use slaybudget_core::analytics::aggregate::add_months;
use slaybudget_core::analytics::recurring::Cadence;
use slaybudget_core::db::open_in_memory;
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::recurrings::{self, MatchKind, NewRecurring, SavedRecurring, Schedule};
use slaybudget_core::transactions::{self, InsertOutcome, NewTransaction};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

struct Db {
    conn: rusqlite::Connection,
    p: i64,
    s: i64,
}

fn setup() -> Db {
    let conn = open_in_memory().unwrap();
    let p = profiles::create(&conn, "Alex", None).unwrap();
    let s = profiles::find_or_create_source(&conn, p, "Apple Card", SourceKind::Csv).unwrap();
    // The first open saves detected bills once; these tests are about later imports.
    slaybudget_core::settings::set(&conn, "recurrings_seeded", "1").unwrap();
    Db { conn, p, s }
}

/// Month-end dates, as Apple Card posts installments.
fn month_end(first: NaiveDate, k: u32) -> NaiveDate {
    let m = add_months(first.with_day(1).unwrap(), k + 1);
    m.pred_opt().unwrap()
}

impl Db {
    fn add(&self, on: NaiveDate, description: &str, cents: i64) -> i64 {
        let tx = NewTransaction {
            profile_id: self.p,
            source_id: self.s,
            posted_on: on,
            description: description.into(),
            amount_cents: cents,
            currency: "USD".into(),
            occurrence: 0,
            category_id: None,
            import_id: None,
        };
        match transactions::insert(&self.conn, &tx).unwrap() {
            InsertOutcome::Inserted(id) => id,
            _ => panic!("duplicate"),
        }
    }
    /// Payments `from`..=`to` of a 12-month plan whose first payment is in `first`'s month.
    fn plan(&self, first: &str, from: u32, to: u32, cents: i64) -> Vec<i64> {
        (from..=to)
            .map(|n| {
                self.add(
                    month_end(d(first), n - 1),
                    &format!("MONTHLY INSTALLMENTS ({n} OF 12)"),
                    -cents,
                )
            })
            .collect()
    }
    fn bills(&self) -> Vec<SavedRecurring> {
        recurrings::list(&self.conn).unwrap()
    }
    fn link(&self, id: i64) -> Option<i64> {
        transactions::get(&self.conn, id).unwrap().recurring_id
    }
}

fn bill_of(db: &Db, charges: &[i64]) -> i64 {
    let first = db.link(charges[0]).expect("linked");
    assert!(
        charges.iter().all(|c| db.link(*c) == Some(first)),
        "one plan, one bill"
    );
    first
}

#[test]
fn two_plans_one_after_the_other_at_the_same_price_are_two_bills() {
    let db = setup();
    let old = db.plan("2024-01-31", 1, 12, 24_783);
    let new = db.plan("2025-03-31", 1, 8, 24_783);
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(db.bills().len(), 2);
    let (a, b) = (bill_of(&db, &old), bill_of(&db, &new));
    assert_ne!(a, b);
    let end = |id: i64| recurrings::get(&db.conn, id).unwrap().schedule.ends_on;
    assert_eq!(end(a), Some(d("2024-12-31")));
    assert_eq!(end(b), Some(d("2026-02-28")));
}

#[test]
fn two_plans_at_once_are_told_apart_by_amount() {
    let db = setup();
    let phone = db.plan("2026-03-31", 1, 8, 24_783);
    let watch = db.plan("2026-06-30", 1, 5, 3_325);
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(db.bills().len(), 2);
    assert_ne!(bill_of(&db, &phone), bill_of(&db, &watch));
}

#[test]
fn a_bill_holding_several_plans_keeps_the_latest_and_the_older_ones_get_their_own() {
    let db = setup();
    let old = db.plan("2024-01-31", 1, 12, 24_783);
    let new = db.plan("2025-03-31", 1, 8, 24_783);
    // As an earlier version left it: one bill with every plan's charges, named and filed by you.
    let id = recurrings::create(
        &db.conn,
        &NewRecurring {
            name: "iPhone".into(),
            category_id: None,
            match_kind: MatchKind::Merchant,
            pattern: slaybudget_core::categorize::merchant::extract_merchant(
                "MONTHLY INSTALLMENTS (1 OF 12)",
            ),
            min_cents: 15_000,
            max_cents: 35_000,
            frequency: Cadence::Monthly,
            day_of_month: None,
            also_matches: Vec::new(),
            paid_back_by: None,
            schedule: Schedule::default(),
        },
    )
    .unwrap();
    assert!(old.iter().chain(&new).all(|c| db.link(*c) == Some(id)));
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(bill_of(&db, &new), id, "your bill keeps the latest plan");
    assert_eq!(recurrings::get(&db.conn, id).unwrap().name, "iPhone");
    let older = bill_of(&db, &old);
    assert_ne!(older, id);
    assert_eq!(
        recurrings::get(&db.conn, older).unwrap().schedule.ends_on,
        Some(d("2024-12-31"))
    );
    // Running again changes nothing.
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(db.bills().len(), 2);
}

#[test]
fn a_bill_with_a_first_payment_doesnt_claim_charges_from_before_it() {
    let db = setup();
    let before = db.add(d("2026-08-01"), "GYM CLUB DUES", -5_000);
    let after = db.add(d("2026-10-01"), "GYM CLUB DUES", -5_000);
    let id = recurrings::create(
        &db.conn,
        &NewRecurring {
            name: "Gym".into(),
            category_id: None,
            match_kind: MatchKind::Contains,
            pattern: "gym club dues".into(),
            min_cents: 4_000,
            max_cents: 6_000,
            frequency: Cadence::Monthly,
            day_of_month: Some(1),
            also_matches: Vec::new(),
            paid_back_by: None,
            schedule: Schedule {
                first_due: Some(d("2026-10-01")),
                ..Schedule::default()
            },
        },
    )
    .unwrap();
    assert_eq!(db.link(after), Some(id));
    assert_eq!(db.link(before), None);
}

#[test]
fn opening_the_app_splits_a_bill_that_holds_several_plans() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("slaybudget.db");
    let (old, new, id) = {
        let conn = slaybudget_core::db::open_db(&path).unwrap();
        let db = Db {
            p: profiles::create(&conn, "Alex", None).unwrap(),
            s: 0,
            conn,
        };
        let db = Db {
            s: profiles::find_or_create_source(&db.conn, db.p, "Apple Card", SourceKind::Csv)
                .unwrap(),
            ..db
        };
        let old = db.plan("2024-01-31", 1, 12, 24_783);
        let new = db.plan("2025-03-31", 1, 8, 24_783);
        let id = recurrings::create(
            &db.conn,
            &NewRecurring {
                name: "Monthly Installments".into(),
                category_id: None,
                match_kind: MatchKind::Merchant,
                pattern: slaybudget_core::categorize::merchant::extract_merchant(
                    "MONTHLY INSTALLMENTS (1 OF 12)",
                ),
                min_cents: 15_000,
                max_cents: 35_000,
                frequency: Cadence::Monthly,
                day_of_month: None,
                also_matches: Vec::new(),
                paid_back_by: None,
                schedule: Schedule::default(),
            },
        )
        .unwrap();
        (old, new, id)
    };
    let conn = slaybudget_core::db::open_db(&path).unwrap();
    let link = |tx: i64| transactions::get(&conn, tx).unwrap().recurring_id;
    assert!(new.iter().all(|c| link(*c) == Some(id)));
    let older = link(old[0]).expect("the older plan has a bill");
    assert_ne!(older, id);
    assert!(old.iter().all(|c| link(*c) == Some(older)));
}

#[test]
fn the_last_payment_at_a_different_amount_and_a_count_that_jumps_ahead_stay_in_their_plan() {
    let db = setup();
    // 21..23 of 24 at $34.54, then the remainder: 24 of 24 at $30.73.
    let mut plan: Vec<i64> = (21..=23)
        .map(|n| {
            db.add(
                month_end(d("2024-11-30"), n - 21),
                &format!("MONTHLY INSTALLMENTS ({n} OF 24)"),
                -3_454,
            )
        })
        .collect();
    plan.push(db.add(d("2025-02-28"), "MONTHLY INSTALLMENTS (24 OF 24)", -3_073));
    // Paid ahead: 3 and 4 of 24, then 22 of 24 the next month.
    let ahead = [
        db.add(d("2026-01-31"), "MONTHLY INSTALLMENTS (3 OF 24)", -4_870),
        db.add(d("2026-02-28"), "MONTHLY INSTALLMENTS (4 OF 24)", -4_870),
        db.add(d("2026-03-31"), "MONTHLY INSTALLMENTS (22 OF 24)", -4_870),
    ];
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(db.bills().len(), 2);
    bill_of(&db, &plan);
    let b = bill_of(&db, &ahead);
    assert_eq!(
        recurrings::get(&db.conn, b).unwrap().schedule.ends_on,
        Some(d("2026-05-31")),
        "two more, month end"
    );
}

#[test]
fn a_plan_paid_at_month_end_ends_at_a_month_end() {
    assert_eq!(
        recurrings::plan_end(
            "MONTHLY INSTALLMENTS (4 OF 24)",
            d("2026-02-28"),
            Cadence::Monthly
        ),
        Some(d("2027-10-31"))
    );
    assert_eq!(
        recurrings::plan_end("PAYMENT 3 of 4", d("2026-10-15"), Cadence::Monthly),
        Some(d("2026-11-15"))
    );
}

#[test]
fn a_plan_split_across_bills_comes_back_together_on_the_bill_holding_most_and_the_emptied_one_goes()
{
    let db = setup();
    let mut plan: Vec<i64> = (21..=23)
        .map(|n| {
            db.add(
                month_end(d("2024-11-30"), n - 21),
                &format!("MONTHLY INSTALLMENTS ({n} OF 24)"),
                -3_454,
            )
        })
        .collect();
    let last = db.add(d("2025-02-28"), "MONTHLY INSTALLMENTS (24 OF 24)", -3_073);
    plan.push(last);
    let merchant =
        slaybudget_core::categorize::merchant::extract_merchant("MONTHLY INSTALLMENTS (1 OF 12)");
    let bill = |name: &str, cents: i64, first: &str, end: &str| NewRecurring {
        name: name.into(),
        category_id: None,
        match_kind: MatchKind::Merchant,
        pattern: merchant.clone(),
        min_cents: cents - 100,
        max_cents: cents + 100,
        frequency: Cadence::Monthly,
        day_of_month: None,
        also_matches: Vec::new(),
        paid_back_by: None,
        schedule: Schedule {
            first_due: Some(d(first)),
            ends_on: Some(d(end)),
            ..Schedule::default()
        },
    };
    // As the first version left it: the remainder on a bill of its own.
    let most =
        recurrings::create(&db.conn, &bill("Watch", 3_454, "2024-11-30", "2025-01-31")).unwrap();
    let lone = recurrings::create(
        &db.conn,
        &bill("Monthly Installments", 3_073, "2025-02-28", "2025-02-28"),
    )
    .unwrap();
    assert_eq!(db.link(last), Some(lone));
    // A plan you added by hand that hasn't started is never touched.
    let future =
        recurrings::create(&db.conn, &bill("Laptop", 9_000, "2027-01-31", "2027-12-31")).unwrap();
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(bill_of(&db, &plan), most);
    let ids: Vec<i64> = db.bills().iter().map(|b| b.id).collect();
    assert!(!ids.contains(&lone), "the emptied one goes");
    assert!(ids.contains(&future));
}
