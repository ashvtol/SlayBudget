//! What runs after anything changes (opening the app, an import, an edit): the passes that keep derived data in step.

use crate::error::Result;
use rusqlite::Connection;

/// Credits follow their charges' categories, and bill charges paid around a month's end count in the month they're for.
pub fn after_change(conn: &Connection) -> Result<()> {
    crate::credits::follow_charges(conn)?;
    crate::recurrings::refresh_counts_on(conn)?;
    Ok(())
}
