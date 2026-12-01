//! E*TRADE's portfolio download: "Account Summary" (the account, "Individual Brokerage -4321"), then "View Summary -
//! All Positions" (`Symbol, Last Price $, …, Quantity, Price Paid $, …, Value $`) with CASH and TOTAL rows, and
//! "Generated at Feb 03 2027 04:33 PM ET". The holdings and cash must add up to TOTAL.

use super::{csv_rows, kind_of, normalize, scaled, Broker, Positions, PositionsAccount};
use crate::error::{CoreError, Result};
use crate::net_worth::holdings::{Holding, HoldingKind};
use chrono::NaiveDate;
use regex::Regex;
use std::sync::LazyLock;

static GENERATED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"Generated at ([A-Z][a-z]{2}) (\d{1,2}) (\d{4})").unwrap());
static ACCOUNT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(.*?)\s*-(\d{3,})$").unwrap());
static OPTION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\$[\d.]+ (call|put)$").unwrap());

pub fn is_etrade_csv(text: &str) -> bool {
    text.lines().any(|l| {
        l.trim()
            .eq_ignore_ascii_case("View Summary - All Positions")
    }) && text.lines().any(|l| l.trim() == "Account Summary")
}

pub fn parse_etrade_csv(text: &str) -> Result<Positions> {
    let invalid = |m: &str| CoreError::Invalid(m.into());
    let rows = csv_rows(text);
    let mut account: Option<(String, String)> = None;
    let mut cols: Vec<String> = Vec::new();
    let mut holdings = Vec::new();
    let mut total = None;
    for (i, r) in rows.iter().enumerate() {
        let first = r.first().map(String::as_str).unwrap_or("");
        // The account: the row after the Account Summary's header.
        if normalize(first) == "account" && account.is_none() {
            if let Some(a) = rows
                .get(i + 1)
                .and_then(|n| n.first())
                .and_then(|v| ACCOUNT.captures(v))
            {
                account = Some((a[1].trim().to_string(), a[2].to_string()));
            }
            continue;
        }
        if normalize(first) == "symbol" && r.iter().any(|c| normalize(c) == "value $") {
            cols = r.iter().map(|c| normalize(c)).collect();
            continue;
        }
        if cols.is_empty() || first.is_empty() {
            continue;
        }
        let cell = |n: &str| {
            cols.iter()
                .position(|c| c == n)
                .and_then(|i| r.get(i))
                .map(String::as_str)
                .unwrap_or("")
        };
        let value = scaled(cell("value $"), 4).map(|v| (v + if v >= 0 { 50 } else { -50 }) / 100);
        match first {
            "TOTAL" => total = value,
            "CASH" => holdings.push(Holding {
                symbol: String::new(),
                description: "Cash".into(),
                kind: HoldingKind::Cash,
                quantity_micros: None,
                price_micros: None,
                value_cents: value.ok_or_else(|| invalid("cash without a value"))?,
                cost_cents: None,
            }),
            symbol => {
                let Some(value_cents) = value else { continue };
                let (last, paid) = (
                    scaled(cell("last price $"), 6),
                    scaled(cell("price paid $"), 6),
                );
                // Cost scales the value by what was paid against today's price, so an option's 100-share contract works.
                let cost_cents = match (last, paid) {
                    (Some(l), Some(p)) if l != 0 => {
                        Some(((value_cents as i128 * p as i128) / l as i128) as i64)
                    }
                    _ => None,
                };
                holdings.push(Holding {
                    symbol: symbol.to_string(),
                    description: symbol.to_string(),
                    kind: if OPTION.is_match(symbol) {
                        HoldingKind::Option
                    } else {
                        kind_of(symbol)
                    },
                    quantity_micros: scaled(cell("quantity"), 6),
                    price_micros: last,
                    value_cents,
                    cost_cents,
                });
            }
        }
    }
    let sum: i64 = holdings.iter().map(|h| h.value_cents).sum();
    if let Some(t) = total {
        if t != sum {
            return Err(invalid(&format!(
                "the positions add up to {sum} cents, but TOTAL says {t}"
            )));
        }
    }
    let as_of = GENERATED.captures(text).and_then(|c| {
        let m = [
            "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
        ]
        .iter()
        .position(|x| *x == &c[1])? as u32
            + 1;
        NaiveDate::from_ymd_opt(c[3].parse().ok()?, m, c[2].parse().ok()?)
    });
    let (name, number) = account.unwrap_or_else(|| ("Brokerage".into(), "0000".into()));
    Ok(Positions {
        broker: Broker::Etrade,
        as_of,
        accounts: vec![PositionsAccount {
            number,
            name,
            currency: Some("USD".into()),
            holdings,
            opening: None,
            note: None,
        }],
    })
}
