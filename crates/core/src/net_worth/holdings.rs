//! What an investment account held on a day: a snapshot from a positions file or a brokerage statement. One per account
//! per day; a statement's opening value is a total-only point that never replaces a full snapshot.

use crate::error::Result;
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HoldingKind {
    /// Cash in the account (a money-market core position, a cash balance).
    Cash,
    /// A security with a ticker (daily prices can follow it later).
    Ticker,
    /// A fund known only by its CUSIP: it keeps the file's value.
    Fund,
    /// A cryptocurrency (BTC the coin, not a stock ticker).
    Crypto,
    /// An option contract, kept with its sign (a written call is negative).
    Option,
}

fn kind_str(k: HoldingKind) -> &'static str {
    match k {
        HoldingKind::Cash => "cash",
        HoldingKind::Ticker => "ticker",
        HoldingKind::Fund => "fund",
        HoldingKind::Crypto => "crypto",
        HoldingKind::Option => "option",
    }
}
fn kind_of(s: &str) -> HoldingKind {
    match s {
        "cash" => HoldingKind::Cash,
        "fund" => HoldingKind::Fund,
        "crypto" => HoldingKind::Crypto,
        "option" => HoldingKind::Option,
        _ => HoldingKind::Ticker,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Holding {
    pub symbol: String,
    pub description: String,
    pub kind: HoldingKind,
    /// Millionths of a share.
    pub quantity_micros: Option<i64>,
    /// Millionths of a dollar (of the account's currency).
    pub price_micros: Option<i64>,
    pub value_cents: i64,
    pub cost_cents: Option<i64>,
}

/// What to save: holdings on a day, or (opening) a total alone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub as_of: NaiveDate,
    pub opening: bool,
    /// The total when there are no holdings (an opening value); otherwise the holdings add up to it.
    pub total_cents: Option<i64>,
    pub holdings: Vec<Holding>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSnapshot {
    pub id: i64,
    pub source_id: i64,
    pub as_of: NaiveDate,
    pub total_cents: i64,
    pub cost_cents: Option<i64>,
    pub opening: bool,
    /// From a statement (a PDF) rather than a positions file.
    pub from_statement: bool,
    pub holdings: Vec<Holding>,
}

/// Save what an account held on a day: it replaces that day's snapshot, except that an opening value never replaces a
/// full snapshot. Returns the snapshot's id, or None when an opening value was left out for that reason.
pub fn save_snapshot(
    conn: &Connection,
    source_id: i64,
    s: &Snapshot,
    import_id: Option<i64>,
) -> Result<Option<i64>> {
    crate::db::atomically(conn, |tx| {
        let day = s.as_of.to_string();
        if s.opening {
            let full: i64 = tx.query_row(
                "SELECT count(*) FROM holdings_snapshots WHERE source_id = ?1 AND as_of = ?2 AND opening = 0",
                params![source_id, day],
                |r| r.get(0),
            )?;
            if full > 0 {
                return Ok(None);
            }
        }
        tx.execute(
            "DELETE FROM holdings_snapshots WHERE source_id = ?1 AND as_of = ?2",
            params![source_id, day],
        )?;
        let total = if s.holdings.is_empty() {
            s.total_cents.unwrap_or(0)
        } else {
            s.holdings.iter().map(|h| h.value_cents).sum()
        };
        let costs: Vec<i64> = s.holdings.iter().filter_map(|h| h.cost_cents).collect();
        let cost = (!costs.is_empty()).then(|| costs.iter().sum::<i64>());
        tx.execute(
            "INSERT INTO holdings_snapshots (source_id, as_of, import_id, total_cents, cost_cents, opening) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![source_id, day, import_id, total, cost, s.opening],
        )?;
        let id = tx.last_insert_rowid();
        for h in &s.holdings {
            tx.execute(
                "INSERT INTO holdings (snapshot_id, symbol, description, kind, quantity_micros, price_micros, value_cents, cost_cents)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![id, h.symbol, h.description, kind_str(h.kind), h.quantity_micros, h.price_micros, h.value_cents, h.cost_cents],
            )?;
        }
        Ok(Some(id))
    })
}

/// A snapshot row: id, source, as of, total, cost, opening, from a statement.
type SnapshotRow = (i64, i64, String, i64, Option<i64>, bool, bool);

fn load(
    conn: &Connection,
    where_sql: &str,
    args: &[&dyn rusqlite::ToSql],
) -> Result<Vec<SavedSnapshot>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT s.id, s.source_id, s.as_of, s.total_cents, s.cost_cents, s.opening,
                COALESCE(lower(i.file_name) LIKE '%.pdf', 0)
         FROM holdings_snapshots s LEFT JOIN imports i ON i.id = s.import_id
         WHERE {where_sql} ORDER BY s.as_of, s.id"
    ))?;
    let rows: Vec<SnapshotRow> = stmt
        .query_map(args, |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
            ))
        })?
        .collect::<std::result::Result<_, _>>()?;
    let mut hs = conn.prepare(
        "SELECT symbol, description, kind, quantity_micros, price_micros, value_cents, cost_cents FROM holdings WHERE snapshot_id = ?1 ORDER BY id",
    )?;
    rows.into_iter()
        .map(
            |(id, source_id, as_of, total_cents, cost_cents, opening, from_statement)| {
                let holdings = hs
                    .query_map([id], |r| {
                        Ok(Holding {
                            symbol: r.get(0)?,
                            description: r.get(1)?,
                            kind: kind_of(&r.get::<_, String>(2)?),
                            quantity_micros: r.get(3)?,
                            price_micros: r.get(4)?,
                            value_cents: r.get(5)?,
                            cost_cents: r.get(6)?,
                        })
                    })?
                    .collect::<std::result::Result<_, _>>()?;
                Ok(SavedSnapshot {
                    id,
                    source_id,
                    as_of: NaiveDate::parse_from_str(&as_of, "%Y-%m-%d").unwrap_or_default(),
                    total_cents,
                    cost_cents,
                    opening,
                    from_statement,
                    holdings,
                })
            },
        )
        .collect()
}

/// Every snapshot of an account, oldest first.
pub fn snapshots(conn: &Connection, source_id: i64) -> Result<Vec<SavedSnapshot>> {
    load(conn, "s.source_id = ?1", &[&source_id])
}

/// The account's latest snapshot on or before `day`.
pub fn latest_snapshot(
    conn: &Connection,
    source_id: i64,
    day: NaiveDate,
) -> Result<Option<SavedSnapshot>> {
    Ok(load(
        conn,
        "s.source_id = ?1 AND s.as_of <= ?2",
        &[&source_id, &day.to_string()],
    )?
    .pop())
}

/// Whether an account holds investments (has any snapshot): its value is its snapshots, not rolled transactions.
pub fn is_investment(conn: &Connection, source_id: i64) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM holdings_snapshots WHERE source_id = ?1)",
        [source_id],
        |r| r.get(0),
    )?)
}
