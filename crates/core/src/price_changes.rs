//! Recurring bills that change price. After an import, a charge whose name fits a bill but whose amount is outside the
//! bill's range (higher or lower) is asked about once: "Is this the same subscription at a new price?". Answers move
//! the bill to the new price (with a price history), note a one-off, or start a separate bill.
//!
//! Charges from before a bill's first one, at an older price (the plan you were on before), join it without asking
//! when they keep the bill's rhythm: see `join_earlier_prices`.

use crate::analytics::recurring::Cadence;
use crate::error::{CoreError, Result};
use crate::recurrings::{self, MatchKind, NewRecurring, SavedRecurring, Status};
use crate::transactions::{self, TransactionId};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Up,
    Down,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceCheck {
    pub id: i64,
    pub tx_id: TransactionId,
    pub recurring_id: i64,
    /// What the bill cost (its latest charge), and this charge (positive cents).
    pub old_cents: i64,
    pub new_cents: i64,
    pub direction: Direction,
    pub answered: bool,
}

/// A check stops asking once its charge joins a bill some other way.
const UNLINKED: &str = "tx_id IN (SELECT id FROM transactions WHERE recurring_id IS NULL)";

const COLS: &str = "id, tx_id, recurring_id, old_cents, new_cents, answer IS NOT NULL";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<PriceCheck> {
    let (old, new): (i64, i64) = (r.get(3)?, r.get(4)?);
    Ok(PriceCheck {
        id: r.get(0)?,
        tx_id: r.get(1)?,
        recurring_id: r.get(2)?,
        old_cents: old,
        new_cents: new,
        direction: if new >= old {
            Direction::Up
        } else {
            Direction::Down
        },
        answered: r.get(5)?,
    })
}

/// The bill's latest linked charge (date, positive cents).
fn last_charge(conn: &Connection, bill: i64) -> Result<Option<(String, i64)>> {
    Ok(conn
        .query_row(
            "SELECT posted_on, -amount_cents FROM transactions WHERE recurring_id = ?1 ORDER BY posted_on DESC, id DESC LIMIT 1",
            [bill],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?)
}

/// Find charges that may be a bill at a new price, and ask about each once (marked to review). Returns how many.
pub fn detect(conn: &Connection) -> Result<usize> {
    let bills: Vec<SavedRecurring> = recurrings::list(conn)?
        .into_iter()
        .filter(|s| s.status != Status::Archived)
        .collect();
    if bills.is_empty() {
        return Ok(0);
    }
    let mut asked = 0;
    for c in recurrings::candidates(conn, None)?
        .into_iter()
        .filter(|c| c.recurring_id.is_none())
    {
        let size = -c.amount_cents;
        let Some(bill) = bills.iter().find(|b| {
            recurrings::name_fits(b, &c)
                && recurrings::payee_fits(b, &c)
                && (size < b.min_cents || size > b.max_cents)
        }) else {
            continue;
        };
        let last = last_charge(conn, bill.id)?;
        // A one-time bill takes one payment: once it has it, another charge is just a charge.
        if bill.frequency == Cadence::Once && last.is_some() {
            continue;
        }
        let not_before = last
            .as_ref()
            .map(|(d, _)| d.clone())
            .unwrap_or_else(|| bill.created_on.clone());
        if c.posted_on.to_string() < not_before {
            continue;
        }
        let old = last
            .map(|(_, cents)| cents)
            .unwrap_or((bill.min_cents + bill.max_cents) / 2);
        let made = conn.execute(
            "INSERT OR IGNORE INTO price_checks (tx_id, recurring_id, old_cents, new_cents) VALUES (?1, ?2, ?3, ?4)",
            params![c.id, bill.id, old, size],
        )?;
        if made > 0 {
            conn.execute("UPDATE transactions SET reviewed = 0 WHERE id = ?1", [c.id])?;
            asked += 1;
        }
    }
    Ok(asked)
}

/// Price checks waiting for an answer, newest first.
pub fn open_checks(conn: &Connection) -> Result<Vec<PriceCheck>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM price_checks WHERE answer IS NULL AND {UNLINKED} ORDER BY id DESC"
    ))?;
    let rows = stmt.query_map([], row)?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

/// The open price check about a charge, if any.
pub fn for_transaction(conn: &Connection, tx_id: TransactionId) -> Result<Option<PriceCheck>> {
    Ok(conn
        .query_row(
            &format!("SELECT {COLS} FROM price_checks WHERE tx_id = ?1 AND answer IS NULL AND {UNLINKED}"),
            [tx_id],
            row,
        )
        .optional()?)
}

pub fn get(conn: &Connection, id: i64) -> Result<PriceCheck> {
    conn.query_row(
        &format!("SELECT {COLS} FROM price_checks WHERE id = ?1"),
        [id],
        row,
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound(format!("price check {id}")))
}

/// Your answer to "Is this the same subscription at a new price?".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Answer {
    /// The bill now costs this: the charge joins it, and its range and due day move.
    NewPrice,
    /// An extra charge: nothing changes.
    OneOff,
    /// Another subscription: make it its own bill.
    Separate,
}

impl Answer {
    fn as_str(self) -> &'static str {
        match self {
            Answer::NewPrice => "new_price",
            Answer::OneOff => "one_off",
            Answer::Separate => "separate",
        }
    }
}

/// One change in a bill's price (positive cents), on the day of the first charge at the new price.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceChange {
    pub changed_on: String,
    pub from_cents: i64,
    pub to_cents: i64,
}

const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

fn close(conn: &Connection, id: i64, answer: Answer) -> Result<()> {
    conn.execute(
        &format!("UPDATE price_checks SET answer = ?1, answered_at = {NOW} WHERE id = ?2"),
        params![answer.as_str(), id],
    )?;
    Ok(())
}

/// Answer a price check (once). "Separate" returns the prefilled form for the charge's own bill.
pub fn answer(conn: &Connection, id: i64, answer: Answer) -> Result<Option<NewRecurring>> {
    let check = get(conn, id)?;
    if check.answered {
        return Err(CoreError::Invalid(
            "this charge was already answered".into(),
        ));
    }
    crate::db::atomically(conn, |c| {
        close(c, id, answer)?;
        match answer {
            Answer::NewPrice => {
                new_price(c, &check)?;
                Ok(None)
            }
            Answer::OneOff => Ok(None),
            Answer::Separate => Ok(Some(recurrings::draft_from_transaction(c, check.tx_id)?)),
        }
    })
}

fn new_price(conn: &Connection, check: &PriceCheck) -> Result<()> {
    let bill = recurrings::get(conn, check.recurring_id)?;
    let charge = transactions::get(conn, check.tx_id)?;
    let (min, max) = recurrings::band_around(check.new_cents);
    // A one-time bill is due on its date, not on a day of each month.
    let day = match bill.frequency {
        Cadence::Once => None,
        f => recurrings::day_for(f, charge.posted_on).or(bill.day_of_month),
    };
    conn.execute(
        "UPDATE recurrings SET min_cents = ?1, max_cents = ?2, day_of_month = ?3, status = 'active' WHERE id = ?4",
        params![min, max, day, bill.id],
    )?;
    conn.execute(
        "UPDATE transactions SET recurring_id = ?1 WHERE id = ?2",
        params![bill.id, check.tx_id],
    )?;
    conn.execute(
        "INSERT INTO recurring_prices (recurring_id, changed_on, from_cents, to_cents) VALUES (?1, ?2, ?3, ?4)",
        params![bill.id, charge.posted_on.to_string(), check.old_cents, check.new_cents],
    )?;
    // Other charges waiting on this bill that fit the new price are settled with it.
    let others: Vec<PriceCheck> = open_checks(conn)?
        .into_iter()
        .filter(|o| o.recurring_id == bill.id)
        .collect();
    let ids: Vec<TransactionId> = others.iter().map(|o| o.tx_id).collect();
    recurrings::match_new(conn, &ids)?;
    for o in others {
        if transactions::get(conn, o.tx_id)?.recurring_id.is_some() {
            close(conn, o.id, Answer::NewPrice)?;
        }
    }
    Ok(())
}

/// A bill's price changes, newest first.
pub fn history(conn: &Connection, bill: i64) -> Result<Vec<PriceChange>> {
    let mut stmt = conn.prepare(
        "SELECT changed_on, from_cents, to_cents FROM recurring_prices WHERE recurring_id = ?1
         ORDER BY changed_on DESC, id DESC",
    )?;
    let rows = stmt.query_map([bill], |r| {
        Ok(PriceChange {
            changed_on: r.get(0)?,
            from_cents: r.get(1)?,
            to_cents: r.get(2)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

/// Each bill's latest price change, as (bill, change), by bill.
pub fn latest_changes(conn: &Connection) -> Result<Vec<(i64, PriceChange)>> {
    let mut stmt = conn.prepare(
        "SELECT p.recurring_id, p.changed_on, p.from_cents, p.to_cents FROM recurring_prices p
         WHERE p.id = (SELECT q.id FROM recurring_prices q WHERE q.recurring_id = p.recurring_id
                       ORDER BY q.changed_on DESC, q.id DESC LIMIT 1)
         ORDER BY p.recurring_id",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get(0)?,
            PriceChange {
                changed_on: r.get(1)?,
                from_cents: r.get(2)?,
                to_cents: r.get(3)?,
            },
        ))
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

/// Older bill first: (created, id).
fn older(a: &SavedRecurring, b: &SavedRecurring) -> bool {
    (&a.created_on, a.id) <= (&b.created_on, b.id)
}

/// Pairs of bills (older first) that look like the same subscription: the same merchant, or one's rule fits the
/// other's charges. Pairs you kept apart aren't suggested.
pub fn look_alikes(conn: &Connection) -> Result<Vec<(i64, i64)>> {
    let mut bills: Vec<SavedRecurring> = recurrings::list(conn)?
        .into_iter()
        .filter(|s| s.status != Status::Archived)
        .collect();
    bills.sort_by(|a, b| (&a.created_on, a.id).cmp(&(&b.created_on, b.id)));
    let mut charges: HashMap<i64, Vec<recurrings::Candidate>> = HashMap::new();
    for c in recurrings::candidates(conn, None)? {
        if let Some(bill) = c.recurring_id {
            charges.entry(bill).or_default().push(c);
        }
    }
    let apart: HashSet<(i64, i64)> = {
        let mut stmt = conn.prepare("SELECT a, b FROM recurring_apart")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<std::result::Result<_, _>>()?
    };
    let fits_charges_of = |rule: &SavedRecurring, other: &SavedRecurring| {
        charges
            .get(&other.id)
            .is_some_and(|cs| cs.iter().any(|c| recurrings::name_fits(rule, c)))
    };
    let mut out = Vec::new();
    for (i, a) in bills.iter().enumerate() {
        for b in &bills[i + 1..] {
            if apart.contains(&(a.id.min(b.id), a.id.max(b.id))) {
                continue;
            }
            let same_merchant = a.match_kind == MatchKind::Merchant
                && b.match_kind == MatchKind::Merchant
                && a.pattern == b.pattern;
            let renamed = renamed(a, b, &charges);
            if same_merchant || renamed || fits_charges_of(a, b) || fits_charges_of(b, a) {
                out.push((a.id, b.id));
            }
        }
    }
    Ok(out)
}

/// Words that say nothing about which subscription it is.
const GENERIC_WORDS: [&str; 16] = [
    "platinum",
    "gold",
    "amex",
    "american",
    "express",
    "card",
    "credit",
    "statement",
    "the",
    "com",
    "inc",
    "www",
    "pos",
    "ach",
    "llc",
    "new",
];

fn name_words(s: &SavedRecurring) -> Vec<String> {
    format!("{} {}", s.name, s.pattern)
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphabetic())
        .filter(|w| w.len() >= 3 && !GENERIC_WORDS.contains(w))
        .map(str::to_string)
        .collect()
}

/// "Claude" in both, "youtube" and "youtubepremi" (a statement cut short), or "hulu" and "huluplus": a shared word, or
/// one word starting another, four letters at least.
fn names_related(a: &SavedRecurring, b: &SavedRecurring) -> bool {
    let (wa, wb) = (name_words(a), name_words(b));
    wa.iter().any(|x| {
        wb.iter().any(|y| {
            x == y
                || (x.len().min(y.len()) >= 4
                    && (x.starts_with(y.as_str()) || y.starts_with(x.as_str())))
        })
    })
}

/// One subscription whose statement name changed: the same frequency, and either one bill's charges ending before the
/// other's start (within two billing periods) or the two taking turns (the name changed for a few months and back,
/// never both in one billing period); plus related names, or the same price (within 5%) on the same day.
fn renamed(
    a: &SavedRecurring,
    b: &SavedRecurring,
    charges: &HashMap<i64, Vec<recurrings::Candidate>>,
) -> bool {
    if a.frequency != b.frequency {
        return false;
    }
    let (Some(ca), Some(cb)) = (charges.get(&a.id), charges.get(&b.id)) else {
        return false;
    };
    let span = |cs: &[recurrings::Candidate]| {
        let first = cs.iter().map(|c| c.posted_on).min();
        let last = cs.iter().map(|c| c.posted_on).max();
        first.zip(last)
    };
    let (Some((a_first, a_last)), Some((b_first, b_last))) = (span(ca), span(cb)) else {
        return false;
    };
    let handover = if a_last < b_first {
        Some((a_last, b_first))
    } else if b_last < a_first {
        Some((b_last, a_first))
    } else {
        None
    };
    match handover {
        Some((earlier_last, later_first)) => {
            if later_first > a.frequency.next_after(a.frequency.next_after(earlier_last)) {
                return false;
            }
        }
        None => {
            // Taking turns: no charge of one within half a billing period of a charge of the other. Both charged in
            // one period means two subscriptions running at once.
            let together = ca.iter().any(|x| {
                let half = (a.frequency.next_after(x.posted_on) - x.posted_on).num_days() / 2;
                cb.iter()
                    .any(|y| (y.posted_on - x.posted_on).num_days().abs() < half)
            });
            if together {
                return false;
            }
        }
    }
    let median = |cs: &[recurrings::Candidate]| {
        let mut xs: Vec<i64> = cs.iter().map(|c| -c.amount_cents).collect();
        xs.sort_unstable();
        xs[xs.len() / 2]
    };
    let (ma, mb) = (median(ca), median(cb));
    let same_price = (ma - mb).abs() * 20 <= ma.max(mb);
    let same_day = match (a.day_of_month, b.day_of_month) {
        (Some(x), Some(y)) => {
            let d = (x as i64 - y as i64).abs();
            d.min(31 - d) <= 3
        }
        _ => false,
    };
    names_related(a, b) || (same_price && same_day)
}

/// "Not the same subscription": never suggest merging these two.
pub fn keep_apart(conn: &Connection, a: i64, b: i64) -> Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO recurring_apart (a, b) VALUES (?1, ?2)",
        params![a.min(b), a.max(b)],
    )?;
    Ok(())
}

/// Merge two bills into the older one (its name, category and rule). It takes every charge, and the price and due
/// day of whichever was charged last; a price that moved is added to its history. Returns the bill kept.
pub fn merge(conn: &Connection, a: i64, b: i64) -> Result<i64> {
    if a == b {
        return Err(CoreError::Invalid("pick two different bills".into()));
    }
    let (x, y) = (recurrings::get(conn, a)?, recurrings::get(conn, b)?);
    let (keep, other) = if older(&x, &y) { (x, y) } else { (y, x) };
    let keep_last = last_charge(conn, keep.id)?;
    let other_last = last_charge(conn, other.id)?;
    crate::db::atomically(conn, |c| {
        let other_newer = match (&keep_last, &other_last) {
            (_, None) => false,
            (None, Some(_)) => true,
            (Some((k, _)), Some((o, _))) => o > k,
        };
        if other_newer {
            c.execute(
                "UPDATE recurrings SET min_cents = ?1, max_cents = ?2, day_of_month = ?3 WHERE id = ?4",
                params![other.min_cents, other.max_cents, other.day_of_month, keep.id],
            )?;
            // Where one bill hands over to the other: the kept bill's last price against the other's first charge
            // after it. Later changes are the other bill's own history, which moves over below.
            if let Some((since, from)) = &keep_last {
                let seam: Option<(String, i64)> = c
                    .query_row(
                        "SELECT posted_on, -amount_cents FROM transactions WHERE recurring_id = ?1 AND posted_on > ?2
                         ORDER BY posted_on, id LIMIT 1",
                        params![other.id, since],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()?;
                if let Some((changed_on, to)) = seam {
                    if to < keep.min_cents || to > keep.max_cents {
                        c.execute(
                            "INSERT INTO recurring_prices (recurring_id, changed_on, from_cents, to_cents) VALUES (?1, ?2, ?3, ?4)",
                            params![keep.id, changed_on, from, to],
                        )?;
                    }
                }
            }
        }
        if other.status == Status::Active {
            c.execute(
                "UPDATE recurrings SET status = 'active' WHERE id = ?1",
                [keep.id],
            )?;
        }
        // The kept bill answers to every name either had, and keeps whichever credits pay it back.
        let mut also = keep.also_matches.clone();
        if other.match_kind == keep.match_kind {
            also.push(other.pattern.clone());
            also.extend(other.also_matches.iter().cloned());
        }
        also.retain(|n| n.trim().to_lowercase() != keep.pattern.trim().to_lowercase());
        let credits = match (&keep.paid_back_by, &other.paid_back_by) {
            (Some(k), Some(o)) => Some(k.iter().chain(o).cloned().collect::<Vec<_>>()),
            (Some(k), None) => Some(k.clone()),
            (None, o) => o.clone(),
        };
        c.execute(
            "UPDATE recurrings SET also_names = ?1, credit_names = ?2 WHERE id = ?3",
            params![
                recurrings::join_names(&also),
                credits.as_deref().map(recurrings::join_names),
                keep.id
            ],
        )?;
        for table in ["transactions", "price_checks", "recurring_prices"] {
            c.execute(
                &format!("UPDATE {table} SET recurring_id = ?1 WHERE recurring_id = ?2"),
                params![keep.id, other.id],
            )?;
        }
        c.execute(
            "DELETE FROM recurring_apart WHERE a = ?1 OR b = ?1",
            [other.id],
        )?;
        c.execute("DELETE FROM recurrings WHERE id = ?1", [other.id])?;
        Ok(keep.id)
    })
}

/// "New price? Yes" for a charge already on its bill (inside its range, so never asked about): the bill costs this from
/// the charge's day, its range moves around it, and the change goes into its price history.
pub fn confirm_charge_price(conn: &Connection, tx_id: TransactionId) -> Result<()> {
    let charge = transactions::get(conn, tx_id)?;
    let bill_id = charge
        .recurring_id
        .ok_or_else(|| CoreError::Invalid("this charge isn't on a bill".into()))?;
    let before: Option<i64> = conn
        .query_row(
            "SELECT amount_cents FROM transactions WHERE recurring_id = ?1 AND amount_cents < 0
               AND (posted_on < ?2 OR (posted_on = ?2 AND id < ?3))
             ORDER BY posted_on DESC, id DESC LIMIT 1",
            params![bill_id, charge.posted_on.to_string(), tx_id],
            |r| r.get(0),
        )
        .optional()?;
    let old_cents = -before
        .ok_or_else(|| CoreError::Invalid("there's no earlier charge to compare with".into()))?;
    let new_cents = -charge.amount_cents;
    crate::db::atomically(conn, |c| {
        let bill = recurrings::get(c, bill_id)?;
        let (min, max) = recurrings::band_around(new_cents);
        let day = recurrings::day_for(bill.frequency, charge.posted_on).or(bill.day_of_month);
        c.execute(
            "UPDATE recurrings SET min_cents = ?1, max_cents = ?2, day_of_month = ?3 WHERE id = ?4",
            params![min, max, day, bill_id],
        )?;
        c.execute(
            "INSERT INTO recurring_prices (recurring_id, changed_on, from_cents, to_cents) VALUES (?1, ?2, ?3, ?4)",
            params![bill_id, charge.posted_on.to_string(), old_cents, new_cents],
        )?;
        Ok(())
    })
}

/// How far an earlier price may be from the one after it: up to twice, or down to half.
const EARLIER_PRICE_FACTOR: i64 = 2;

/// Charges from before each bill's first one, at an older price, join it with their price history: walking back from
/// the bill's first charge, a charge with the bill's name one period earlier (give or take a quarter of a period; or
/// two periods, for a missed statement) at up to twice or down to half the price after it continues the bill. The run
/// stops at the first break. Each change of price becomes a step in the bill's history. Charges you took off a bill
/// are never candidates. Returns how many charges joined.
pub fn join_earlier_prices(conn: &Connection) -> Result<usize> {
    let bills: Vec<SavedRecurring> = recurrings::list(conn)?
        .into_iter()
        .filter(|s| s.status != Status::Archived && s.frequency != Cadence::Once)
        .collect();
    let all = recurrings::candidates(conn, None)?;
    let mut joined = 0;
    for bill in &bills {
        let Some(first) = all
            .iter()
            .filter(|c| c.recurring_id == Some(bill.id))
            .min_by_key(|c| (c.posted_on, c.id))
        else {
            continue;
        };
        let start = chrono::NaiveDate::from_ymd_opt(2026, 1, 1).unwrap_or_default();
        let period = (bill.frequency.next_after(start) - start).num_days();
        let slack = (period / 4).max(2);
        let pool: Vec<&recurrings::Candidate> = all
            .iter()
            .filter(|c| {
                c.recurring_id.is_none()
                    && c.posted_on < first.posted_on
                    && recurrings::name_fits(bill, c)
                    && recurrings::payee_fits(bill, c)
            })
            .collect();
        // Walk back one period at a time from the first charge.
        let mut run: Vec<(&recurrings::Candidate, i64)> = Vec::new();
        let (mut date, mut cents) = (first.posted_on, -first.amount_cents);
        loop {
            let price_ok = |c: &recurrings::Candidate| {
                let size = -c.amount_cents;
                size * EARLIER_PRICE_FACTOR >= cents && size <= cents * EARLIER_PRICE_FACTOR
            };
            let found = [1, 2].iter().find_map(|n| {
                let target = date - chrono::Duration::days(period * n);
                pool.iter()
                    .filter(|c| (c.posted_on - target).num_days().abs() <= slack && price_ok(c))
                    .min_by_key(|c| ((c.posted_on - target).num_days().abs(), c.id))
            });
            let Some(c) = found else { break };
            if run.iter().any(|(r, _)| r.id == c.id) {
                break;
            }
            date = c.posted_on;
            cents = -c.amount_cents;
            run.push((c, cents));
        }
        if run.is_empty() {
            continue;
        }
        // Oldest first: each change of price, up to the bill's first charge.
        run.reverse();
        let mut steps: Vec<(String, i64, i64)> = Vec::new();
        let prices: Vec<(chrono::NaiveDate, i64)> = run
            .iter()
            .map(|(c, cents)| (c.posted_on, *cents))
            .chain(std::iter::once((first.posted_on, -first.amount_cents)))
            .collect();
        for w in prices.windows(2) {
            if !same_amount(w[0].1, w[1].1) {
                steps.push((w[1].0.to_string(), w[0].1, w[1].1));
            }
        }
        crate::db::atomically(conn, |tx| {
            for (c, _) in &run {
                tx.execute(
                    "UPDATE transactions SET recurring_id = ?1 WHERE id = ?2 AND recurring_id IS NULL",
                    params![bill.id, c.id],
                )?;
            }
            for (on, from, to) in &steps {
                tx.execute(
                    "INSERT INTO recurring_prices (recurring_id, changed_on, from_cents, to_cents)
                     SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS
                       (SELECT 1 FROM recurring_prices WHERE recurring_id = ?1 AND changed_on = ?2)",
                    params![bill.id, on, from, to],
                )?;
            }
            Ok(())
        })?;
        joined += run.len();
    }
    Ok(joined)
}

/// The same price, give or take tax rounding (a cent or two, or 1%).
fn same_amount(a: i64, b: i64) -> bool {
    (a - b).abs() <= (a.abs() / 100).max(2)
}
