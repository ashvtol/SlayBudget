//! set-aside: one-time bills, installments (an end date), a first payment date and a profile on a bill.

use chrono::NaiveDate;
use slaybudget_core::analytics::recurring::Cadence;
use slaybudget_core::db::{open_at_version, open_db, open_in_memory};
use slaybudget_core::notifications::config::Config;
use slaybudget_core::notifications::producers;
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::recurrings::{self, MatchKind, NewRecurring, Schedule};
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
    let s = profiles::find_or_create_source(&conn, p, "Checking", SourceKind::Csv).unwrap();
    Db { conn, p, s }
}

impl Db {
    fn add(&self, date: &str, description: &str, cents: i64) -> i64 {
        self.add_for(self.p, self.s, date, description, cents)
    }
    fn add_for(&self, p: i64, s: i64, date: &str, description: &str, cents: i64) -> i64 {
        let tx = NewTransaction {
            profile_id: p,
            source_id: s,
            posted_on: d(date),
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
    fn link(&self, id: i64) -> Option<i64> {
        transactions::get(&self.conn, id).unwrap().recurring_id
    }
}

fn irs() -> NewRecurring {
    NewRecurring {
        name: "IRS".into(),
        category_id: None,
        match_kind: MatchKind::Contains,
        pattern: "irs usataxpymt".into(),
        min_cents: 100_000,
        max_cents: 140_000,
        frequency: Cadence::Once,
        day_of_month: None,
        also_matches: Vec::new(),
        paid_back_by: None,
        schedule: Schedule {
            due_on: Some(d("2027-04-15")),
            save_from: Some(d("2026-11-01")),
            ..Schedule::default()
        },
    }
}

fn laptop() -> NewRecurring {
    NewRecurring {
        name: "Laptop".into(),
        category_id: None,
        match_kind: MatchKind::Contains,
        pattern: "affirm".into(),
        min_cents: 9_000,
        max_cents: 11_000,
        frequency: Cadence::Monthly,
        day_of_month: Some(1),
        also_matches: Vec::new(),
        paid_back_by: None,
        schedule: Schedule {
            first_due: Some(d("2026-12-01")),
            ends_on: Some(d("2027-11-01")),
            ..Schedule::default()
        },
    }
}

#[test]
fn a_once_bill_and_an_installment_keep_their_dates() {
    let db = setup();
    let id = recurrings::create(&db.conn, &irs()).unwrap();
    let saved = recurrings::get(&db.conn, id).unwrap();
    assert_eq!(saved.frequency, Cadence::Once);
    assert_eq!(saved.schedule.due_on, Some(d("2027-04-15")));
    assert_eq!(saved.schedule.save_from, Some(d("2026-11-01")));
    let id = recurrings::create(&db.conn, &laptop()).unwrap();
    let saved = recurrings::get(&db.conn, id).unwrap();
    assert_eq!(saved.frequency, Cadence::Monthly);
    assert_eq!(saved.schedule.first_due, Some(d("2026-12-01")));
    assert_eq!(saved.schedule.ends_on, Some(d("2027-11-01")));
}

#[test]
fn a_bill_keeps_its_profile_and_edits_keep_the_schedule() {
    let db = setup();
    let mut r = laptop();
    r.schedule.profile_id = Some(db.p);
    let id = recurrings::create(&db.conn, &r).unwrap();
    assert_eq!(
        recurrings::get(&db.conn, id).unwrap().schedule.profile_id,
        Some(db.p)
    );
    r.schedule.ends_on = Some(d("2028-11-01"));
    recurrings::update(&db.conn, id, &r).unwrap();
    assert_eq!(
        recurrings::get(&db.conn, id).unwrap().schedule.ends_on,
        Some(d("2028-11-01"))
    );
}

#[test]
fn test_17_a_once_bill_needs_a_due_date_and_an_end_cant_come_before_the_first_payment() {
    let db = setup();
    let mut r = irs();
    r.schedule.due_on = None;
    let err = recurrings::create(&db.conn, &r).unwrap_err().to_string();
    assert!(err.contains("a one-time bill needs a due date"), "{err}");
    let mut r = laptop();
    r.schedule.ends_on = Some(d("2026-11-01"));
    let err = recurrings::create(&db.conn, &r).unwrap_err().to_string();
    assert!(
        err.contains("the last payment can't be before the first"),
        "{err}"
    );
}

#[test]
fn test_20_the_match_name_is_required_for_once_and_installment_bills_too() {
    let db = setup();
    for mut r in [irs(), laptop()] {
        r.pattern = "  ".into();
        assert!(recurrings::create(&db.conn, &r).is_err());
    }
}

#[test]
fn test_11_an_older_database_is_backed_up_and_keeps_every_bill() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("slaybudget.db");
    {
        let conn = open_at_version(&path, 23).unwrap();
        conn.execute_batch(
            "INSERT INTO recurrings (id, name, match_kind, pattern, min_cents, max_cents, frequency, every_years)
             VALUES (1, 'Netflix', 'merchant', 'netflix.com', 1500, 2200, 'monthly', 1),
                    (2, 'Domain', 'merchant', 'namecheap', 3000, 4000, 'yearly', 2);",
        )
        .unwrap();
    }
    let conn = open_db(&path).unwrap();
    let bills = recurrings::list(&conn).unwrap();
    assert_eq!(bills.len(), 2);
    assert_eq!(bills[0].frequency, Cadence::Monthly);
    assert_eq!(bills[1].frequency, Cadence::Biennial);
    assert!(bills.iter().all(|b| b.schedule == Schedule::default()));
    let backups = std::fs::read_dir(dir.path())
        .unwrap()
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.contains("before-set-aside"))
        .count();
    assert_eq!(backups, 1);
}

fn view(
    db: &Db,
    id: i64,
    profile: Option<i64>,
) -> Option<slaybudget_core::analytics::recurring::Recurring> {
    recurrings::views(&db.conn, profile)
        .unwrap()
        .into_iter()
        .find(|v| v.saved.as_ref().is_some_and(|s| s.id == id))
}

#[test]
fn test_18_a_hand_added_bill_with_no_charges_steps_from_its_first_payment() {
    let db = setup();
    let id = recurrings::create(&db.conn, &laptop()).unwrap();
    assert_eq!(view(&db, id, None).unwrap().next_date, d("2026-12-01"));
}

#[test]
fn test_12_a_once_bill_with_no_charges_is_due_on_its_due_date() {
    let db = setup();
    let id = recurrings::create(&db.conn, &irs()).unwrap();
    let v = view(&db, id, None).unwrap();
    assert_eq!(v.next_date, d("2027-04-15"));
    assert_eq!(v.occurrences, 0);
}

#[test]
fn test_13_a_once_bill_claims_one_charge_near_its_due_date() {
    let db = setup();
    let early = db.add("2026-09-01", "IRS USATAXPYMT", -120_000); // before it starts saving
    let paid = db.add("2027-04-14", "IRS USATAXPYMT", -120_000);
    let again = db.add("2027-04-16", "IRS USATAXPYMT", -120_000);
    let id = recurrings::create(&db.conn, &irs()).unwrap();
    assert_eq!(db.link(paid), Some(id));
    assert_eq!(db.link(again), None);
    assert_eq!(db.link(early), None);
    // A later import doesn't add a second one either.
    let later = db.add("2027-04-18", "IRS USATAXPYMT", -120_000);
    recurrings::match_new(&db.conn, &[later]).unwrap();
    assert_eq!(db.link(later), None);
    let v = view(&db, id, None).unwrap();
    assert_eq!((v.occurrences, v.next_date), (1, d("2027-04-15")));
}

#[test]
fn test_13b_a_once_bill_paid_early_in_its_saving_months_is_claimed() {
    let db = setup();
    let id = recurrings::create(&db.conn, &irs()).unwrap();
    let paid = db.add("2027-02-02", "IRS USATAXPYMT", -120_000);
    recurrings::match_new(&db.conn, &[paid]).unwrap();
    assert_eq!(db.link(paid), Some(id));
}

#[test]
fn test_14_a_charge_two_days_after_the_end_is_the_bills_and_a_month_later_is_not() {
    let db = setup();
    let id = recurrings::create(&db.conn, &laptop()).unwrap();
    let last = db.add("2027-11-03", "AFFIRM INC PAYMENT", -10_000);
    let after = db.add("2027-12-01", "AFFIRM INC PAYMENT", -10_000);
    recurrings::match_new(&db.conn, &[last, after]).unwrap();
    assert_eq!(db.link(last), Some(id));
    assert_eq!(db.link(after), None);
    // Moving the end date later claims it again.
    let mut r = laptop();
    r.schedule.ends_on = Some(d("2027-12-01"));
    recurrings::update(&db.conn, id, &r).unwrap();
    assert_eq!(db.link(after), Some(id));
}

#[test]
fn test_19_a_bill_with_no_charges_shows_for_its_own_profile_and_in_the_combined_view() {
    let db = setup();
    let sam = profiles::create(&db.conn, "Sam", None).unwrap();
    let mut r = laptop();
    r.schedule.profile_id = Some(db.p);
    let id = recurrings::create(&db.conn, &r).unwrap();
    assert!(view(&db, id, Some(db.p)).is_some());
    assert!(view(&db, id, None).is_some());
    assert!(view(&db, id, Some(sam)).is_none());
    // With no profile, today's rule: a profile sees only bills it pays.
    let other = recurrings::create(&db.conn, &irs()).unwrap();
    assert!(view(&db, other, Some(db.p)).is_none());
    assert!(view(&db, other, None).is_some());
}

#[test]
fn the_view_has_the_charge_before_the_last_and_the_latest_credit() {
    let db = setup();
    let mut r = laptop();
    r.name = "Walmart+".into();
    r.pattern = "walmart plus".into();
    r.schedule = Schedule::default();
    r.min_cents = 1000;
    r.max_cents = 1500;
    r.day_of_month = Some(10);
    r.paid_back_by = Some(vec!["platinum walmart credit".into()]);
    db.add("2026-09-10", "WALMART PLUS", -1295);
    db.add("2026-10-10", "WALMART PLUS", -1295);
    db.add("2026-10-12", "AMEX PLATINUM WALMART CREDIT", 1295);
    db.add("2026-10-30", "AMEX PLATINUM WALMART CREDIT", 900); // too far from the charge
    let id = recurrings::create(&db.conn, &r).unwrap();
    let v = view(&db, id, None).unwrap();
    assert_eq!(v.previous_date, Some(d("2026-09-10")));
    assert_eq!(v.credit_cents, 1295);
    let once = recurrings::create(&db.conn, &irs()).unwrap();
    let v = view(&db, once, None).unwrap();
    assert_eq!((v.previous_date, v.credit_cents), (None, 0));
}

#[test]
fn ended_and_paid_once_bills_dont_notify_as_upcoming() {
    let db = setup();
    let id = recurrings::create(&db.conn, &irs()).unwrap();
    db.add("2027-04-10", "IRS USATAXPYMT", -120_000);
    recurrings::link_unlinked(&db.conn).unwrap();
    let mut r = laptop();
    r.schedule.ends_on = Some(d("2027-03-01"));
    r.schedule.first_due = Some(d("2027-03-01"));
    let ended = recurrings::create(&db.conn, &r).unwrap();
    db.add("2027-03-01", "AFFIRM INC PAYMENT", -10_000);
    recurrings::link_unlinked(&db.conn).unwrap();
    let out = producers::candidates(&db.conn, &Config::default(), d("2027-04-13")).unwrap();
    for bill in [id, ended] {
        assert!(
            !out.iter()
                .any(|n| n.key.starts_with(&format!("bill:{bill}:"))
                    || n.key.starts_with(&format!("missed:{bill}:"))),
            "{:?}",
            out.iter().map(|n| &n.key).collect::<Vec<_>>()
        );
    }
}

/// Test 21: the shared fixture, which the memory IPC runs too (src/lib/set-aside-fixture.test.ts).
#[test]
fn test_21_the_shared_fixture_gives_the_same_bills_as_the_memory_ipc() {
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/set_aside_bills.json")).unwrap();
    let db = setup();
    let sam = profiles::create(&db.conn, "Sam", None).unwrap();
    let sam_source =
        profiles::find_or_create_source(&db.conn, sam, "Card", SourceKind::Csv).unwrap();
    let profile = |n: i64| if n == 2 { sam } else { db.p };
    let mut ids = Vec::new();
    for t in fixture["transactions"].as_array().unwrap() {
        let p = t["profile"].as_i64().unwrap();
        let s = if p == 2 { sam_source } else { db.s };
        ids.push(db.add_for(
            profile(p),
            s,
            t["postedOn"].as_str().unwrap(),
            t["description"].as_str().unwrap(),
            t["amountCents"].as_i64().unwrap(),
        ));
    }
    for bill in fixture["bills"].as_array().unwrap() {
        let mut rule = bill["rule"].clone();
        if let Some(p) = rule["profileId"].as_i64() {
            rule["profileId"] = profile(p).into();
        }
        let rule: NewRecurring = serde_json::from_value(rule).unwrap();
        let name = rule.name.clone();
        let id = recurrings::create(&db.conn, &rule).unwrap();
        let e = &bill["expect"];
        let linked: Vec<i64> = ids
            .iter()
            .enumerate()
            .filter(|(_, tx)| db.link(**tx) == Some(id))
            .map(|(i, _)| i as i64 + 1)
            .collect();
        let want: Vec<i64> = e["linked"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_i64().unwrap())
            .collect();
        assert_eq!(linked, want, "{name}: linked");
        let v = view(&db, id, None).unwrap();
        assert_eq!(
            v.next_date.to_string(),
            e["nextDate"].as_str().unwrap(),
            "{name}: next date"
        );
        assert_eq!(
            v.occurrences as i64,
            e["occurrences"].as_i64().unwrap(),
            "{name}"
        );
        assert_eq!(
            v.previous_date.map(|d| d.to_string()),
            e["previousDate"].as_str().map(String::from),
            "{name}"
        );
        assert_eq!(
            v.credit_cents,
            e["creditCents"].as_i64().unwrap(),
            "{name}: credit"
        );
        for p in e["shownFor"].as_array().unwrap() {
            assert!(
                view(&db, id, p.as_i64().map(profile)).is_some(),
                "{name}: shown for {p}"
            );
        }
        for p in e["hiddenFor"].as_array().unwrap() {
            assert!(
                view(&db, id, p.as_i64().map(profile)).is_none(),
                "{name}: hidden for {p}"
            );
        }
    }
}

#[test]
fn a_once_bill_with_no_start_saving_date_saves_from_the_day_its_added_and_keeps_it() {
    let db = setup();
    let mut r = irs();
    r.schedule.save_from = None;
    let id = recurrings::create(&db.conn, &r).unwrap();
    let saved = recurrings::get(&db.conn, id).unwrap();
    let added = NaiveDate::parse_from_str(&saved.created_on, "%Y-%m-%d").unwrap();
    assert_eq!(saved.schedule.save_from, Some(added));
    // Editing it with the field still blank keeps that date.
    recurrings::update(&db.conn, id, &r).unwrap();
    assert_eq!(
        recurrings::get(&db.conn, id).unwrap().schedule.save_from,
        Some(added)
    );
}

#[test]
fn saving_cant_start_after_the_due_date() {
    let db = setup();
    let mut r = irs();
    r.schedule.save_from = Some(d("2027-05-01"));
    let err = recurrings::create(&db.conn, &r).unwrap_err().to_string();
    assert!(
        err.contains("saving can't start after the due date"),
        "{err}"
    );
}

#[test]
fn a_bill_whose_charges_are_all_another_profiles_isnt_shown_as_not_charged_yet() {
    let db = setup();
    let sam = profiles::create(&db.conn, "Sam", None).unwrap();
    let sam_card = profiles::find_or_create_source(&db.conn, sam, "Card", SourceKind::Csv).unwrap();
    db.add_for(sam, sam_card, "2026-12-01", "AFFIRM INC PAYMENT", -10_000);
    let mut r = laptop();
    r.schedule.profile_id = Some(db.p);
    let id = recurrings::create(&db.conn, &r).unwrap();
    assert!(view(&db, id, Some(db.p)).is_none());
    assert!(view(&db, id, Some(sam)).is_some());
}

#[test]
fn a_paid_one_time_bill_never_asks_new_price_and_keeps_one_charge() {
    use slaybudget_core::price_changes;
    let db = setup();
    let paid = db.add("2027-04-10", "IRS USATAXPYMT", -120_000);
    let id = recurrings::create(&db.conn, &irs()).unwrap();
    assert_eq!(db.link(paid), Some(id));
    let extra = db.add("2027-04-14", "IRS USATAXPYMT", -150_000);
    price_changes::detect(&db.conn).unwrap();
    assert!(price_changes::open_checks(&db.conn).unwrap().is_empty());
    assert_eq!(db.link(extra), None);
}

#[test]
fn before_its_payment_new_price_makes_that_charge_a_one_time_bills_one_payment() {
    use slaybudget_core::price_changes::{self, Answer};
    let db = setup();
    let id = recurrings::create(&db.conn, &irs()).unwrap();
    let pay = db.add("2027-04-10", "IRS USATAXPYMT", -150_000);
    price_changes::detect(&db.conn).unwrap();
    let check = price_changes::open_checks(&db.conn)
        .unwrap()
        .pop()
        .expect("asks");
    price_changes::answer(&db.conn, check.id, Answer::NewPrice).unwrap();
    assert_eq!(db.link(pay), Some(id));
    let bill = recurrings::get(&db.conn, id).unwrap();
    assert_eq!((bill.frequency, bill.day_of_month), (Cadence::Once, None));
    let another = db.add("2027-04-12", "IRS USATAXPYMT", -150_000);
    recurrings::match_new(&db.conn, &[another]).unwrap();
    price_changes::detect(&db.conn).unwrap();
    assert_eq!(db.link(another), None);
    assert!(price_changes::open_checks(&db.conn).unwrap().is_empty());
}

fn apple_installments() -> NewRecurring {
    NewRecurring {
        name: "Apple Card installments".into(),
        category_id: None,
        match_kind: MatchKind::Contains,
        pattern: "monthly installments".into(),
        min_cents: 20_000,
        max_cents: 30_000,
        frequency: Cadence::Monthly,
        day_of_month: None,
        also_matches: Vec::new(),
        paid_back_by: None,
        schedule: Schedule::default(),
    }
}

#[test]
fn a_plan_says_where_it_is_n_of_m_and_the_bill_ends_with_its_last_payment() {
    let db = setup();
    db.add("2026-09-30", "MONTHLY INSTALLMENTS (7 OF 12)", -24_783);
    db.add("2026-10-31", "MONTHLY INSTALLMENTS (8 OF 12)", -24_783);
    let id = recurrings::create(&db.conn, &apple_installments()).unwrap();
    // 8 of 12 on Oct 31: four more, the last on Feb 28 (month end).
    assert_eq!(
        recurrings::get(&db.conn, id).unwrap().schedule.ends_on,
        Some(d("2027-02-28"))
    );
    // The statement name is the same merchant each month, so it's found as one bill.
    let m = |s: &str| slaybudget_core::categorize::merchant::extract_merchant(s);
    assert_eq!(
        m("MONTHLY INSTALLMENTS (7 OF 12)"),
        m("MONTHLY INSTALLMENTS (8 OF 12)")
    );
}

#[test]
fn a_later_charge_fills_the_end_date_of_a_bill_saved_before_it_said_n_of_m() {
    let db = setup();
    let id = recurrings::create(&db.conn, &apple_installments()).unwrap();
    assert_eq!(
        recurrings::get(&db.conn, id).unwrap().schedule.ends_on,
        None
    );
    db.add("2026-11-30", "MONTHLY INSTALLMENTS (9 OF 12)", -24_783);
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(
        recurrings::get(&db.conn, id).unwrap().schedule.ends_on,
        Some(d("2027-02-28"))
    );
}

#[test]
fn an_end_date_you_set_is_kept_and_ordinary_numbers_are_not_a_plan() {
    let db = setup();
    db.add("2026-10-31", "MONTHLY INSTALLMENTS (8 OF 12)", -24_783);
    let mut r = apple_installments();
    r.schedule.ends_on = Some(d("2027-06-30"));
    let id = recurrings::create(&db.conn, &r).unwrap();
    assert_eq!(
        recurrings::get(&db.conn, id).unwrap().schedule.ends_on,
        Some(d("2027-06-30"))
    );
    for text in [
        "STORE 12 OF MAIN ST",
        "SPOTIFY P1234 OF 5678",
        "PLAN (13 OF 12)",
    ] {
        assert_eq!(
            recurrings::plan_end(text, d("2026-10-31"), Cadence::Monthly),
            None,
            "{text}"
        );
    }
    assert_eq!(
        recurrings::plan_end("PAYMENT 3 of 4", d("2026-10-31"), Cadence::Monthly),
        Some(d("2026-11-30"))
    );
}

fn plan_bills(db: &Db) -> Vec<slaybudget_core::recurrings::SavedRecurring> {
    recurrings::list(&db.conn)
        .unwrap()
        .into_iter()
        .filter(|b| b.schedule.ends_on.is_some())
        .collect()
}

#[test]
fn a_charge_that_says_n_of_m_becomes_a_bill_on_its_own_with_its_end_date() {
    let db = setup();
    // The first database open saves detected bills once; a later import is what this is about.
    slaybudget_core::settings::set(&db.conn, "recurrings_seeded", "1").unwrap();
    let tx = db.add("2026-10-31", "MONTHLY INSTALLMENTS (8 OF 12)", -24_783);
    db.add("2026-10-12", "STORE 12 OF MAIN ST", -2_000);
    recurrings::after_import(&db.conn).unwrap();
    let bills = plan_bills(&db);
    assert_eq!(bills.len(), 1, "one plan, nothing for ordinary numbers");
    let b = &bills[0];
    assert_eq!(
        (b.frequency, b.schedule.ends_on, b.day_of_month),
        (Cadence::Monthly, Some(d("2027-02-28")), Some(31))
    );
    assert_eq!(db.link(tx), Some(b.id));
    // A second import doesn't make another.
    db.add("2026-11-30", "MONTHLY INSTALLMENTS (9 OF 12)", -24_783);
    recurrings::after_import(&db.conn).unwrap();
    assert_eq!(recurrings::list(&db.conn).unwrap().len(), 1);
}

#[test]
fn a_plan_you_dismissed_or_already_have_is_left_alone() {
    let db = setup();
    slaybudget_core::settings::set(&db.conn, "recurrings_seeded", "1").unwrap();
    db.add("2026-10-31", "MONTHLY INSTALLMENTS (8 OF 12)", -24_783);
    let merchant =
        slaybudget_core::categorize::merchant::extract_merchant("MONTHLY INSTALLMENTS (8 OF 12)");
    recurrings::dismiss(&db.conn, &merchant).unwrap();
    recurrings::after_import(&db.conn).unwrap();
    assert!(recurrings::list(&db.conn).unwrap().is_empty());
}
