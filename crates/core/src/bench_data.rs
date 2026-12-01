//! Generated data for benchmarks (`--features bench`, never part of the app): a household's money at three sizes, the
//! same rows every run for a given seed. One profile with a card, checking and savings; ~180 merchants with statement
//! noise; 25 monthly bills; paychecks every two weeks; card payments and transfers to savings; now and then a refund.

use crate::analytics::recurring::Cadence;
use crate::categories::{self, CategoryKind};
use crate::error::Result;
use crate::profiles::{self, SourceKind};
use crate::recurrings::{self, MatchKind, NewRecurring, Schedule};
use crate::transactions::{self, InsertOutcome, NewTransaction};
use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection};

/// How much history: S about a year, M about six, L about twenty-five.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Size {
    S,
    M,
    L,
}

impl Size {
    pub fn count(self) -> usize {
        match self {
            Size::S => 2_000,
            Size::M => 20_000,
            Size::L => 100_000,
        }
    }
    /// Everyday purchases a day, on average.
    fn per_day(self) -> u64 {
        match self {
            Size::S => 4,
            Size::M => 8,
            Size::L => 10,
        }
    }
    pub fn parse(s: &str) -> Option<Size> {
        match s {
            "S" => Some(Size::S),
            "M" => Some(Size::M),
            "L" => Some(Size::L),
            _ => None,
        }
    }
}

/// A small seeded random generator (xorshift64*): the same seed, the same numbers, on every machine.
struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Rng {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }
}

const FIRST: [&str; 30] = [
    "BLUE", "GOLDEN", "CITY", "NORTH", "SUNSET", "GREEN", "LUCKY", "URBAN", "HARBOR", "MAPLE",
    "PIONEER", "SILVER", "OCEAN", "RIVER", "SUMMIT", "CEDAR", "BRIGHT", "ROYAL", "CORNER", "PRIME",
    "METRO", "FRESH", "OLD TOWN", "LAKE", "STAR", "PACIFIC", "HILLTOP", "MAIN ST", "UNION", "PARK",
];
const KIND: [(&str, &str); 6] = [
    ("CAFE", "Coffee"),
    ("MARKET", "Groceries"),
    ("KITCHEN", "Restaurants"),
    ("OUTFITTERS", "Shopping"),
    ("FUEL", "Gas"),
    ("PHARMACY", "Personal Care"),
];
const CITIES: [&str; 6] = [
    "SEATTLE WA",
    "BELLEVUE WA",
    "PORTLAND OR",
    "SAN JOSE CA",
    "AUSTIN TX",
    "BROOKLYN NY",
];
const BILLS: [(&str, i64, &str); 25] = [
    ("NETFLIX.COM", 1799, "Subscriptions"),
    ("SPOTIFY USA", 1199, "Subscriptions"),
    ("HULU 877-8244858", 1899, "Subscriptions"),
    ("APPLE.COM/BILL ICLOUD", 299, "Subscriptions"),
    ("YOUTUBE PREMIUM", 1399, "Subscriptions"),
    ("GEICO AUTO", 32790, "Car Insurance"),
    ("COMCAST XFINITY", 8999, "Internet"),
    ("T-MOBILE POSTPAID", 9000, "Phone"),
    ("PUGET SOUND ENERGY", 11200, "Electric"),
    ("CITY OF SEATTLE UTIL", 7400, "Electric"),
    ("EQUINOX MEMBERSHIP", 26500, "Gym"),
    ("PLANET FITNESS", 2499, "Gym"),
    ("NYTIMES DIGITAL", 1700, "Subscriptions"),
    ("ADOBE CREATIVE CLD", 5999, "Subscriptions"),
    ("DROPBOX PLUS", 1199, "Subscriptions"),
    ("AUDIBLE MEMBERSHIP", 1495, "Subscriptions"),
    ("PELOTON APP", 2400, "Gym"),
    ("LEMONADE RENTERS", 1800, "Insurance"),
    ("DOORDASH DASHPASS", 999, "Subscriptions"),
    ("AMAZON PRIME", 1499, "Subscriptions"),
    ("CLAUDE.AI SUBSCRIPTION", 2000, "Subscriptions"),
    ("GITHUB COPILOT", 1000, "Subscriptions"),
    ("CHATGPT PLUS", 2000, "Subscriptions"),
    ("ZOOM.US", 1599, "Subscriptions"),
    ("DUOLINGO PLUS", 1299, "Subscriptions"),
];

/// The last day of generated history (fixed, so a seed always gives the same dates).
fn last_day() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 11, 28).unwrap()
}

/// Fill an empty database with `size` transactions, generated from `seed`.
pub fn generate(conn: &Connection, size: Size, seed: u64) -> Result<()> {
    let mut rng = Rng::new(seed);
    let p = profiles::create(conn, "Bench", None)?;
    let source = |name: &str, kind: &str| -> Result<i64> {
        let id = profiles::find_or_create_source(conn, p, name, SourceKind::Csv)?;
        conn.execute(
            "UPDATE sources SET account_type = ?1 WHERE id = ?2",
            params![kind, id],
        )?;
        Ok(id)
    };
    let card = source("Visa", "card")?;
    let checking = source("Checking", "checking")?;
    let savings = source("Savings", "savings")?;
    let cats = categories::list(conn)?;
    let cat = |name: &str| cats.iter().find(|c| c.name == name).map(|c| c.id);
    let fallback = cats
        .iter()
        .find(|c| c.kind == CategoryKind::Expense && !c.excluded)
        .map(|c| c.id);
    let merchants: Vec<(String, Option<i64>, i64)> = (0..180)
        .map(|i| {
            let (kind, category) = KIND[i % KIND.len()];
            // Every first word with every kind: 30 × 6 distinct names.
            let name = format!("{} {}", FIRST[(i / KIND.len()) % FIRST.len()], kind);
            let name = if i >= FIRST.len() * KIND.len() / 2 {
                format!("{name} #{}", 100 + i)
            } else {
                name
            };
            // Typical spend: coffee small, shopping larger.
            let typical = [650, 6500, 3800, 8500, 5200, 2400][i % KIND.len()];
            (name, cat(category).or(fallback), typical)
        })
        .collect();

    let total = size.count();
    let days = (total as u64 / (size.per_day() + 1)).max(60) as i64;
    let start = last_day() - Duration::days(days);
    let mut made = 0usize;
    conn.execute_batch("BEGIN")?;
    let mut add = |day: NaiveDate,
                   source_id: i64,
                   description: String,
                   cents: i64,
                   category_id: Option<i64>,
                   transfer: bool|
     -> Result<bool> {
        if made >= total {
            return Ok(false);
        }
        let mut occurrence = 0;
        let id = loop {
            let tx = NewTransaction {
                profile_id: p,
                source_id,
                posted_on: day,
                description: description.clone(),
                amount_cents: cents,
                currency: "USD".into(),
                occurrence,
                category_id,
                import_id: None,
            };
            match transactions::insert(conn, &tx)? {
                InsertOutcome::Inserted(id) => break id,
                InsertOutcome::Duplicate(_) => occurrence += 1,
            }
        };
        if transfer {
            conn.execute(
                "UPDATE transactions SET type = 'transfer' WHERE id = ?1",
                [id],
            )?;
        }
        made += 1;
        Ok(true)
    };

    // Bills that aren't monthly (set-aside): car insurance once a year from a month in, a laptop paid off monthly.
    let renewal = start + Duration::days(30);
    let first_laptop = (0..31)
        .map(|n| start + Duration::days(n))
        .find(|d| d.day() == 6)
        .unwrap_or(start);
    let mut day = start;
    let mut card_spent = 0i64;
    'days: while day <= last_day() {
        if day.month() == renewal.month()
            && day.day() == renewal.day()
            && !add(
                day,
                checking,
                "GEICO AUTO INSURANCE".into(),
                -60_000,
                cat("Insurance").or(fallback),
                false,
            )?
        {
            break 'days;
        }
        if day >= first_laptop
            && day.day() == 6
            && !add(
                day,
                card,
                "AFFIRM INC PAYMENT".into(),
                -10_000,
                fallback,
                false,
            )?
        {
            break 'days;
        }
        // Bills on their day of the month.
        for (i, (name, cents, category)) in BILLS.iter().enumerate() {
            if day.day() as usize == 1 + (i * 7) % 28 {
                let account = if i % 3 == 0 { checking } else { card };
                if !add(
                    day,
                    account,
                    (*name).to_string(),
                    -cents,
                    cat(category).or(fallback),
                    false,
                )? {
                    break 'days;
                }
                if account == card {
                    card_spent += cents;
                }
            }
        }
        // Paychecks every two weeks; card payment and savings on the 25th.
        if (day - start).num_days() % 14 == 3
            && !add(
                day,
                checking,
                "ACME CORP PAYROLL".into(),
                412_500,
                cat("Paychecks").or(cat("Income")),
                false,
            )?
        {
            break;
        }
        if day.day() == 25 && card_spent > 0 {
            if !add(
                day,
                checking,
                "VISA CARD PAYMENT".into(),
                -card_spent,
                None,
                true,
            )? || !add(
                day,
                card,
                "PAYMENT THANK YOU".into(),
                card_spent,
                None,
                true,
            )? {
                break;
            }
            card_spent = 0;
            if !add(
                day,
                checking,
                "TRANSFER TO SAVINGS".into(),
                -50_000,
                None,
                true,
            )? || !add(
                day,
                savings,
                "TRANSFER FROM CHECKING".into(),
                50_000,
                None,
                true,
            )? {
                break;
            }
        }
        // Everyday purchases: around `per_day` a day, on the card, in each merchant's usual range.
        let today = rng.below(size.per_day() * 2 + 1);
        for _ in 0..today {
            let (name, category, typical) = &merchants[rng.below(merchants.len() as u64) as usize];
            let cents = typical / 2 + rng.below(*typical as u64) as i64;
            let city = CITIES[rng.below(CITIES.len() as u64) as usize];
            if !add(
                day,
                card,
                format!("{name} {city}"),
                -cents,
                *category,
                false,
            )? {
                break 'days;
            }
            card_spent += cents;
            // Now and then something goes back.
            if rng.below(60) == 0
                && !add(day, card, format!("{name} REFUND"), cents, *category, false)?
            {
                break 'days;
            }
        }
        day += Duration::days(1);
    }
    // Short of the count (a small size over few days): top up with purchases on the last day.
    loop {
        let (name, category, typical) = &merchants[rng.below(merchants.len() as u64) as usize];
        let cents = typical / 2 + rng.below(*typical as u64) as i64;
        // `add` says false once the count is reached.
        if !add(
            last_day(),
            card,
            format!("{name} EXTRA"),
            -cents,
            *category,
            false,
        )? {
            break;
        }
    }
    conn.execute_batch("COMMIT")?;
    let bill = |name: &str,
                pattern: &str,
                cents: i64,
                frequency: Cadence,
                day: Option<u32>,
                schedule: Schedule| {
        recurrings::create(
            conn,
            &NewRecurring {
                name: name.into(),
                category_id: None,
                match_kind: MatchKind::Contains,
                pattern: pattern.into(),
                min_cents: cents * 8 / 10,
                max_cents: cents * 12 / 10,
                frequency,
                day_of_month: day,
                also_matches: Vec::new(),
                paid_back_by: None,
                schedule,
            },
        )
    };
    bill(
        "Car insurance",
        "geico auto insurance",
        60_000,
        Cadence::Yearly,
        Some(renewal.day()),
        Schedule::default(),
    )?;
    let laptop = bill(
        "Laptop",
        "affirm inc payment",
        10_000,
        Cadence::Monthly,
        Some(6),
        Schedule {
            first_due: Some(first_laptop),
            ends_on: NaiveDate::from_ymd_opt(2027, 8, 6),
            ..Schedule::default()
        },
    )?;
    bill(
        "IRS",
        "irs usataxpymt",
        120_000,
        Cadence::Once,
        None,
        Schedule {
            due_on: NaiveDate::from_ymd_opt(2027, 4, 15),
            save_from: NaiveDate::from_ymd_opt(2026, 11, 1),
            ..Schedule::default()
        },
    )?;
    // Net worth: balances a year back (so history rolls through a year of rows), a home, and a loan paid by a bill.
    let year_ago = NaiveDate::from_ymd_opt(2025, 11, 28).unwrap_or_default();
    crate::net_worth::storage::set_balance(conn, checking, 850_000, year_ago)?;
    crate::net_worth::storage::set_balance(conn, savings, 1_200_000, year_ago)?;
    crate::net_worth::storage::set_balance(conn, card, -140_000, year_ago)?;
    crate::net_worth::storage::add_asset(
        conn,
        &crate::net_worth::storage::NewAsset {
            name: "Home".into(),
            kind: crate::net_worth::storage::AssetKind::Home,
            profile_id: None,
            cents: 42_000_000,
            on: year_ago,
        },
    )?;
    crate::net_worth::storage::add_debt(
        conn,
        &crate::net_worth::storage::NewDebt {
            details: crate::net_worth::storage::DebtDetails {
                name: "Laptop".into(),
                kind: crate::net_worth::storage::DebtKind::Personal,
                profile_id: None,
                apr_bp: Some(1_200),
                payment_cents: Some(10_000),
                paid_by: Some(laptop),
            },
            cents: 120_000,
            on: year_ago,
        },
    )?;
    Ok(())
}
