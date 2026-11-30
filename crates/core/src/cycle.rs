//! Pay-cycle months ("Month starts on"): with the 15th, November runs Nov 15 to Dec 14 (a cycle is named by the month
//! it starts in). Starting on the 1st, a cycle is the calendar month. Days 1 to 28 only, so no month is short. Mirrors
//! `src/lib/cycle.ts`.

use crate::error::Result;
use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::Connection;

/// The setting: absent or "1" is calendar months; "1" to "28".
pub const MONTH_START_SETTING: &str = "month_start_day";

/// The start day from settings, or 1 when it's absent or not a day from 1 to 28.
pub fn start_day(conn: &Connection) -> Result<u32> {
    Ok(crate::settings::get(conn, MONTH_START_SETTING)?
        .and_then(|v| v.parse::<u32>().ok())
        .filter(|d| (1..=28).contains(d))
        .unwrap_or(1))
}

/// The day shifted back (start − 1) days: it lands in the month whose cycle holds it.
fn shifted(day: NaiveDate, start: u32) -> NaiveDate {
    day - Duration::days(i64::from(start.max(1)) - 1)
}

/// The cycle ("YYYY-MM") a day falls in.
pub fn key(day: NaiveDate, start: u32) -> String {
    shifted(day, start).format("%Y-%m").to_string()
}

/// The first and last day of the cycle a day falls in.
pub fn bounds(day: NaiveDate, start: u32) -> (NaiveDate, NaiveDate) {
    let s = shifted(day, start);
    let start = start.clamp(1, 28);
    let first = NaiveDate::from_ymd_opt(s.year(), s.month(), start).unwrap_or(s);
    let (ny, nm) = if s.month() == 12 {
        (s.year() + 1, 1)
    } else {
        (s.year(), s.month() + 1)
    };
    let next = NaiveDate::from_ymd_opt(ny, nm, start).unwrap_or(first);
    (first, next - Duration::days(1))
}
