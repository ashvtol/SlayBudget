use chrono::NaiveDate;
use slaybudget_core::categories;
use slaybudget_core::categorize::learning;
use slaybudget_core::categorize::recategorize::{self, Target};
use slaybudget_core::db::open_in_memory;
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::transactions::{
    self, InsertOutcome, NewTransaction, SplitPart, TransactionPatch,
};

struct Db {
    conn: rusqlite::Connection,
    p: i64,
    s: i64,
}

fn setup() -> Db {
    let conn = open_in_memory().unwrap();
    let p = profiles::create(&conn, "Alex", None).unwrap();
    let s = profiles::find_or_create_source(&conn, p, "Amex", SourceKind::Csv).unwrap();
    Db { conn, p, s }
}

fn cat(conn: &rusqlite::Connection, legacy: &str) -> i64 {
    categories::find_by_legacy_name(conn, legacy)
        .unwrap()
        .unwrap()
        .id
}

impl Db {
    fn add(&self, day: u32, description: &str, cents: i64, category: Option<i64>) -> i64 {
        let tx = NewTransaction {
            profile_id: self.p,
            source_id: self.s,
            posted_on: NaiveDate::from_ymd_opt(2026, 5, day).unwrap(),
            description: description.into(),
            amount_cents: cents,
            currency: "USD".into(),
            occurrence: 0,
            category_id: category,
            import_id: None,
        };
        match transactions::insert(&self.conn, &tx).unwrap() {
            InsertOutcome::Inserted(id) => id,
            _ => panic!("duplicate"),
        }
    }
    fn other(&self) -> i64 {
        cat(&self.conn, "Other")
    }
}

fn ids(matches: &[recategorize::Match]) -> Vec<i64> {
    matches.iter().map(|m| m.transaction.id).collect()
}

#[test]
fn exact_target_lists_same_merchant_newest_first() {
    let db = setup();
    let other = db.other();
    let tolls = cat(&db.conn, "Transportation - Tolls");
    let a = db.add(1, "WSDOT-GOODTOGO 1111", -425, Some(other));
    let b = db.add(9, "WSDOT GOODTOGO 2222", -425, Some(other));
    db.add(5, "SAFEWAY 12", -900, Some(other));
    let m =
        recategorize::preview(&db.conn, &Target::Merchant("wsdot goodtogo".into()), tolls).unwrap();
    assert_eq!(ids(&m), vec![b, a]);
    assert!(m.iter().all(|x| !x.similar && !x.locked));
}

#[test]
fn similar_merchants_are_flagged() {
    let db = setup();
    let subs = cat(&db.conn, "Subscriptions");
    let exact = db.add(1, "NETFLIX", -1599, Some(db.other()));
    let near = db.add(2, "NETFLEX", -1599, Some(db.other()));
    db.add(3, "SPOTIFY", -999, Some(db.other()));
    let m = recategorize::preview(&db.conn, &Target::Merchant("netflix".into()), subs).unwrap();
    assert_eq!(m.len(), 2);
    assert!(
        !m.iter()
            .find(|x| x.transaction.id == exact)
            .unwrap()
            .similar
    );
    assert!(m.iter().find(|x| x.transaction.id == near).unwrap().similar);
}

#[test]
fn a_payment_app_name_previews_exactly_its_rows_never_similar_ones() {
    let db = setup();
    let rent = cat(&db.conn, "Housing & Utilities");
    let same = db.add(1, "WISE US INC TRANSFER", -167500, Some(db.other()));
    let again = db.add(2, "WISE US INC REFUND", -4000, Some(db.other()));
    db.add(3, "WISE COFFEE ROASTERS", -1200, Some(db.other())); // a similar name: left out
    let key = slaybudget_core::categorize::extract_merchant("WISE US INC TRANSFER");
    let m = recategorize::preview(&db.conn, &Target::Merchant(key), rent).unwrap();
    let mut ids: Vec<i64> = m.iter().map(|x| x.transaction.id).collect();
    ids.sort();
    assert_eq!(ids, vec![same, again]);
    assert!(m.iter().all(|x| !x.similar));
}

#[test]
fn short_contains_matches_nothing() {
    let db = setup();
    let tolls = cat(&db.conn, "Transportation - Tolls");
    db.add(1, "WS TOLL", -425, Some(db.other()));
    assert!(
        recategorize::preview(&db.conn, &Target::Contains("ws".into()), tolls)
            .unwrap()
            .is_empty()
    );
    assert!(
        recategorize::preview(&db.conn, &Target::Contains(" w- ".into()), tolls)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn contains_matches_varying_names() {
    let db = setup();
    let tolls = cat(&db.conn, "Transportation - Tolls");
    let a = db.add(1, "WSDOT-GOODTOGO 1111", -425, Some(db.other()));
    let b = db.add(2, "PAY WSDOT*GOODTOGO#88 SEATTLE", -910, Some(db.other()));
    db.add(3, "WSDOT FERRIES", -1800, Some(db.other()));
    let m =
        recategorize::preview(&db.conn, &Target::Contains("WSDOT Goodtogo".into()), tolls).unwrap();
    assert_eq!(ids(&m), vec![b, a]);
}

#[test]
fn preview_skips_rows_already_in_target() {
    let db = setup();
    let tolls = cat(&db.conn, "Transportation - Tolls");
    db.add(1, "WSDOT GOODTOGO 1", -425, Some(tolls));
    let b = db.add(2, "WSDOT GOODTOGO 2", -425, Some(db.other()));
    let m =
        recategorize::preview(&db.conn, &Target::Merchant("wsdot goodtogo".into()), tolls).unwrap();
    assert_eq!(ids(&m), vec![b]);
}

#[test]
fn preview_ignores_split_children() {
    let db = setup();
    let groceries = cat(&db.conn, "Groceries");
    let parent = db.add(1, "COSTCO WHSE 12", -10000, Some(db.other()));
    transactions::split(
        &db.conn,
        parent,
        &[
            SplitPart {
                amount_cents: -6000,
                category_id: None,
                description: None,
            },
            SplitPart {
                amount_cents: -4000,
                category_id: None,
                description: None,
            },
        ],
    )
    .unwrap();
    let m = recategorize::preview(&db.conn, &Target::Merchant("costco whse".into()), groceries)
        .unwrap();
    assert_eq!(ids(&m), vec![parent]);
    let groups = recategorize::other_groups(&db.conn).unwrap();
    assert_eq!(groups.iter().map(|g| g.count).sum::<i64>(), 1);
}

#[test]
fn locked_rows_are_flagged_and_apply_skips_them() {
    let db = setup();
    let tolls = cat(&db.conn, "Transportation - Tolls");
    let free = db.add(1, "WSDOT GOODTOGO 1", -425, Some(db.other()));
    let locked = db.add(2, "WSDOT GOODTOGO 2", -425, Some(db.other()));
    transactions::update(
        &db.conn,
        locked,
        &TransactionPatch {
            category_locked: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    let m =
        recategorize::preview(&db.conn, &Target::Merchant("wsdot goodtogo".into()), tolls).unwrap();
    assert!(
        m.iter()
            .find(|x| x.transaction.id == locked)
            .unwrap()
            .locked
    );
    assert!(!m.iter().find(|x| x.transaction.id == free).unwrap().locked);
    assert_eq!(
        recategorize::apply(&db.conn, &[free, locked], tolls).unwrap(),
        1
    );
    assert_eq!(
        transactions::get(&db.conn, locked).unwrap().category_id,
        Some(db.other())
    );
}

#[test]
fn apply_marks_reviewed_and_counts() {
    let db = setup();
    let tolls = cat(&db.conn, "Transportation - Tolls");
    let a = db.add(1, "WSDOT GOODTOGO 1", -425, Some(db.other()));
    let b = db.add(2, "WSDOT GOODTOGO 2", -425, None);
    assert_eq!(recategorize::apply(&db.conn, &[a, b], tolls).unwrap(), 2);
    for id in [a, b] {
        let t = transactions::get(&db.conn, id).unwrap();
        assert_eq!(t.category_id, Some(tolls));
        assert!(t.reviewed);
    }
}

#[test]
fn set_one_learns_merchant() {
    let db = setup();
    let tolls = cat(&db.conn, "Transportation - Tolls");
    let rent = cat(&db.conn, "Housing & Utilities");
    let a = db.add(1, "WSDOT GOODTOGO 1", -425, Some(db.other()));
    let v = db.add(2, "VENMO PAYMENT 1234567", -50000, Some(db.other()));
    recategorize::set_one(&db.conn, a, tolls).unwrap();
    recategorize::set_one(&db.conn, v, rent).unwrap();
    let t = transactions::get(&db.conn, a).unwrap();
    assert_eq!((t.category_id, t.reviewed), (Some(tolls), true));
    assert_eq!(
        transactions::get(&db.conn, v).unwrap().category_id,
        Some(rent)
    );
    let learned = learning::list(&db.conn).unwrap();
    assert_eq!(learned.len(), 1);
    assert_eq!(
        (learned[0].merchant.as_str(), learned[0].category_id),
        ("wsdot goodtogo", tolls)
    );
}

#[test]
fn other_groups_counts_other_and_uncategorized() {
    let db = setup();
    let groceries = cat(&db.conn, "Groceries");
    db.add(1, "WSDOT GOODTOGO 1", -425, Some(db.other()));
    db.add(2, "WSDOT GOODTOGO 2", -500, None);
    db.add(3, "GEICO AUTO", -12000, Some(db.other()));
    db.add(4, "VENMO PAYMENT 1234567", -100, Some(db.other()));
    db.add(5, "SAFEWAY 1", -900, Some(groceries));
    let g = recategorize::other_groups(&db.conn).unwrap();
    assert_eq!(g[0].merchant, "wsdot goodtogo");
    assert_eq!((g[0].count, g[0].total_cents), (2, 925));
    assert_eq!(g.len(), 3);
    assert!(
        g.iter()
            .find(|x| x.merchant.starts_with("venmo"))
            .unwrap()
            .platform
    );
    assert!(!g[0].platform);
    assert_eq!(recategorize::other_count(&db.conn).unwrap(), 4);
}

#[test]
fn contains_finds_payment_app_rows_too() {
    let db = setup();
    let rent = cat(&db.conn, "Housing & Utilities");
    let wise = db.add(
        1,
        "WISE US INC TRANSFER TO RENT LLC",
        -167500,
        Some(db.other()),
    );
    let bank = db.add(2, "ACH RENT LLC PAYMENT", -167500, Some(db.other()));
    db.add(3, "WISE US INC TRANSFER TO SAM", -4000, Some(db.other()));
    let m = recategorize::preview(&db.conn, &Target::Contains("rent llc".into()), rent).unwrap();
    let mut ids: Vec<i64> = m.iter().map(|x| x.transaction.id).collect();
    ids.sort();
    assert_eq!(ids, vec![wise, bank]);
}

#[test]
fn other_groups_leave_out_transfers() {
    let db = setup();
    let t = db.add(1, "CAPITAL ONE TRANSFER RT09", 15000, None);
    db.add(2, "GEICO AUTO", -12000, Some(db.other()));
    let moved = db.add(3, "ZELLE TO SAM", -5000, Some(db.other()));
    db.conn
        .execute(
            "UPDATE transactions SET type = 'transfer' WHERE id IN (?1, ?2)",
            [t, moved],
        )
        .unwrap();
    let g = recategorize::other_groups(&db.conn).unwrap();
    assert_eq!(
        g.iter().map(|x| x.merchant.as_str()).collect::<Vec<_>>(),
        ["geico auto"]
    );
    assert_eq!(recategorize::other_count(&db.conn).unwrap(), 1);
}

#[test]
fn asking_first_moves_nothing_else_counts_whats_waiting_and_still_learns_the_merchant() {
    let db = setup();
    let other = db.other();
    let transfer = cat(&db.conn, "Transfer");
    let changed = db.add(30, "ACH DEPOSIT INTERNET TRANSFER FR", 24_783, Some(other));
    let a = db.add(15, "ACH DEPOSIT INTERNET TRANSFER FR", 154_360, Some(other));
    let b = db.add(16, "ACH DEPOSIT INTERNET TRANSFER FR", 24_783, Some(other));
    let change = recategorize::change_category_asking(&db.conn, changed, transfer).unwrap();
    assert_eq!((change.moved, change.waiting), (0, 2));
    assert_eq!(
        transactions::get(&db.conn, changed).unwrap().category_id,
        Some(transfer)
    );
    for id in [a, b] {
        assert_eq!(
            transactions::get(&db.conn, id).unwrap().category_id,
            Some(other),
            "nothing else moves until you say"
        );
    }
    // A later import of this merchant still gets your category: the merchant is learned.
    assert!(learning::list(&db.conn)
        .unwrap()
        .iter()
        .any(|r| r.merchant == change.merchant && r.category_id == transfer));
}
