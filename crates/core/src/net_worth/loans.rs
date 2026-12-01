//! Loans: when one is paid off, and what it owes now when a bill pays it (each payment less a month's interest, an
//! estimate until you set the balance again).

use crate::error::Result;
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

/// A month's interest on `balance` at `apr_bp` (basis points a year), in whole cents.
pub fn first_month_interest(balance: i64, apr_bp: i64) -> i64 {
    (balance as f64 * apr_bp as f64 / 10_000.0 / 12.0).round() as i64
}

/// Months to pay off `balance` at `apr_bp` with `payment` a month; None when the payment doesn't cover the interest.
pub fn payoff_months(balance: i64, apr_bp: i64, payment: i64) -> Option<u32> {
    if balance <= 0 {
        return Some(0);
    }
    if payment <= 0 {
        return None;
    }
    if apr_bp <= 0 {
        return Some(((balance + payment - 1) / payment) as u32);
    }
    let r = apr_bp as f64 / 10_000.0 / 12.0;
    let covered = r * balance as f64 / payment as f64;
    if covered >= 1.0 {
        return None;
    }
    Some((-(1.0 - covered).ln() / (1.0 + r).ln()).ceil() as u32)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebtBalance {
    /// Owed, positive.
    pub cents: i64,
    /// The balance you set last (on or before the day).
    pub anchor_on: NaiveDate,
    /// Worked out from payments since, not set by you.
    pub estimate: bool,
    pub payments: u32,
}

/// What a loan owes on `day`: the balance you set last, then each payment of the bill that pays it since, less a
/// month's interest (or whole, with no rate), never below 0. None before any balance was set.
pub fn debt_balance(
    conn: &Connection,
    debt_id: i64,
    day: NaiveDate,
) -> Result<Option<DebtBalance>> {
    let (apr, paid_by): (Option<i64>, Option<i64>) = conn.query_row(
        "SELECT apr_bp, paid_by FROM debts WHERE id = ?1",
        [debt_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let anchor: Option<(String, i64)> = conn
        .query_row(
            "SELECT on_date, cents FROM debt_balances WHERE debt_id = ?1 AND on_date <= ?2 ORDER BY on_date DESC, id DESC LIMIT 1",
            params![debt_id, day.to_string()],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map(Some)
        .or_else(|e| if e == rusqlite::Error::QueryReturnedNoRows { Ok(None) } else { Err(e) })?;
    let Some((on, mut cents)) = anchor else {
        return Ok(None);
    };
    let anchor_on = NaiveDate::parse_from_str(&on, "%Y-%m-%d").unwrap_or(day);
    let mut payments = 0;
    if let Some(bill) = paid_by {
        let mut stmt = conn.prepare(
            "SELECT -amount_cents FROM transactions
             WHERE recurring_id = ?1 AND parent_id IS NULL AND amount_cents < 0 AND posted_on > ?2 AND posted_on <= ?3
             ORDER BY posted_on, id",
        )?;
        let paid = stmt.query_map(params![bill, on, day.to_string()], |r| r.get::<_, i64>(0))?;
        for payment in paid {
            let payment = payment?;
            let interest = apr.map(|a| first_month_interest(cents, a)).unwrap_or(0);
            cents = (cents - (payment - interest)).max(0);
            payments += 1;
        }
    }
    Ok(Some(DebtBalance {
        cents,
        anchor_on,
        estimate: payments > 0,
        payments,
    }))
}
