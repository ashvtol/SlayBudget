//! Review before saving: what importing a statement would do, row by row, shown before anything is written. The
//! preview is the real import run in a savepoint and rolled back, so it can't disagree with what Import then does.
//! A new account (or one you just picked) is reviewed; a known one goes straight in, unless you review every import.

use super::balance::{self, Balance};
use super::pipeline::{
    content_hash, import_file_with, ImportReport, RowChoices, RowOutcome, StatementFile,
};
use crate::accounts::{Choice, SampleRow};
use crate::error::Result;
use crate::profiles::ProfileId;
use crate::transactions;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

/// "Review every import": "1" when on.
pub const REVIEW_ALL_SETTING: &str = "import_review_all";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReviewMode {
    /// New accounts, and an account you just picked.
    #[default]
    Auto,
    /// Every import (the "Review every import" setting).
    Always,
    /// Never (Import all without review).
    Never,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowCategory {
    pub place: u32,
    pub category_id: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImportOptions {
    pub review: ReviewMode,
    /// Rows (by their place in the file) you unticked.
    pub leave_out: Vec<u32>,
    pub categories: Vec<RowCategory>,
    /// The file you reviewed; the same file imports with your choices, a different one is reviewed again.
    pub reviewed_hash: Option<String>,
    /// A positions file: which SlayBudget account each of its accounts is.
    #[serde(default)]
    pub positions: Vec<PositionsChoice>,
    /// A positions file's date, when the file doesn't say.
    #[serde(default)]
    pub as_of: Option<chrono::NaiveDate>,
}

/// Your answer for one account in a positions file (by its number as the file writes it).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionsChoice {
    pub number: String,
    pub choice: Choice,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RowStatus {
    New,
    AlreadyImported,
    PossibleDuplicate,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewRow {
    pub place: u32,
    pub posted_on: String,
    pub description: String,
    /// The merchant it's filed under (as Transactions groups them), so a category set on one row can follow to its
    /// look-alikes in the review.
    pub merchant: String,
    pub amount_cents: i64,
    pub status: RowStatus,
    /// The category it would get, where that came from, and a better fit to check, if any.
    pub category_id: Option<i64>,
    pub category_source: Option<String>,
    pub suggested_category_id: Option<i64>,
    /// A possible duplicate: why, and the row it looks like.
    pub duplicate_reason: Option<String>,
    pub duplicate_of: Option<SampleRow>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub file_hash: String,
    /// The account it goes into (a new one has no id until Import).
    pub source_id: Option<i64>,
    pub source_name: String,
    pub balance: Option<Balance>,
    pub first: Option<String>,
    pub last: Option<String>,
    pub rows: Vec<PreviewRow>,
}

fn hash_of(file: &StatementFile<'_>) -> String {
    match file {
        StatementFile::Csv(t) | StatementFile::Ofx(t) => content_hash(t.as_bytes()),
        StatementFile::Pdf { hash, .. } => hash.to_string(),
    }
}

/// Import a statement, or pause it for review: with no review due (a known account, or the file you reviewed), it's
/// saved with your choices; otherwise nothing is saved and `needs_review` says what Import would do.
pub fn import_with(
    conn: &Connection,
    profile_id: ProfileId,
    path: &str,
    file: StatementFile<'_>,
    choice: Option<Choice>,
    opts: &ImportOptions,
) -> Result<ImportReport> {
    let hash = hash_of(&file);
    // A positions file (what investment accounts hold) is never a statement: it saves snapshots, not rows.
    if let Some(positions) = super::positions::read(&file)? {
        return super::positions::import(conn, profile_id, path, &hash, positions, opts);
    }
    let row_choices = RowChoices {
        leave_out: opts.leave_out.iter().copied().collect(),
        categories: opts
            .categories
            .iter()
            .map(|c| (c.place, c.category_id))
            .collect(),
    };
    if opts.review == ReviewMode::Never || opts.reviewed_hash.as_deref() == Some(hash.as_str()) {
        return Ok(import_file_with(conn, profile_id, path, file, choice, &row_choices)?.0);
    }
    let picked = choice.is_some();
    // "Review every import" (Settings > Import sources) makes every automatic import a reviewed one.
    let always = opts.review == ReviewMode::Always
        || (opts.review == ReviewMode::Auto
            && crate::settings::get(conn, REVIEW_ALL_SETTING)?.as_deref() == Some("1"));
    let balance = match &file {
        StatementFile::Csv(t) => balance::from_csv(t),
        StatementFile::Ofx(t) => balance::from_ofx(t),
        StatementFile::Pdf { doc, .. } => balance::from_pdf(doc),
    };
    // Run the import for real inside a savepoint: kept as it is when no review is due, rolled back into a preview
    // when one is.
    conn.execute_batch("SAVEPOINT import_review")?;
    let run = (|| -> Result<(ImportReport, Option<ImportPreview>)> {
        let (report, outcomes, was_new) =
            import_file_with(conn, profile_id, path, file, choice, &RowChoices::default())?;
        let due =
            report.import_id.is_some() && !report.already_imported && (always || picked || was_new);
        if !due {
            return Ok((report, None));
        }
        let preview = preview_of(conn, &report, &outcomes, hash.clone(), balance, was_new)?;
        Ok((report, Some(preview)))
    })();
    match run {
        Ok((report, None)) => {
            conn.execute_batch("RELEASE import_review")?;
            Ok(report)
        }
        Ok((report, Some(preview))) => {
            conn.execute_batch("ROLLBACK TO import_review; RELEASE import_review")?;
            Ok(ImportReport {
                import_id: None,
                source_id: preview.source_id.unwrap_or(0),
                source_name: report.source_name,
                inserted: 0,
                duplicates: 0,
                skipped: report.skipped,
                already_imported: false,
                flags: Vec::new(),
                needs_account: None,
                needs_review: Some(preview),
                positions: None,
                needs_positions: None,
            })
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK TO import_review; RELEASE import_review");
            Err(e)
        }
    }
}

/// Read what the (not yet rolled back) import did to each row.
fn preview_of(
    conn: &Connection,
    report: &ImportReport,
    outcomes: &[RowOutcome],
    file_hash: String,
    balance: Option<Balance>,
    new_account: bool,
) -> Result<ImportPreview> {
    let mut rows = Vec::new();
    for o in outcomes {
        let flag = report
            .flags
            .iter()
            .find(|f| f.tx_id.is_some() && f.tx_id == o.tx_id);
        let (category_id, category_source, suggested) = match (o.tx_id, o.already) {
            (Some(id), false) => {
                let t = transactions::get(conn, id)?;
                (
                    t.category_id,
                    Some(t.category_source.as_str().to_string()),
                    t.suggested_category_id,
                )
            }
            _ => (None, None, None),
        };
        let duplicate_of = match flag.and_then(|f| f.other_id) {
            Some(other) => {
                let t = transactions::get(conn, other)?;
                Some(SampleRow {
                    posted_on: t.posted_on.to_string(),
                    description: t.description,
                    amount_cents: t.amount_cents,
                })
            }
            None => None,
        };
        rows.push(PreviewRow {
            place: o.place,
            posted_on: o.row.posted_on.to_string(),
            description: o.row.description.clone(),
            merchant: crate::categorize::merchant::extract_merchant(&o.row.description),
            amount_cents: o.row.amount_cents,
            status: if o.already {
                RowStatus::AlreadyImported
            } else if flag.is_some() {
                RowStatus::PossibleDuplicate
            } else {
                RowStatus::New
            },
            category_id,
            category_source,
            suggested_category_id: suggested,
            duplicate_reason: flag.map(|f| f.reason.clone()),
            duplicate_of,
        });
    }
    let mut dates: Vec<&String> = rows.iter().map(|r| &r.posted_on).collect();
    dates.sort();
    Ok(ImportPreview {
        file_hash,
        source_id: if new_account {
            None
        } else {
            Some(report.source_id)
        },
        source_name: report.source_name.clone(),
        balance,
        first: dates.first().map(|d| d.to_string()),
        last: dates.last().map(|d| d.to_string()),
        rows,
    })
}
