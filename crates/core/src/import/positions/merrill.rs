//! Merrill's holdings download: one row per holding with its `COB Date` (the as-of date), `Account #`, `Account
//! Registration`, `Symbol`, `CUSIP #`, `Quantity`, `Price ($)`, `Value ($)`, `Unrealized Gain/Loss ($)`. "--" is empty;
//! the bank deposit program is cash; a bond without a symbol goes by its CUSIP.

use super::{csv_rows, kind_of, normalize, scaled, Broker, Positions, PositionsAccount};
use crate::error::Result;
use crate::net_worth::holdings::{Holding, HoldingKind};
use chrono::NaiveDate;

pub fn is_merrill_csv(text: &str) -> bool {
    let head: Vec<String> = text
        .lines()
        .next()
        .unwrap_or("")
        .split(',')
        .map(normalize)
        .collect();
    ["cob date", "account #", "symbol", "value ($)"]
        .iter()
        .all(|h| head.iter().any(|x| x == h))
}

fn clean(v: &str) -> &str {
    if v == "--" {
        ""
    } else {
        v
    }
}

pub fn parse_merrill_csv(text: &str) -> Result<Positions> {
    let rows = csv_rows(text);
    let head: Vec<String> = rows
        .first()
        .map(|r| r.iter().map(|c| normalize(c)).collect())
        .unwrap_or_default();
    let mut accounts: Vec<PositionsAccount> = Vec::new();
    let mut as_of = None;
    for r in rows.iter().skip(1) {
        let get = |n: &str| {
            head.iter()
                .position(|h| h == n)
                .and_then(|i| r.get(i))
                .map(|v| clean(v.as_str()))
                .unwrap_or("")
        };
        let Some(value_cents) = scaled(get("value ($)"), 2) else {
            continue;
        };
        let number = get("account #");
        if number.is_empty() {
            continue;
        }
        if as_of.is_none() {
            as_of = NaiveDate::parse_from_str(get("cob date"), "%m/%d/%Y").ok();
        }
        let description = get("security description");
        let (symbol, cusip) = (get("symbol"), get("cusip #"));
        let cash = description.to_uppercase().contains("BANK DEPOSIT")
            || (symbol.is_empty() && cusip.is_empty());
        let gain = scaled(get("unrealized gain/loss ($)"), 2);
        let holding = Holding {
            symbol: if cash {
                String::new()
            } else if symbol.is_empty() {
                cusip.to_string()
            } else {
                symbol.to_string()
            },
            description: description.to_string(),
            kind: if cash {
                HoldingKind::Cash
            } else if symbol.is_empty() {
                HoldingKind::Fund
            } else {
                kind_of(symbol)
            },
            quantity_micros: if cash {
                None
            } else {
                scaled(get("quantity"), 6)
            },
            price_micros: if cash {
                None
            } else {
                scaled(get("price ($)"), 6)
            },
            value_cents,
            cost_cents: if cash {
                None
            } else {
                gain.map(|g| value_cents - g)
            },
        };
        match accounts.iter_mut().find(|a| a.number == number) {
            Some(a) => a.holdings.push(holding),
            None => accounts.push(PositionsAccount {
                number: number.to_string(),
                name: Some(get("account registration"))
                    .filter(|n| !n.is_empty())
                    .unwrap_or("Account")
                    .to_string(),
                currency: Some("USD".into()),
                holdings: vec![holding],
                opening: None,
                note: None,
            }),
        }
    }
    Ok(Positions {
        broker: Broker::Merrill,
        as_of,
        accounts,
    })
}
