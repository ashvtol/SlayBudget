//! SlayBudget core: all business logic, independent of the Tauri shell.

pub mod accounts;
pub mod analytics;
#[cfg(feature = "bench")]
pub mod bench_data;
#[cfg(feature = "bench")]
pub mod bench_stats;
pub mod budgets;
pub mod categories;
pub mod categorize;
pub mod credits;
pub mod cycle;
pub mod db;
pub mod duplicates;
pub mod error;
pub mod fx;
pub mod habits;
pub mod import;
pub mod imports;
pub mod investments;
pub mod net_worth;
pub mod notifications;
pub mod paste_budget;
pub mod price_changes;
pub mod prices;
pub mod profiles;
pub mod recurrings;
pub mod search;
pub mod settings;
pub mod sources_merge;
pub mod tags;
pub mod transactions;
pub mod undo;
pub mod upkeep;
pub mod watch;

pub use error::CoreError;
