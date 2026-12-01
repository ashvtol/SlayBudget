//! Schwab's positions export: one account ("Positions for account Individual ...321 as of 12:52 PM ET, 2027/02/03") or
//! all accounts ("Positions for CUSTACCS as of …", then a block per account under its title, "Roth IRA ...222"). Each
//! block: a header, holdings, "Cash & Cash Investments", and "Account Total", which the holdings must add up to.

use super::{csv_rows, kind_of, normalize, scaled, Broker, Positions, PositionsAccount};
use crate::error::{CoreError, Result};
use crate::net_worth::holdings::{Holding, HoldingKind};
use chrono::NaiveDate;
use regex::Regex;
use std::sync::LazyLock;

static TITLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^Positions for (?:account )?(.*?) as of .*?, (\d{2,4})/(\d{2})/(\d{2,4})").unwrap()
});
static ACCOUNT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(.*?)\s*\.\.\.(\d+)$").unwrap());

/// Whether a CSV is Schwab's positions export (its first line says "Positions for … as of …").
pub fn is_schwab_csv(text: &str) -> bool {
    let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    first.trim_start_matches('"').starts_with("Positions for ") && first.contains(" as of ")
}

fn date(c: &regex::Captures) -> Option<NaiveDate> {
    // "2027/02/03" or "01/15/2027".
    if c[2].len() == 4 {
        NaiveDate::from_ymd_opt(c[2].parse().ok()?, c[3].parse().ok()?, c[4].parse().ok()?)
    } else {
        NaiveDate::from_ymd_opt(c[4].parse().ok()?, c[2].parse().ok()?, c[3].parse().ok()?)
    }
}

fn empty(v: &str) -> bool {
    v.is_empty() || v == "--"
}

pub fn parse_schwab_csv(text: &str) -> Result<Positions> {
    let invalid = |m: &str| CoreError::Invalid(m.into());
    let rows = csv_rows(text);
    let first = rows
        .first()
        .and_then(|r| r.first())
        .cloned()
        .unwrap_or_default();
    let title = TITLE
        .captures(&first)
        .ok_or_else(|| invalid("not a Schwab positions file"))?;
    let as_of = date(&title);
    let mut accounts: Vec<PositionsAccount> = Vec::new();
    // One account: its name is in the title line.
    if let Some(a) = ACCOUNT.captures(title[1].trim()) {
        accounts.push(PositionsAccount {
            number: a[2].into(),
            name: a[1].trim().into(),
            currency: Some("USD".into()),
            holdings: Vec::new(),
            opening: None,
            note: None,
        });
    }
    let mut cols: Vec<String> = Vec::new();
    let mut totals: Vec<(usize, i64)> = Vec::new();
    for r in rows.iter().skip(1) {
        let cell = |name: &str| {
            cols.iter()
                .position(|c| c == name)
                .and_then(|i| r.get(i))
                .map(|v| v.trim())
                .unwrap_or("")
        };
        let first = r.first().map(|v| v.trim()).unwrap_or("");
        if first.is_empty() {
            continue;
        }
        if normalize(first) == "symbol" {
            cols = r.iter().map(|c| normalize(c)).collect();
            continue;
        }
        if r.iter().skip(1).all(|v| v.trim().is_empty()) {
            if let Some(a) = ACCOUNT.captures(first) {
                accounts.push(PositionsAccount {
                    number: a[2].into(),
                    name: a[1].trim().into(),
                    currency: Some("USD".into()),
                    holdings: Vec::new(),
                    opening: None,
                    note: None,
                });
            }
            continue;
        }
        let Some(account) = accounts.len().checked_sub(1) else {
            continue;
        };
        let value = scaled(cell("market value"), 2);
        match first {
            "Account Total" => {
                if let Some(v) = value {
                    totals.push((account, v));
                }
            }
            "Cash & Cash Investments" => accounts[account].holdings.push(Holding {
                symbol: String::new(),
                description: "Cash & Cash Investments".into(),
                kind: HoldingKind::Cash,
                quantity_micros: None,
                price_micros: None,
                value_cents: value.ok_or_else(|| invalid("cash without a value"))?,
                cost_cents: None,
            }),
            symbol => {
                let Some(value_cents) = value else { continue };
                let option = cell("security type").to_lowercase().contains("option");
                let cost = cell("cost basis");
                accounts[account].holdings.push(Holding {
                    symbol: symbol.trim_end_matches('*').to_string(),
                    description: cell("description").to_string(),
                    kind: if option {
                        HoldingKind::Option
                    } else {
                        kind_of(symbol)
                    },
                    quantity_micros: Some(cell("quantity"))
                        .filter(|q| !empty(q))
                        .and_then(|q| scaled(q, 6)),
                    price_micros: Some(cell("price"))
                        .filter(|p| !empty(p))
                        .and_then(|p| scaled(p, 6)),
                    value_cents,
                    cost_cents: Some(cost).filter(|c| !empty(c)).and_then(|c| scaled(c, 2)),
                });
            }
        }
    }
    for (i, total) in totals {
        let sum: i64 = accounts[i].holdings.iter().map(|h| h.value_cents).sum();
        if sum != total {
            return Err(invalid(&format!(
                "{}'s holdings add up to {sum} cents, but its Account Total says {total}",
                accounts[i].name
            )));
        }
    }
    Ok(Positions {
        broker: Broker::Schwab,
        as_of,
        accounts,
    })
}
