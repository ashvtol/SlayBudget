use slaybudget_core::accounts::{AccountType, Choice, NewAccount};
use slaybudget_core::db::open_in_memory;
use slaybudget_core::import::pipeline::{import_file, StatementFile};
use slaybudget_core::import::review::{
    import_with, ImportOptions, ReviewMode, RowCategory, RowStatus,
};
use slaybudget_core::transactions::{self, TransactionFilter};
use slaybudget_core::{categories, imports};

fn new_card(name: &str) -> Option<Choice> {
    Some(Choice::New {
        account: NewAccount {
            name: name.into(),
            institution: None,
            account_type: Some(AccountType::Card),
            color: None,
            default_tag_id: None,
        },
        remember: true,
    })
}
fn csv(rows: &[(&str, &str, &str)]) -> String {
    let mut s = String::from("Date,Description,Amount\n");
    for (d, desc, amt) in rows {
        s.push_str(&format!("{d},{desc},{amt}\n"));
    }
    s
}
fn opts(review: ReviewMode) -> ImportOptions {
    ImportOptions {
        review,
        ..Default::default()
    }
}
/// Every table's row count and every setting: what a preview must leave as it was.
fn snapshot(conn: &rusqlite::Connection) -> Vec<(String, i64)> {
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%fts%' ORDER BY name")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    let mut out: Vec<(String, i64)> = tables
        .into_iter()
        .map(|t| {
            let n: i64 = conn
                .query_row(&format!("SELECT count(*) FROM \"{t}\""), [], |r| r.get(0))
                .unwrap();
            (t, n)
        })
        .collect();
    let settings: String = conn
        .query_row("SELECT COALESCE(group_concat(key || '=' || value, ';'), '') FROM (SELECT * FROM settings ORDER BY key)", [], |r| r.get(0))
        .unwrap();
    out.push((settings, -1));
    out
}
fn all(conn: &rusqlite::Connection) -> Vec<transactions::Transaction> {
    transactions::list(conn, &TransactionFilter::default()).unwrap()
}

const FIRST: &[(&str, &str, &str)] = &[
    ("2026-11-02", "BLUE BOTTLE COFFEE", "-6.50"),
    ("2026-11-03", "TRADER JOES 130", "-41.77"),
    ("2026-11-05", "TRADER JOES 130", "-12.10"),
    ("2026-11-09", "PARKING METER", "-2.00"),
    ("2026-11-09", "PARKING METER", "-2.00"),
];

#[test]
fn a_new_account_is_reviewed_and_the_preview_saves_nothing() {
    let conn = open_in_memory().unwrap();
    let before = snapshot(&conn);
    let text = csv(FIRST);
    let r = import_with(
        &conn,
        1,
        "Statements/Ally/nov.csv",
        StatementFile::Csv(&text),
        new_card("Ally Card"),
        &opts(ReviewMode::Auto),
    )
    .unwrap();
    let p = r.needs_review.expect("a review");
    assert_eq!(p.rows.len(), 5);
    assert!(p.rows.iter().all(|row| row.status == RowStatus::New));
    assert_eq!(
        (p.first.as_deref(), p.last.as_deref()),
        (Some("2026-11-02"), Some("2026-11-09"))
    );
    assert_eq!(r.import_id, None);
    assert_eq!(snapshot(&conn), before, "a preview writes nothing");
}

#[test]
fn import_after_review_does_what_the_preview_said() {
    let conn = open_in_memory().unwrap();
    let text = csv(FIRST);
    let path = "Statements/Ally/nov.csv";
    let p = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Ally Card"),
        &opts(ReviewMode::Auto),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let go = ImportOptions {
        reviewed_hash: Some(p.file_hash.clone()),
        ..opts(ReviewMode::Auto)
    };
    let r = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Ally Card"),
        &go,
    )
    .unwrap();
    assert!(r.needs_review.is_none());
    assert_eq!(
        r.inserted,
        p.rows
            .iter()
            .filter(|x| x.status != RowStatus::AlreadyImported)
            .count()
    );
    // The categories the preview showed are the ones saved.
    let saved = all(&conn);
    for row in &p.rows {
        let t = saved
            .iter()
            .find(|t| t.description == row.description && t.amount_cents == row.amount_cents)
            .unwrap();
        assert_eq!(t.category_id, row.category_id, "{}", row.description);
    }
}

#[test]
fn two_identical_rows_are_two_places_and_leaving_one_out_imports_the_other() {
    let conn = open_in_memory().unwrap();
    let text = csv(FIRST);
    let path = "Statements/Ally/nov.csv";
    let p = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Ally Card"),
        &opts(ReviewMode::Auto),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let meters: Vec<u32> = p
        .rows
        .iter()
        .filter(|x| x.description == "PARKING METER")
        .map(|x| x.place)
        .collect();
    assert_eq!(meters, vec![3, 4]);
    let go = ImportOptions {
        reviewed_hash: Some(p.file_hash),
        leave_out: vec![4, 0],
        ..Default::default()
    };
    let r = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Ally Card"),
        &go,
    )
    .unwrap();
    assert_eq!(r.inserted, 3);
    let saved = all(&conn);
    assert_eq!(
        saved
            .iter()
            .filter(|t| t.description == "PARKING METER")
            .count(),
        1
    );
    assert!(!saved.iter().any(|t| t.description == "BLUE BOTTLE COFFEE"));
    // Undo takes back only what was added.
    assert_eq!(imports::undo(&conn, r.import_id.unwrap()).unwrap(), 3);
    assert!(all(&conn).is_empty());
}

#[test]
fn a_category_set_in_review_is_your_choice_and_the_merchants_other_rows_follow() {
    let conn = open_in_memory().unwrap();
    let groceries = categories::list(&conn)
        .unwrap()
        .into_iter()
        .find(|c| c.name == "Groceries")
        .unwrap()
        .id;
    let text = csv(FIRST);
    let path = "Statements/Ally/nov.csv";
    let p = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Ally Card"),
        &opts(ReviewMode::Auto),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let go = ImportOptions {
        reviewed_hash: Some(p.file_hash),
        categories: vec![RowCategory {
            place: 1,
            category_id: groceries,
        }],
        ..Default::default()
    };
    import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Ally Card"),
        &go,
    )
    .unwrap();
    let tj: Vec<_> = all(&conn)
        .into_iter()
        .filter(|t| t.description == "TRADER JOES 130")
        .collect();
    assert_eq!(tj.len(), 2);
    assert!(tj.iter().all(|t| t.category_id == Some(groceries)));
    assert!(
        tj.iter()
            .any(|t| t.category_source == transactions::CategorySource::User),
        "the one you set is yours"
    );
}

fn with_costco(conn: &rusqlite::Connection) -> i64 {
    let first = csv(&[("2026-11-12", "COSTCO WHSE 0123", "-142.18")]);
    let r = import_file(
        conn,
        1,
        "Statements/Visa/nov-csv.csv",
        StatementFile::Csv(&first),
        new_card("Visa"),
    )
    .unwrap();
    r.source_id
}
fn overlapping() -> String {
    csv(&[
        ("2026-11-10", "UBER TRIP", "-12.00"),
        ("2026-11-12", "COSTCO WHSE #0123 SEATTLE WA", "-142.18"),
    ])
}

#[test]
fn possible_duplicates_show_why_and_are_imported_and_tagged_unless_left_out() {
    let conn = open_in_memory().unwrap();
    let visa = with_costco(&conn);
    let text = overlapping();
    let path = "Statements/Visa/nov-pdf.csv";
    let existing = Some(Choice::Existing {
        source_id: visa,
        remember: true,
    });
    let p = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        existing.clone(),
        &opts(ReviewMode::Always),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let statuses: Vec<_> = p
        .rows
        .iter()
        .map(|x| (x.description.as_str(), x.status))
        .collect();
    assert_eq!(
        statuses,
        vec![
            ("UBER TRIP", RowStatus::New),
            ("COSTCO WHSE #0123 SEATTLE WA", RowStatus::PossibleDuplicate),
        ]
    );
    let dup = &p.rows[1];
    assert!(dup.duplicate_reason.as_deref().unwrap_or("").len() > 5);
    assert_eq!(
        dup.duplicate_of.as_ref().map(|o| o.description.as_str()),
        Some("COSTCO WHSE 0123")
    );

    // Left out: not saved, nothing tagged.
    let go = ImportOptions {
        reviewed_hash: Some(p.file_hash.clone()),
        leave_out: vec![1],
        ..opts(ReviewMode::Always)
    };
    let r = import_with(&conn, 1, path, StatementFile::Csv(&text), existing, &go).unwrap();
    assert_eq!((r.inserted, r.flags.len()), (1, 0));
    assert!(!all(&conn)
        .iter()
        .any(|t| t.description == "COSTCO WHSE #0123 SEATTLE WA"));
}

#[test]
fn a_possible_duplicate_left_ticked_is_imported_and_tagged_as_today() {
    let conn = open_in_memory().unwrap();
    let visa = with_costco(&conn);
    let text = overlapping();
    let path = "Statements/Visa/nov-pdf.csv";
    let existing = Some(Choice::Existing {
        source_id: visa,
        remember: true,
    });
    let p = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        existing.clone(),
        &opts(ReviewMode::Always),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let go = ImportOptions {
        reviewed_hash: Some(p.file_hash),
        ..opts(ReviewMode::Always)
    };
    let r = import_with(&conn, 1, path, StatementFile::Csv(&text), existing, &go).unwrap();
    assert_eq!((r.inserted, r.flags.len()), (2, 1));
}

#[test]
fn a_file_with_nothing_new_says_so() {
    let conn = open_in_memory().unwrap();
    let visa = with_costco(&conn);
    let again = csv(&[
        ("2026-11-12", "COSTCO WHSE 0123", "-142.18"),
        ("2026-11-12", "COSTCO WHSE 0123", "-142.18"),
    ]);
    let existing = Some(Choice::Existing {
        source_id: visa,
        remember: true,
    });
    let p = import_with(
        &conn,
        1,
        "Statements/Visa/again.csv",
        StatementFile::Csv(&again),
        existing,
        &opts(ReviewMode::Always),
    )
    .unwrap()
    .needs_review
    .unwrap();
    // The first is the one already saved; the second is a new copy (two charges that day).
    assert_eq!(
        p.rows.iter().map(|x| x.status).collect::<Vec<_>>(),
        vec![RowStatus::AlreadyImported, RowStatus::New]
    );
}

#[test]
fn a_known_account_goes_straight_in_unless_review_every_import_is_on() {
    let conn = open_in_memory().unwrap();
    let visa = with_costco(&conn);
    let text = csv(&[("2026-11-20", "UBER TRIP", "-12.00")]);
    // Recognized from its clues (remembered on the first import), no choice: straight in.
    let r = import_with(
        &conn,
        1,
        "Statements/Visa/dec.csv",
        StatementFile::Csv(&text),
        None,
        &opts(ReviewMode::Auto),
    )
    .unwrap();
    assert!(r.needs_review.is_none());
    assert_eq!((r.source_id, r.inserted), (visa, 1));
    let text2 = csv(&[("2026-11-21", "LYFT RIDE", "-9.00")]);
    let r = import_with(
        &conn,
        1,
        "Statements/Visa/dec2.csv",
        StatementFile::Csv(&text2),
        None,
        &opts(ReviewMode::Always),
    )
    .unwrap();
    assert!(r.needs_review.is_some());
    let r = import_with(
        &conn,
        1,
        "Statements/Visa/dec2.csv",
        StatementFile::Csv(&text2),
        None,
        &opts(ReviewMode::Never),
    )
    .unwrap();
    assert_eq!(r.inserted, 1);
}

#[test]
fn an_account_just_picked_is_reviewed_and_a_changed_file_is_reviewed_again() {
    let conn = open_in_memory().unwrap();
    let visa = with_costco(&conn);
    let text = csv(&[("2026-11-20", "UBER TRIP", "-12.00")]);
    let picked = Some(Choice::Existing {
        source_id: visa,
        remember: true,
    });
    let p = import_with(
        &conn,
        1,
        "x.csv",
        StatementFile::Csv(&text),
        picked.clone(),
        &opts(ReviewMode::Auto),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let changed = csv(&[("2026-11-20", "UBER TRIP", "-13.00")]);
    let go = ImportOptions {
        reviewed_hash: Some(p.file_hash),
        ..opts(ReviewMode::Auto)
    };
    let r = import_with(&conn, 1, "x.csv", StatementFile::Csv(&changed), picked, &go).unwrap();
    assert!(
        r.needs_review.is_some(),
        "a different file goes back to review"
    );
    assert_eq!(r.inserted, 0);
}

#[test]
fn the_preview_carries_the_statements_balance() {
    let conn = open_in_memory().unwrap();
    let qfx = include_str!("fixtures/sample.qfx");
    let p = import_with(
        &conn,
        1,
        "Statements/Amex/june.qfx",
        StatementFile::Ofx(qfx),
        new_card("Amex"),
        &opts(ReviewMode::Auto),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let b = p.balance.unwrap();
    assert_eq!(
        (b.cents, b.on.to_string()),
        (-120000, "2026-06-15".to_string())
    );
}

#[test]
fn the_review_every_import_setting_reviews_a_known_account() {
    let conn = open_in_memory().unwrap();
    with_costco(&conn);
    slaybudget_core::settings::set(&conn, "import_review_all", "1").unwrap();
    let text = csv(&[("2026-11-20", "UBER TRIP", "-12.00")]);
    let r = import_with(
        &conn,
        1,
        "Statements/Visa/dec.csv",
        StatementFile::Csv(&text),
        None,
        &opts(ReviewMode::Auto),
    )
    .unwrap();
    assert!(r.needs_review.is_some());
    // Import all without review still goes straight in.
    let r = import_with(
        &conn,
        1,
        "Statements/Visa/dec.csv",
        StatementFile::Csv(&text),
        None,
        &opts(ReviewMode::Never),
    )
    .unwrap();
    assert_eq!(r.inserted, 1);
}

#[test]
fn a_preview_leaves_nothing_to_undo() {
    let conn = open_in_memory().unwrap();
    let mut stack = slaybudget_core::undo::UndoStack::new();
    let text = csv(FIRST);
    let r = stack
        .record(&conn, "Import nov.csv", |c| {
            import_with(
                c,
                1,
                "Statements/Ally/nov.csv",
                StatementFile::Csv(&text),
                new_card("Ally Card"),
                &opts(ReviewMode::Auto),
            )
        })
        .unwrap();
    assert!(r.needs_review.is_some());
    assert_eq!(
        stack.latest_id(),
        None,
        "no Undo step for an import that saved nothing"
    );
}

#[test]
fn each_preview_row_has_its_merchant_so_look_alikes_can_follow_a_category() {
    let conn = open_in_memory().unwrap();
    let text = csv(&[
        ("2026-11-12", "APPLE.COM/BILL ONE APPLE PARK WA", "-21.57"),
        ("2026-10-05", "APPLE.COM/BILL ONE APPLE PARK CU", "-0.99"),
        ("2026-11-30", "ACH DEPOSIT INTERNET TRANSFER FR", "247.83"),
    ]);
    let r = import_with(
        &conn,
        1,
        "Statements/Apple/nov.csv",
        StatementFile::Csv(&text),
        new_card("Apple Card"),
        &opts(ReviewMode::Auto),
    )
    .unwrap();
    let p = r.needs_review.expect("a review");
    let merchant = |d: &str| {
        p.rows
            .iter()
            .find(|row| row.description == d)
            .unwrap()
            .merchant
            .clone()
    };
    assert_eq!(
        merchant("APPLE.COM/BILL ONE APPLE PARK WA"),
        merchant("APPLE.COM/BILL ONE APPLE PARK CU")
    );
    assert_eq!(
        merchant("APPLE.COM/BILL ONE APPLE PARK WA"),
        slaybudget_core::categorize::merchant::extract_merchant("APPLE.COM/BILL ONE APPLE PARK WA")
    );
    assert_ne!(
        merchant("ACH DEPOSIT INTERNET TRANSFER FR"),
        merchant("APPLE.COM/BILL ONE APPLE PARK WA")
    );
}

#[test]
fn two_categories_for_one_merchant_in_review_each_stay_where_you_put_them() {
    let conn = open_in_memory().unwrap();
    let cat = |name: &str| {
        categories::list(&conn)
            .unwrap()
            .into_iter()
            .find(|c| c.name == name)
            .unwrap()
            .id
    };
    let (insurance, groceries) = (cat("Insurance"), cat("Groceries"));
    let text = csv(&[
        ("2026-11-12", "APPLE.COM/BILL ONE APPLE PARK WA", "-21.57"),
        ("2026-11-05", "APPLE.COM/BILL ONE APPLE PARK WA", "-0.99"),
        ("2026-10-12", "APPLE.COM/BILL ONE APPLE PARK WA", "-21.57"),
        ("2026-10-05", "APPLE.COM/BILL ONE APPLE PARK CU", "-0.99"),
    ]);
    let path = "Statements/Apple/nov.csv";
    let p = import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Apple Card"),
        &opts(ReviewMode::Auto),
    )
    .unwrap()
    .needs_review
    .unwrap();
    let place = |date: &str| p.rows.iter().find(|r| r.posted_on == date).unwrap().place;
    // What the review sends: your two choices, and each look-alike with the one it follows.
    let go = ImportOptions {
        reviewed_hash: Some(p.file_hash.clone()),
        categories: vec![
            RowCategory {
                place: place("2026-11-12"),
                category_id: insurance,
            },
            RowCategory {
                place: place("2026-11-05"),
                category_id: groceries,
            },
            RowCategory {
                place: place("2026-10-12"),
                category_id: insurance,
            },
            RowCategory {
                place: place("2026-10-05"),
                category_id: groceries,
            },
        ],
        ..Default::default()
    };
    import_with(
        &conn,
        1,
        path,
        StatementFile::Csv(&text),
        new_card("Apple Card"),
        &go,
    )
    .unwrap();
    let got = |cents: i64| -> Vec<Option<i64>> {
        all(&conn)
            .into_iter()
            .filter(|t| t.amount_cents == cents)
            .map(|t| t.category_id)
            .collect()
    };
    assert_eq!(got(-2157), vec![Some(insurance), Some(insurance)]);
    assert_eq!(got(-99), vec![Some(groceries), Some(groceries)]);
}
