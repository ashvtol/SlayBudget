//! Budget from a pasted list (spec/SPEC-paste-budget.md): the reviewed lines become budgets, bills and new categories
//! together.

use slaybudget_core::analytics::recurring::Cadence;
use slaybudget_core::budgets;
use slaybudget_core::categories;
use slaybudget_core::db::open_in_memory;
use slaybudget_core::paste_budget::{self, NewPastedCategory, PastedItem};
use slaybudget_core::profiles;
use slaybudget_core::recurrings;
use slaybudget_core::undo::UndoStack;

fn setup() -> rusqlite::Connection {
    let conn = open_in_memory().unwrap();
    profiles::create(&conn, "Alex", None).unwrap();
    conn
}

fn category(conn: &rusqlite::Connection, name: &str) -> categories::Category {
    categories::list(conn)
        .unwrap()
        .into_iter()
        .find(|c| categories::normalized_name(&c.name) == categories::normalized_name(name))
        .unwrap_or_else(|| panic!("no category {name}"))
}

fn item(name: &str, cents: i64) -> PastedItem {
    PastedItem {
        name: name.into(),
        cents,
        cadence: Cadence::Monthly,
        as_bill: false,
        category_id: None,
        new_category: None,
        bill_id: None,
    }
}

#[test]
fn budgets_new_categories_and_bills_are_added_together() {
    let conn = setup();
    let groceries = category(&conn, "Groceries");
    let group = groceries.group_id;
    let items = vec![
        PastedItem {
            category_id: Some(groceries.id),
            ..item("Groceries", 45000)
        },
        PastedItem {
            new_category: Some(NewPastedCategory {
                group_id: group,
                emoji: Some("💪".into()),
                color: None,
            }),
            ..item("Climbing Gym", 6000)
        },
        PastedItem {
            cadence: Cadence::Yearly,
            as_bill: true,
            ..item("Car insurance", 60000)
        },
    ];
    assert_eq!(paste_budget::apply(&conn, "2026-12", &items).unwrap(), 3);

    assert_eq!(category(&conn, "Groceries").budget_cents, Some(45000));
    let gym = category(&conn, "Climbing Gym");
    assert_eq!(
        (gym.group_id, gym.emoji.as_deref(), gym.budget_cents),
        (group, Some("💪"), Some(6000))
    );
    let bill = recurrings::list(&conn)
        .unwrap()
        .into_iter()
        .find(|b| b.name == "Car insurance")
        .unwrap();
    assert_eq!(bill.frequency, Cadence::Yearly);
    assert!(bill.min_cents <= 60000 && 60000 <= bill.max_cents);
}

#[test]
fn a_bill_line_matching_your_bill_moves_it_to_the_pasted_price() {
    let conn = setup();
    let id = recurrings::create(
        &conn,
        &recurrings::NewRecurring {
            name: "Netflix".into(),
            category_id: None,
            match_kind: recurrings::MatchKind::Contains,
            pattern: "netflix".into(),
            min_cents: 1000,
            max_cents: 2000,
            frequency: Cadence::Monthly,
            day_of_month: Some(15),
            also_matches: Vec::new(),
            paid_back_by: None,
            schedule: Default::default(),
        },
    )
    .unwrap();
    let items = vec![PastedItem {
        as_bill: true,
        bill_id: Some(id),
        ..item("Netflix", 2499)
    }];
    paste_budget::apply(&conn, "2026-12", &items).unwrap();
    let bill = recurrings::get(&conn, id).unwrap();
    assert!(bill.min_cents <= 2499 && 2499 <= bill.max_cents);
    assert_eq!(bill.day_of_month, Some(15), "the rest of the bill stays");
}

#[test]
fn a_category_in_a_shared_group_budget_adds_to_the_group() {
    let conn = setup();
    let groceries = category(&conn, "Groceries");
    budgets::set_group_budget(&conn, groceries.group_id, Some(80000)).unwrap();
    paste_budget::apply(
        &conn,
        "2026-12",
        &[PastedItem {
            category_id: Some(groceries.id),
            ..item("Groceries", 45000)
        }],
    )
    .unwrap();
    let plan = budgets::plan(&conn).unwrap();
    let g = plan
        .groups
        .iter()
        .find(|g| g.group_id == groceries.group_id)
        .unwrap();
    assert_eq!(g.amount_cents, 125000);
    assert_eq!(
        category(&conn, "Groceries").budget_cents,
        groceries.budget_cents,
        "the category's own budget is untouched"
    );
}

#[test]
fn a_budget_line_needs_a_category_and_amounts_must_be_positive() {
    let conn = setup();
    assert!(paste_budget::apply(&conn, "2026-12", &[item("Groceries", 45000)]).is_err());
    let groceries = category(&conn, "Groceries");
    assert!(paste_budget::apply(
        &conn,
        "2026-12",
        &[PastedItem {
            category_id: Some(groceries.id),
            ..item("Groceries", 0)
        }]
    )
    .is_err());
}

#[test]
fn a_new_category_named_like_one_you_have_uses_yours() {
    let conn = setup();
    let groceries = category(&conn, "Groceries");
    let before = categories::list(&conn).unwrap().len();
    let items = vec![PastedItem {
        new_category: Some(NewPastedCategory {
            group_id: groceries.group_id,
            emoji: None,
            color: None,
        }),
        ..item("groceries", 30000)
    }];
    paste_budget::apply(&conn, "2026-12", &items).unwrap();
    assert_eq!(categories::list(&conn).unwrap().len(), before);
    assert_eq!(category(&conn, "Groceries").budget_cents, Some(30000));
}

#[test]
fn one_undo_takes_back_everything() {
    let conn = setup();
    let groceries = category(&conn, "Groceries");
    let before_cats = categories::list(&conn).unwrap().len();
    let mut undo = UndoStack::default();
    undo.record(&conn, "Paste a List", |c| {
        paste_budget::apply(
            c,
            "2026-12",
            &[
                PastedItem {
                    category_id: Some(groceries.id),
                    ..item("Groceries", 45000)
                },
                PastedItem {
                    new_category: Some(NewPastedCategory {
                        group_id: groceries.group_id,
                        emoji: None,
                        color: None,
                    }),
                    ..item("Climbing Gym", 6000)
                },
                PastedItem {
                    cadence: Cadence::Yearly,
                    as_bill: true,
                    ..item("Car insurance", 60000)
                },
            ],
        )
    })
    .unwrap();
    assert_eq!(undo.undo(&conn).unwrap().as_deref(), Some("Paste a List"));
    assert_eq!(
        category(&conn, "Groceries").budget_cents,
        groceries.budget_cents
    );
    assert_eq!(categories::list(&conn).unwrap().len(), before_cats);
    assert!(recurrings::list(&conn)
        .unwrap()
        .iter()
        .all(|b| b.name != "Car insurance"));
}
