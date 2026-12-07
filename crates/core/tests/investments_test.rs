//! investments-view (spec/SPEC-investments-view.md): every investment account's holdings combined, by type, with the
//! day's movers, the total's history and a page per holding.

use chrono::{DateTime, NaiveDate, Utc};
use slaybudget_core::db::open_in_memory;
use slaybudget_core::investments;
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
fn h(symbol: &str, kind: HoldingKind, qty: Option<i64>, value: i64, cost: Option<i64>) -> Holding {
    Holding {
        symbol: symbol.into(),
        description: if symbol.is_empty() {
            "Cash".into()
        } else {
            format!("{symbol} fund")
        },
        kind,
        quantity_micros: qty,
        price_micros: None,
        value_cents: value,
        cost_cents: cost,
    }
}
fn snapshot(conn: &rusqlite::Connection, source: i64, as_of: &str, holdings: Vec<Holding>) {
    let snap = Snapshot {
        as_of: d(as_of),
        opening: false,
        total_cents: None,
        holdings,
    };
    save_snapshot(conn, source, &snap, None).unwrap();
}
fn account(conn: &rusqlite::Connection, name: &str, as_of: &str, holdings: Vec<Holding>) -> i64 {
    let p = profiles::list(conn).unwrap()[0].id;
    let s = profiles::find_or_create_source(conn, p, name, SourceKind::Csv).unwrap();
    snapshot(conn, s, as_of, holdings);
    s
}
fn save(conn: &rusqlite::Connection, symbol: &str, file: &str) {
    let f = prices::parse_yahoo(&fixture(file)).unwrap();
    prices::save(conn, symbol, &f, at("2026-12-02T23:30:00Z")).unwrap();
}

/// Fidelity: 10 VOO (cost $6,000), a CUSIP fund, a short option and cash; Kraken: BTC (no cost) and 5 more VOO.
fn two_accounts() -> (rusqlite::Connection, i64, i64) {
    let conn = open_in_memory().unwrap();
    let fid = account(
        &conn,
        "Fidelity",
        "2026-11-30",
        vec![
            h(
                "VOO",
                HoldingKind::Ticker,
                Some(10_000_000),
                6_639_10,
                Some(6_000_00),
            ),
            h(
                "31617H102",
                HoldingKind::Fund,
                Some(1_000_000),
                100_00,
                Some(90_00),
            ),
            h(
                "-AAPL261218C200",
                HoldingKind::Option,
                Some(-1_000_000),
                -50_00,
                None,
            ),
            h("", HoldingKind::Cash, None, 1_000_00, None),
        ],
    );
    let kra = account(
        &conn,
        "Kraken",
        "2026-11-30",
        vec![
            h("BTC", HoldingKind::Crypto, Some(100_000), 9_000_00, None),
            h(
                "voo",
                HoldingKind::Ticker,
                Some(5_000_000),
                3_319_55,
                Some(3_000_00),
            ),
        ],
    );
    (conn, fid, kra)
}

mod summary {
    use super::*;

    #[test]
    fn one_row_per_holding_summed_across_accounts() {
        let (conn, fid, kra) = two_accounts();
        let s = investments::summary(&conn, None, d("2026-12-02")).unwrap();
        assert_eq!(s.accounts, 2);
        assert_eq!(
            s.total_cents,
            6_639_10 + 100_00 - 50_00 + 1_000_00 + 9_000_00 + 3_319_55
        );
        assert_eq!(s.as_of, Some(d("2026-11-30")));
        let voo = s.holdings.iter().find(|r| r.key == "VOO").unwrap();
        assert_eq!(voo.quantity_micros, Some(15_000_000));
        assert_eq!(voo.value_cents, 6_639_10 + 3_319_55);
        assert_eq!(voo.cost_cents, Some(9_000_00));
        assert_eq!(voo.cost_unknown, 0);
        let ids: Vec<i64> = voo.accounts.iter().map(|a| a.source_id).collect();
        assert_eq!(ids, vec![fid, kra]);
        // Largest first, cash last.
        let keys: Vec<&str> = s.holdings.iter().map(|r| r.key.as_str()).collect();
        assert_eq!(
            keys,
            vec!["VOO", "BTC", "31617H102", "-AAPL261218C200", "cash"]
        );
    }

    #[test]
    fn cost_and_gain_only_when_every_account_knows_the_cost() {
        let conn = open_in_memory().unwrap();
        account(
            &conn,
            "A",
            "2026-11-30",
            vec![h(
                "VOO",
                HoldingKind::Ticker,
                Some(1_000_000),
                600_00,
                Some(500_00),
            )],
        );
        account(
            &conn,
            "B",
            "2026-11-30",
            vec![h("VOO", HoldingKind::Ticker, Some(1_000_000), 600_00, None)],
        );
        let s = investments::summary(&conn, None, d("2026-12-02")).unwrap();
        assert_eq!(s.holdings[0].cost_cents, None);
        assert_eq!(s.holdings[0].cost_unknown, 1);
    }

    #[test]
    fn a_holding_without_a_symbol_is_one_row_per_description() {
        let conn = open_in_memory().unwrap();
        let mut a = h("", HoldingKind::Fund, Some(1_000_000), 100_00, None);
        a.description = "Stable Value Fund".into();
        let mut b = a.clone();
        b.description = "Target 2050".into();
        account(&conn, "A", "2026-11-30", vec![a.clone(), b]);
        account(&conn, "B", "2026-11-30", vec![a]);
        let s = investments::summary(&conn, None, d("2026-12-02")).unwrap();
        let keys: Vec<&str> = s.holdings.iter().map(|r| r.key.as_str()).collect();
        assert_eq!(keys, vec!["desc:Stable Value Fund", "desc:Target 2050"]);
        assert_eq!(s.holdings[0].value_cents, 200_00);
    }

    #[test]
    fn types_from_the_file_with_prices_off() {
        let (conn, ..) = two_accounts();
        let s = investments::summary(&conn, None, d("2026-12-02")).unwrap();
        let ty = |k: &str| {
            s.holdings
                .iter()
                .find(|r| r.key == k)
                .unwrap()
                .asset_type
                .clone()
        };
        assert_eq!(ty("VOO"), "stocks_etfs");
        assert_eq!(ty("BTC"), "crypto");
        assert_eq!(ty("31617H102"), "funds");
        assert_eq!(ty("-AAPL261218C200"), "options");
        assert_eq!(ty("cash"), "cash");
        // Slices by value; the short option's negative slice is listed but not in the shares.
        let slices: Vec<(&str, i64)> = s
            .allocation
            .iter()
            .map(|x| (x.asset_type.as_str(), x.value_cents))
            .collect();
        assert_eq!(
            slices,
            vec![
                ("stocks_etfs", 9_958_65),
                ("crypto", 9_000_00),
                ("cash", 1_000_00),
                ("funds", 100_00),
                ("options", -50_00)
            ]
        );
        let positive = 9_958_65 + 9_000_00 + 1_000_00 + 100_00;
        assert_eq!(s.allocation[0].share_bp, 9_958_65 * 10_000 / positive);
        assert_eq!(s.allocation[4].share_bp, 0);
    }

    #[test]
    fn types_from_the_price_source_when_known_and_money_market_is_cash() {
        let conn = open_in_memory().unwrap();
        account(
            &conn,
            "A",
            "2026-11-30",
            vec![
                h("VOO", HoldingKind::Ticker, Some(1_000_000), 600_00, None),
                h("FXAIX", HoldingKind::Fund, Some(1_000_000), 200_00, None),
                h("VMFXX", HoldingKind::Fund, Some(100_000_000), 100_00, None),
                h("AAPL", HoldingKind::Ticker, Some(1_000_000), 200_00, None),
                h("BTC", HoldingKind::Crypto, Some(1_000), 90_00, None),
            ],
        );
        save(&conn, "VOO", "yahoo_etf.json");
        save(&conn, "FXAIX", "yahoo_mutualfund.json");
        save(&conn, "VMFXX", "yahoo_moneymarket.json");
        save(&conn, "BTC", "yahoo_crypto.json");
        let mut eq = prices::parse_yahoo(&fixture("yahoo_etf.json")).unwrap();
        eq.kind = Some("EQUITY".into());
        prices::save(&conn, "AAPL", &eq, at("2026-12-02T23:30:00Z")).unwrap();
        let s = investments::summary(&conn, None, d("2026-11-30")).unwrap();
        let ty = |k: &str| {
            s.holdings
                .iter()
                .find(|r| r.key == k)
                .unwrap()
                .asset_type
                .clone()
        };
        assert_eq!(ty("VOO"), "etfs");
        assert_eq!(ty("FXAIX"), "funds");
        assert_eq!(ty("VMFXX"), "cash");
        assert_eq!(ty("AAPL"), "stocks");
        assert_eq!(ty("BTC"), "crypto");
    }

    #[test]
    fn prices_on_give_the_days_change_and_movers() {
        let conn = open_in_memory().unwrap();
        account(
            &conn,
            "A",
            "2026-11-30",
            vec![
                h("VOO", HoldingKind::Ticker, Some(10_000_000), 6_639_10, None),
                h("BTC", HoldingKind::Crypto, Some(100_000), 9_000_00, None),
                h("ZZZQ", HoldingKind::Ticker, Some(1_000_000), 10_00, None),
                h("", HoldingKind::Cash, None, 1_000_00, None),
            ],
        );
        save(&conn, "VOO", "yahoo_etf.json");
        save(&conn, "BTC", "yahoo_crypto.json");
        prices::failed(&conn, "ZZZQ", at("2026-12-02T23:30:00Z")).unwrap();
        prices::set_enabled(&conn, true).unwrap();
        let day = d("2026-12-02");
        let s = investments::summary(&conn, None, day).unwrap();
        let voo = s.holdings.iter().find(|r| r.key == "VOO").unwrap();
        // 10 × $672.84, up from $660.71.
        assert_eq!(voo.value_cents, 6_728_40);
        assert_eq!(voo.change_cents, Some(6_728_40 - 6_607_10));
        assert_eq!(voo.price_on, Some(d("2026-12-02")));
        assert_eq!(s.priced_on, Some(d("2026-12-02")));
        let changes: i64 = s.holdings.iter().filter_map(|r| r.change_cents).sum();
        assert_eq!(s.day_change_cents, Some(changes));
        // Movers: priced rows with a change, in basis points of the day before.
        let all: Vec<(&str, i64)> = s
            .gainers
            .iter()
            .chain(s.losers.iter())
            .map(|m| (m.key.as_str(), m.change_bp))
            .collect();
        assert!(all.iter().all(|(k, _)| *k != "ZZZQ" && *k != "cash"));
        let voo_m = s
            .gainers
            .iter()
            .chain(s.losers.iter())
            .find(|m| m.key == "VOO")
            .unwrap();
        assert_eq!(voo_m.change_bp, (6_728_40 - 6_607_10) * 10_000 / 6_607_10);
        assert!(s.gainers.iter().all(|m| m.change_bp > 0));
        assert!(s.losers.iter().all(|m| m.change_bp < 0));
    }

    #[test]
    fn movers_are_three_each_way_and_skip_zero_and_no_base() {
        let rows = vec![
            ("A", 100, 1_100),
            ("B", 200, 1_200),
            ("C", 300, 1_300),
            ("D", 400, 1_400),
            ("E", 0, 1_000),
            ("F", -50, 950),
            ("G", 10, 10),
            ("H", -100, 900),
        ];
        let (g, l) = investments::movers(
            rows.iter()
                .map(|(k, c, v)| (k.to_string(), Some(*c as i64), *v as i64)),
        );
        let gk: Vec<&str> = g.iter().map(|m| m.key.as_str()).collect();
        let lk: Vec<&str> = l.iter().map(|m| m.key.as_str()).collect();
        // G's day before was $0: no percent.
        assert_eq!(gk, vec!["D", "C", "B"]);
        assert_eq!(lk, vec!["H", "F"]);
        assert_eq!(l[0].change_bp, -100 * 10_000 / 1_000);
    }

    #[test]
    fn only_the_profiles_accounts_and_an_opening_total_counts() {
        let (conn, ..) = two_accounts();
        let other = profiles::create(&conn, "Sam", None).unwrap();
        let s = profiles::find_or_create_source(&conn, other, "Vanguard", SourceKind::Csv).unwrap();
        save_snapshot(
            &conn,
            s,
            &Snapshot {
                as_of: d("2026-11-01"),
                opening: true,
                total_cents: Some(5_000_00),
                holdings: vec![],
            },
            None,
        )
        .unwrap();
        let mine = investments::summary(
            &conn,
            Some(profiles::list(&conn).unwrap()[0].id),
            d("2026-12-02"),
        )
        .unwrap();
        assert_eq!(mine.accounts, 2);
        let sams = investments::summary(&conn, Some(other), d("2026-12-02")).unwrap();
        assert_eq!(sams.accounts, 1);
        assert_eq!(sams.total_cents, 5_000_00);
        assert!(sams.holdings.is_empty());
        let all = investments::summary(&conn, None, d("2026-12-02")).unwrap();
        assert_eq!(all.total_cents, mine.total_cents + 5_000_00);
    }

    #[test]
    fn each_account_with_its_value_file_date_and_days_change() {
        let conn = open_in_memory().unwrap();
        let a = account(
            &conn,
            "A",
            "2026-11-30",
            vec![h(
                "VOO",
                HoldingKind::Ticker,
                Some(10_000_000),
                6_639_10,
                None,
            )],
        );
        let b = account(
            &conn,
            "B",
            "2026-11-28",
            vec![h("", HoldingKind::Cash, None, 500_00, None)],
        );
        save(&conn, "VOO", "yahoo_etf.json");
        prices::set_enabled(&conn, true).unwrap();
        let s = investments::summary(&conn, None, d("2026-12-02")).unwrap();
        let rows: Vec<(i64, &str, NaiveDate, i64, Option<i64>, Option<NaiveDate>)> = s
            .account_values
            .iter()
            .map(|x| {
                (
                    x.source_id,
                    x.name.as_str(),
                    x.as_of,
                    x.value_cents,
                    x.day_change_cents,
                    x.priced_on,
                )
            })
            .collect();
        // Largest first.
        assert_eq!(
            rows,
            vec![
                (
                    a,
                    "A",
                    d("2026-11-30"),
                    6_728_40,
                    Some(6_728_40 - 6_607_10),
                    Some(d("2026-12-02"))
                ),
                (b, "B", d("2026-11-28"), 500_00, None, None),
            ]
        );
    }

    #[test]
    fn no_investment_account_is_empty() {
        let conn = open_in_memory().unwrap();
        let s = investments::summary(&conn, None, d("2026-12-02")).unwrap();
        assert_eq!(s.accounts, 0);
        assert_eq!(s.total_cents, 0);
        assert_eq!(s.as_of, None);
    }
}

mod history {
    use super::*;
    use slaybudget_core::net_worth;

    #[test]
    fn the_total_over_time_equals_net_worths_investment_accounts() {
        let (conn, fid, _) = two_accounts();
        snapshot(
            &conn,
            fid,
            "2026-10-31",
            vec![h(
                "VOO",
                HoldingKind::Ticker,
                Some(8_000_000),
                5_000_00,
                None,
            )],
        );
        save(&conn, "VOO", "yahoo_etf.json");
        save(&conn, "BTC", "yahoo_crypto.json");
        for on in [false, true] {
            prices::set_enabled(&conn, on).unwrap();
            let (from, to) = (d("2026-10-01"), d("2026-12-06"));
            let mine = investments::history(&conn, None, from, to, 1).unwrap();
            let nw = net_worth::history(&conn, None, from, to, 1).unwrap();
            assert_eq!(mine.len(), nw.len());
            for (a, b) in mine.iter().zip(&nw) {
                assert_eq!(a.on, b.on);
                // Only investment accounts here, all worth more than nothing: they're all of the assets.
                assert_eq!(a.cents, b.assets_cents, "on {} ({on})", a.on);
                assert_eq!(a.estimated, b.estimated, "on {} ({on})", a.on);
            }
            assert_eq!(mine[0].cents, 0);
            assert_eq!(
                mine.last().unwrap().cents,
                investments::summary(&conn, None, to).unwrap().total_cents
            );
        }
    }
}

mod detail {
    use super::*;

    /// Fidelity: Oct 31 (8 VOO, 5 AAPL), Nov 30 (10 VOO, 2 NEW); Kraken: only Nov 30 (5 VOO).
    fn files() -> (rusqlite::Connection, i64, i64) {
        let conn = open_in_memory().unwrap();
        let fid = account(
            &conn,
            "Fidelity",
            "2026-10-31",
            vec![
                h("VOO", HoldingKind::Ticker, Some(8_000_000), 5_000_00, None),
                h("AAPL", HoldingKind::Ticker, Some(5_000_000), 1_000_00, None),
            ],
        );
        snapshot(
            &conn,
            fid,
            "2026-11-30",
            vec![
                h("VOO", HoldingKind::Ticker, Some(10_000_000), 6_639_10, None),
                h("NEW", HoldingKind::Ticker, Some(2_000_000), 20_00, None),
            ],
        );
        let kra = account(
            &conn,
            "Kraken",
            "2026-11-30",
            vec![h(
                "VOO",
                HoldingKind::Ticker,
                Some(5_000_000),
                3_319_55,
                None,
            )],
        );
        save(&conn, "VOO", "yahoo_etf.json");
        (conn, fid, kra)
    }

    #[test]
    fn a_holding_with_its_closes_accounts_and_what_changed_since_each_previous_file() {
        let (conn, fid, kra) = files();
        let v = investments::holding_detail(&conn, None, "VOO", d("2026-12-02"))
            .unwrap()
            .unwrap();
        let row = v.holding.unwrap();
        assert_eq!(row.quantity_micros, Some(15_000_000));
        assert_eq!(row.accounts.len(), 2);
        let days: Vec<NaiveDate> = v.closes.iter().map(|c| c.day).collect();
        assert_eq!(
            days,
            vec![d("2026-11-30"), d("2026-12-01"), d("2026-12-02")]
        );
        assert_eq!(v.closes[2].close_micros, 672_840_000);
        // Kraken has no earlier file: nothing to compare.
        assert_eq!(v.changes.len(), 1);
        let c = &v.changes[0];
        assert_eq!((c.source_id, c.change.as_str()), (fid, "more"));
        assert_eq!(c.since, d("2026-10-31"));
        assert_eq!(c.quantity_delta_micros, Some(2_000_000));
        let _ = kra;
    }

    #[test]
    fn new_and_sold_since_the_previous_file() {
        let (conn, fid, _) = files();
        let new = investments::holding_detail(&conn, None, "NEW", d("2026-12-02"))
            .unwrap()
            .unwrap();
        assert_eq!(new.changes[0].change, "new");
        assert!(new.closes.is_empty());
        let sold = investments::holding_detail(&conn, None, "AAPL", d("2026-12-02"))
            .unwrap()
            .unwrap();
        assert!(sold.holding.is_none());
        let c = &sold.changes[0];
        assert_eq!((c.source_id, c.change.as_str()), (fid, "sold"));
        assert_eq!(c.previous_value_cents, Some(1_000_00));
        assert_eq!(c.quantity_delta_micros, Some(-5_000_000));
    }

    #[test]
    fn unchanged_or_unknown() {
        let (conn, fid, _) = files();
        snapshot(
            &conn,
            fid,
            "2026-12-01",
            vec![
                h("VOO", HoldingKind::Ticker, Some(10_000_000), 6_607_10, None),
                h("NEW", HoldingKind::Ticker, Some(2_000_000), 20_00, None),
            ],
        );
        let v = investments::holding_detail(&conn, None, "VOO", d("2026-12-02"))
            .unwrap()
            .unwrap();
        assert!(v.changes.is_empty());
        assert!(
            investments::holding_detail(&conn, None, "ZZZ", d("2026-12-02"))
                .unwrap()
                .is_none()
        );
    }
}

mod shared {
    use super::*;
    use serde_json::{json, Value};

    fn rows(
        conn: &rusqlite::Connection,
        sql: &str,
        f: fn(&rusqlite::Row) -> rusqlite::Result<Value>,
    ) -> Vec<Value> {
        let mut st = conn.prepare(sql).unwrap();
        st.query_map([], f).unwrap().map(|x| x.unwrap()).collect()
    }

    fn reading() -> Value {
        let (conn, fid, kra) = two_accounts();
        snapshot(
            &conn,
            fid,
            "2026-10-31",
            vec![
                h(
                    "VOO",
                    HoldingKind::Ticker,
                    Some(8_000_000),
                    5_000_00,
                    Some(4_800_00),
                ),
                h("AAPL", HoldingKind::Ticker, Some(5_000_000), 1_000_00, None),
            ],
        );
        snapshot(
            &conn,
            kra,
            "2026-12-01",
            vec![
                h("BTC", HoldingKind::Crypto, Some(150_000), 13_000_00, None),
                h(
                    "VOO",
                    HoldingKind::Ticker,
                    Some(5_000_000),
                    3_303_55,
                    Some(3_000_00),
                ),
                h("VMFXX", HoldingKind::Fund, Some(200_000_000), 200_00, None),
            ],
        );
        let sam = profiles::create(&conn, "Sam", None).unwrap();
        let van = profiles::find_or_create_source(&conn, sam, "Vanguard", SourceKind::Csv).unwrap();
        save_snapshot(
            &conn,
            van,
            &Snapshot {
                as_of: d("2026-11-01"),
                opening: true,
                total_cents: Some(5_000_00),
                holdings: vec![],
            },
            None,
        )
        .unwrap();
        save(&conn, "VOO", "yahoo_etf.json");
        save(&conn, "BTC", "yahoo_crypto.json");
        save(&conn, "VMFXX", "yahoo_moneymarket.json");
        let me = profiles::list(&conn).unwrap()[0].id;
        let sources = rows(
            &conn,
            "SELECT id, name, profile_id, currency FROM sources ORDER BY id",
            |r| {
                Ok(
                    json!({"id": r.get::<_, i64>(0)?, "name": r.get::<_, String>(1)?, "profileId": r.get::<_, i64>(2)?, "currency": r.get::<_, String>(3)?}),
                )
            },
        );
        let mut snapshots = Vec::new();
        for s in [fid, kra, van] {
            for x in slaybudget_core::net_worth::holdings::snapshots(&conn, s).unwrap() {
                snapshots.push(serde_json::to_value(x).unwrap());
            }
        }
        let closes = rows(
            &conn,
            "SELECT symbol, day, close_micros FROM prices ORDER BY symbol, day",
            |r| {
                Ok(
                    json!({"symbol": r.get::<_, String>(0)?, "day": r.get::<_, String>(1)?, "closeMicros": r.get::<_, i64>(2)?}),
                )
            },
        );
        let symbols = rows(
            &conn,
            "SELECT symbol, kind, currency FROM price_symbols ORDER BY symbol",
            |r| {
                Ok(
                    json!({"symbol": r.get::<_, String>(0)?, "kind": r.get::<_, Option<String>>(1)?, "currency": r.get::<_, Option<String>>(2)?}),
                )
            },
        );
        let mut out = serde_json::Map::new();
        for on in [false, true] {
            prices::set_enabled(&conn, on).unwrap();
            let mode = if on { "on" } else { "off" };
            for (who, profile) in [("all", None), ("me", Some(me))] {
                for day in ["2026-11-30", "2026-12-02"] {
                    let v = investments::summary(&conn, profile, d(day)).unwrap();
                    out.insert(
                        format!("summary:{mode}:{who}:{day}"),
                        serde_json::to_value(v).unwrap(),
                    );
                }
            }
            let hist =
                investments::history(&conn, None, d("2026-10-30"), d("2026-12-03"), 3).unwrap();
            out.insert(
                format!("history:{mode}"),
                serde_json::to_value(hist).unwrap(),
            );
            for key in ["VOO", "AAPL", "BTC", "cash", "ZZZ"] {
                let v = investments::holding_detail(&conn, None, key, d("2026-12-02")).unwrap();
                out.insert(
                    format!("detail:{mode}:{key}"),
                    serde_json::to_value(v).unwrap(),
                );
            }
        }
        json!({"me": me, "sources": sources, "snapshots": snapshots, "prices": closes, "symbols": symbols, "answers": out})
    }

    #[test]
    fn rust_reads_the_shared_fixture() {
        let path = format!(
            "{}/tests/fixtures/investments.json",
            env!("CARGO_MANIFEST_DIR")
        );
        if std::env::var("WRITE_FIXTURE").is_ok() {
            std::fs::write(
                &path,
                serde_json::to_string_pretty(&reading()).unwrap() + "\n",
            )
            .unwrap();
        }
        let want: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(reading(), want);
    }
}
