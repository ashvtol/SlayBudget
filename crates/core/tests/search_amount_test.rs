//! Searching by amount: an exact amount first, then amounts close to it (within 10%, at least $1 either side).
//! Works in the search (⌘K) and in the Transactions search field, with words, money in or out, and the original
//! currency. A number that matches no amount is searched as words instead.

use chrono::NaiveDate;
use slaybudget_core::db::open_in_memory;
use slaybudget_core::profiles::{self, SourceKind};
use slaybudget_core::search::amount::{parse_amount, split_amount, AmountQuery};
use slaybudget_core::search::{parser, search};
use slaybudget_core::transactions::{self, InsertOutcome, NewTransaction, TransactionFilter};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

// ----- reading the number -----

fn q(target: i64, exact: (i64, i64), near: (i64, i64)) -> Option<AmountQuery> {
    Some(AmountQuery {
        target,
        exact_lo: exact.0,
        exact_hi: exact.1,
        near_lo: near.0,
        near_hi: near.1,
    })
}

#[test]
fn an_amount_with_cents_is_exact_to_the_cent_and_close_within_10_percent() {
    assert_eq!(parse_amount("42.50"), q(4250, (4250, 4250), (3825, 4675)));
    assert_eq!(parse_amount("$42.50"), parse_amount("42.50"));
    assert_eq!(
        parse_amount("42.5"),
        parse_amount("42.50"),
        "one decimal is tens of cents"
    );
    assert_eq!(
        parse_amount("-42.50"),
        parse_amount("42.50"),
        "the sign doesn't matter"
    );
}

#[test]
fn a_whole_number_counts_any_cents_of_that_dollar_as_exact() {
    // $42.00 to $42.99 exact; close is 10% of $42 below $42.00 and above $42.99.
    assert_eq!(parse_amount("42"), q(4200, (4200, 4299), (3780, 4719)));
    assert_eq!(parse_amount("$42"), parse_amount("42"));
}

#[test]
fn commas_group_thousands() {
    assert_eq!(
        parse_amount("1,675"),
        q(167500, (167500, 167599), (150750, 184349))
    );
    assert_eq!(
        parse_amount("1,675.00"),
        q(167500, (167500, 167500), (150750, 184250))
    );
    assert_eq!(parse_amount("$12,345.67").map(|a| a.target), Some(1234567));
}

#[test]
fn small_amounts_are_close_within_at_least_a_dollar() {
    assert_eq!(parse_amount("5"), q(500, (500, 599), (400, 699)));
    assert_eq!(parse_amount("0.99"), q(99, (99, 99), (0, 199)));
}

#[test]
fn things_that_are_not_amounts() {
    for not in [
        "", "abc", "12a", "4.5.6", "42.505", "1,67", "1,6750", ",675", "$", "0", "0.00", "-", "$-",
        "1.", ".5",
    ] {
        assert_eq!(parse_amount(not), None, "{not:?}");
    }
}

#[test]
fn the_first_amount_is_taken_out_of_the_words() {
    let (amount, rest) = split_amount("venmo 40 sam");
    assert_eq!(amount.map(|a| a.target), Some(4000));
    assert_eq!(rest, "venmo sam");
    let (none, words) = split_amount("whole foods");
    assert_eq!((none, words.as_str()), (None, "whole foods"));
    let (first, rest) = split_amount("12 and 30");
    assert_eq!(first.map(|a| a.target), Some(1200));
    assert_eq!(rest, "and 30");
}

// ----- searching -----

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

impl Db {
    fn add(&self, date: &str, description: &str, cents: i64) -> i64 {
        self.add_in(date, description, cents, "USD")
    }
    fn add_in(&self, date: &str, description: &str, cents: i64, currency: &str) -> i64 {
        let tx = NewTransaction {
            profile_id: self.p,
            source_id: self.s,
            posted_on: d(date),
            description: description.into(),
            amount_cents: cents,
            currency: currency.into(),
            occurrence: 0,
            category_id: None,
            import_id: None,
        };
        let InsertOutcome::Inserted(id) = transactions::insert(&self.conn, &tx).unwrap() else {
            panic!("duplicate")
        };
        id
    }
    fn find(&self, query: &str) -> Vec<i64> {
        let parsed = parser::parse(query, d("2026-11-28"));
        search(&self.conn, Some(self.p), &parsed, 100)
            .unwrap()
            .iter()
            .map(|t| t.id)
            .collect()
    }
    fn list(&self, text: &str) -> Vec<i64> {
        transactions::list(
            &self.conn,
            &TransactionFilter {
                profile_id: Some(self.p),
                text: Some(text.into()),
                ..Default::default()
            },
        )
        .unwrap()
        .iter()
        .map(|t| t.id)
        .collect()
    }
}

/// A spread of amounts around $42.50.
fn around_42_50(db: &Db) -> [i64; 7] {
    [
        db.add("2026-11-01", "COFFEE ROASTERS", -4250), // exact
        db.add("2026-10-01", "BOOKSTORE", -4300),       // 50¢ off
        db.add("2026-09-01", "PHARMACY", -4000),        // $2.50 off
        db.add("2026-08-01", "RESTAURANT", -4600),      // $3.50 off
        db.add("2026-07-01", "REFUND FROM STORE", 4250), // exact, money in
        db.add("2026-06-01", "GROCERIES", -5000),       // $7.50 off: too far
        db.add("2026-05-01", "TAXI", -3700),            // $5.50 off: too far
    ]
}

#[test]
fn search_puts_exact_amounts_first_then_the_closest() {
    let db = setup();
    let [exact, near1, near2, near3, refund, _far, _far2] = around_42_50(&db);
    // Exact ones newest first, then by closeness.
    assert_eq!(db.find("42.50"), vec![exact, refund, near1, near2, near3]);
    assert_eq!(db.find("$42.50"), db.find("42.50"));
}

#[test]
fn a_whole_number_finds_any_cents_of_that_dollar_first() {
    let db = setup();
    let cents = db.add("2026-11-02", "LUNCH", -4237);
    let even = db.add("2026-11-01", "BOOKS", -4200);
    let near = db.add("2026-10-01", "GIFT", -4400);
    assert_eq!(db.find("42"), vec![cents, even, near]);
}

#[test]
fn words_and_an_amount_together() {
    let db = setup();
    let venmo40 = db.add("2026-11-01", "VENMO *SAM", -4000);
    let venmo41 = db.add("2026-10-01", "VENMO *SAM", -4100);
    db.add("2026-09-01", "VENMO *SAM", -9000); // far
    db.add("2026-08-01", "STARBUCKS", -4000); // other words
    assert_eq!(db.find("venmo 40"), vec![venmo40, venmo41]);
    assert_eq!(db.find("40 venmo"), vec![venmo40, venmo41]);
}

#[test]
fn a_number_that_matches_no_amount_is_searched_as_words() {
    let db = setup();
    let toll = db.add("2026-11-01", "SR 520 TOLL", -425);
    assert_eq!(db.find("sr 520"), vec![toll]);
    assert_eq!(db.find("520"), vec![toll]);
}

#[test]
fn amounts_work_with_dates_and_over_under() {
    let db = setup();
    let [exact, near1, _, near3, ..] = around_42_50(&db);
    assert_eq!(db.find("42.50 this month"), vec![exact]);
    // Over $43 and still close to $42.50: $43.00 and $46.00.
    assert_eq!(db.find("42.50 over 43"), vec![near1, near3]);
    assert_eq!(db.find("over 100"), Vec::<i64>::new());
}

#[test]
fn a_foreign_currency_charge_matches_its_own_amount() {
    let db = setup();
    let euros = db.add_in("2026-11-01", "CAFE PARIS", -4000, "EUR");
    assert_eq!(db.find("40")[0], euros);
}

#[test]
fn the_transactions_search_field_filters_and_orders_the_same_way() {
    let db = setup();
    let [exact, near1, near2, near3, refund, _, _] = around_42_50(&db);
    assert_eq!(db.list("42.50"), vec![exact, refund, near1, near2, near3]);
    let count = transactions::count(
        &db.conn,
        &TransactionFilter {
            profile_id: Some(db.p),
            text: Some("42.50".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(count, 5);
}

#[test]
fn the_transactions_search_field_combines_words_and_falls_back_to_words() {
    let db = setup();
    let venmo = db.add("2026-11-01", "VENMO *SAM", -4000);
    db.add("2026-10-01", "STARBUCKS", -4000);
    let toll = db.add("2026-09-01", "SR 520 TOLL", -425);
    assert_eq!(db.list("venmo 40"), vec![venmo]);
    assert_eq!(db.list("sr 520"), vec![toll]);
    assert_eq!(db.list("venmo"), vec![venmo], "no amount: words as before");
}

#[test]
fn paging_through_amount_results_keeps_the_order() {
    let db = setup();
    let ids: Vec<i64> = (0..6)
        .map(|i| db.add(&format!("2026-11-{:02}", i + 1), "SHOP", -(4250 + i * 10)))
        .collect();
    let page = |offset| {
        transactions::list(
            &db.conn,
            &TransactionFilter {
                profile_id: Some(db.p),
                text: Some("42.50".into()),
                limit: Some(3),
                offset,
                ..Default::default()
            },
        )
        .unwrap()
        .iter()
        .map(|t| t.id)
        .collect::<Vec<_>>()
    };
    let all: Vec<i64> = [page(0), page(3)].concat();
    // $42.50 exact, then 10¢, 20¢... off.
    assert_eq!(all, ids);
}
