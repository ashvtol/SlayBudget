//! Net worth: account balances (from statements or set by you, rolled forward with your transactions), assets and
//! loans you add by hand, history, what was paid down, and savings goals. Mirrors the memory IPC in `src/lib/ipc.ts`.

pub mod balances;
pub mod holdings;
pub mod loans;
pub mod storage;

use crate::error::Result;
use balances::{account_balance, AccountBalance};
use chrono::{Duration, NaiveDate};
use loans::{debt_balance, first_month_interest, payoff_months, DebtBalance};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use storage::{AssetKind, DebtDetails};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountLine {
    pub source_id: i64,
    pub name: String,
    /// card, checking or savings, when you said.
    pub account_type: Option<String>,
    pub profile_id: i64,
    /// None: nothing tells its balance yet.
    pub balance: Option<AccountBalance>,
    /// An investment account (it has holdings snapshots): its latest snapshot on or before the day. When set, it is
    /// the account's value and `balance` is None.
    pub investment: Option<InvestmentValue>,
}

/// An investment account's value on a day: its latest snapshot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvestmentValue {
    pub as_of: NaiveDate,
    /// In the account's currency.
    pub total_cents: i64,
    pub cost_cents: Option<i64>,
    pub display_cents: i64,
    /// From a statement (a PDF) rather than a positions file.
    pub from_statement: bool,
    /// Only a total (a statement's opening value), no holdings.
    pub opening: bool,
    pub snapshot_id: i64,
    /// Valued at daily closes up to this day (prices on); None: the file's values.
    pub priced_on: Option<NaiveDate>,
    pub day_change_cents: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetLine {
    pub id: i64,
    pub name: String,
    pub kind: AssetKind,
    pub profile_id: Option<i64>,
    /// Its latest value on or before the day, and that value's date; None before its first value.
    pub cents: Option<i64>,
    pub on: Option<NaiveDate>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebtLine {
    pub id: i64,
    #[serde(flatten)]
    pub details: DebtDetails,
    pub balance: Option<DebtBalance>,
    /// With a rate and a payment: months left, or None when the payment doesn't cover the interest.
    pub payoff_months: Option<u32>,
    /// A month's interest now (with a rate).
    pub month_interest_cents: Option<i64>,
}

/// Where you stand on a day, in your display currency.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetWorth {
    pub accounts: Vec<AccountLine>,
    pub assets: Vec<AssetLine>,
    pub debts: Vec<DebtLine>,
    /// Accounts nothing tells the balance of.
    pub missing_balances: u32,
    pub assets_cents: i64,
    pub debts_cents: i64,
    /// What debts owed when this month began less what they owe now (negative: they grew).
    pub paid_down_cents: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub on: NaiveDate,
    pub assets_cents: i64,
    pub debts_cents: i64,
    /// Something here isn't known yet on this day (it was added later): its first value is carried back, so a new
    /// account doesn't read as growth. Drawn as an estimate.
    pub estimated: bool,
}

/// Everything in this view: a profile's own (sources are always someone's), or all of it for the combined view.
fn in_view(profile: Option<i64>, owner: Option<i64>) -> bool {
    profile.is_none() || owner == profile
}

/// An account: (source id, name, account type, profile).
pub(crate) type AccountRow = (i64, String, Option<String>, i64);

pub(crate) fn accounts_of(conn: &Connection, profile: Option<i64>) -> Result<Vec<AccountRow>> {
    let mut stmt =
        conn.prepare("SELECT id, name, account_type, profile_id FROM sources ORDER BY name, id")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
    let all: Vec<AccountRow> = rows.collect::<std::result::Result<_, _>>()?;
    Ok(all
        .into_iter()
        .filter(|a| in_view(profile, Some(a.3)))
        .collect())
}

/// An asset's value on a day: its latest on or before it.
fn value_on(values: &[storage::Dated], day: NaiveDate) -> Option<&storage::Dated> {
    values.iter().rev().find(|v| v.on <= day)
}

/// An investment account's latest snapshot on or before `day`, in your display currency.
pub(crate) fn investment_on(
    conn: &Connection,
    source_id: i64,
    day: NaiveDate,
    detail: bool,
) -> Result<Option<InvestmentValue>> {
    let valued = if detail {
        crate::prices::value_on
    } else {
        crate::prices::total_on
    };
    let Some(snap) = valued(conn, source_id, day)? else {
        return Ok(None);
    };
    let display_cents: i64 = conn.query_row(
        "SELECT display_cents(?1, (SELECT currency FROM sources WHERE id = ?2), ?3)",
        rusqlite::params![snap.total_cents, source_id, day.to_string()],
        |r| r.get(0),
    )?;
    Ok(Some(InvestmentValue {
        as_of: snap.as_of,
        total_cents: snap.total_cents,
        cost_cents: snap.cost_cents,
        display_cents,
        from_statement: snap.from_statement,
        opening: snap.opening,
        snapshot_id: snap.snapshot_id,
        priced_on: snap.priced_on,
        day_change_cents: snap.day_change_cents,
    }))
}

/// What an account is worth on a day, in your display currency: an investment account's latest snapshot, or the
/// rolled balance; None when nothing tells it.
fn account_value(conn: &Connection, source_id: i64, day: NaiveDate) -> Result<Option<i64>> {
    if holdings::is_investment(conn, source_id)? {
        return Ok(investment_on(conn, source_id, day, false)?.map(|v| v.display_cents));
    }
    Ok(account_balance(conn, source_id, day)?.map(|b| b.display_cents))
}

/// Assets and debts totals on a day (accounts that hold count as assets, that owe as debts).
fn totals_on(conn: &Connection, profile: Option<i64>, day: NaiveDate) -> Result<(i64, i64)> {
    let (mut assets, mut debts) = (0, 0);
    for (id, ..) in accounts_of(conn, profile)? {
        if let Some(v) = account_value(conn, id, day)? {
            if v >= 0 {
                assets += v;
            } else {
                debts -= v;
            }
        }
    }
    for a in storage::assets(conn)?
        .into_iter()
        .filter(|a| in_view(profile, a.profile_id))
    {
        assets += value_on(&a.values, day).map_or(0, |v| v.cents);
    }
    for d in storage::debts(conn)?
        .into_iter()
        .filter(|d| in_view(profile, d.details.profile_id))
    {
        debts += debt_balance(conn, d.id, day)?.map_or(0, |b| b.cents);
    }
    Ok((assets, debts))
}

/// What every debt that existed then owed at the end of `day` (cards owing and loans).
fn owed_on(conn: &Connection, profile: Option<i64>, day: NaiveDate) -> Result<Vec<(String, i64)>> {
    let mut out = Vec::new();
    for (id, ..) in accounts_of(conn, profile)? {
        if let Some(v) = account_value(conn, id, day)? {
            out.push((format!("a{id}"), (-v).max(0)));
        }
    }
    for d in storage::debts(conn)?
        .into_iter()
        .filter(|d| in_view(profile, d.details.profile_id))
    {
        if let Some(b) = debt_balance(conn, d.id, day)? {
            out.push((format!("d{}", d.id), b.cents));
        }
    }
    Ok(out)
}

/// Where you stand on `today`.
pub fn summary(conn: &Connection, profile: Option<i64>, today: NaiveDate) -> Result<NetWorth> {
    let mut accounts = Vec::new();
    let mut missing = 0;
    for (source_id, name, account_type, profile_id) in accounts_of(conn, profile)? {
        let invests = holdings::is_investment(conn, source_id)?;
        let (balance, investment) = if invests {
            (None, investment_on(conn, source_id, today, true)?)
        } else {
            (account_balance(conn, source_id, today)?, None)
        };
        if balance.is_none() && !invests {
            missing += 1;
        }
        accounts.push(AccountLine {
            source_id,
            name,
            account_type,
            profile_id,
            balance,
            investment,
        });
    }
    let assets: Vec<AssetLine> = storage::assets(conn)?
        .into_iter()
        .filter(|a| in_view(profile, a.profile_id))
        .map(|a| {
            let v = value_on(&a.values, today).copied();
            AssetLine {
                id: a.id,
                name: a.name,
                kind: a.kind,
                profile_id: a.profile_id,
                cents: v.map(|v| v.cents),
                on: v.map(|v| v.on),
            }
        })
        .collect();
    let mut debts = Vec::new();
    for d in storage::debts(conn)?
        .into_iter()
        .filter(|d| in_view(profile, d.details.profile_id))
    {
        let balance = debt_balance(conn, d.id, today)?;
        let owed = balance.as_ref().map_or(0, |b| b.cents);
        let payoff = match (d.details.apr_bp, d.details.payment_cents) {
            (Some(apr), Some(pay)) => payoff_months(owed, apr, pay),
            (None, Some(pay)) => payoff_months(owed, 0, pay),
            _ => None,
        };
        let month_interest_cents = d.details.apr_bp.map(|apr| first_month_interest(owed, apr));
        debts.push(DebtLine {
            id: d.id,
            details: d.details,
            balance,
            payoff_months: payoff,
            month_interest_cents,
        });
    }
    let (assets_cents, debts_cents) = totals_on(conn, profile, today)?;

    // Paid down: what each debt that existed when this month began owed then, less what it owes now.
    let start = crate::cycle::start_day(conn)?;
    let (first, _) = crate::cycle::bounds(today, start);
    let before = owed_on(conn, profile, first - Duration::days(1))?;
    let now = owed_on(conn, profile, today)?;
    let paid_down_cents = before
        .iter()
        .map(|(k, then)| then - now.iter().find(|(n, _)| n == k).map_or(*then, |(_, c)| *c))
        .sum();

    Ok(NetWorth {
        accounts,
        assets,
        debts,
        missing_balances: missing,
        assets_cents,
        debts_cents,
        paid_down_cents,
    })
}

/// Assets and debts every `step_days` from `from` to `to` (and on `to` itself).
pub fn history(
    conn: &Connection,
    profile: Option<i64>,
    from: NaiveDate,
    to: NaiveDate,
    step_days: i64,
) -> Result<Vec<Point>> {
    let days = days_of(from, to, step_days);
    let accounts = accounts_of(conn, profile)?;
    let assets: Vec<_> = storage::assets(conn)?
        .into_iter()
        .filter(|a| in_view(profile, a.profile_id))
        .collect();
    let debts: Vec<_> = storage::debts(conn)?
        .into_iter()
        .filter(|d| in_view(profile, d.details.profile_id))
        .collect();
    // Each thing's value on each day (owed is negative); None before it's known.
    let mut rows: Vec<Vec<Option<i64>>> = Vec::new();
    for &day in &days {
        let mut row = Vec::with_capacity(accounts.len() + assets.len() + debts.len());
        for (id, ..) in &accounts {
            row.push(account_value(conn, *id, day)?);
        }
        for a in &assets {
            row.push(value_on(&a.values, day).map(|v| v.cents));
        }
        for d in &debts {
            row.push(debt_balance(conn, d.id, day)?.map(|b| -b.cents));
        }
        rows.push(row);
    }
    Ok(carried_back(&days, &rows))
}

/// Every `step_days` from `from`, and `to`.
pub(crate) fn days_of(from: NaiveDate, to: NaiveDate, step_days: i64) -> Vec<NaiveDate> {
    let mut days = Vec::new();
    let mut day = from;
    while day < to {
        days.push(day);
        day += Duration::days(step_days.max(1));
    }
    days.push(to);
    days
}

/// Totals per day, each thing not known yet on a day counted at its first known value (an estimate). A day nothing at
/// all is known stays empty: there's nothing to carry back onto.
pub(crate) fn carried_back(days: &[NaiveDate], rows: &[Vec<Option<i64>>]) -> Vec<Point> {
    let width = rows.first().map_or(0, Vec::len);
    let first: Vec<Option<i64>> = (0..width).map(|i| rows.iter().find_map(|r| r[i])).collect();
    days.iter()
        .zip(rows)
        .map(|(&on, row)| {
            let known = row.iter().any(Option::is_some);
            let (mut assets_cents, mut debts_cents, mut estimated) = (0, 0, false);
            for (v, first) in row.iter().zip(&first) {
                let v = match (v, known) {
                    (Some(v), _) => *v,
                    (None, true) => match first {
                        Some(f) => {
                            estimated = true;
                            *f
                        }
                        None => 0,
                    },
                    (None, false) => 0,
                };
                if v >= 0 {
                    assets_cents += v;
                } else {
                    debts_cents -= v;
                }
            }
            Point {
                on,
                assets_cents,
                debts_cents,
                estimated,
            }
        })
        .collect()
}
