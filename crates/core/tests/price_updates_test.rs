//! price-updates (spec/SPEC-price-updates.md): daily closes for held symbols, parsed from Yahoo's chart endpoint and
//! Kraken's OHLC (made-up responses in their shapes), stored, and asked for only when due.

use chrono::{DateTime, NaiveDate, Utc};
use slaybudget_core::db::open_in_memory;
use slaybudget_core::net_worth::holdings::{save_snapshot, Holding, HoldingKind, Snapshot};
use slaybudget_core::prices;
use slaybudget_core::profiles::{self, SourceKind};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}
fn at(s: &str) -> DateTime<Utc> {
    s.parse().unwrap()
}
fn fixture(name: &str) -> String {
    std::fs::read_to_string(format!(
        "{}/tests/fixtures/prices/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap()
}
fn h(symbol: &str, kind: HoldingKind, qty: Option<i64>, value: i64) -> Holding {
    Holding {
        symbol: symbol.into(),
        description: symbol.into(),
        kind,
        quantity_micros: qty,
        price_micros: None,
        value_cents: value,
        cost_cents: None,
    }
}
/// An account holding `holdings` as of `as_of`, in a fresh database.
fn account(conn: &rusqlite::Connection, name: &str, as_of: &str, holdings: Vec<Holding>) -> i64 {
    let p = profiles::list(conn).unwrap()[0].id;
    let s = profiles::find_or_create_source(conn, p, name, SourceKind::Csv).unwrap();
    let snap = Snapshot {
        as_of: d(as_of),
        opening: false,
        total_cents: None,
        holdings,
    };
    save_snapshot(conn, s, &snap, None).unwrap();
    s
}

mod parsing {
    use super::*;

    #[test]
    fn yahoo_etf_gives_its_type_currency_and_each_days_close_in_new_york() {
        let f = prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap();
        assert_eq!(f.kind.as_deref(), Some("ETF"));
        assert_eq!(f.currency.as_deref(), Some("USD"));
        // Floats are rounded to four decimals first: 663.9099731445312 is $663.91.
        assert_eq!(
            f.closes,
            vec![
                (d("2026-11-30"), 663_910_000),
                (d("2026-12-01"), 660_710_000),
                (d("2026-12-02"), 672_840_000)
            ]
        );
    }

    #[test]
    fn a_day_without_a_close_is_skipped_not_zero() {
        let f = prices::parse_yahoo(&fixture("yahoo_mutualfund.json")).unwrap();
        assert_eq!(f.kind.as_deref(), Some("MUTUALFUND"));
        assert_eq!(
            f.closes,
            vec![
                (d("2026-11-30"), 255_590_000),
                (d("2026-12-02"), 256_100_000)
            ]
        );
        let mm = prices::parse_yahoo(&fixture("yahoo_moneymarket.json")).unwrap();
        assert_eq!(mm.kind.as_deref(), Some("MONEYMARKET"));
        assert!(mm.closes.is_empty());
    }

    #[test]
    fn crypto_days_are_utc() {
        let f = prices::parse_yahoo(&fixture("yahoo_crypto.json")).unwrap();
        assert_eq!(f.kind.as_deref(), Some("CRYPTOCURRENCY"));
        assert_eq!(
            f.closes,
            vec![
                (d("2026-11-30"), 60_456_120_000),
                (d("2026-12-01"), 60_416_300_800)
            ]
        );
    }

    #[test]
    fn errors_say_so() {
        let e = prices::parse_yahoo(&fixture("yahoo_not_found.json"))
            .unwrap_err()
            .to_string();
        assert!(e.contains("No data found"), "{e}");
        assert!(prices::parse_yahoo("<html>").is_err());
        let k = prices::parse_kraken(&fixture("kraken_error.json"))
            .unwrap_err()
            .to_string();
        assert!(k.contains("Unknown asset pair"), "{k}");
    }

    #[test]
    fn kraken_daily_candles_are_crypto_closes() {
        let f = prices::parse_kraken(&fixture("kraken_ohlc.json")).unwrap();
        assert_eq!(f.kind.as_deref(), Some("CRYPTOCURRENCY"));
        assert_eq!(
            f.closes,
            vec![
                (d("2026-11-30"), 205_500_000),
                (d("2026-12-01"), 212_250_000)
            ]
        );
    }
}

mod storing {
    use super::*;

    #[test]
    fn saved_closes_are_found_on_or_before_a_day_and_saving_again_replaces() {
        let conn = open_in_memory().unwrap();
        let f = prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap();
        prices::save(&conn, "VOO", &f, at("2026-12-02T23:30:00Z")).unwrap();
        prices::save(&conn, "VOO", &f, at("2026-12-02T23:40:00Z")).unwrap();
        assert_eq!(
            prices::close_on(&conn, "VOO", d("2026-12-01")).unwrap(),
            Some((d("2026-12-01"), 660_710_000))
        );
        // A weekend: Wednesday's (the latest) close.
        assert_eq!(
            prices::close_on(&conn, "VOO", d("2026-12-06")).unwrap(),
            Some((d("2026-12-02"), 672_840_000))
        );
        assert_eq!(
            prices::close_on(&conn, "VOO", d("2026-11-29")).unwrap(),
            None
        );
        assert_eq!(
            prices::close_before(&conn, "VOO", d("2026-12-02")).unwrap(),
            Some((d("2026-12-01"), 660_710_000))
        );
        assert_eq!(
            prices::kind_of(&conn, "VOO").unwrap().as_deref(),
            Some("ETF")
        );
    }
}

mod due {
    use super::*;

    fn held(conn: &rusqlite::Connection) {
        account(
            conn,
            "Fidelity",
            "2026-11-30",
            vec![
                h("VOO", HoldingKind::Ticker, Some(10_000_000), 663_900),
                h("FXAIX", HoldingKind::Fund, Some(2_000_000), 51_100),
                h("31617H102", HoldingKind::Fund, Some(1_000_000), 10_000),
                h(
                    "-AAPL261218C200",
                    HoldingKind::Option,
                    Some(-1_000_000),
                    -50_00,
                ),
                h("", HoldingKind::Cash, None, 1_000_00),
                h("BRK.B", HoldingKind::Ticker, Some(1_000_000), 500_00),
            ],
        );
        account(
            conn,
            "Coinbase",
            "2026-11-30",
            vec![
                h("BTC", HoldingKind::Crypto, Some(100_000), 6_000_00),
                h("VOO", HoldingKind::Ticker, Some(1_000_000), 663_90),
            ],
        );
    }

    #[test]
    fn off_nothing_is_due() {
        let conn = open_in_memory().unwrap();
        held(&conn);
        assert!(!prices::enabled(&conn).unwrap());
        assert!(prices::due(&conn, at("2026-12-01T12:00:00Z"))
            .unwrap()
            .is_empty());
    }

    #[test]
    fn on_every_priceable_symbol_once_with_only_the_symbol_in_its_urls() {
        let conn = open_in_memory().unwrap();
        held(&conn);
        prices::set_enabled(&conn, true).unwrap();
        let due = prices::due(&conn, at("2026-12-01T12:00:00Z")).unwrap();
        let symbols: Vec<&str> = due.iter().map(|x| x.symbol.as_str()).collect();
        // No CUSIP, option or cash; VOO once though two accounts hold it.
        assert_eq!(symbols, vec!["BRK.B", "BTC", "FXAIX", "VOO"]);
        let url = |s: &str| due.iter().find(|x| x.symbol == s).unwrap();
        assert_eq!(
            url("BRK.B").yahoo_url,
            "https://query1.finance.yahoo.com/v8/finance/chart/BRK-B?range=1y&interval=1d"
        );
        assert_eq!(
            url("BTC").yahoo_url,
            "https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?range=1y&interval=1d"
        );
        assert_eq!(
            url("BTC").kraken_url.as_deref(),
            Some("https://api.kraken.com/0/public/OHLC?pair=BTCUSD&interval=1440")
        );
        assert_eq!(url("VOO").kraken_url, None);
    }

    #[test]
    fn fetched_after_the_last_close_waits_for_the_next_one_and_then_asks_for_a_month() {
        let conn = open_in_memory().unwrap();
        held(&conn);
        prices::set_enabled(&conn, true).unwrap();
        let f = prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap();
        prices::save(&conn, "VOO", &f, at("2026-12-01T23:30:00Z")).unwrap();
        let due = |now: &str| {
            prices::due(&conn, at(now))
                .unwrap()
                .into_iter()
                .map(|x| (x.symbol, x.yahoo_url))
                .collect::<Vec<_>>()
        };
        assert!(!due("2026-12-02T10:00:00Z").iter().any(|(s, _)| s == "VOO"));
        let next = due("2026-12-02T23:05:00Z");
        let voo = next.iter().find(|(s, _)| s == "VOO").unwrap();
        assert!(voo.1.ends_with("VOO?range=1mo&interval=1d"), "{}", voo.1);
    }

    #[test]
    fn a_failure_waits_six_hours_and_a_money_market_is_never_asked_again() {
        let conn = open_in_memory().unwrap();
        held(&conn);
        prices::set_enabled(&conn, true).unwrap();
        prices::failed(&conn, "FXAIX", at("2026-12-01T12:00:00Z")).unwrap();
        let has = |now: &str, s: &str| {
            prices::due(&conn, at(now))
                .unwrap()
                .iter()
                .any(|x| x.symbol == s)
        };
        assert!(!has("2026-12-01T17:00:00Z", "FXAIX"));
        assert!(has("2026-12-01T18:01:00Z", "FXAIX"));
        let mm = prices::parse_yahoo(&fixture("yahoo_moneymarket.json")).unwrap();
        prices::save(&conn, "BRK.B", &mm, at("2026-12-01T12:00:00Z")).unwrap();
        assert!(!has("2026-12-09T23:30:00Z", "BRK.B"));
    }

    #[test]
    fn a_symbol_sold_since_is_no_longer_asked_for() {
        let conn = open_in_memory().unwrap();
        held(&conn);
        prices::set_enabled(&conn, true).unwrap();
        // Coinbase's newer file has no BTC.
        account(
            &conn,
            "Coinbase",
            "2026-12-01",
            vec![h("ETH", HoldingKind::Crypto, Some(1_000_000), 3_000_00)],
        );
        let symbols: Vec<String> = prices::due(&conn, at("2026-12-01T12:00:00Z"))
            .unwrap()
            .into_iter()
            .map(|x| x.symbol)
            .collect();
        assert!(!symbols.contains(&"BTC".to_string()));
        assert!(symbols.contains(&"ETH".to_string()));
    }
}

mod valuation {
    use super::*;
    use slaybudget_core::net_worth;

    /// Fidelity: 10 VOO ($6,639.00 in the Nov 30 file), an option, a CUSIP fund and cash; VOO's closes Nov 30 – Dec 2.
    fn priced_account(on: bool) -> (rusqlite::Connection, i64) {
        let conn = open_in_memory().unwrap();
        let s = account(
            &conn,
            "Fidelity",
            "2026-11-30",
            vec![
                h("VOO", HoldingKind::Ticker, Some(10_000_000), 6_639_00),
                h(
                    "-AAPL261218C200",
                    HoldingKind::Option,
                    Some(-1_000_000),
                    -50_00,
                ),
                h("31617H102", HoldingKind::Fund, Some(1_000_000), 100_00),
                h("", HoldingKind::Cash, None, 1_000_00),
            ],
        );
        let f = prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap();
        prices::save(&conn, "VOO", &f, at("2026-12-02T23:30:00Z")).unwrap();
        prices::set_enabled(&conn, on).unwrap();
        (conn, s)
    }

    #[test]
    fn off_values_stay_the_files_even_with_prices_saved() {
        let (conn, s) = priced_account(false);
        let v = prices::value_on(&conn, s, d("2026-12-02"))
            .unwrap()
            .unwrap();
        assert_eq!(v.total_cents, 6_639_00 - 50_00 + 100_00 + 1_000_00);
        assert_eq!(v.priced_on, None);
        assert_eq!(v.day_change_cents, None);
    }

    #[test]
    fn on_quantity_times_the_latest_close_with_its_date_and_the_days_change() {
        let (conn, s) = priced_account(true);
        let v = prices::value_on(&conn, s, d("2026-12-02"))
            .unwrap()
            .unwrap();
        let voo = v
            .holdings
            .iter()
            .find(|x| x.holding.symbol == "VOO")
            .unwrap();
        assert_eq!(voo.holding.value_cents, 6_728_40);
        assert_eq!(voo.holding.price_micros, Some(672_840_000));
        assert_eq!(voo.price_on, Some(d("2026-12-02")));
        // 10 × ($672.84 − $660.71)
        assert_eq!(voo.change_cents, Some(121_30));
        assert_eq!(v.total_cents, 6_728_40 - 50_00 + 100_00 + 1_000_00);
        assert_eq!(v.priced_on, Some(d("2026-12-02")));
        assert_eq!(v.day_change_cents, Some(121_30));
        assert_eq!(v.as_of, d("2026-11-30"));
        // The option, the CUSIP fund and cash keep their file values.
        let other: Vec<(String, i64, Option<NaiveDate>)> = v
            .holdings
            .iter()
            .filter(|x| x.holding.symbol != "VOO")
            .map(|x| (x.holding.symbol.clone(), x.holding.value_cents, x.price_on))
            .collect();
        assert_eq!(
            other,
            vec![
                ("-AAPL261218C200".into(), -50_00, None),
                ("31617H102".into(), 100_00, None),
                ("".into(), 1_000_00, None)
            ]
        );
    }

    #[test]
    fn the_files_own_day_uses_its_values_and_a_weekend_uses_fridays_close() {
        let (conn, s) = priced_account(true);
        let file_day = prices::value_on(&conn, s, d("2026-11-30"))
            .unwrap()
            .unwrap();
        assert_eq!(file_day.priced_on, None);
        assert_eq!(file_day.total_cents, 7_689_00);
        let sunday = prices::value_on(&conn, s, d("2026-12-06"))
            .unwrap()
            .unwrap();
        assert_eq!(sunday.priced_on, Some(d("2026-12-02")));
    }

    #[test]
    fn a_file_newer_than_the_latest_close_wins() {
        let (conn, s) = priced_account(true);
        account(
            &conn,
            "Fidelity",
            "2026-12-05",
            vec![h("VOO", HoldingKind::Ticker, Some(11_000_000), 7_500_00)],
        );
        let v = prices::value_on(&conn, s, d("2026-12-06"))
            .unwrap()
            .unwrap();
        assert_eq!((v.total_cents, v.priced_on), (7_500_00, None));
    }

    #[test]
    fn a_symbol_the_source_doesnt_know_keeps_its_value_and_is_named() {
        let (conn, s) = priced_account(true);
        account(
            &conn,
            "Fidelity",
            "2026-12-01",
            vec![
                h("VOO", HoldingKind::Ticker, Some(10_000_000), 6_607_10),
                h("ZZZQ", HoldingKind::Ticker, Some(1_000_000), 10_00),
                h("FXAIX", HoldingKind::Fund, Some(1_000_000), 255_00),
            ],
        );
        prices::failed(&conn, "ZZZQ", at("2026-12-02T23:30:00Z")).unwrap();
        let v = prices::value_on(&conn, s, d("2026-12-02"))
            .unwrap()
            .unwrap();
        // FXAIX hasn't been asked for yet: not named.
        assert_eq!(v.unpriced, vec!["ZZZQ".to_string()]);
        assert_eq!(v.total_cents, 6_728_40 + 10_00 + 255_00);
    }

    #[test]
    fn a_money_market_symbol_is_cash_and_coinbase_estimates_lose_their_mark() {
        let conn = open_in_memory().unwrap();
        let mut btc = h("BTC", HoldingKind::Crypto, Some(100_000), 6_000_00);
        btc.description = "BTC · price from Oct 3, 2026".into();
        let s = account(
            &conn,
            "Coinbase",
            "2026-11-30",
            vec![
                btc,
                h("VMFXX", HoldingKind::Fund, Some(500_000_000), 500_00),
            ],
        );
        prices::save(
            &conn,
            "BTC",
            &prices::parse_yahoo(&fixture("yahoo_crypto.json")).unwrap(),
            at("2026-12-01T23:30:00Z"),
        )
        .unwrap();
        prices::save(
            &conn,
            "VMFXX",
            &prices::parse_yahoo(&fixture("yahoo_moneymarket.json")).unwrap(),
            at("2026-12-01T23:30:00Z"),
        )
        .unwrap();
        prices::set_enabled(&conn, true).unwrap();
        let v = prices::value_on(&conn, s, d("2026-12-01"))
            .unwrap()
            .unwrap();
        let b = &v.holdings[0].holding;
        // 0.1 BTC × $60,416.3008
        assert_eq!((b.description.as_str(), b.value_cents), ("BTC", 6_041_63));
        let mm = &v.holdings[1].holding;
        assert_eq!((mm.kind, mm.value_cents), (HoldingKind::Cash, 500_00));
    }

    #[test]
    fn a_price_in_another_currency_is_not_used() {
        let conn = open_in_memory().unwrap();
        let s = account(
            &conn,
            "Fidelity",
            "2026-11-30",
            vec![h("VOD", HoldingKind::Ticker, Some(100_000_000), 9_000_00)],
        );
        // London quotes in pence: 72.5 GBp is not $72.50.
        let mut f = prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap();
        f.currency = Some("GBp".into());
        prices::save(&conn, "VOD", &f, at("2026-12-02T23:30:00Z")).unwrap();
        prices::set_enabled(&conn, true).unwrap();
        let v = prices::value_on(&conn, s, d("2026-12-02"))
            .unwrap()
            .unwrap();
        assert_eq!((v.total_cents, v.priced_on), (9_000_00, None));
        assert_eq!(v.unpriced, vec!["VOD".to_string()]);
    }

    #[test]
    fn net_worth_and_its_history_follow_daily_closes() {
        let (conn, s) = priced_account(true);
        let p = profiles::list(&conn).unwrap()[0].id;
        let nw = net_worth::summary(&conn, Some(p), d("2026-12-02")).unwrap();
        let inv = nw
            .accounts
            .iter()
            .find(|a| a.source_id == s)
            .unwrap()
            .investment
            .clone()
            .unwrap();
        assert_eq!(
            (inv.total_cents, inv.priced_on, inv.day_change_cents),
            (7_778_40, Some(d("2026-12-02")), Some(121_30))
        );
        assert_eq!(inv.display_cents, 7_778_40);
        let hist = net_worth::history(&conn, Some(p), d("2026-11-30"), d("2026-12-02"), 1).unwrap();
        let assets: Vec<i64> = hist.iter().map(|x| x.assets_cents).collect();
        // Nov 30: the file; Dec 1 and 2: 10 × each close, with the rest at their file values.
        assert_eq!(
            assets,
            vec![7_689_00, 6_607_10 + 1_050_00, 6_728_40 + 1_050_00]
        );
    }
}

/// The memory IPC (src/lib/prices.ts) values the same account the same way: this writes and checks the shared fixture.
mod shared {
    use super::*;

    fn reading() -> serde_json::Value {
        let conn = open_in_memory().unwrap();
        let mut btc = h("BTC", HoldingKind::Crypto, Some(100_000), 6_000_00);
        btc.description = "BTC · price from Oct 3, 2026".into();
        let holdings = vec![
            h("VOO", HoldingKind::Ticker, Some(10_000_000), 6_639_00),
            btc,
            h("VMFXX", HoldingKind::Fund, Some(500_000_000), 500_00),
            h("ZZZQ", HoldingKind::Ticker, Some(1_000_000), 10_00),
            h("VOD", HoldingKind::Ticker, Some(100_000_000), 90_00),
            h(
                "-AAPL261218C200",
                HoldingKind::Option,
                Some(-1_000_000),
                -50_00,
            ),
            h("", HoldingKind::Cash, None, 1_000_00),
        ];
        let s = account(&conn, "Mixed", "2026-11-30", holdings.clone());
        let now = at("2026-12-02T23:30:00Z");
        prices::save(
            &conn,
            "VOO",
            &prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap(),
            now,
        )
        .unwrap();
        prices::save(
            &conn,
            "BTC",
            &prices::parse_yahoo(&fixture("yahoo_crypto.json")).unwrap(),
            now,
        )
        .unwrap();
        prices::save(
            &conn,
            "VMFXX",
            &prices::parse_yahoo(&fixture("yahoo_moneymarket.json")).unwrap(),
            now,
        )
        .unwrap();
        prices::failed(&conn, "ZZZQ", now).unwrap();
        let mut gbp = prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap();
        gbp.currency = Some("GBp".into());
        prices::save(&conn, "VOD", &gbp, now).unwrap();
        let closes: Vec<serde_json::Value> = {
            let mut st = conn
                .prepare("SELECT symbol, day, close_micros FROM prices ORDER BY symbol, day")
                .unwrap();
            st.query_map([], |r| Ok(serde_json::json!({"symbol": r.get::<_, String>(0)?, "day": r.get::<_, String>(1)?, "closeMicros": r.get::<_, i64>(2)?})))
                .unwrap()
                .map(|x| x.unwrap())
                .collect()
        };
        let symbols: Vec<serde_json::Value> = {
            let mut st = conn
                .prepare("SELECT symbol, kind, currency FROM price_symbols ORDER BY symbol")
                .unwrap();
            st.query_map([], |r| Ok(serde_json::json!({"symbol": r.get::<_, String>(0)?, "kind": r.get::<_, Option<String>>(1)?, "currency": r.get::<_, Option<String>>(2)?})))
                .unwrap()
                .map(|x| x.unwrap())
                .collect()
        };
        let mut days = serde_json::Map::new();
        for on in [false, true] {
            prices::set_enabled(&conn, on).unwrap();
            for day in ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-06"] {
                let v = prices::value_on(&conn, s, d(day)).unwrap().unwrap();
                days.insert(
                    format!("{}:{day}", if on { "on" } else { "off" }),
                    serde_json::to_value(v).unwrap(),
                );
            }
        }
        serde_json::json!({"asOf": "2026-11-30", "holdings": holdings, "prices": closes, "symbols": symbols, "days": days})
    }

    #[test]
    fn rust_reads_the_shared_fixture() {
        let path = format!(
            "{}/tests/fixtures/prices_valuation.json",
            env!("CARGO_MANIFEST_DIR")
        );
        if std::env::var("WRITE_FIXTURE").is_ok() {
            std::fs::write(
                &path,
                serde_json::to_string_pretty(&reading()).unwrap() + "\n",
            )
            .unwrap();
        }
        let want: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(reading(), want);
    }
}
