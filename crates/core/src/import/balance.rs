//! A statement's closing balance, read from the file when it says one: what the account held (positive) or owed
//! (negative) on a date. Saved with the import; net worth reads it later.

use super::pdf::PdfText;
use chrono::NaiveDate;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Balance {
    /// Held is positive, owed is negative.
    pub cents: i64,
    pub on: NaiveDate,
}

static LEDGER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<LEDGERBAL>\s*<BALAMT>\s*([-+]?[\d.,]+).*?<DTASOF>\s*(\d{8})").unwrap()
});

/// OFX, QFX and QBO: the ledger balance and its date (OFX already writes what a card owes as negative). QIF has none.
pub fn from_ofx(text: &str) -> Option<Balance> {
    let c = LEDGER.captures(text)?;
    Some(Balance {
        cents: super::parse_cents(&c[1])?,
        on: NaiveDate::parse_from_str(&c[2], "%Y%m%d").ok()?,
    })
}

/// A CSV with a balance column: the balance after the last transaction. The latest date wins; on that day, the row
/// listed last in an oldest-first file, or first in a newest-first one.
pub fn from_csv(text: &str) -> Option<Balance> {
    let rows = super::csv::balance_rows(text);
    let newest_first = match (rows.first(), rows.last()) {
        (Some(a), Some(z)) => a.0 > z.0,
        _ => return None,
    };
    let latest = rows.iter().map(|r| r.0).max()?;
    let mut on_latest = rows.iter().filter(|r| r.0 == latest);
    let (on, cents) = if newest_first {
        on_latest.next()?
    } else {
        on_latest.next_back()?
    };
    Some(Balance {
        cents: *cents,
        on: *on,
    })
}

static PDF_BALANCE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^\s*(new|ending|closing) balance\b[^$\d-]*(-?\$?-?[\d,]+\.\d{2})").unwrap()
});
static PERIOD_NUMERIC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)period:?\s*\d{1,2}/\d{1,2}/\d{4}\s*-\s*(\d{1,2}/\d{1,2}/\d{4})").unwrap()
});
static PERIOD_WORDS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)period\b.*-\s*([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})").unwrap()
});

/// A PDF statement whose layout SlayBudget knows: "New balance" (a card: owed) or "Ending/Closing balance" (held), on
/// the statement's closing date.
pub fn from_pdf(doc: &PdfText) -> Option<Balance> {
    let text: Vec<String> = doc
        .lines
        .iter()
        .map(|l| {
            l.items
                .iter()
                .map(|i| i.text.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect();
    let on = text.iter().find_map(|l| {
        if let Some(c) = PERIOD_NUMERIC.captures(l) {
            return NaiveDate::parse_from_str(&c[1], "%m/%d/%Y").ok();
        }
        let c = PERIOD_WORDS.captures(l)?;
        NaiveDate::parse_from_str(&format!("{} {} {}", &c[1], &c[2], &c[3]), "%b %d %Y").ok()
    })?;
    let (owed, cents) = text.iter().find_map(|l| {
        let c = PDF_BALANCE.captures(l)?;
        Some((c[1].eq_ignore_ascii_case("new"), super::parse_cents(&c[2])?))
    })?;
    Some(Balance {
        cents: if owed { -cents.abs() } else { cents },
        on,
    })
}
