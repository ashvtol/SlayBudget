use slaybudget_core::db::open_in_memory;
use slaybudget_core::habits::IGNORED_TAGS_SETTING;
use slaybudget_core::{settings, tags};

fn names(conn: &rusqlite::Connection) -> Vec<String> {
    let mut v: Vec<String> = tags::list(conn)
        .unwrap()
        .into_iter()
        .map(|t| t.name)
        .collect();
    v.sort();
    v
}

fn ignored(conn: &rusqlite::Connection) -> Vec<i64> {
    settings::get(conn, IGNORED_TAGS_SETTING)
        .unwrap()
        .map(|v| serde_json::from_str(&v).unwrap())
        .unwrap_or_default()
}

#[test]
fn starter_tags_are_added_once_and_start_ignored() {
    let conn = open_in_memory().unwrap();
    tags::seed_starters(&conn).unwrap();
    assert_eq!(
        names(&conn),
        vec!["Gift", "One-off", "Reimbursable", "Trip"]
    );
    let ids: Vec<i64> = tags::list(&conn)
        .unwrap()
        .into_iter()
        .map(|t| t.id)
        .collect();
    let mut got = ignored(&conn);
    got.sort();
    let mut want = ids.clone();
    want.sort();
    assert_eq!(got, want);

    // A second launch adds nothing.
    tags::seed_starters(&conn).unwrap();
    assert_eq!(names(&conn).len(), 4);
}

#[test]
fn a_deleted_starter_tag_stays_deleted() {
    let conn = open_in_memory().unwrap();
    tags::seed_starters(&conn).unwrap();
    let gift = tags::list(&conn)
        .unwrap()
        .into_iter()
        .find(|t| t.name == "Gift")
        .unwrap();
    tags::delete(&conn, gift.id).unwrap();
    tags::seed_starters(&conn).unwrap();
    assert_eq!(names(&conn), vec!["One-off", "Reimbursable", "Trip"]);
}

#[test]
fn your_own_tag_with_the_same_name_is_kept_not_doubled() {
    let conn = open_in_memory().unwrap();
    let mine = tags::create(&conn, "trip", Some("#123456")).unwrap();
    settings::set(&conn, IGNORED_TAGS_SETTING, "[99]").unwrap();
    tags::seed_starters(&conn).unwrap();
    let all = tags::list(&conn).unwrap();
    let trips: Vec<_> = all
        .iter()
        .filter(|t| t.name.eq_ignore_ascii_case("trip"))
        .collect();
    assert_eq!(trips.len(), 1);
    assert_eq!(
        (trips[0].id, trips[0].name.as_str(), trips[0].color.as_str()),
        (mine, "trip", "#123456")
    );
    // Ignored too, and what you had ignored stays.
    let got = ignored(&conn);
    assert!(got.contains(&mine) && got.contains(&99));
}

#[test]
fn opening_the_app_adds_them() {
    let dir = tempfile::tempdir().unwrap();
    let conn = slaybudget_core::db::open_db(&dir.path().join("app.db")).unwrap();
    assert_eq!(
        names(&conn),
        vec!["Gift", "One-off", "Reimbursable", "Trip"]
    );
}
