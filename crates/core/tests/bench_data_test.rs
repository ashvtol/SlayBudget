#![cfg(feature = "bench")]
use slaybudget_core::bench_data::{generate, Size};
use slaybudget_core::db::open_in_memory;
use slaybudget_core::transactions::{self, TransactionFilter};

fn rows(conn: &rusqlite::Connection) -> Vec<(String, String, i64)> {
    transactions::list(conn, &TransactionFilter::default())
        .unwrap()
        .into_iter()
        .map(|t| (t.posted_on.to_string(), t.description, t.amount_cents))
        .collect()
}

#[test]
fn each_size_gives_exactly_its_count() {
    assert_eq!(
        (Size::S.count(), Size::M.count(), Size::L.count()),
        (2_000, 20_000, 100_000)
    );
    let conn = open_in_memory().unwrap();
    generate(&conn, Size::S, 7).unwrap();
    let n: i64 = conn
        .query_row("SELECT count(*) FROM transactions", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 2_000);
}

#[test]
fn the_same_seed_gives_the_same_rows_and_another_seed_does_not() {
    let (a, b, c) = (
        open_in_memory().unwrap(),
        open_in_memory().unwrap(),
        open_in_memory().unwrap(),
    );
    generate(&a, Size::S, 7).unwrap();
    generate(&b, Size::S, 7).unwrap();
    generate(&c, Size::S, 8).unwrap();
    assert_eq!(rows(&a), rows(&b));
    assert_ne!(rows(&a), rows(&c));
}

#[test]
fn it_looks_like_real_money_bills_paychecks_transfers_and_refunds() {
    let conn = open_in_memory().unwrap();
    generate(&conn, Size::S, 7).unwrap();
    let all = rows(&conn);
    assert!(all.iter().any(|r| r.2 > 100_000), "paychecks");
    let transfers: i64 = conn
        .query_row(
            "SELECT count(*) FROM transactions WHERE type = 'transfer'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(transfers >= 10, "card payments");
    let merchants: i64 = conn
        .query_row(
            "SELECT count(DISTINCT merchant) FROM transactions",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(merchants >= 100, "many merchants, got {merchants}");
    let bills = slaybudget_core::analytics::recurring::detect_for(&conn, None).unwrap();
    assert!(bills.len() >= 15, "bills found: {}", bills.len());
    let accounts: i64 = conn
        .query_row("SELECT count(*) FROM sources", [], |r| r.get(0))
        .unwrap();
    assert_eq!(accounts, 3);
}

#[test]
fn it_has_bills_that_arent_monthly_a_yearly_a_one_time_and_an_installment() {
    use slaybudget_core::analytics::recurring::Cadence;
    let conn = open_in_memory().unwrap();
    generate(&conn, Size::S, 7).unwrap();
    let bills = slaybudget_core::recurrings::list(&conn).unwrap();
    let yearly = bills
        .iter()
        .find(|b| b.name == "Car insurance")
        .expect("yearly bill");
    assert_eq!(yearly.frequency, Cadence::Yearly);
    assert!(bills
        .iter()
        .any(|b| b.frequency == Cadence::Once && b.schedule.due_on.is_some()));
    assert!(bills.iter().any(|b| b.schedule.ends_on.is_some()));
    let charged: i64 = conn
        .query_row(
            "SELECT count(*) FROM transactions WHERE recurring_id = ?1",
            [yearly.id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(charged >= 1, "the yearly bill has its charge");
}
