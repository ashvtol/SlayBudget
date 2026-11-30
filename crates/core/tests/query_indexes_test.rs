use slaybudget_core::db::{open_at_version, open_db};

fn indexes(conn: &rusqlite::Connection) -> Vec<String> {
    conn.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'transactions' ORDER BY name")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect()
}

fn plan(conn: &rusqlite::Connection, sql: &str) -> String {
    conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}"))
        .unwrap()
        .query_map([], |r| r.get::<_, String>(3))
        .unwrap()
        .map(|r| r.unwrap())
        .collect::<Vec<_>>()
        .join(" | ")
}

#[test]
fn an_existing_database_gains_the_indexes_that_keep_imports_fast() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("slaybudget.db");
    drop(open_at_version(&path, 21).unwrap());
    let conn = open_db(&path).unwrap();
    let have = indexes(&conn);
    for want in [
        "idx_transactions_parent",
        "idx_transactions_source_date",
        "idx_transactions_category_source",
    ] {
        assert!(have.contains(&want.to_string()), "{want} missing: {have:?}");
    }
    // Split parents come from the small partial index, not a scan of every row.
    assert!(plan(&conn, "SELECT id FROM transactions t WHERE t.id NOT IN (SELECT parent_id FROM transactions WHERE parent_id IS NOT NULL)")
        .contains("idx_transactions_parent"));
    // One account's few days, not every row.
    assert!(plan(&conn, "SELECT id FROM transactions t WHERE t.source_id = 1 AND t.posted_on BETWEEN '2026-11-01' AND '2026-11-10' AND t.refund_of IS NULL")
        .contains("idx_transactions_source_date"));
    // Your rows in a category, by merchant.
    assert!(plan(&conn, "SELECT merchant, count(*) FROM transactions WHERE category_id = 1 AND category_source = 'user' AND parent_id IS NULL GROUP BY merchant")
        .contains("idx_transactions_category_source"));
}

#[test]
fn listing_and_totals_still_scan_the_table_not_the_category_index() {
    // A partial index "where parent_id is null" drew every "parent_id IS NULL" query onto it (slower than a plain scan:
    // the transactions list +43%, the dashboard +67% at 20,000). The category index must stay off those queries.
    let dir = tempfile::tempdir().unwrap();
    let conn = open_db(&dir.path().join("slaybudget.db")).unwrap();
    let def: String = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE name = 'idx_transactions_category_source'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(!def.to_uppercase().contains("WHERE"), "{def}");
    let list = plan(
        &conn,
        "SELECT id FROM transactions WHERE parent_id IS NULL ORDER BY posted_on DESC, id DESC",
    );
    assert!(!list.contains("idx_transactions_category_source"), "{list}");
    let totals = plan(&conn, "SELECT sum(amount_cents) FROM transactions WHERE parent_id IS NULL AND (category_id IS NULL OR category_id NOT IN (SELECT id FROM categories WHERE excluded = 1))");
    assert!(
        !totals.contains("idx_transactions_category_source"),
        "{totals}"
    );
}
