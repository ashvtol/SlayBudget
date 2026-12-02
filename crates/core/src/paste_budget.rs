//! Budget from a pasted list (spec/SPEC-paste-budget.md). The app reads the pasted text and you review every line;
//! this saves the lines you kept, together: budgets (from `month` on), bills (new, or yours moved to the pasted
//! price), and the new categories they need. Run inside one undo step.

use crate::analytics::recurring::Cadence;
use crate::categories::{self, CategoryKind, NewCategory};
use crate::error::{CoreError, Result};
use crate::recurrings::{self, MatchKind, NewRecurring};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

/// A category to create for a line, in the group you picked.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPastedCategory {
    pub group_id: i64,
    pub emoji: Option<String>,
    pub color: Option<String>,
}

/// One reviewed line: its name and amount (in the display currency), how often, and what it becomes.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PastedItem {
    pub name: String,
    pub cents: i64,
    pub cadence: Cadence,
    /// A bill (else a monthly budget).
    pub as_bill: bool,
    /// Your category, or a new one (a budget needs one of them; a bill may have neither).
    pub category_id: Option<i64>,
    pub new_category: Option<NewPastedCategory>,
    /// Your bill this line moves to the pasted price.
    pub bill_id: Option<i64>,
}

/// Save the lines; returns how many were saved.
pub fn apply(conn: &Connection, month: &str, items: &[PastedItem]) -> Result<usize> {
    for i in items {
        if i.cents <= 0 {
            return Err(CoreError::Invalid(format!(
                "{}: the amount must be more than 0",
                i.name
            )));
        }
        if !i.as_bill && i.category_id.is_none() && i.new_category.is_none() {
            return Err(CoreError::Invalid(format!(
                "{}: a budget needs a category",
                i.name
            )));
        }
    }
    // Budgets are kept in the currency you see; bills in the charges' currency.
    crate::budgets::adopt_display_currency(conn)?;
    let shown = crate::fx::Shown::of(conn);
    crate::db::atomically(conn, |c| {
        for i in items {
            let category = match (&i.category_id, &i.new_category) {
                (Some(id), _) => Some(*id),
                (None, Some(new)) => Some(category_for(c, &i.name, new)?),
                _ => None,
            };
            if i.as_bill {
                let (min, max) = recurrings::band_around(shown.charge_back(i.cents));
                match i.bill_id {
                    Some(id) => {
                        let mut rule = recurrings::rule_of(&recurrings::get(c, id)?);
                        rule.min_cents = min;
                        rule.max_cents = max;
                        rule.frequency = i.cadence;
                        if rule.category_id.is_none() {
                            rule.category_id = category;
                        }
                        recurrings::update(c, id, &rule)?;
                    }
                    None => {
                        recurrings::create(
                            c,
                            &NewRecurring {
                                name: i.name.trim().to_string(),
                                category_id: category,
                                match_kind: MatchKind::Contains,
                                pattern: categories::normalized_name(&i.name),
                                min_cents: min,
                                max_cents: max,
                                frequency: i.cadence,
                                day_of_month: None,
                                also_matches: Vec::new(),
                                paid_back_by: None,
                                schedule: Default::default(),
                            },
                        )?;
                    }
                }
            } else if let Some(id) = category {
                budget(c, month, id, i.cents)?;
            }
        }
        Ok(())
    })?;
    Ok(items.len())
}

/// The category a new-category line lands in: yours if one has its name already, else a new one in the group.
fn category_for(conn: &Connection, name: &str, new: &NewPastedCategory) -> Result<i64> {
    let wanted = categories::normalized_name(name);
    if let Some(c) = categories::list(conn)?
        .into_iter()
        .find(|c| !c.archived && categories::normalized_name(&c.name) == wanted)
    {
        return Ok(c.id);
    }
    let group: Option<String> = conn
        .query_row(
            "SELECT name FROM category_groups WHERE id = ?1",
            [new.group_id],
            |r| r.get(0),
        )
        .optional()?;
    let group = group.ok_or_else(|| CoreError::NotFound(format!("group {}", new.group_id)))?;
    categories::create(
        conn,
        &NewCategory {
            group,
            name: title(name),
            emoji: new.emoji.clone(),
            color: new.color.clone(),
            budget_cents: None,
            excluded: false,
            kind: CategoryKind::Expense,
        },
    )
}

/// A monthly budget: the category's own, or added to its group's shared budget.
fn budget(conn: &Connection, month: &str, id: i64, cents: i64) -> Result<()> {
    let shared: Option<(i64, i64)> = conn
        .query_row(
            "SELECT g.id, g.budget_cents FROM categories c JOIN category_groups g ON g.id = c.group_id
             WHERE c.id = ?1 AND g.budget_cents IS NOT NULL",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    match shared {
        Some((group, now)) => {
            conn.execute(
                "UPDATE category_groups SET budget_cents = ?1 WHERE id = ?2",
                params![now + cents, group],
            )?;
            Ok(())
        }
        // As "Use suggested budgets" does: the budget from this month on.
        None => {
            conn.execute(
                "UPDATE categories SET budget_cents = ?1 WHERE id = ?2",
                params![cents, id],
            )?;
            conn.execute(
                "DELETE FROM category_budget_months WHERE category_id = ?1 AND month >= ?2",
                params![id, month],
            )?;
            Ok(())
        }
    }
}

/// "car insurance" → "Car Insurance": a pasted name as a category name.
fn title(name: &str) -> String {
    name.split_whitespace()
        .map(|w| {
            let mut ch = w.chars();
            match ch.next() {
                Some(f) => f.to_uppercase().chain(ch).collect::<String>(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}
