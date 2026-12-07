//! Investments: every investment account's holdings on a day (at daily closes when they're on), combined across
//! accounts in your display currency, by type, with the day's movers. Mirrors `src/lib/investments.ts`.

use crate::error::Result;
use crate::net_worth::holdings::{self, Holding, HoldingKind};
use crate::prices::{self, PricedHolding};
use chrono::NaiveDate;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// One account's part of a combined holding.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub source_id: i64,
    pub name: String,
    pub as_of: NaiveDate,
    pub quantity_micros: Option<i64>,
    /// In your display currency.
    pub value_cents: i64,
    pub cost_cents: Option<i64>,
}

/// A holding across every account that holds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Combined {
    /// The symbol (upper case); `cash` for cash without one; `desc:` and the description for a holding without one.
    pub key: String,
    pub symbol: String,
    pub description: String,
    /// stocks, etfs, stocks_etfs, funds, crypto, options, cash or other.
    pub asset_type: String,
    /// Summed when every account knows it.
    pub quantity_micros: Option<i64>,
    pub price_micros: Option<i64>,
    pub price_on: Option<NaiveDate>,
    pub change_cents: Option<i64>,
    pub value_cents: i64,
    /// Summed only when every account knows its cost.
    pub cost_cents: Option<i64>,
    /// Accounts that don't know this holding's cost.
    pub cost_unknown: u32,
    pub accounts: Vec<Part>,
}

/// A type's share of the whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Slice {
    pub asset_type: String,
    pub value_cents: i64,
    /// Of the positive slices' sum; 0 for a negative slice.
    pub share_bp: i64,
}

/// A holding that moved today.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mover {
    pub key: String,
    pub change_cents: i64,
    pub value_cents: i64,
    /// Of the value the day before, in basis points.
    pub change_bp: i64,
}

/// One investment account on a day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountValue {
    pub source_id: i64,
    pub name: String,
    /// Its latest file's date.
    pub as_of: NaiveDate,
    /// In your display currency.
    pub value_cents: i64,
    pub day_change_cents: Option<i64>,
    pub priced_on: Option<NaiveDate>,
}

/// Every investment account on a day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Investments {
    pub accounts: u32,
    /// Equal to Net worth's investment accounts on the same day.
    pub total_cents: i64,
    pub day_change_cents: Option<i64>,
    pub priced_on: Option<NaiveDate>,
    /// The latest file's date.
    pub as_of: Option<NaiveDate>,
    /// Each account, largest first.
    pub account_values: Vec<AccountValue>,
    pub allocation: Vec<Slice>,
    pub holdings: Vec<Combined>,
    pub gainers: Vec<Mover>,
    pub losers: Vec<Mover>,
}

/// How holdings combine: by symbol, cash together, otherwise by description.
pub fn key_of(h: &Holding) -> String {
    if !h.symbol.is_empty() {
        h.symbol.to_uppercase()
    } else if h.kind == HoldingKind::Cash {
        "cash".into()
    } else {
        format!("desc:{}", h.description)
    }
}

/// A holding's type: the price source's when it's known, else the file's.
fn type_of(h: &Holding, source_kind: Option<&str>) -> &'static str {
    match (h.kind, source_kind) {
        (HoldingKind::Cash, _) | (_, Some("MONEYMARKET")) => "cash",
        (HoldingKind::Crypto, _) | (_, Some("CRYPTOCURRENCY")) => "crypto",
        (HoldingKind::Option, _) => "options",
        (_, Some("EQUITY")) => "stocks",
        (_, Some("ETF")) => "etfs",
        (_, Some("MUTUALFUND")) | (HoldingKind::Fund, None) => "funds",
        (HoldingKind::Ticker, None) => "stocks_etfs",
        _ => "other",
    }
}

/// Investment accounts in view: (source id, name).
pub(crate) fn investment_accounts(
    conn: &Connection,
    profile: Option<i64>,
) -> Result<Vec<(i64, String)>> {
    let mut out = Vec::new();
    for (id, name, ..) in crate::net_worth::accounts_of(conn, profile)? {
        if holdings::is_investment(conn, id)? {
            out.push((id, name));
        }
    }
    Ok(out)
}

/// An amount in an account's currency on a day, in your display currency.
pub(crate) fn to_display(
    conn: &Connection,
    cents: i64,
    source_id: i64,
    day: NaiveDate,
) -> Result<i64> {
    Ok(conn
        .prepare_cached(
            "SELECT display_cents(?1, (SELECT currency FROM sources WHERE id = ?2), ?3)",
        )?
        .query_row(rusqlite::params![cents, source_id, day.to_string()], |r| {
            r.get(0)
        })?)
}

/// The three biggest gainers and losers by percent of the day before, from (key, change, value) rows. A row without a
/// change, with no change, or worth nothing the day before isn't a mover.
pub fn movers(rows: impl Iterator<Item = (String, Option<i64>, i64)>) -> (Vec<Mover>, Vec<Mover>) {
    let mut all: Vec<Mover> = rows
        .filter_map(|(key, change, value)| {
            let change = change.filter(|c| *c != 0)?;
            let base = value - change;
            (base > 0).then(|| Mover {
                key,
                change_cents: change,
                value_cents: value,
                change_bp: (i128::from(change) * 10_000 / i128::from(base)) as i64,
            })
        })
        .collect();
    all.sort_by(|a, b| {
        b.change_bp
            .cmp(&a.change_bp)
            .then(b.value_cents.cmp(&a.value_cents))
            .then(a.key.cmp(&b.key))
    });
    let gainers: Vec<Mover> = all
        .iter()
        .filter(|m| m.change_bp > 0)
        .take(3)
        .cloned()
        .collect();
    let mut losers: Vec<Mover> = all.into_iter().filter(|m| m.change_bp < 0).collect();
    losers.sort_by(|a, b| {
        a.change_bp
            .cmp(&b.change_bp)
            .then(b.value_cents.cmp(&a.value_cents))
            .then(a.key.cmp(&b.key))
    });
    losers.truncate(3);
    (gainers, losers)
}

/// Adds one account's holding to its combined row.
fn add(
    rows: &mut Vec<Combined>,
    p: &PricedHolding,
    asset_type: &str,
    part: Part,
    change: Option<i64>,
) {
    let h = &p.holding;
    let key = key_of(h);
    let i = match rows.iter().position(|r| r.key == key) {
        Some(i) => i,
        None => {
            rows.push(Combined {
                key,
                symbol: h.symbol.to_uppercase(),
                description: h.description.clone(),
                asset_type: asset_type.into(),
                quantity_micros: Some(0),
                price_micros: h.price_micros,
                price_on: p.price_on,
                change_cents: None,
                value_cents: 0,
                cost_cents: Some(0),
                cost_unknown: 0,
                accounts: Vec::new(),
            });
            rows.len() - 1
        }
    };
    let r = &mut rows[i];
    r.quantity_micros = match (r.quantity_micros, part.quantity_micros) {
        (Some(a), Some(b)) => Some(a + b),
        _ => None,
    };
    r.value_cents += part.value_cents;
    match (r.cost_cents, part.cost_cents) {
        (Some(a), Some(b)) => r.cost_cents = Some(a + b),
        (_, None) => {
            r.cost_cents = None;
            r.cost_unknown += 1;
        }
        _ => {}
    }
    if let Some(c) = change {
        r.change_cents = Some(r.change_cents.unwrap_or(0) + c);
    }
    if p.price_on.is_some() && p.price_on >= r.price_on {
        r.price_on = p.price_on;
        r.price_micros = h.price_micros;
        r.description = h.description.clone();
    }
    r.accounts.push(part);
}

/// Every investment account in view on `day`.
pub fn summary(conn: &Connection, profile: Option<i64>, day: NaiveDate) -> Result<Investments> {
    let accounts = investment_accounts(conn, profile)?;
    let mut rows: Vec<Combined> = Vec::new();
    let mut account_values: Vec<AccountValue> = Vec::new();
    let (mut total, mut day_change, mut any_change) = (0, 0, false);
    let (mut priced_on, mut as_of) = (None, None);
    for (source_id, name) in &accounts {
        let Some(v) = prices::value_on(conn, *source_id, day)? else {
            continue;
        };
        let value = to_display(conn, v.total_cents, *source_id, day)?;
        total += value;
        let change = match v.day_change_cents {
            Some(c) => Some(to_display(conn, c, *source_id, day)?),
            None => None,
        };
        if let Some(c) = change {
            day_change += c;
            any_change = true;
        }
        account_values.push(AccountValue {
            source_id: *source_id,
            name: name.clone(),
            as_of: v.as_of,
            value_cents: value,
            day_change_cents: change,
            priced_on: v.priced_on,
        });
        priced_on = priced_on.max(v.priced_on);
        as_of = as_of.max(Some(v.as_of));
        let symbols: Vec<&str> = v
            .holdings
            .iter()
            .filter(|p| !p.holding.symbol.is_empty())
            .map(|p| p.holding.symbol.as_str())
            .collect();
        let kinds = prices::kinds_of(conn, &symbols)?;
        for p in &v.holdings {
            let h = &p.holding;
            let source_kind = kinds.get(&h.symbol).and_then(|k| k.0.as_deref());
            let part = Part {
                source_id: *source_id,
                name: name.clone(),
                as_of: v.as_of,
                quantity_micros: h.quantity_micros,
                value_cents: to_display(conn, h.value_cents, *source_id, day)?,
                cost_cents: match h.cost_cents {
                    Some(c) => Some(to_display(conn, c, *source_id, day)?),
                    None => None,
                },
            };
            let change = match p.change_cents {
                Some(c) => Some(to_display(conn, c, *source_id, day)?),
                None => None,
            };
            add(&mut rows, p, type_of(h, source_kind), part, change);
        }
    }
    rows.sort_by(|a, b| {
        (a.asset_type == "cash")
            .cmp(&(b.asset_type == "cash"))
            .then(b.value_cents.cmp(&a.value_cents))
            .then(a.key.cmp(&b.key))
    });
    let mut by_type: HashMap<String, i64> = HashMap::new();
    for r in &rows {
        *by_type.entry(r.asset_type.clone()).or_default() += r.value_cents;
    }
    let positive: i64 = by_type.values().filter(|v| **v > 0).sum();
    let mut allocation: Vec<Slice> = by_type
        .into_iter()
        .map(|(asset_type, value_cents)| Slice {
            share_bp: if value_cents > 0 && positive > 0 {
                (i128::from(value_cents) * 10_000 / i128::from(positive)) as i64
            } else {
                0
            },
            asset_type,
            value_cents,
        })
        .collect();
    allocation.sort_by(|a, b| {
        b.value_cents
            .cmp(&a.value_cents)
            .then(a.asset_type.cmp(&b.asset_type))
    });
    account_values.sort_by(|a, b| {
        b.value_cents
            .cmp(&a.value_cents)
            .then(a.name.cmp(&b.name))
            .then(a.source_id.cmp(&b.source_id))
    });
    let (gainers, losers) = movers(
        rows.iter()
            .map(|r| (r.key.clone(), r.change_cents, r.value_cents)),
    );
    Ok(Investments {
        accounts: accounts.len() as u32,
        total_cents: total,
        day_change_cents: any_change.then_some(day_change),
        priced_on,
        as_of,
        account_values,
        allocation,
        holdings: rows,
        gainers,
        losers,
    })
}

/// The investment accounts' total on a day.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub on: NaiveDate,
    pub cents: i64,
    /// An account not known yet this day is counted at its first value (see net_worth::history).
    pub estimated: bool,
}

/// The total every `step_days` from `from` to `to` (and on `to`), the same days and values as Net worth's history.
pub fn history(
    conn: &Connection,
    profile: Option<i64>,
    from: NaiveDate,
    to: NaiveDate,
    step_days: i64,
) -> Result<Vec<Point>> {
    let accounts = investment_accounts(conn, profile)?;
    let days = crate::net_worth::days_of(from, to, step_days);
    let mut rows = Vec::with_capacity(days.len());
    for &day in &days {
        let mut row = Vec::with_capacity(accounts.len());
        for (id, _) in &accounts {
            row.push(
                crate::net_worth::investment_on(conn, *id, day, false)?.map(|v| v.display_cents),
            );
        }
        rows.push(row);
    }
    Ok(crate::net_worth::carried_back(&days, &rows)
        .into_iter()
        .map(|p| Point {
            on: p.on,
            cents: p.assets_cents - p.debts_cents,
            estimated: p.estimated,
        })
        .collect())
}

/// A stored daily close.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Close {
    pub day: NaiveDate,
    pub close_micros: i64,
}

/// What changed in one account since its previous file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub source_id: i64,
    pub name: String,
    /// more, fewer, new or sold.
    pub change: String,
    /// The previous file's date.
    pub since: NaiveDate,
    pub quantity_delta_micros: Option<i64>,
    /// What a sold holding was worth in the previous file, in your display currency.
    pub previous_value_cents: Option<i64>,
}

/// A holding's page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HoldingDetail {
    /// None when no account holds it now (sold since the previous file).
    pub holding: Option<Combined>,
    /// Every stored close, oldest first.
    pub closes: Vec<Close>,
    pub changes: Vec<Change>,
}

/// A snapshot's holdings under `key`: summed quantity (when all know it) and value; None when it doesn't hold it.
fn held(holdings: &[Holding], key: &str) -> Option<(Option<i64>, i64)> {
    let mine: Vec<&Holding> = holdings.iter().filter(|h| key_of(h) == key).collect();
    if mine.is_empty() {
        return None;
    }
    let qty = mine
        .iter()
        .try_fold(0i64, |t, h| h.quantity_micros.map(|q| t + q));
    Some((qty, mine.iter().map(|h| h.value_cents).sum()))
}

/// A holding (by its key) on `day`: its combined row, its stored closes and what changed since each previous file.
pub fn holding_detail(
    conn: &Connection,
    profile: Option<i64>,
    key: &str,
    day: NaiveDate,
) -> Result<Option<HoldingDetail>> {
    let holding = summary(conn, profile, day)?
        .holdings
        .into_iter()
        .find(|r| r.key == key);
    let closes = if key == "cash" || key.starts_with("desc:") {
        Vec::new()
    } else {
        let mut stmt = conn.prepare_cached(
            "SELECT day, close_micros FROM prices WHERE symbol = ?1 AND day <= ?2 ORDER BY day",
        )?;
        let rows = stmt.query_map(rusqlite::params![key, day.to_string()], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (d, close_micros) = row?;
            if let Ok(day) = NaiveDate::parse_from_str(&d, "%Y-%m-%d") {
                out.push(Close { day, close_micros });
            }
        }
        out
    };
    let mut changes = Vec::new();
    for (source_id, name) in investment_accounts(conn, profile)? {
        let files: Vec<_> = holdings::snapshots(conn, source_id)?
            .into_iter()
            .filter(|s| !s.opening && s.as_of <= day)
            .collect();
        let [.., previous, latest] = files.as_slice() else {
            continue;
        };
        let (now, then) = (held(&latest.holdings, key), held(&previous.holdings, key));
        let (change, delta, previous_value) = match (now, then) {
            (Some((Some(q), _)), Some((Some(p), _))) if q != p => {
                (if q > p { "more" } else { "fewer" }, Some(q - p), None)
            }
            (Some((q, _)), None) => ("new", q, None),
            (None, Some((p, v))) => (
                "sold",
                p.map(|p| -p),
                Some(to_display(conn, v, source_id, previous.as_of)?),
            ),
            _ => continue,
        };
        changes.push(Change {
            source_id,
            name,
            change: change.into(),
            since: previous.as_of,
            quantity_delta_micros: delta,
            previous_value_cents: previous_value,
        });
    }
    if holding.is_none() && changes.is_empty() {
        return Ok(None);
    }
    Ok(Some(HoldingDetail {
        holding,
        closes,
        changes,
    }))
}
