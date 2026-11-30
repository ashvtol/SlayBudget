use slaybudget_core::accounts::{AccountType, Choice, NewAccount};
use slaybudget_core::db::{open_at_version, open_db, open_in_memory};
use slaybudget_core::import::pipeline::{import_file, StatementFile};

fn new_account(name: &str, kind: AccountType) -> Option<Choice> {
    Some(Choice::New {
        account: NewAccount {
            name: name.into(),
            institution: None,
            account_type: Some(kind),
            color: None,
            default_tag_id: None,
        },
        remember: true,
    })
}

fn balance_of(conn: &rusqlite::Connection, import_id: i64) -> (Option<i64>, Option<String>) {
    conn.query_row(
        "SELECT balance_cents, balance_on FROM imports WHERE id = ?1",
        [import_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .unwrap()
}

#[test]
fn an_import_saves_its_statements_closing_balance() {
    let conn = open_in_memory().unwrap();
    let qfx = include_str!("fixtures/sample.qfx");
    let r = import_file(
        &conn,
        1,
        "Statements/Amex/june.qfx",
        StatementFile::Ofx(qfx),
        new_account("Amex", AccountType::Card),
    )
    .unwrap();
    assert_eq!(
        balance_of(&conn, r.import_id.unwrap()),
        (Some(-120000), Some("2026-06-15".into()))
    );
}

#[test]
fn a_csv_with_a_balance_column_saves_it_and_one_without_saves_none() {
    let conn = open_in_memory().unwrap();
    let with = "Date,Description,Amount,Balance\n2026-01-05,COFFEE,-4.50,995.50\n2026-01-06,PAYROLL,100.00,1095.50\n";
    let r = import_file(
        &conn,
        1,
        "Statements/Ally/jan.csv",
        StatementFile::Csv(with),
        new_account("Ally", AccountType::Checking),
    )
    .unwrap();
    assert_eq!(
        balance_of(&conn, r.import_id.unwrap()),
        (Some(109550), Some("2026-01-06".into()))
    );
    let without = "Date,Description,Amount\n2026-02-05,TEA,-3.50\n";
    let ally = r.source_id;
    let again = Some(Choice::Existing {
        source_id: ally,
        remember: true,
    });
    let r = import_file(
        &conn,
        1,
        "Statements/Ally/feb.csv",
        StatementFile::Csv(without),
        again,
    )
    .unwrap();
    assert_eq!(balance_of(&conn, r.import_id.unwrap()), (None, None));
}

#[test]
fn an_older_database_gains_the_columns_after_a_backup_and_old_imports_have_no_balance() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("slaybudget.db");
    {
        let conn = open_at_version(&path, 20).unwrap();
        conn.execute_batch(
            "INSERT INTO profiles (id, name) VALUES (1, 'Alex');
             INSERT INTO sources (id, profile_id, name, kind) VALUES (1, 1, 'Amex', 'csv');
             INSERT INTO imports (id, source_id, file_name, file_hash) VALUES (7, 1, 'old.csv', 'h');",
        )
        .unwrap();
    }
    let conn = open_db(&path).unwrap();
    assert_eq!(balance_of(&conn, 7), (None, None));
    let backups: Vec<String> = std::fs::read_dir(dir.path())
        .unwrap()
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.contains("before-import-balance"))
        .collect();
    assert_eq!(backups.len(), 1);
}
