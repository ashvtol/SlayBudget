//! Crypto: Kraken's Balance Export (holdings on a date) and Coinbase's transaction history (quantities worked out from
//! the whole history, valued at each asset's last transaction price, as estimates until daily prices exist).

use super::{
    csv_head, csv_rows, normalize, scaled, scaled_round, Broker, Positions, PositionsAccount,
};
use crate::error::{CoreError, Result};
use crate::net_worth::holdings::{Holding, HoldingKind};
use chrono::NaiveDate;
use regex::Regex;
use std::collections::BTreeMap;
use std::sync::LazyLock;

const FIAT: [&str; 10] = [
    "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF", "NZD", "SGD", "HKD",
];
static ISO_DATE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(\d{4})-(\d{2})-(\d{2})").unwrap());

fn first_date(s: &str) -> Option<NaiveDate> {
    let c = ISO_DATE.captures(s)?;
    NaiveDate::from_ymd_opt(c[1].parse().ok()?, c[2].parse().ok()?, c[3].parse().ok()?)
}

/// Value in cents of a quantity (millionths) at a price (millionths of a dollar), rounded.
fn value_of(qty_micros: i64, price_micros: i64) -> i64 {
    let v = qty_micros as i128 * price_micros as i128;
    ((v + if v >= 0 {
        5_000_000_000
    } else {
        -5_000_000_000
    }) / 10_000_000_000) as i64
}

// ----- Kraken -----

/// Kraken's columns: asset, wallet, quantity, price, value.
type KrakenColumns = (usize, Option<usize>, usize, Option<usize>, usize);
/// One asset as read: name, its wallets, quantity, price, value.
type KrakenAsset = (String, Vec<String>, i64, Option<i64>, i64);

/// The header row's columns, by what they mean.
fn kraken_columns(row: &[String]) -> Option<KrakenColumns> {
    let n: Vec<String> = row.iter().map(|c| normalize(c)).collect();
    let find = |f: &dyn Fn(&str) -> bool| n.iter().position(|c| f(c));
    let asset = find(&|c| c.starts_with("currency") || c == "symbol" || c == "asset")?;
    let wallet = find(&|c| c == "wallet");
    let qty = find(&|c| c == "quantity" || c == "amount" || c == "balance")?;
    let price = find(&|c| c.starts_with("price"));
    let value = find(&|c| c.starts_with("total value") || c.starts_with("value"))?;
    wallet.map(|_| (asset, wallet, qty, price, value))
}

pub fn is_kraken_csv(text: &str) -> bool {
    csv_head(text, 10)
        .iter()
        .any(|r| kraken_columns(r).is_some())
}

pub fn parse_kraken_csv(text: &str) -> Result<Positions> {
    let invalid = |m: &str| CoreError::Invalid(m.into());
    let rows = csv_rows(text);
    let head = rows
        .iter()
        .position(|r| kraken_columns(r).is_some())
        .ok_or_else(|| invalid("not a Kraken balance export"))?;
    let (asset, wallet, qty, price, value) =
        kraken_columns(&rows[head]).unwrap_or((0, None, 0, None, 0));
    let as_of = rows[..head].iter().flatten().find_map(|c| first_date(c));
    // Each asset once, its wallets merged.
    let mut by: Vec<KrakenAsset> = Vec::new();
    let mut total = None;
    for r in &rows[head + 1..] {
        let get = |i: Option<usize>| i.and_then(|i| r.get(i)).map(String::as_str).unwrap_or("");
        let name = get(Some(asset)).to_uppercase();
        if name == "TOTAL" {
            total = scaled_round(get(Some(value)), 2);
            continue;
        }
        let (Some(q), Some(v)) = (
            scaled_round(get(Some(qty)), 6),
            scaled_round(get(Some(value)), 2),
        ) else {
            continue;
        };
        let w = get(wallet).to_string();
        match by.iter_mut().find(|b| b.0 == name) {
            Some(b) => {
                b.1.push(w);
                b.2 += q;
                b.4 += v;
            }
            None => by.push((name, vec![w], q, scaled_round(get(price), 6), v)),
        }
    }
    let holdings: Vec<Holding> = by
        .into_iter()
        .map(|(name, wallets, q, p, v)| {
            if FIAT.contains(&name.as_str()) {
                Holding {
                    symbol: String::new(),
                    description: name,
                    kind: HoldingKind::Cash,
                    quantity_micros: None,
                    price_micros: None,
                    value_cents: v,
                    cost_cents: None,
                }
            } else {
                Holding {
                    symbol: name.clone(),
                    description: format!("{name} ({})", wallets.join(", ")),
                    kind: HoldingKind::Crypto,
                    quantity_micros: Some(q),
                    price_micros: p,
                    value_cents: v,
                    cost_cents: None,
                }
            }
        })
        .collect();
    let sum: i64 = holdings.iter().map(|h| h.value_cents).sum();
    if let Some(t) = total {
        if t != sum {
            return Err(invalid(&format!(
                "the balances add up to {sum} cents, but the total says {t}"
            )));
        }
    }
    Ok(Positions {
        broker: Broker::Kraken,
        as_of,
        accounts: vec![PositionsAccount {
            number: "KRAKEN".into(),
            name: "Balances".into(),
            currency: Some("USD".into()),
            holdings,
            opening: None,
            note: None,
        }],
    })
}

// ----- Coinbase -----

const SHORT: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
static CONVERTED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)Converted [\d.,]+ \S+ to ([\d.,]+) (\S+)").unwrap());

fn coinbase_header(row: &[String]) -> bool {
    let n: Vec<String> = row.iter().map(|c| normalize(c)).collect();
    [
        "timestamp",
        "transaction type",
        "asset",
        "quantity transacted",
    ]
    .iter()
    .all(|h| n.iter().any(|c| c == h))
}

pub fn is_coinbase_csv(text: &str) -> bool {
    csv_head(text, 10).iter().any(|r| coinbase_header(r))
}

/// Which way a transaction moves its asset: in (+1), out (−1), or not at all (0).
fn direction(kind: &str) -> i64 {
    let k = kind.to_lowercase();
    if k.contains("convert")
        || k.contains("sell")
        || k == "send"
        || k.contains("withdrawal")
        || k.contains("spend")
        || k == "donation"
        || k == "subscription"
        || k == "admin debit"
    {
        -1
    } else if k.contains("buy")
        || k.contains("receive")
        || k.contains("deposit")
        || k.contains("income")
        || k.contains("reward")
        || k.contains("earn")
        || k.contains("interest")
        || k.contains("rebate")
        || k.contains("incentive")
    {
        1
    } else {
        0
    }
}

pub fn parse_coinbase_csv(text: &str) -> Result<Positions> {
    let invalid = |m: &str| CoreError::Invalid(m.into());
    let rows = csv_rows(text);
    let head = rows
        .iter()
        .position(|r| coinbase_header(r))
        .ok_or_else(|| invalid("not a Coinbase transaction history"))?;
    let cols: Vec<String> = rows[head].iter().map(|c| normalize(c)).collect();
    let col = |names: &[&str]| cols.iter().position(|c| names.contains(&c.as_str()));
    let (ts, kind, asset, qty) = (
        col(&["timestamp"]),
        col(&["transaction type"]),
        col(&["asset"]),
        col(&["quantity transacted"]),
    );
    let (price, subtotal, notes) = (
        col(&["price at transaction", "spot price at transaction"]),
        col(&["subtotal"]),
        col(&["notes"]),
    );
    // Per asset: quantity (millionths), its last price and that price's day; kept in first-seen order.
    let mut order: Vec<String> = Vec::new();
    let mut held: BTreeMap<String, (i64, Option<i64>, Option<NaiveDate>)> = BTreeMap::new();
    let mut as_of: Option<NaiveDate> = None;
    for r in &rows[head + 1..] {
        let get = |i: Option<usize>| i.and_then(|i| r.get(i)).map(String::as_str).unwrap_or("");
        let a = get(asset).to_uppercase();
        let Some(q) = scaled_round(get(qty).trim_start_matches('-'), 6) else {
            continue;
        };
        if a.is_empty() {
            continue;
        }
        let day = first_date(get(ts));
        as_of = as_of.max(day);
        let p = scaled_round(
            get(price).trim_start_matches('$').replace(',', "").as_str(),
            6,
        );
        let entry = held.entry(a.clone()).or_insert_with(|| {
            order.push(a.clone());
            (0, None, None)
        });
        entry.0 += direction(get(kind)) * q;
        if p.is_some() {
            entry.1 = p;
            entry.2 = day;
        }
        // A Convert also brings in its target, priced at what it was worth.
        if get(kind).to_lowercase().contains("convert") {
            if let Some(c) = CONVERTED.captures(get(notes)) {
                let target = c[2].to_uppercase();
                let tq = scaled_round(&c[1].replace(',', ""), 6).unwrap_or(0);
                let usd = scaled(get(subtotal).trim_start_matches('$'), 2).unwrap_or(0);
                let tp = (tq > 0).then(|| ((usd as i128 * 10_000_000_000) / tq as i128) as i64);
                let t = held.entry(target.clone()).or_insert_with(|| {
                    order.push(target.clone());
                    (0, None, None)
                });
                t.0 += tq;
                if t.1.is_none() {
                    t.1 = tp;
                    t.2 = day;
                }
            }
        }
    }
    let holdings: Vec<Holding> = order
        .iter()
        .filter_map(|a| {
            let (q, p, day) = held[a];
            if q == 0 {
                return None;
            }
            let when = day
                .map(|d| {
                    format!(
                        " · price from {} {}, {}",
                        SHORT[d.format("%m").to_string().parse::<usize>().unwrap_or(1) - 1],
                        d.format("%-d"),
                        d.format("%Y")
                    )
                })
                .unwrap_or_default();
            let fiat = FIAT.contains(&a.as_str());
            Some(Holding {
                symbol: if fiat { String::new() } else { a.clone() },
                description: if fiat {
                    a.clone()
                } else {
                    format!("{a}{when}")
                },
                kind: if fiat {
                    HoldingKind::Cash
                } else {
                    HoldingKind::Crypto
                },
                quantity_micros: (!fiat).then_some(q),
                price_micros: if fiat { None } else { p },
                value_cents: if fiat {
                    q / 10_000
                } else {
                    p.map_or(0, |p| value_of(q, p))
                },
                cost_cents: None,
            })
        })
        .collect();
    Ok(Positions {
        broker: Broker::Coinbase,
        as_of,
        accounts: vec![PositionsAccount {
            number: "COINBASE".into(),
            name: "Crypto".into(),
            currency: Some("USD".into()),
            holdings,
            opening: None,
            note: Some(
                "Coinbase files list transactions: quantities assume this file starts when the account opened, and values use each asset's last transaction price until daily prices are on."
                    .into(),
            ),
        }],
    })
}
