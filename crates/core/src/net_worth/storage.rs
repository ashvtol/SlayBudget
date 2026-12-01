//! Saving what you tell net worth: balances you set, assets and loans with their dated values, and goals.

use crate::error::{CoreError, Result};
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssetKind {
    Home,
    Vehicle,
    Cash,
    Metals,
    Investments,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DebtKind {
    Mortgage,
    Car,
    Student,
    Personal,
    Other,
}

fn asset_kind_str(k: AssetKind) -> &'static str {
    match k {
        AssetKind::Home => "home",
        AssetKind::Vehicle => "vehicle",
        AssetKind::Cash => "cash",
        AssetKind::Metals => "metals",
        AssetKind::Investments => "investments",
        AssetKind::Other => "other",
    }
}
fn asset_kind_of(s: &str) -> AssetKind {
    match s {
        "home" => AssetKind::Home,
        "vehicle" => AssetKind::Vehicle,
        "cash" => AssetKind::Cash,
        "metals" => AssetKind::Metals,
        "investments" => AssetKind::Investments,
        _ => AssetKind::Other,
    }
}
fn debt_kind_str(k: DebtKind) -> &'static str {
    match k {
        DebtKind::Mortgage => "mortgage",
        DebtKind::Car => "car",
        DebtKind::Student => "student",
        DebtKind::Personal => "personal",
        DebtKind::Other => "other",
    }
}
fn debt_kind_of(s: &str) -> DebtKind {
    match s {
        "mortgage" => DebtKind::Mortgage,
        "car" => DebtKind::Car,
        "student" => DebtKind::Student,
        "personal" => DebtKind::Personal,
        _ => DebtKind::Other,
    }
}

/// An amount on a date.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dated {
    pub cents: i64,
    pub on: NaiveDate,
}

/// A balance you set on an account: held positive, owed negative.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetBalance {
    pub id: i64,
    pub source_id: i64,
    pub cents: i64,
    pub on: NaiveDate,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewAsset {
    pub name: String,
    pub kind: AssetKind,
    pub profile_id: Option<i64>,
    pub cents: i64,
    pub on: NaiveDate,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: i64,
    pub name: String,
    pub kind: AssetKind,
    pub profile_id: Option<i64>,
    /// Oldest first.
    pub values: Vec<Dated>,
}

/// A loan's details (its balance is dated, kept apart).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebtDetails {
    pub name: String,
    pub kind: DebtKind,
    pub profile_id: Option<i64>,
    /// Yearly rate in basis points (6.10% = 610).
    pub apr_bp: Option<i64>,
    pub payment_cents: Option<i64>,
    /// The bill that pays it.
    pub paid_by: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewDebt {
    #[serde(flatten)]
    pub details: DebtDetails,
    /// Owed, positive.
    pub cents: i64,
    pub on: NaiveDate,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Debt {
    pub id: i64,
    #[serde(flatten)]
    pub details: DebtDetails,
    /// Owed, oldest first.
    pub balances: Vec<Dated>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewGoal {
    pub name: String,
    pub target_cents: i64,
    pub by_date: Option<NaiveDate>,
    /// Progress by hand, when not linked to an account.
    pub have_cents: Option<i64>,
    /// The account whose balance is the progress.
    pub source_id: Option<i64>,
    pub profile_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub id: i64,
    #[serde(flatten)]
    pub goal: NewGoal,
}

fn invalid(msg: &str) -> CoreError {
    CoreError::Invalid(msg.into())
}
fn name_of(name: &str) -> Result<String> {
    let n = name.trim();
    if n.is_empty() {
        return Err(invalid("A name is needed"));
    }
    Ok(n.to_string())
}
fn date_of(s: String) -> NaiveDate {
    NaiveDate::parse_from_str(&s, "%Y-%m-%d").unwrap_or_default()
}

/// "Balance today" on an account (held positive, owed negative).
pub fn set_balance(conn: &Connection, source_id: i64, cents: i64, on: NaiveDate) -> Result<i64> {
    conn.execute(
        "INSERT INTO account_balances (source_id, cents, on_date) VALUES (?1, ?2, ?3)",
        params![source_id, cents, on.to_string()],
    )?;
    Ok(conn.last_insert_rowid())
}

/// Every balance you set, oldest first.
pub fn set_balances(conn: &Connection) -> Result<Vec<SetBalance>> {
    let mut stmt = conn.prepare(
        "SELECT id, source_id, cents, on_date FROM account_balances ORDER BY on_date, id",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(SetBalance {
            id: r.get(0)?,
            source_id: r.get(1)?,
            cents: r.get(2)?,
            on: date_of(r.get(3)?),
        })
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

fn check_value(cents: i64) -> Result<()> {
    if cents < 0 {
        return Err(invalid("A value can't be below $0"));
    }
    Ok(())
}

pub fn add_asset(conn: &Connection, a: &NewAsset) -> Result<i64> {
    let name = name_of(&a.name)?;
    check_value(a.cents)?;
    crate::db::atomically(conn, |tx| {
        tx.execute(
            "INSERT INTO assets (profile_id, name, kind) VALUES (?1, ?2, ?3)",
            params![a.profile_id, name, asset_kind_str(a.kind)],
        )?;
        let id = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO asset_values (asset_id, cents, on_date) VALUES (?1, ?2, ?3)",
            params![id, a.cents, a.on.to_string()],
        )?;
        Ok(id)
    })
}

/// A new value for an asset; its old values stay as its history.
pub fn set_asset_value(conn: &Connection, id: i64, cents: i64, on: NaiveDate) -> Result<()> {
    check_value(cents)?;
    conn.execute(
        "INSERT INTO asset_values (asset_id, cents, on_date) VALUES (?1, ?2, ?3)",
        params![id, cents, on.to_string()],
    )?;
    Ok(())
}

pub fn update_asset(
    conn: &Connection,
    id: i64,
    name: &str,
    kind: AssetKind,
    profile_id: Option<i64>,
) -> Result<()> {
    let name = name_of(name)?;
    conn.execute(
        "UPDATE assets SET name = ?1, kind = ?2, profile_id = ?3 WHERE id = ?4",
        params![name, asset_kind_str(kind), profile_id, id],
    )?;
    Ok(())
}

pub fn delete_asset(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM assets WHERE id = ?1", [id])?;
    Ok(())
}

fn dated(conn: &Connection, sql: &str, id: i64) -> Result<Vec<Dated>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([id], |r| {
        Ok(Dated {
            cents: r.get(0)?,
            on: date_of(r.get(1)?),
        })
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

pub fn assets(conn: &Connection) -> Result<Vec<Asset>> {
    let mut stmt = conn.prepare("SELECT id, name, kind, profile_id FROM assets ORDER BY id")?;
    let rows: Vec<(i64, String, String, Option<i64>)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<std::result::Result<_, _>>()?;
    rows.into_iter()
        .map(|(id, name, kind, profile_id)| {
            Ok(Asset {
                id,
                name,
                kind: asset_kind_of(&kind),
                profile_id,
                values: dated(conn, "SELECT cents, on_date FROM asset_values WHERE asset_id = ?1 ORDER BY on_date, id", id)?,
            })
        })
        .collect()
}

fn check_debt(d: &DebtDetails) -> Result<String> {
    let name = name_of(&d.name)?;
    if d.apr_bp.is_some_and(|r| !(0..=10_000).contains(&r)) {
        return Err(invalid("A rate is between 0% and 100%"));
    }
    if d.payment_cents.is_some_and(|p| p <= 0) {
        return Err(invalid("A payment is more than $0"));
    }
    Ok(name)
}

pub fn add_debt(conn: &Connection, d: &NewDebt) -> Result<i64> {
    let name = check_debt(&d.details)?;
    check_value(d.cents)?;
    crate::db::atomically(conn, |tx| {
        tx.execute(
            "INSERT INTO debts (profile_id, name, kind, apr_bp, payment_cents, paid_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![d.details.profile_id, name, debt_kind_str(d.details.kind), d.details.apr_bp, d.details.payment_cents, d.details.paid_by],
        )?;
        let id = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO debt_balances (debt_id, cents, on_date) VALUES (?1, ?2, ?3)",
            params![id, d.cents, d.on.to_string()],
        )?;
        Ok(id)
    })
}

pub fn update_debt(conn: &Connection, id: i64, d: &DebtDetails) -> Result<()> {
    let name = check_debt(d)?;
    conn.execute(
        "UPDATE debts SET profile_id = ?1, name = ?2, kind = ?3, apr_bp = ?4, payment_cents = ?5, paid_by = ?6 WHERE id = ?7",
        params![d.profile_id, name, debt_kind_str(d.kind), d.apr_bp, d.payment_cents, d.paid_by, id],
    )?;
    Ok(())
}

/// What a loan owes on a date (this resets any estimate from its payments).
pub fn set_debt_balance(conn: &Connection, id: i64, cents: i64, on: NaiveDate) -> Result<()> {
    check_value(cents)?;
    conn.execute(
        "INSERT INTO debt_balances (debt_id, cents, on_date) VALUES (?1, ?2, ?3)",
        params![id, cents, on.to_string()],
    )?;
    Ok(())
}

pub fn delete_debt(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM debts WHERE id = ?1", [id])?;
    Ok(())
}

pub fn debts(conn: &Connection) -> Result<Vec<Debt>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, kind, profile_id, apr_bp, payment_cents, paid_by FROM debts ORDER BY id",
    )?;
    type Row = (
        i64,
        String,
        String,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
    );
    let rows: Vec<Row> = stmt
        .query_map([], |r| {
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
    rows.into_iter()
        .map(|(id, name, kind, profile_id, apr_bp, payment_cents, paid_by)| {
            Ok(Debt {
                id,
                details: DebtDetails { name, kind: debt_kind_of(&kind), profile_id, apr_bp, payment_cents, paid_by },
                balances: dated(conn, "SELECT cents, on_date FROM debt_balances WHERE debt_id = ?1 ORDER BY on_date, id", id)?,
            })
        })
        .collect()
}

fn check_goal(g: &NewGoal) -> Result<String> {
    let name = name_of(&g.name)?;
    if g.target_cents <= 0 {
        return Err(invalid("A goal is more than $0"));
    }
    if g.have_cents.is_some_and(|h| h < 0) {
        return Err(invalid("What you have can't be below $0"));
    }
    Ok(name)
}

pub fn add_goal(conn: &Connection, g: &NewGoal) -> Result<i64> {
    let name = check_goal(g)?;
    conn.execute(
        "INSERT INTO goals (profile_id, name, target_cents, by_date, have_cents, source_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![g.profile_id, name, g.target_cents, g.by_date.map(|d| d.to_string()), g.have_cents, g.source_id],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn update_goal(conn: &Connection, id: i64, g: &NewGoal) -> Result<()> {
    let name = check_goal(g)?;
    conn.execute(
        "UPDATE goals SET profile_id = ?1, name = ?2, target_cents = ?3, by_date = ?4, have_cents = ?5, source_id = ?6 WHERE id = ?7",
        params![g.profile_id, name, g.target_cents, g.by_date.map(|d| d.to_string()), g.have_cents, g.source_id, id],
    )?;
    Ok(())
}

pub fn delete_goal(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM goals WHERE id = ?1", [id])?;
    Ok(())
}

pub fn goals(conn: &Connection) -> Result<Vec<Goal>> {
    let mut stmt = conn.prepare("SELECT id, name, target_cents, by_date, have_cents, source_id, profile_id FROM goals ORDER BY id")?;
    let rows = stmt.query_map([], |r| {
        Ok(Goal {
            id: r.get(0)?,
            goal: NewGoal {
                name: r.get(1)?,
                target_cents: r.get(2)?,
                by_date: r.get::<_, Option<String>>(3)?.map(date_of),
                have_cents: r.get(4)?,
                source_id: r.get(5)?,
                profile_id: r.get(6)?,
            },
        })
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}
