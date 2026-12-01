//! An account's balance on a day: its newest known balance (a statement's closing balance, or one you set) on or
//! before that day, plus its transactions since; before every known balance, the earliest one minus the
//! transactions between. Only your own transactions move it: nothing is guessed.

use crate::error::Result;
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

/// Where the known balance came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    Statement,
    Set,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountBalance {
    pub source_id: i64,
    /// In the account's currency: held positive, owed negative.
    pub cents: i64,
    pub currency: String,
    /// In your display currency, at the day's rate.
    pub display_cents: i64,
    pub origin: Origin,
    /// The known balance's date.
    pub anchor_on: NaiveDate,
    /// Transactions added since it (0 when rolled back).
    pub since: u32,
}

/// A known balance: (date, set by you?, cents). Set balances sort after statements on the same day, so they win.
type Anchor = (NaiveDate, bool, i64);

fn anchors(conn: &Connection, source_id: i64) -> Result<Vec<Anchor>> {
    let mut stmt = conn.prepare(
        "SELECT balance_on, 0, balance_cents, id FROM imports WHERE source_id = ?1 AND balance_cents IS NOT NULL AND balance_on IS NOT NULL
         UNION ALL
         SELECT on_date, 1, cents, id FROM account_balances WHERE source_id = ?1
         ORDER BY 1, 2, 4",
    )?;
    let rows = stmt.query_map([source_id], |r| {
        let on: String = r.get(0)?;
        Ok((on, r.get::<_, i64>(1)? == 1, r.get::<_, i64>(2)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (on, set, cents) = row?;
        if let Ok(on) = NaiveDate::parse_from_str(&on, "%Y-%m-%d") {
            out.push((on, set, cents));
        }
    }
    Ok(out)
}

/// The sum and count of an account's transactions posted after `after` through `through` (a split counts once).
fn moved(
    conn: &Connection,
    source_id: i64,
    after: NaiveDate,
    through: NaiveDate,
) -> Result<(i64, u32)> {
    Ok(conn.query_row(
        "SELECT COALESCE(SUM(amount_cents), 0), count(*) FROM transactions
         WHERE source_id = ?1 AND parent_id IS NULL AND posted_on > ?2 AND posted_on <= ?3",
        params![source_id, after.to_string(), through.to_string()],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?)
}

/// The account's balance on `day`, or None when nothing tells it (no statement balance and none set).
pub fn account_balance(
    conn: &Connection,
    source_id: i64,
    day: NaiveDate,
) -> Result<Option<AccountBalance>> {
    let known = anchors(conn, source_id)?;
    let currency: String = conn.query_row(
        "SELECT currency FROM sources WHERE id = ?1",
        [source_id],
        |r| r.get(0),
    )?;
    let (anchor, cents, since) = match known.iter().rev().find(|a| a.0 <= day) {
        Some(&a) => {
            let (sum, n) = moved(conn, source_id, a.0, day)?;
            (a, a.2 + sum, n)
        }
        None => match known.first() {
            Some(&a) => {
                let (sum, _) = moved(conn, source_id, day, a.0)?;
                (a, a.2 - sum, 0)
            }
            None => return Ok(None),
        },
    };
    let display_cents: i64 = conn.query_row(
        "SELECT display_cents(?1, ?2, ?3)",
        params![cents, currency, day.to_string()],
        |r| r.get(0),
    )?;
    Ok(Some(AccountBalance {
        source_id,
        cents,
        currency,
        display_cents,
        origin: if anchor.1 {
            Origin::Set
        } else {
            Origin::Statement
        },
        anchor_on: anchor.0,
        since,
    }))
}
