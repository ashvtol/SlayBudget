//! Budget status for the current month (a pay cycle with "Month starts on"): spent, remaining, and a
//! straight-line projection to month end.

use crate::analytics::aggregate::{category_totals, DateRange};
use crate::categories::{self, Category};
use crate::error::Result;
use crate::profiles::ProfileId;
use chrono::NaiveDate;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetStatus {
    pub category_id: i64,
    pub budget_cents: i64,
    pub spent_cents: i64,
    pub remaining_cents: i64,
    /// Spend extrapolated to month end at the current daily pace.
    pub projected_cents: i64,
    pub over_budget: bool,
    /// What its bills charged this month (bills are paid once a month, so a projection counts them as they are).
    pub bill_cents: i64,
}

/// Budget status for every category with a budget, for the month containing `today`.
pub fn month_status(
    conn: &Connection,
    profile_id: Option<ProfileId>,
    today: NaiveDate,
) -> Result<Vec<BudgetStatus>> {
    let start = crate::cycle::start_day(conn)?;
    let (first, last) = crate::cycle::bounds(today, start);
    let range = DateRange {
        from: Some(first),
        to: Some(today),
    };
    let spent: HashMap<Option<i64>, i64> = category_totals(conn, profile_id, range)?
        .into_iter()
        .map(|c| (c.category_id, c.total_cents))
        .collect();
    let billed = bill_spending(conn, profile_id, first, today)?;

    let day = (today - first).num_days() + 1;
    let total_days = (last - first).num_days() + 1;

    // This month's budgets (overrides win; members of a shared group budget are left out).
    let month = crate::cycle::key(today, start);
    let budgets: HashMap<i64, i64> = crate::budgets::effective_budgets(conn, &month)?
        .into_iter()
        .collect();
    let mut out = Vec::new();
    for cat in categories::list(conn)? {
        let Category { id, excluded, .. } = cat;
        let Some(&budget) = budgets.get(&id) else {
            continue;
        };
        if excluded || budget <= 0 {
            continue;
        }
        let spent_cents = *spent.get(&Some(id)).unwrap_or(&0);
        let projected_cents = if day > 0 {
            spent_cents * total_days / day
        } else {
            spent_cents
        };
        out.push(BudgetStatus {
            category_id: id,
            budget_cents: budget,
            spent_cents,
            remaining_cents: budget - spent_cents,
            projected_cents,
            over_budget: spent_cents > budget,
            bill_cents: *billed.get(&id).unwrap_or(&0),
        });
    }
    out.sort_by_key(|b| std::cmp::Reverse(b.spent_cents));
    Ok(out)
}

/// Net spending on bills per category between two days (inclusive), in positive display cents.
fn bill_spending(
    conn: &Connection,
    profile_id: Option<ProfileId>,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<HashMap<i64, i64>> {
    let mut stmt = conn.prepare(
        "SELECT category_id, -sum(display_cents(amount_cents, currency, posted_on)) FROM transactions
         WHERE type = 'regular' AND recurring_id IS NOT NULL AND category_id IS NOT NULL AND parent_id IS NULL
           AND posted_on >= ?1 AND posted_on <= ?2 AND (?3 IS NULL OR profile_id = ?3)
         GROUP BY category_id",
    )?;
    let rows = stmt
        .query_map(
            rusqlite::params![from.to_string(), to.to_string(), profile_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?
        .collect::<std::result::Result<_, _>>()?;
    Ok(rows)
}
