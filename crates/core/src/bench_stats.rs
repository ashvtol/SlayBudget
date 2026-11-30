//! Timing for benchmarks (`--features bench`): warm-ups, then timed runs, kept as the median and the slowest; a failure
//! is recorded as failed, never as a time. One JSON line per benchmark and size.

#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    Ok {
        median_ms: f64,
        slowest_ms: f64,
        runs: usize,
    },
    Failed {
        error: String,
    },
}

/// Run `run` `warmups` times untimed, then `runs` times; `run` returns the milliseconds it measured (so setup, like
/// copying a database, can stay outside the time).
pub fn time_runs(warmups: usize, runs: usize, run: impl FnMut() -> Result<f64, String>) -> Outcome {
    time_runs_limited(warmups, runs, f64::INFINITY, run)
}

/// `time_runs`, but a run slower than `limit_ms` ends the benchmark as failed ("slower than 60 s"), so one very slow
/// benchmark can't hold up the rest of the suite.
pub fn time_runs_limited(
    warmups: usize,
    runs: usize,
    limit_ms: f64,
    mut run: impl FnMut() -> Result<f64, String>,
) -> Outcome {
    let mut samples = Vec::with_capacity(runs);
    for i in 0..warmups + runs {
        match run() {
            Ok(ms) if ms > limit_ms => {
                return Outcome::Failed {
                    error: format!(
                        "slower than {} s (one run took {} s)",
                        (limit_ms / 1000.0).round(),
                        (ms / 1000.0).round()
                    ),
                }
            }
            Ok(ms) if i >= warmups => samples.push(ms),
            Ok(_) => {}
            Err(error) => return Outcome::Failed { error },
        }
    }
    samples.sort_by(|a, b| a.total_cmp(b));
    let n = samples.len();
    if n == 0 {
        return Outcome::Failed {
            error: "no timed runs".into(),
        };
    }
    let median_ms = if n % 2 == 1 {
        samples[n / 2]
    } else {
        (samples[n / 2 - 1] + samples[n / 2]) / 2.0
    };
    Outcome::Ok {
        median_ms,
        slowest_ms: samples[n - 1],
        runs: n,
    }
}

/// Milliseconds to three decimals.
fn ms(x: f64) -> String {
    serde_json::json!((x * 1000.0).round() / 1000.0).to_string()
}

/// `{"id":…,"size":…,"status":"ok","medianMs":…,"slowestMs":…,"runs":…}` or `…"status":"failed","error":…}`, in that
/// order (easy to read in the history file).
pub fn line(id: &str, size: &str, outcome: &Outcome) -> String {
    let q = |s: &str| serde_json::Value::from(s).to_string();
    match outcome {
        Outcome::Ok {
            median_ms,
            slowest_ms,
            runs,
        } => format!(
            r#"{{"id":{},"size":{},"status":"ok","medianMs":{},"slowestMs":{},"runs":{runs}}}"#,
            q(id),
            q(size),
            ms(*median_ms),
            ms(*slowest_ms)
        ),
        Outcome::Failed { error } => format!(
            r#"{{"id":{},"size":{},"status":"failed","error":{}}}"#,
            q(id),
            q(size),
            q(error)
        ),
    }
}
