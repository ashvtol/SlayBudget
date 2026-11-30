#![cfg(feature = "bench")]
use slaybudget_core::bench_stats::{line, time_runs, Outcome};

#[test]
fn warm_ups_never_count_median_and_slowest_come_from_the_timed_runs() {
    // Two slow warm-ups (a cold cache), then 5 timed runs.
    let mut samples = vec![900.0, 800.0, 4.0, 2.0, 5.0, 1.0, 3.0].into_iter();
    let o = time_runs(2, 5, || Ok(samples.next().unwrap()));
    assert_eq!(
        o,
        Outcome::Ok {
            median_ms: 3.0,
            slowest_ms: 5.0,
            runs: 5
        }
    );
}

#[test]
fn an_even_number_of_runs_takes_the_middle_two() {
    let mut samples = vec![1.0, 2.0, 3.0, 10.0].into_iter();
    let o = time_runs(0, 4, || Ok(samples.next().unwrap()));
    assert_eq!(
        o,
        Outcome::Ok {
            median_ms: 2.5,
            slowest_ms: 10.0,
            runs: 4
        }
    );
}

#[test]
fn a_failing_run_marks_the_benchmark_failed_not_timed() {
    let mut n = 0;
    let o = time_runs(1, 5, || {
        n += 1;
        if n == 3 {
            Err("database is locked".into())
        } else {
            Ok(1.0)
        }
    });
    assert_eq!(
        o,
        Outcome::Failed {
            error: "database is locked".into()
        }
    );
}

#[test]
fn a_line_says_what_was_timed() {
    let ok = line(
        "core.transactions.all",
        "M",
        &Outcome::Ok {
            median_ms: 4.91234,
            slowest_ms: 6.1,
            runs: 5,
        },
    );
    assert_eq!(
        ok,
        r#"{"id":"core.transactions.all","size":"M","status":"ok","medianMs":4.912,"slowestMs":6.1,"runs":5}"#
    );
    let failed = line(
        "core.open",
        "L",
        &Outcome::Failed {
            error: "no \"file\"".into(),
        },
    );
    assert_eq!(
        failed,
        r#"{"id":"core.open","size":"L","status":"failed","error":"no \"file\""}"#
    );
}

#[test]
fn a_run_over_the_limit_stops_the_benchmark_as_too_slow() {
    let mut calls = 0;
    let o = slaybudget_core::bench_stats::time_runs_limited(2, 5, 60_000.0, || {
        calls += 1;
        Ok(90_000.0)
    });
    assert_eq!(
        o,
        Outcome::Failed {
            error: "slower than 60 s (one run took 90 s)".into()
        }
    );
    assert_eq!(calls, 1, "no more runs after one that was too slow");
}
