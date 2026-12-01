//! Positions files: what each investment account holds and when. Fidelity's positions CSV, Robinhood's monthly
//! statement (PDF) and OFX/QFX investment statements, all read into one `Positions`. Nothing here creates transactions.

use crate::error::{CoreError, Result};
use crate::net_worth::holdings::{Holding, HoldingKind};
use chrono::NaiveDate;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

mod crypto;
mod etrade;
mod merrill;
mod schwab;
mod vanguard;
pub use crypto::{is_coinbase_csv, is_kraken_csv, parse_coinbase_csv, parse_kraken_csv};
pub use etrade::{is_etrade_csv, parse_etrade_csv};
pub use merrill::{is_merrill_csv, parse_merrill_csv};
pub use schwab::{is_schwab_csv, parse_schwab_csv};
pub use vanguard::{is_vanguard_csv, parse_vanguard_csv};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Broker {
    Fidelity,
    Robinhood,
    Schwab,
    Vanguard,
    Etrade,
    Merrill,
    Kraken,
    Coinbase,
    /// An OFX/QFX file, with its financial institution's name when it says.
    Ofx(String),
}

impl Broker {
    /// What the file is, as Import says it ("Schwab positions").
    pub fn format(&self) -> &'static str {
        match self {
            Broker::Fidelity => "Fidelity positions",
            Broker::Robinhood => "Robinhood statement",
            Broker::Schwab => "Schwab positions",
            Broker::Vanguard => "Vanguard holdings",
            Broker::Etrade => "E*TRADE positions",
            Broker::Merrill => "Merrill holdings",
            Broker::Kraken => "Kraken balances",
            Broker::Coinbase => "Coinbase history",
            Broker::Ofx(_) => "OFX holdings",
        }
    }

    /// The name account clues use (with an account number's last four digits).
    pub fn bank(&self) -> String {
        match self {
            Broker::Fidelity => "Fidelity".into(),
            Broker::Robinhood => "Robinhood".into(),
            Broker::Schwab => "Schwab".into(),
            Broker::Vanguard => "Vanguard".into(),
            Broker::Etrade => "E*TRADE".into(),
            Broker::Merrill => "Merrill".into(),
            Broker::Kraken => "Kraken".into(),
            Broker::Coinbase => "Coinbase".into(),
            Broker::Ofx(org) => org.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionsAccount {
    /// As the file writes it (a full number, or one masked to its last digits).
    pub number: String,
    pub name: String,
    pub currency: Option<String>,
    pub holdings: Vec<Holding>,
    /// A statement's opening value: (the day before its period, the total).
    pub opening: Option<(NaiveDate, i64)>,
    /// Something the review should say about this account (Coinbase's estimate).
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Positions {
    pub broker: Broker,
    /// When the values hold; None when the file doesn't say (the import asks).
    pub as_of: Option<NaiveDate>,
    pub accounts: Vec<PositionsAccount>,
}

/// A decimal like "$1,234.5678", "+$12.30" or "-0.86%" scaled to `places` decimals, exactly; None if it isn't one or
/// has more decimals than `places`.
pub fn scaled(raw: &str, places: u32) -> Option<i64> {
    let t: String = raw
        .trim()
        .chars()
        .filter(|c| !matches!(c, '$' | ',' | '+' | '%' | ' '))
        .collect();
    if t.is_empty() {
        return None;
    }
    let (neg, t) = match t.strip_prefix('-') {
        Some(rest) => (true, rest.to_string()),
        None => (false, t),
    };
    let (whole, frac) = t.split_once('.').unwrap_or((&t, ""));
    if frac.len() as u32 > places || whole.is_empty() && frac.is_empty() {
        return None;
    }
    if !whole.chars().all(|c| c.is_ascii_digit()) || !frac.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let whole: i64 = if whole.is_empty() {
        0
    } else {
        whole.parse().ok()?
    };
    let frac_val: i64 = if frac.is_empty() {
        0
    } else {
        frac.parse().ok()?
    };
    let v =
        whole.checked_mul(10_i64.pow(places))? + frac_val * 10_i64.pow(places - frac.len() as u32);
    Some(if neg { -v } else { v })
}

/// A fund known by its CUSIP: 9 characters, letters and digits, with a digit in it.
fn is_cusip(symbol: &str) -> bool {
    symbol.len() == 9
        && symbol.chars().all(|c| c.is_ascii_alphanumeric())
        && symbol.chars().any(|c| c.is_ascii_digit())
}

/// A holding's kind from its symbol: a money-market core position ("FZFXX**") is cash, a CUSIP a fund.
fn kind_of(symbol: &str) -> HoldingKind {
    if symbol.ends_with("**") {
        HoldingKind::Cash
    } else if is_cusip(symbol) {
        HoldingKind::Fund
    } else {
        HoldingKind::Ticker
    }
}

const FIDELITY_HEADER: [&str; 5] = [
    "account number",
    "account name",
    "symbol",
    "quantity",
    "current value",
];

/// A header as matched: lower case, quotes trimmed, spaces collapsed ("Account Number" and "Account number" alike).
pub fn normalize(h: &str) -> String {
    h.trim()
        .trim_matches('"')
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// Whether a CSV is Fidelity's positions file (either capitalisation of its header), not a statement.
pub fn is_positions_csv(text: &str) -> bool {
    let head: Vec<String> = text
        .lines()
        .next()
        .unwrap_or("")
        .split(',')
        .map(normalize)
        .collect();
    FIDELITY_HEADER.iter().all(|h| head.iter().any(|x| x == h))
}

static DOWNLOADED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"Date downloaded ([A-Z][a-z]{2})-(\d{1,2})-(\d{4})").unwrap());

fn month_number(abbr: &str) -> Option<u32> {
    [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]
    .iter()
    .position(|m| *m == abbr)
    .map(|i| i as u32 + 1)
}

/// Fidelity's positions CSV: one row per holding, each naming its account; the "Date downloaded" line is the as-of
/// date. Disclaimers after the rows are ignored.
pub fn parse_fidelity_csv(text: &str) -> Result<Positions> {
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .has_headers(true)
        .from_reader(text.as_bytes());
    let headers: Vec<String> = reader
        .headers()
        .map_err(|e| CoreError::Invalid(e.to_string()))?
        .iter()
        .map(normalize)
        .collect();
    let col = |name: &str| headers.iter().position(|h| *h == normalize(name));
    let (Some(num), Some(acct), Some(sym), Some(qty), Some(value)) = (
        col("Account number"),
        col("Account name"),
        col("Symbol"),
        col("Quantity"),
        col("Current value"),
    ) else {
        return Err(CoreError::Invalid("not a positions file".into()));
    };
    let (desc, price, cost) = (
        col("Description"),
        col("Last price"),
        col("Cost basis total"),
    );
    let mut accounts: Vec<PositionsAccount> = Vec::new();
    for record in reader.records() {
        let Ok(r) = record else { continue };
        let get = |i: Option<usize>| i.and_then(|i| r.get(i)).map(str::trim).unwrap_or("");
        let number = get(Some(num));
        let Some(value_cents) = scaled(get(Some(value)), 2) else {
            continue;
        };
        if number.is_empty() || r.len() < 5 {
            continue;
        }
        let raw_symbol = get(Some(sym));
        // "Pending Activity" is cash on its way in or out; an option's symbol starts with a dash (" -MSFT270115C500").
        let pending = raw_symbol.eq_ignore_ascii_case("pending activity");
        let kind = if pending {
            HoldingKind::Cash
        } else if raw_symbol.starts_with('-') {
            HoldingKind::Option
        } else {
            kind_of(raw_symbol)
        };
        let holding = Holding {
            symbol: if pending {
                String::new()
            } else {
                raw_symbol.trim_end_matches('*').to_string()
            },
            description: if pending {
                "Pending activity".into()
            } else {
                get(desc).to_string()
            },
            kind,
            quantity_micros: scaled(get(Some(qty)), 6),
            price_micros: scaled(get(price), 6),
            value_cents,
            cost_cents: scaled(get(cost), 2),
        };
        match accounts.iter_mut().find(|a| a.number == number) {
            Some(a) => a.holdings.push(holding),
            None => accounts.push(PositionsAccount {
                number: number.to_string(),
                name: get(Some(acct)).to_string(),
                currency: Some("USD".into()),
                holdings: vec![holding],
                opening: None,
                note: None,
            }),
        }
    }
    let as_of = DOWNLOADED.captures(text).and_then(|c| {
        NaiveDate::from_ymd_opt(c[3].parse().ok()?, month_number(&c[1])?, c[2].parse().ok()?)
    });
    Ok(Positions {
        broker: Broker::Fidelity,
        as_of,
        accounts,
    })
}

// ----- Robinhood monthly statement (PDF) -----

use super::pdf::PdfText;

fn line_texts(doc: &PdfText) -> Vec<String> {
    doc.lines
        .iter()
        .map(|l| {
            l.items
                .iter()
                .map(|i| i.text.trim())
                .filter(|t| !t.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect()
}

/// Whether a PDF is a brokerage statement with holdings (Robinhood's layout).
pub fn is_positions_pdf(doc: &PdfText) -> bool {
    let texts = line_texts(doc);
    texts
        .iter()
        .any(|t| t.starts_with("Securities Held in Account"))
        && texts
            .iter()
            .any(|t| t.starts_with("Total Priced Portfolio"))
}

static PERIOD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(\d{2})/(\d{2})/(\d{4}) to (\d{2})/(\d{2})/(\d{4})").unwrap());
static ACCOUNT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(.*?)\s*Account #:\s*\*+(\d{4})").unwrap());
static PORTFOLIO_VALUE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^Portfolio Value (-?\$[\d,]+\.\d{2}) (-?\$[\d,]+\.\d{2})").unwrap()
});
static HOLDING_ROW: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?P<sym>[A-Z][A-Z0-9.]{0,11}) (?:Margin|Cash) (?P<qty>-?[\d,]*\.?\d+) (?P<price>\$[\d,]+\.\d+) (?P<val>-?\$[\d,]+\.\d{2}) -?\$[\d,]+\.\d{2} -?[\d.]+%").unwrap()
});
static YIELD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"Estimated Yield: [\d.]+%").unwrap());

fn ymd(m: &str, d: &str, y: &str) -> Option<NaiveDate> {
    NaiveDate::from_ymd_opt(y.parse().ok()?, m.parse().ok()?, d.parse().ok()?)
}

/// Robinhood's monthly statement: the holdings in its Portfolio Summary and the cash balance, as of the period's last
/// day; the opening Portfolio Value as a point the day before the period. The holdings and cash must add up to the
/// Total Priced Portfolio, or nothing is read.
pub fn parse_robinhood_pdf(doc: &PdfText) -> Result<Positions> {
    let texts = line_texts(doc);
    let invalid = |m: &str| CoreError::Invalid(m.into());
    let period = texts
        .iter()
        .find_map(|t| PERIOD.captures(t))
        .ok_or_else(|| invalid("no statement period"))?;
    let start = ymd(&period[1], &period[2], &period[3]).ok_or_else(|| invalid("bad period"))?;
    let end = ymd(&period[4], &period[5], &period[6]).ok_or_else(|| invalid("bad period"))?;
    let (name, number) = texts
        .iter()
        .find_map(|t| {
            ACCOUNT
                .captures(t)
                .map(|c| (c[1].trim().to_string(), c[2].to_string()))
        })
        .ok_or_else(|| invalid("no account number"))?;
    let opening = texts
        .iter()
        .find_map(|t| PORTFOLIO_VALUE.captures(t).and_then(|c| scaled(&c[1], 2)))
        .map(|cents| (start.pred_opt().unwrap_or(start), cents));

    // The Portfolio Summary table: from its header to "Total Securities".
    let head = texts
        .iter()
        .position(|t| t.starts_with("Securities Held in Account"))
        .ok_or_else(|| invalid("no holdings table"))?;
    let stop = texts[head..]
        .iter()
        .position(|t| t.starts_with("Total Securities"))
        .map(|i| head + i)
        .ok_or_else(|| invalid("no holdings total"))?;
    let table = texts[head + 1..stop].join(" ");
    let mut holdings = Vec::new();
    let mut last_end = 0;
    for c in HOLDING_ROW.captures_iter(&table) {
        let m = c.get(0).map_or(0..0, |m| m.range());
        // The name is the text since the previous row (the "Estimated Yield" lines aside), wherever pdf.js put it.
        let before = YIELD.replace_all(&table[last_end..m.start], "");
        last_end = m.end;
        holdings.push(Holding {
            symbol: c["sym"].to_string(),
            description: before.split_whitespace().collect::<Vec<_>>().join(" "),
            kind: kind_of(&c["sym"]),
            quantity_micros: scaled(&c["qty"], 6),
            price_micros: scaled(&c["price"], 6),
            value_cents: scaled(&c["val"], 2).ok_or_else(|| invalid("bad value"))?,
            cost_cents: None,
        });
    }
    let after = |label: &str| {
        texts.iter().find(|t| t.starts_with(label)).and_then(|t| {
            t[label.len()..]
                .split_whitespace()
                .next()
                .and_then(|v| scaled(v, 2))
        })
    };
    if let Some(cash) = after("Brokerage Cash Balance") {
        holdings.push(Holding {
            symbol: String::new(),
            description: "Brokerage Cash Balance".into(),
            kind: HoldingKind::Cash,
            quantity_micros: None,
            price_micros: None,
            value_cents: cash,
            cost_cents: None,
        });
    }
    let total =
        after("Total Priced Portfolio").ok_or_else(|| invalid("no Total Priced Portfolio"))?;
    let sum: i64 = holdings.iter().map(|h| h.value_cents).sum();
    if sum != total {
        return Err(invalid(&format!(
            "the holdings add up to {sum} cents, but the statement says {total}"
        )));
    }
    Ok(Positions {
        broker: Broker::Robinhood,
        as_of: Some(end),
        accounts: vec![PositionsAccount {
            number,
            name,
            currency: Some("USD".into()),
            holdings,
            opening,
            note: None,
        }],
    })
}

// ----- OFX/QFX investment statements -----

/// Whether an OFX/QFX file is an investment statement with positions.
pub fn is_positions_ofx(text: &str) -> bool {
    let up = text.to_ascii_uppercase();
    up.contains("<INVSTMTRS>") && up.contains("<INVPOSLIST>")
}

static POSITION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<POS(?:STOCK|MF|OTHER|DEBT|OPT)>(.*?)</POS(?:STOCK|MF|OTHER|DEBT|OPT)>")
        .unwrap()
});
static SECINFO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<SECINFO>(.*?)</SECINFO>").unwrap());

/// An OFX leaf's value: `<TAG>value` up to the next tag or line end.
fn tag(block: &str, name: &str) -> Option<String> {
    let re = Regex::new(&format!(r"(?i)<{name}>\s*([^<\r\n]+)")).ok()?;
    re.captures(block)
        .map(|c| c[1].trim().to_string())
        .filter(|v| !v.is_empty())
}

/// A decimal scaled to `places`, rounding any extra decimals to the nearest (OFX can give more than millionths).
pub fn scaled_round(raw: &str, places: u32) -> Option<i64> {
    let t = raw.trim();
    let (whole, frac) = t.split_once('.').unwrap_or((t, ""));
    if frac.len() as u32 <= places {
        return scaled(t, places);
    }
    let kept = scaled(&format!("{whole}.{}", &frac[..places as usize]), places)?;
    if frac.as_bytes()[places as usize] < b'5' {
        return Some(kept);
    }
    Some(if t.starts_with('-') {
        kept - 1
    } else {
        kept + 1
    })
}

fn ofx_date(raw: &str) -> Option<NaiveDate> {
    let d = raw.get(..8)?;
    NaiveDate::parse_from_str(d, "%Y%m%d").ok()
}

/// An OFX/QFX investment statement: its positions (names and tickers from the security list), available cash, the
/// statement's date and currency. One account per file.
pub fn parse_positions_ofx(text: &str) -> Result<Positions> {
    let invalid = |m: &str| CoreError::Invalid(m.into());
    // Names and tickers by CUSIP.
    let securities: Vec<(String, String, Option<String>)> = SECINFO
        .captures_iter(text)
        .filter_map(|c| {
            Some((
                tag(&c[1], "UNIQUEID")?,
                tag(&c[1], "SECNAME").unwrap_or_default(),
                tag(&c[1], "TICKER"),
            ))
        })
        .collect();
    let mut holdings = Vec::new();
    for c in POSITION.captures_iter(text) {
        let b = &c[1];
        let id = tag(b, "UNIQUEID").unwrap_or_default();
        let sec = securities.iter().find(|s| s.0 == id);
        let ticker = sec.and_then(|s| s.2.clone());
        holdings.push(Holding {
            symbol: ticker.clone().unwrap_or_else(|| id.clone()),
            description: sec.map(|s| s.1.clone()).unwrap_or_else(|| id.clone()),
            kind: if ticker.is_some() {
                HoldingKind::Ticker
            } else {
                HoldingKind::Fund
            },
            quantity_micros: tag(b, "UNITS").and_then(|u| scaled_round(&u, 6)),
            price_micros: tag(b, "UNITPRICE").and_then(|u| scaled_round(&u, 6)),
            value_cents: tag(b, "MKTVAL")
                .and_then(|v| scaled_round(&v, 2))
                .ok_or_else(|| invalid("a position without a value"))?,
            cost_cents: None,
        });
    }
    if let Some(cash) = tag(text, "AVAILCASH").and_then(|v| scaled_round(&v, 2)) {
        holdings.push(Holding {
            symbol: String::new(),
            description: "Cash".into(),
            kind: HoldingKind::Cash,
            quantity_micros: None,
            price_micros: None,
            value_cents: cash,
            cost_cents: None,
        });
    }
    let as_of = text
        .to_ascii_uppercase()
        .find("<INVSTMTRS>")
        .and_then(|i| tag(&text[i..], "DTASOF"))
        .and_then(|d| ofx_date(&d));
    Ok(Positions {
        broker: Broker::Ofx(tag(text, "ORG").unwrap_or_else(|| "Brokerage".into())),
        as_of,
        accounts: vec![PositionsAccount {
            number: tag(text, "ACCTID").ok_or_else(|| invalid("no account number"))?,
            name: "Investment account".into(),
            currency: tag(text, "CURDEF"),
            holdings,
            opening: None,
            note: None,
        }],
    })
}

// ----- importing a positions file -----

use super::pipeline::{ImportReport, StatementFile};
use super::review::{ImportOptions, ReviewMode};
use crate::accounts::{self, Choice, Recognized};
use crate::import::clues::Clues;
use crate::net_worth::holdings::{save_snapshot, Snapshot};
use crate::profiles::{ProfileId, SourceKind};
use rusqlite::{params, Connection, OptionalExtension};

/// A positions file, or None when the file is a statement.
pub fn read(file: &StatementFile<'_>) -> Result<Option<Positions>> {
    Ok(match (file, detect(file)) {
        (_, None) => None,
        (_, Some("Robinhood activity")) => {
            return Err(CoreError::Invalid(ROBINHOOD_ACTIVITY.into()))
        }
        (StatementFile::Pdf { doc, .. }, Some(_)) => Some(parse_robinhood_pdf(doc)?),
        (StatementFile::Ofx(t), Some(_)) => Some(parse_positions_ofx(t)?),
        (StatementFile::Csv(t), Some(format)) => Some(match format {
            "Schwab positions" => parse_schwab_csv(t)?,
            "E*TRADE positions" => parse_etrade_csv(t)?,
            "Vanguard holdings" => parse_vanguard_csv(t)?,
            "Merrill holdings" => parse_merrill_csv(t)?,
            "Fidelity positions" => parse_fidelity_csv(t)?,
            "Kraken balances" => parse_kraken_csv(t)?,
            _ => parse_coinbase_csv(t)?,
        }),
    })
}

const ROBINHOOD_ACTIVITY: &str = "This is Robinhood's account activity, not your holdings. For holdings, drop a monthly statement (Account → Statements, PDF).";

/// Robinhood's account activity download: transactions, which can't give holdings.
pub fn is_robinhood_activity_csv(text: &str) -> bool {
    let head: Vec<String> = text
        .lines()
        .next()
        .unwrap_or("")
        .split(',')
        .map(normalize)
        .collect();
    [
        "activity date",
        "process date",
        "settle date",
        "instrument",
        "trans code",
    ]
    .iter()
    .all(|h| head.iter().any(|x| x == h))
}

/// A CSV format's test and its name.
type CsvCheck = (fn(&str) -> bool, &'static str);

/// What a file is when it's a holdings (or brokerage activity) file, by its most telling mark; None for a statement.
/// Checked most specific first, so no file is two formats.
pub fn detect(file: &StatementFile<'_>) -> Option<&'static str> {
    match file {
        StatementFile::Pdf { doc, .. } => is_positions_pdf(doc).then_some("Robinhood statement"),
        StatementFile::Ofx(t) => is_positions_ofx(t).then_some("OFX holdings"),
        StatementFile::Csv(t) => {
            let checks: [CsvCheck; 8] = [
                (is_robinhood_activity_csv, "Robinhood activity"),
                (is_schwab_csv, "Schwab positions"),
                (is_etrade_csv, "E*TRADE positions"),
                (is_vanguard_csv, "Vanguard holdings"),
                (is_merrill_csv, "Merrill holdings"),
                (is_positions_csv, "Fidelity positions"),
                (is_kraken_csv, "Kraken balances"),
                (is_coinbase_csv, "Coinbase history"),
            ];
            checks.iter().find(|(is, _)| is(t)).map(|(_, f)| *f)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewAccount {
    pub number: String,
    /// Something to say about it (Coinbase's estimate).
    pub note: Option<String>,
    /// Its last four characters ("••1234").
    pub ending: String,
    pub name: String,
    pub suggested_name: String,
    /// The SlayBudget account it was recognized as.
    pub matched_source: Option<i64>,
    pub total_cents: i64,
    pub holdings: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionsPreview {
    pub file_hash: String,
    pub broker: String,
    /// What the file is ("Schwab positions").
    pub format: String,
    /// None when the file doesn't say: the review asks for it.
    pub as_of: Option<NaiveDate>,
    pub accounts: Vec<PreviewAccount>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAccount {
    pub source_id: i64,
    pub name: String,
    pub total_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionsReport {
    pub as_of: NaiveDate,
    pub format: String,
    pub accounts: Vec<SavedAccount>,
}

pub(crate) fn ending(number: &str) -> String {
    let chars: Vec<char> = number.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

/// Words that name how an account is held ("Individual - TOD", "Roth IRA"), not who runs it (an employer's plan).
const REGISTRATIONS: [&str; 12] = [
    "individual",
    "joint",
    "ira",
    "roth",
    "hsa",
    "brokerage",
    "tod",
    "trust",
    "custodial",
    "529",
    "cash management",
    "account",
];

fn suggested(broker: &Broker, a: &PositionsAccount) -> String {
    let registration = REGISTRATIONS
        .iter()
        .any(|w| a.name.to_lowercase().contains(w));
    match broker {
        Broker::Fidelity if !registration && a.number.len() <= 6 => format!("{} 401(k)", a.name),
        Broker::Ofx(org) => format!("{org} ••{}", ending(&a.number)),
        _ => format!("{} {}", broker.bank(), a.name),
    }
}

fn clues_of(broker: &Broker, a: &PositionsAccount) -> Clues {
    Clues {
        last4: Some(ending(&a.number)),
        bank: Some(broker.bank()),
        layout: None,
        folder: None,
    }
}

fn source_name(conn: &Connection, id: i64) -> Result<String> {
    Ok(conn.query_row("SELECT name FROM sources WHERE id = ?1", [id], |r| r.get(0))?)
}

fn report(source_id: i64, source_name: String) -> ImportReport {
    ImportReport {
        import_id: None,
        source_id,
        source_name,
        inserted: 0,
        duplicates: 0,
        skipped: 0,
        already_imported: false,
        flags: Vec::new(),
        needs_account: None,
        needs_review: None,
        positions: None,
        needs_positions: None,
    }
}

/// Import a positions file: each account's holdings as a snapshot on the file's date. The first time an account is
/// seen, or when the file has no date (or you review every import), nothing is saved and the report carries a preview
/// to answer; the same file with your answers saves.
pub fn import(
    conn: &Connection,
    profile: ProfileId,
    path: &str,
    hash: &str,
    p: Positions,
    opts: &ImportOptions,
) -> Result<ImportReport> {
    // The same file again.
    let done: Option<(i64, i64)> = conn
        .query_row(
            "SELECT i.id, i.source_id FROM imports i JOIN sources s ON s.id = i.source_id WHERE i.file_hash = ?1 AND s.profile_id = ?2 LIMIT 1",
            params![hash, profile],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((import_id, source_id)) = done {
        let mut r = report(source_id, source_name(conn, source_id)?);
        r.import_id = Some(import_id);
        r.already_imported = true;
        return Ok(r);
    }

    let reviewed = opts.reviewed_hash.as_deref() == Some(hash);
    let as_of = p.as_of.or(if reviewed { opts.as_of } else { None });
    let mut matched = Vec::new();
    for a in &p.accounts {
        matched.push(
            match accounts::recognize(conn, profile, &clues_of(&p.broker, a))? {
                Recognized::Account(id) => Some(id),
                Recognized::Ask(_) => None,
            },
        );
    }
    let always = opts.review == ReviewMode::Always
        || (opts.review == ReviewMode::Auto
            && crate::settings::get(conn, super::review::REVIEW_ALL_SETTING)?.as_deref()
                == Some("1"));
    let answered = |a: &PositionsAccount| {
        opts.positions
            .iter()
            .find(|c| c.number == a.number)
            .map(|c| c.choice.clone())
    };
    let unanswered = p
        .accounts
        .iter()
        .zip(&matched)
        .any(|(a, m)| m.is_none() && !(reviewed && answered(a).is_some()));
    // Ask when an account is new to you, when the date is missing, or when every import is reviewed (until answered).
    if unanswered || as_of.is_none() || (always && !reviewed) {
        // A suggested name already taken (by another account in this file, or one you have) adds its last four.
        let plain: Vec<String> = p.accounts.iter().map(|a| suggested(&p.broker, a)).collect();
        let mut taken_stmt = conn
            .prepare("SELECT 1 FROM sources WHERE profile_id = ?1 AND lower(name) = lower(?2)")?;
        let mut names = Vec::new();
        for (i, a) in p.accounts.iter().enumerate() {
            let twice = plain.iter().filter(|n| **n == plain[i]).count() > 1;
            let taken = matched[i].is_none() && taken_stmt.exists(params![profile, plain[i]])?;
            names.push(if twice || taken {
                format!("{} ••{}", plain[i], ending(&a.number))
            } else {
                plain[i].clone()
            });
        }
        let accounts = p
            .accounts
            .iter()
            .zip(&matched)
            .zip(names)
            .map(|((a, m), suggested_name)| PreviewAccount {
                number: a.number.clone(),
                note: a.note.clone(),
                ending: ending(&a.number),
                name: a.name.clone(),
                suggested_name,
                matched_source: *m,
                total_cents: a.holdings.iter().map(|h| h.value_cents).sum(),
                holdings: a.holdings.len() as u32,
            })
            .collect();
        let mut r = report(
            matched.iter().flatten().next().copied().unwrap_or(0),
            String::new(),
        );
        r.needs_positions = Some(PositionsPreview {
            file_hash: hash.to_string(),
            broker: p.broker.bank(),
            format: p.broker.format().into(),
            as_of,
            accounts,
        });
        return Ok(r);
    }
    let as_of = as_of.unwrap_or_default();

    let lower = path.to_lowercase();
    let kind = if lower.ends_with(".pdf") {
        SourceKind::Pdf
    } else if lower.ends_with(".csv") {
        SourceKind::Csv
    } else {
        SourceKind::Ofx
    };
    let file_name = std::path::Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(path)
        .to_string();
    let mut saved = Vec::new();
    let mut first_import = None;
    for (a, m) in p.accounts.iter().zip(&matched) {
        let (source_id, remember) = match (reviewed.then(|| answered(a)).flatten(), m) {
            (
                Some(Choice::Existing {
                    source_id,
                    remember,
                }),
                _,
            ) => (source_id, remember),
            (Some(Choice::New { account, remember }), _) => {
                (accounts::create(conn, profile, kind, &account)?, remember)
            }
            (None, Some(id)) => (*id, true),
            (None, None) => continue,
        };
        if remember {
            accounts::remember(conn, source_id, &clues_of(&p.broker, a))?;
        }
        conn.execute(
            "INSERT INTO imports (source_id, file_name, file_hash, imported_rows) VALUES (?1, ?2, ?3, ?4)",
            params![source_id, file_name, hash, a.holdings.len() as i64],
        )?;
        let import_id = conn.last_insert_rowid();
        first_import.get_or_insert(import_id);
        if let Some((day, total)) = a.opening {
            save_snapshot(
                conn,
                source_id,
                &Snapshot {
                    as_of: day,
                    opening: true,
                    total_cents: Some(total),
                    holdings: Vec::new(),
                },
                Some(import_id),
            )?;
        }
        save_snapshot(
            conn,
            source_id,
            &Snapshot {
                as_of,
                opening: false,
                total_cents: None,
                holdings: a.holdings.clone(),
            },
            Some(import_id),
        )?;
        saved.push(SavedAccount {
            source_id,
            name: source_name(conn, source_id)?,
            total_cents: a.holdings.iter().map(|h| h.value_cents).sum(),
        });
    }
    let mut r = report(
        saved.first().map_or(0, |s| s.source_id),
        saved.first().map(|s| s.name.clone()).unwrap_or_default(),
    );
    r.import_id = first_import;
    r.positions = Some(PositionsReport {
        as_of,
        format: p.broker.format().into(),
        accounts: saved,
    });
    Ok(r)
}

/// Every row of a CSV as trimmed cells (quotes respected, rows of any length, multi-line quoted cells kept whole).
pub(crate) fn csv_rows(text: &str) -> Vec<Vec<String>> {
    csv_head(text, usize::MAX)
}

/// The first `n` rows only, as `csv_rows` reads them: what detection looks at, without parsing a whole statement.
pub(crate) fn csv_head(text: &str, n: usize) -> Vec<Vec<String>> {
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .has_headers(false)
        .from_reader(text.as_bytes());
    reader
        .records()
        .filter_map(|r| r.ok())
        .take(n)
        .map(|r| r.iter().map(|c| c.trim().to_string()).collect())
        .collect()
}
