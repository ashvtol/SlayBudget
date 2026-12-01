//! Vanguard's holdings download: `Account Number, Investment Name, Symbol, Shares, Share Price, Total Value`, rows
//! grouped by account (blank lines between), then a transactions section, which isn't read. The file has no date.

use super::{csv_rows, kind_of, normalize, scaled, Broker, Positions, PositionsAccount};
use crate::error::Result;
use crate::net_worth::holdings::{Holding, HoldingKind};

const HEADER: [&str; 6] = [
    "account number",
    "investment name",
    "symbol",
    "shares",
    "share price",
    "total value",
];

pub fn is_vanguard_csv(text: &str) -> bool {
    let head: Vec<String> = text
        .lines()
        .next()
        .unwrap_or("")
        .split(',')
        .map(normalize)
        .collect();
    HEADER.iter().all(|h| head.iter().any(|x| x == h))
}

/// A money-market or settlement fund is the account's cash.
fn is_cash(name: &str, symbol: &str) -> bool {
    let n = name.to_uppercase();
    n.contains("MONEY MARKET") || n.contains("SETTLEMENT FUND") || symbol == "VMFXX"
}

pub fn parse_vanguard_csv(text: &str) -> Result<Positions> {
    let rows = csv_rows(text);
    let head: Vec<String> = rows
        .first()
        .map(|r| r.iter().map(|c| normalize(c)).collect())
        .unwrap_or_default();
    let col = |n: &str| head.iter().position(|h| h == n);
    let (num, name, sym, shares, price, value) = (
        col("account number"),
        col("investment name"),
        col("symbol"),
        col("shares"),
        col("share price"),
        col("total value"),
    );
    let mut accounts: Vec<PositionsAccount> = Vec::new();
    for r in rows.iter().skip(1) {
        let get = |i: Option<usize>| i.and_then(|i| r.get(i)).map(String::as_str).unwrap_or("");
        // The transactions section starts with its own header: holdings end there.
        if normalize(get(Some(0))) == "account number" {
            break;
        }
        let number = get(num);
        let Some(value_cents) = scaled(get(value), 2) else {
            continue;
        };
        if number.is_empty() {
            continue;
        }
        let (symbol, investment) = (get(sym), get(name));
        let holding = Holding {
            symbol: symbol.to_string(),
            description: investment.to_string(),
            kind: if is_cash(investment, symbol) {
                HoldingKind::Cash
            } else {
                kind_of(symbol)
            },
            quantity_micros: scaled(get(shares), 6),
            price_micros: scaled(get(price), 6),
            value_cents,
            cost_cents: None,
        };
        match accounts.iter_mut().find(|a| a.number == number) {
            Some(a) => a.holdings.push(holding),
            None => accounts.push(PositionsAccount {
                number: number.to_string(),
                name: format!("Account ••{}", super::ending(number)),
                currency: Some("USD".into()),
                holdings: vec![holding],
                opening: None,
                note: None,
            }),
        }
    }
    Ok(Positions {
        broker: Broker::Vanguard,
        as_of: None,
        accounts,
    })
}
