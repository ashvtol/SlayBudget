//! Daily closing prices for the symbols you hold (spec/SPEC-price-updates.md). Off until you turn it on. The app
//! fetches; this module decides what is due, reads Yahoo's chart and Kraken's OHLC responses, stores closes, and finds
//! the close for a day. Only symbols ever leave the Mac: they are all a URL here carries.

use crate::error::{CoreError, Result};
use crate::net_worth::holdings::{self, Holding, HoldingKind};
use chrono::{DateTime, Duration, NaiveDate, TimeZone, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const SETTING: &str = "daily_prices";
const YAHOO: &str = "https://query1.finance.yahoo.com/v8/finance/chart/";
const KRAKEN: &str = "https://api.kraken.com/0/public/OHLC?pair=";
/// Closes are in by about 6 pm New York, 23:00 UTC.
const CLOSE_HOUR_UTC: u32 = 23;
const RETRY_HOURS: i64 = 6;

/// What a price response said: the symbol's type (ETF, EQUITY, MUTUALFUND, CRYPTOCURRENCY, MONEYMARKET), its currency,
/// and each day's close in millionths.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Fetched {
    pub kind: Option<String>,
    pub currency: Option<String>,
    pub closes: Vec<(NaiveDate, i64)>,
}

/// A symbol to fetch now, and where.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Due {
    pub symbol: String,
    pub yahoo_url: String,
    /// Crypto's fallback.
    pub kraken_url: Option<String>,
}

pub fn enabled(conn: &Connection) -> Result<bool> {
    Ok(crate::settings::get(conn, SETTING)?.as_deref() == Some("1"))
}

pub fn set_enabled(conn: &Connection, on: bool) -> Result<()> {
    crate::settings::set(conn, SETTING, if on { "1" } else { "0" })
}

fn invalid(msg: impl Into<String>) -> CoreError {
    CoreError::Invalid(msg.into())
}

/// A JSON number as millionths, rounded to four decimals first (Yahoo's floats carry noise: 663.9099731445312).
fn micros_of(v: &Value) -> Option<i64> {
    let f = v.as_f64()?;
    f.is_finite().then(|| ((f * 10_000.0).round() as i64) * 100)
}

/// Yahoo's chart endpoint: `chart.result[0]` with `meta` (instrumentType, currency, gmtoffset), `timestamp` (each day's
/// open, UTC seconds) and `indicators.quote[0].close`; a day is the timestamp in the exchange's time.
pub fn parse_yahoo(text: &str) -> Result<Fetched> {
    let v: Value = serde_json::from_str(text).map_err(|_| invalid("Not a price response"))?;
    let chart = &v["chart"];
    let Some(r) = chart["result"].as_array().and_then(|a| a.first()) else {
        let why = chart["error"]["description"]
            .as_str()
            .unwrap_or("No price data");
        return Err(invalid(why));
    };
    let meta = &r["meta"];
    let offset = meta["gmtoffset"].as_i64().unwrap_or(0);
    let empty = Vec::new();
    let stamps = r["timestamp"].as_array().unwrap_or(&empty);
    let closes = r["indicators"]["quote"][0]["close"]
        .as_array()
        .unwrap_or(&empty);
    let mut out: Vec<(NaiveDate, i64)> = Vec::new();
    for (t, c) in stamps.iter().zip(closes) {
        let (Some(t), Some(c)) = (t.as_i64(), micros_of(c)) else {
            continue;
        };
        let Some(day) = Utc
            .timestamp_opt(t + offset, 0)
            .single()
            .map(|x| x.date_naive())
        else {
            continue;
        };
        // One close a day: the latest wins (a live day can appear twice).
        out.retain(|(d, _)| *d != day);
        out.push((day, c));
    }
    Ok(Fetched {
        kind: meta["instrumentType"].as_str().map(str::to_string),
        currency: meta["currency"].as_str().map(str::to_string),
        closes: out,
    })
}

/// Kraken's public OHLC: `result.<PAIR>` rows of [time, open, high, low, close, …] in UTC days, prices as strings.
pub fn parse_kraken(text: &str) -> Result<Fetched> {
    let v: Value = serde_json::from_str(text).map_err(|_| invalid("Not a price response"))?;
    if let Some(e) = v["error"]
        .as_array()
        .and_then(|a| a.first())
        .and_then(|e| e.as_str())
    {
        return Err(invalid(e));
    }
    let rows = v["result"]
        .as_object()
        .and_then(|o| o.iter().find(|(k, _)| *k != "last"))
        .and_then(|(_, r)| r.as_array())
        .ok_or_else(|| invalid("No price data"))?;
    let closes = rows
        .iter()
        .filter_map(|row| {
            let day = Utc
                .timestamp_opt(row[0].as_i64()?, 0)
                .single()?
                .date_naive();
            let close = crate::import::positions::scaled_round(row[4].as_str()?, 6)?;
            Some((day, close))
        })
        .collect();
    Ok(Fetched {
        kind: Some("CRYPTOCURRENCY".into()),
        currency: Some("USD".into()),
        closes,
    })
}

/// Save a response's closes for `symbol` (replacing those days), its type, and when it was fetched.
pub fn save(conn: &Connection, symbol: &str, f: &Fetched, now: DateTime<Utc>) -> Result<usize> {
    crate::db::atomically(conn, |tx| {
        let mut put = tx.prepare(
            "INSERT INTO prices (symbol, day, close_micros) VALUES (?1, ?2, ?3)
             ON CONFLICT(symbol, day) DO UPDATE SET close_micros = excluded.close_micros",
        )?;
        for (day, close) in &f.closes {
            put.execute(params![symbol, day.to_string(), close])?;
        }
        tx.execute(
            "INSERT INTO price_symbols (symbol, kind, currency, fetched_at, failed_at) VALUES (?1, ?2, ?3, ?4, NULL)
             ON CONFLICT(symbol) DO UPDATE SET kind = COALESCE(excluded.kind, kind),
               currency = COALESCE(excluded.currency, currency), fetched_at = excluded.fetched_at, failed_at = NULL",
            params![symbol, f.kind, f.currency, now.to_rfc3339()],
        )?;
        Ok(f.closes.len())
    })
}

/// A fetch that failed: asked again after a while, not on every check.
pub fn failed(conn: &Connection, symbol: &str, now: DateTime<Utc>) -> Result<()> {
    conn.execute(
        "INSERT INTO price_symbols (symbol, failed_at) VALUES (?1, ?2)
         ON CONFLICT(symbol) DO UPDATE SET failed_at = excluded.failed_at",
        params![symbol, now.to_rfc3339()],
    )?;
    Ok(())
}

pub fn kind_of(conn: &Connection, symbol: &str) -> Result<Option<String>> {
    Ok(conn
        .prepare_cached("SELECT kind FROM price_symbols WHERE symbol = ?1")?
        .query_row([symbol], |r| r.get(0))
        .optional()?
        .flatten())
}

fn close_where(
    conn: &Connection,
    symbol: &str,
    day: NaiveDate,
    op: &str,
) -> Result<Option<(NaiveDate, i64)>> {
    let row: Option<(String, i64)> = conn
        .prepare_cached(&format!(
            "SELECT day, close_micros FROM prices WHERE symbol = ?1 AND day {op} ?2 ORDER BY day DESC LIMIT 1"
        ))?
        .query_row(params![symbol, day.to_string()], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    Ok(row.and_then(|(d, c)| {
        NaiveDate::parse_from_str(&d, "%Y-%m-%d")
            .ok()
            .map(|d| (d, c))
    }))
}

/// The latest close on or before `day`.
pub fn close_on(
    conn: &Connection,
    symbol: &str,
    day: NaiveDate,
) -> Result<Option<(NaiveDate, i64)>> {
    close_where(conn, symbol, day, "<=")
}

/// The latest close before `day` (for a day's change).
pub fn close_before(
    conn: &Connection,
    symbol: &str,
    day: NaiveDate,
) -> Result<Option<(NaiveDate, i64)>> {
    close_where(conn, symbol, day, "<")
}

/// A CUSIP (9 letters and digits, some digits) is a fund's id, not a symbol a price source knows.
fn is_cusip(s: &str) -> bool {
    s.len() == 9
        && s.chars().all(|c| c.is_ascii_alphanumeric())
        && s.chars().any(|c| c.is_ascii_digit())
}

/// Whether a holding can be priced by its symbol.
pub fn priceable(h: &Holding) -> bool {
    let kind_ok = matches!(h.kind, HoldingKind::Ticker | HoldingKind::Crypto)
        || (h.kind == HoldingKind::Fund && !is_cusip(&h.symbol));
    let plain = h
        .symbol
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    kind_ok
        && plain
        && h.quantity_micros.is_some()
        && !h.symbol.is_empty()
        && !h.symbol.starts_with('-')
}

/// Symbols held now (in each investment account's latest snapshot) that can be priced, with whether each is crypto.
pub fn held_symbols(conn: &Connection, today: NaiveDate) -> Result<Vec<(String, bool)>> {
    let ids: Vec<i64> = {
        let mut stmt =
            conn.prepare("SELECT DISTINCT source_id FROM holdings_snapshots ORDER BY source_id")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        rows.collect::<std::result::Result<_, _>>()?
    };
    let mut out: Vec<(String, bool)> = Vec::new();
    for id in ids {
        let Some(snap) = holdings::latest_snapshot(conn, id, today)? else {
            continue;
        };
        for h in snap.holdings.iter().filter(|h| priceable(h)) {
            if !out.iter().any(|(s, _)| *s == h.symbol) {
                out.push((h.symbol.clone(), h.kind == HoldingKind::Crypto));
            }
        }
    }
    out.sort();
    Ok(out)
}

/// A symbol's row: kind, fetched at, failed at, currency.
type SymbolRow = (
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

/// The latest close time (23:00 UTC) at or before `now`.
fn last_close(now: DateTime<Utc>) -> DateTime<Utc> {
    let today = now
        .date_naive()
        .and_hms_opt(CLOSE_HOUR_UTC, 0, 0)
        .unwrap()
        .and_utc();
    if today <= now {
        today
    } else {
        today - Duration::days(1)
    }
}

fn time_of(s: Option<String>) -> Option<DateTime<Utc>> {
    s.and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
        .map(|t| t.with_timezone(&Utc))
}

/// What to fetch now: nothing while off; otherwise each held symbol never fetched, or fetched before the latest close,
/// unless it failed in the last few hours or is a money market fund (its price is $1).
pub fn due(conn: &Connection, now: DateTime<Utc>) -> Result<Vec<Due>> {
    if !enabled(conn)? {
        return Ok(Vec::new());
    }
    let close = last_close(now);
    let mut out = Vec::new();
    for (symbol, crypto) in held_symbols(conn, now.date_naive())? {
        let known: Option<SymbolRow> = conn
            .query_row(
                "SELECT kind, fetched_at, failed_at, currency FROM price_symbols WHERE symbol = ?1",
                [&symbol],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        if known
            .as_ref()
            .and_then(|k| k.3.as_deref())
            .is_some_and(|c| c != "USD")
        {
            continue;
        }
        let (kind, fetched, failed) = known.map_or((None, None, None), |(k, f, x, _)| {
            (k, time_of(f), time_of(x))
        });
        if kind.as_deref() == Some("MONEYMARKET") {
            continue;
        }
        if failed.is_some_and(|t| now - t < Duration::hours(RETRY_HOURS)) {
            continue;
        }
        if fetched.is_some_and(|t| t >= close) {
            continue;
        }
        let range = if fetched.is_some() { "1mo" } else { "1y" };
        let yahoo_symbol = if crypto {
            format!("{symbol}-USD")
        } else {
            symbol.replace('.', "-")
        };
        out.push(Due {
            yahoo_url: format!("{YAHOO}{yahoo_symbol}?range={range}&interval=1d"),
            kraken_url: crypto.then(|| format!("{KRAKEN}{symbol}USD&interval=1440")),
            symbol,
        });
    }
    Ok(out)
}

/// A holding valued on a day: at its latest close when there is one, with that close's date and the day's change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PricedHolding {
    #[serde(flatten)]
    pub holding: Holding,
    pub price_on: Option<NaiveDate>,
    /// Quantity × (this close − the one before).
    pub change_cents: Option<i64>,
}

/// An investment account on a day: its latest snapshot's quantities, valued at daily closes when they're on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Priced {
    pub snapshot_id: i64,
    /// The file's date (quantities).
    pub as_of: NaiveDate,
    /// The latest close used; None: the file's values.
    pub priced_on: Option<NaiveDate>,
    pub total_cents: i64,
    pub cost_cents: Option<i64>,
    pub day_change_cents: Option<i64>,
    pub opening: bool,
    pub from_statement: bool,
    pub holdings: Vec<PricedHolding>,
    /// Symbols asked for that the source had no price for: their file values are used.
    pub unpriced: Vec<String>,
}

fn placeholders(n: usize) -> String {
    vec!["?"; n].join(", ")
}

/// A known symbol: its kind and currency (None when it was asked for but never answered).
pub(crate) type Known = (Option<String>, Option<String>);

/// Each known symbol's kind and currency.
pub(crate) fn kinds_of(
    conn: &Connection,
    symbols: &[&str],
) -> Result<std::collections::HashMap<String, Known>> {
    if symbols.is_empty() {
        return Ok(Default::default());
    }
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT symbol, kind, currency FROM price_symbols WHERE symbol IN ({})",
        placeholders(symbols.len())
    ))?;
    let rows = stmt.query_map(rusqlite::params_from_iter(symbols), |r| {
        Ok((r.get(0)?, (r.get(1)?, r.get(2)?)))
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

/// Each symbol's latest close on or before `day`.
fn latest_closes(
    conn: &Connection,
    symbols: &[&str],
    day: NaiveDate,
) -> Result<std::collections::HashMap<String, (NaiveDate, i64)>> {
    if symbols.is_empty() {
        return Ok(Default::default());
    }
    // One seek per symbol on the (symbol, day) key, not a scan of its year.
    let mut stmt = conn.prepare_cached(&format!(
        "WITH want(symbol) AS (VALUES {})
         SELECT w.symbol, p.day, p.close_micros FROM want w
         JOIN prices p ON p.symbol = w.symbol
          AND p.day = (SELECT max(day) FROM prices q WHERE q.symbol = w.symbol AND q.day <= ?)",
        vec!["(?)"; symbols.len()].join(", ")
    ))?;
    let day = day.to_string();
    let args = symbols.iter().copied().chain(std::iter::once(day.as_str()));
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, i64>(2)?,
        ))
    })?;
    let mut out = std::collections::HashMap::new();
    for row in rows {
        let (symbol, d, close) = row?;
        if let Ok(d) = NaiveDate::parse_from_str(&d, "%Y-%m-%d") {
            out.insert(symbol, (d, close));
        }
    }
    Ok(out)
}

/// Cents of a quantity (millionths) at a price (millionths), rounded half away from zero.
pub fn value_cents(qty_micros: i64, price_micros: i64) -> i64 {
    let v = i128::from(qty_micros) * i128::from(price_micros);
    let half = 5_000_000_000i128;
    ((v + if v >= 0 { half } else { -half }) / 10_000_000_000) as i64
}

/// Coinbase's estimates say where their price came from: " · price from Oct 3, 2026".
fn without_estimate(description: &str) -> String {
    description
        .split(" · price from ")
        .next()
        .unwrap_or(description)
        .to_string()
}

/// An account's latest snapshot on or before `day`, valued at that day's closes when prices are on (the file's own day,
/// and any holding without a close since the file, keep the file's values).
pub fn value_on(conn: &Connection, source_id: i64, day: NaiveDate) -> Result<Option<Priced>> {
    valued(conn, source_id, day, true)
}

/// `value_on` for a total alone (history): no day's change or unpriced names, two fewer lookups per holding.
pub fn total_on(conn: &Connection, source_id: i64, day: NaiveDate) -> Result<Option<Priced>> {
    valued(conn, source_id, day, false)
}

fn valued(
    conn: &Connection,
    source_id: i64,
    day: NaiveDate,
    detail: bool,
) -> Result<Option<Priced>> {
    let Some(snap) = holdings::latest_snapshot(conn, source_id, day)? else {
        return Ok(None);
    };
    let on = enabled(conn)? && day > snap.as_of;
    // Every symbol's kind and latest close on or before the day, in two queries for the whole account.
    let symbols: Vec<&str> = snap
        .holdings
        .iter()
        .filter(|h| h.kind != HoldingKind::Cash && !h.symbol.is_empty())
        .map(|h| h.symbol.as_str())
        .collect();
    let kinds = kinds_of(conn, &symbols)?;
    let closes = if on {
        latest_closes(conn, &symbols, day)?
    } else {
        Default::default()
    };
    let mut out = Vec::with_capacity(snap.holdings.len());
    let mut unpriced = Vec::new();
    for h in snap.holdings {
        let mut p = PricedHolding {
            holding: h,
            price_on: None,
            change_cents: None,
        };
        if p.holding.kind != HoldingKind::Cash
            && kinds.get(&p.holding.symbol).and_then(|k| k.0.as_deref()) == Some("MONEYMARKET")
        {
            p.holding.kind = HoldingKind::Cash;
        }
        if on && priceable(&p.holding) {
            let qty = p.holding.quantity_micros.unwrap_or(0);
            // A price in another currency (London's pence) isn't dollars: the file's value stays.
            let foreign = kinds
                .get(&p.holding.symbol)
                .and_then(|k| k.1.as_deref())
                .is_some_and(|c| c != "USD");
            let close = if foreign {
                None
            } else {
                closes.get(&p.holding.symbol).copied()
            };
            match close {
                Some((close_day, close)) if close_day >= snap.as_of => {
                    p.holding.value_cents = value_cents(qty, close);
                    p.holding.price_micros = Some(close);
                    p.holding.description = without_estimate(&p.holding.description);
                    p.price_on = Some(close_day);
                    if detail {
                        p.change_cents = close_before(conn, &p.holding.symbol, close_day)?
                            .map(|(_, prev)| p.holding.value_cents - value_cents(qty, prev));
                    }
                }
                Some(_) => {}
                // Asked for, and the source had nothing: named once.
                None if detail
                    && kinds.contains_key(&p.holding.symbol)
                    && !unpriced.contains(&p.holding.symbol) =>
                {
                    unpriced.push(p.holding.symbol.clone());
                }
                None => {}
            }
        }
        out.push(p);
    }
    let priced_on = out.iter().filter_map(|p| p.price_on).max();
    let changes: Vec<i64> = out.iter().filter_map(|p| p.change_cents).collect();
    let total_cents = if out.is_empty() {
        snap.total_cents
    } else {
        out.iter().map(|p| p.holding.value_cents).sum()
    };
    Ok(Some(Priced {
        snapshot_id: snap.id,
        as_of: snap.as_of,
        priced_on,
        total_cents,
        cost_cents: snap.cost_cents,
        day_change_cents: (!changes.is_empty()).then(|| changes.iter().sum()),
        opening: snap.opening,
        from_statement: snap.from_statement,
        holdings: out,
        unpriced,
    }))
}
