//! brokerage-import: positions files become dated holdings snapshots on Net worth. Every fixture is made up in the
//! real layouts; no real account number, name or figure appears here.

use chrono::NaiveDate;
use slaybudget_core::db::{open_at_version, open_db, open_in_memory};
use slaybudget_core::net_worth::holdings::{
    latest_snapshot, save_snapshot, snapshots, Holding, HoldingKind, Snapshot,
};
use slaybudget_core::net_worth::{history, summary};
use slaybudget_core::profiles::{self, SourceKind};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

fn setup() -> (rusqlite::Connection, i64) {
    let conn = open_in_memory().unwrap();
    let p = profiles::create(&conn, "Alex", None).unwrap();
    let s = profiles::find_or_create_source(&conn, p, "Fidelity Individual - TOD", SourceKind::Csv)
        .unwrap();
    (conn, s)
}

fn h(symbol: &str, kind: HoldingKind, value: i64, cost: Option<i64>) -> Holding {
    Holding {
        symbol: symbol.into(),
        description: format!("{symbol} INC"),
        kind,
        quantity_micros: Some(1_000_000),
        price_micros: Some(value * 10_000),
        value_cents: value,
        cost_cents: cost,
    }
}
fn snap(on: &str, holdings: Vec<Holding>) -> Snapshot {
    Snapshot {
        as_of: d(on),
        opening: false,
        total_cents: None,
        holdings,
    }
}

mod storage {
    use super::*;

    #[test]
    fn edge_17_an_older_database_is_backed_up_and_gains_the_tables() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("slaybudget.db");
        drop(open_at_version(&path, 25).unwrap());
        let conn = open_db(&path).unwrap();
        for table in ["holdings_snapshots", "holdings"] {
            let n: i64 = conn
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(n, 1, "{table}");
        }
        let backups = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .filter(|n| n.contains("before-holdings"))
            .count();
        assert_eq!(backups, 1);
    }

    #[test]
    fn edge_8_a_snapshot_totals_its_values_cash_included_and_its_cost_where_known() {
        let (conn, s) = setup();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-11-30",
                vec![
                    h("FZFXX**", HoldingKind::Cash, 17_984, None),
                    h("AAPL", HoldingKind::Ticker, 100_000, Some(80_000)),
                    h("123456789", HoldingKind::Fund, 50_000, Some(40_000)),
                ],
            ),
            None,
        )
        .unwrap();
        let all = snapshots(&conn, s).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].total_cents, 167_984);
        assert_eq!(all[0].cost_cents, Some(120_000));
        assert_eq!(all[0].holdings.len(), 3);
        assert_eq!(all[0].holdings[0].kind, HoldingKind::Cash);
    }

    #[test]
    fn edge_10_the_same_day_replaces_an_older_day_adds_history_and_an_opening_point_never_replaces_a_closing(
    ) {
        let (conn, s) = setup();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-11-30",
                vec![h("AAPL", HoldingKind::Ticker, 100_000, None)],
            ),
            None,
        )
        .unwrap();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-11-30",
                vec![h("AAPL", HoldingKind::Ticker, 110_000, None)],
            ),
            None,
        )
        .unwrap();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-10-31",
                vec![h("AAPL", HoldingKind::Ticker, 90_000, None)],
            ),
            None,
        )
        .unwrap();
        let opening = Snapshot {
            as_of: d("2026-10-31"),
            opening: true,
            total_cents: Some(1),
            holdings: vec![],
        };
        save_snapshot(&conn, s, &opening, None).unwrap();
        let all = snapshots(&conn, s).unwrap();
        assert_eq!(
            all.iter()
                .map(|x| (x.as_of, x.total_cents))
                .collect::<Vec<_>>(),
            [(d("2026-10-31"), 90_000), (d("2026-11-30"), 110_000)]
        );
        // An opening point on a day with nothing else is kept.
        let lone = Snapshot {
            as_of: d("2026-09-30"),
            opening: true,
            total_cents: Some(85_000),
            holdings: vec![],
        };
        save_snapshot(&conn, s, &lone, None).unwrap();
        assert_eq!(snapshots(&conn, s).unwrap()[0].total_cents, 85_000);
        // A closing snapshot on that day replaces the opening point.
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-09-30",
                vec![h("AAPL", HoldingKind::Ticker, 86_000, None)],
            ),
            None,
        )
        .unwrap();
        assert_eq!(snapshots(&conn, s).unwrap()[0].total_cents, 86_000);
    }

    #[test]
    fn edge_11_deleting_the_import_removes_its_snapshots() {
        let (conn, s) = setup();
        conn.execute("INSERT INTO imports (id, source_id, file_name, file_hash) VALUES (7, ?1, 'positions.csv', 'h')", [s]).unwrap();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-11-30",
                vec![h("AAPL", HoldingKind::Ticker, 100_000, None)],
            ),
            Some(7),
        )
        .unwrap();
        conn.execute("DELETE FROM imports WHERE id = 7", [])
            .unwrap();
        assert!(snapshots(&conn, s).unwrap().is_empty());
        let left: i64 = conn
            .query_row("SELECT count(*) FROM holdings", [], |r| r.get(0))
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn latest_snapshot_on_or_before_a_day() {
        let (conn, s) = setup();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-10-31",
                vec![h("AAPL", HoldingKind::Ticker, 90_000, None)],
            ),
            None,
        )
        .unwrap();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-11-30",
                vec![h("AAPL", HoldingKind::Ticker, 110_000, None)],
            ),
            None,
        )
        .unwrap();
        assert_eq!(
            latest_snapshot(&conn, s, d("2026-11-15"))
                .unwrap()
                .unwrap()
                .total_cents,
            90_000
        );
        assert!(latest_snapshot(&conn, s, d("2026-10-30"))
            .unwrap()
            .is_none());
    }
}

mod on_net_worth {
    use super::*;
    use slaybudget_core::net_worth::storage;

    #[test]
    fn edge_12_and_13_an_investment_account_is_its_latest_snapshot_and_history_steps() {
        let (conn, s) = setup();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-10-31",
                vec![h("AAPL", HoldingKind::Ticker, 90_000, None)],
            ),
            None,
        )
        .unwrap();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-11-30",
                vec![h("AAPL", HoldingKind::Ticker, 110_000, None)],
            ),
            None,
        )
        .unwrap();
        let nw = summary(&conn, None, d("2026-12-01")).unwrap();
        let line = &nw.accounts[0];
        let inv = line.investment.as_ref().unwrap();
        assert_eq!((inv.as_of, inv.display_cents), (d("2026-11-30"), 110_000));
        assert_eq!(nw.assets_cents, 110_000);
        assert_eq!(nw.missing_balances, 0);
        let before = summary(&conn, None, d("2026-10-01")).unwrap();
        assert_eq!(before.assets_cents, 0, "nothing before the first snapshot");
        assert_eq!(
            before.missing_balances, 0,
            "an investment account isn't missing a balance"
        );
        let h = history(&conn, None, d("2026-10-30"), d("2026-11-30"), 15).unwrap();
        assert_eq!(
            h.iter().map(|p| p.assets_cents).collect::<Vec<_>>(),
            [0, 90_000, 90_000, 110_000]
        );
    }

    #[test]
    fn snapshots_win_over_transactions_in_the_same_account() {
        let (conn, s) = setup();
        storage::set_balance(&conn, s, 5_000, d("2026-11-01")).unwrap();
        save_snapshot(
            &conn,
            s,
            &snap(
                "2026-11-30",
                vec![h("AAPL", HoldingKind::Ticker, 110_000, None)],
            ),
            None,
        )
        .unwrap();
        assert_eq!(
            summary(&conn, None, d("2026-12-01")).unwrap().assets_cents,
            110_000
        );
    }
}

mod fidelity_csv {
    use super::*;
    use slaybudget_core::import::positions::{is_positions_csv, parse_fidelity_csv, Broker};

    const FILE: &str = include_str!("fixtures/positions_fidelity.csv");

    #[test]
    fn edge_1_the_layout_is_positions_and_a_bank_csv_is_not() {
        assert!(is_positions_csv(FILE));
        assert!(!is_positions_csv(
            "Date,Description,Amount\n2026-11-01,COFFEE,-4.00\n"
        ));
    }

    #[test]
    fn edge_2_two_accounts_each_with_its_own_rows() {
        let p = parse_fidelity_csv(FILE).unwrap();
        assert_eq!(p.broker, Broker::Fidelity);
        let names: Vec<_> = p
            .accounts
            .iter()
            .map(|a| (a.number.as_str(), a.name.as_str(), a.holdings.len()))
            .collect();
        assert_eq!(
            names,
            [
                ("Z99990001", "Individual - TOD", 4),
                ("12345", "ACME CORP", 2)
            ]
        );
    }

    #[test]
    fn edge_3_and_4_money_market_is_cash_a_cusip_is_a_fund_and_a_ticker_is_a_ticker() {
        let p = parse_fidelity_csv(FILE).unwrap();
        let cash = &p.accounts[0].holdings[0];
        assert_eq!(
            (
                cash.symbol.as_str(),
                cash.kind,
                cash.value_cents,
                cash.quantity_micros,
                cash.cost_cents
            ),
            ("FZFXX", HoldingKind::Cash, 25_000, None, None)
        );
        assert_eq!(p.accounts[0].holdings[3].kind, HoldingKind::Ticker);
        let fund = &p.accounts[1].holdings[0];
        assert_eq!(
            (fund.symbol.as_str(), fund.kind),
            ("123456789", HoldingKind::Fund)
        );
        assert_eq!(
            p.accounts[1].holdings[1].kind,
            HoldingKind::Ticker,
            "DOXFX is a ticker"
        );
    }

    #[test]
    fn edge_5_amounts_prices_and_quantities_are_exact() {
        let p = parse_fidelity_csv(FILE).unwrap();
        let elfy = &p.accounts[0].holdings[2];
        assert_eq!(elfy.quantity_micros, Some(20_125_000));
        assert_eq!(elfy.price_micros, Some(36_123_400));
        assert_eq!(elfy.value_cents, 72_698);
        assert_eq!(elfy.cost_cents, Some(73_000));
        let plan = &p.accounts[1].holdings[0];
        assert_eq!(
            (plan.quantity_micros, plan.value_cents),
            (Some(100_001_000), 1_500_015)
        );
    }

    #[test]
    fn edge_6_and_7_trailing_fields_disclaimers_and_the_download_date() {
        let p = parse_fidelity_csv(FILE).unwrap();
        assert_eq!(p.as_of, Some(d("2026-11-30")));
        let without = FILE.replace("\"Date downloaded Nov-30-2026 9:05 a.m ET\"", "");
        assert_eq!(parse_fidelity_csv(&without).unwrap().as_of, None);
    }

    #[test]
    fn an_account_of_only_cash_and_a_negative_cash_line_are_kept_as_they_are() {
        let head = FILE.lines().next().unwrap();
        let file = format!("{head}\nZ99990002,Joint WROS,SPAXX**,HELD IN MONEY MARKET,,,,$1000.00,,,,,100.00%,,,Cash,\nZ99990003,Margin,CORE**,MARGIN DEBIT,,,,-$500.00,,,,,,,,Margin,\n");
        let p = parse_fidelity_csv(&file).unwrap();
        assert_eq!(p.accounts[0].holdings[0].value_cents, 100_000);
        assert_eq!(p.accounts[1].holdings[0].value_cents, -50_000);
    }
}

mod robinhood_pdf {
    use super::*;
    use slaybudget_core::import::pdf::{PdfItem, PdfLine, PdfText};
    use slaybudget_core::import::positions::{is_positions_pdf, parse_robinhood_pdf, Broker};

    fn doc() -> PdfText {
        serde_json::from_str(include_str!("fixtures/positions_robinhood.json")).unwrap()
    }
    fn lines_of(texts: &[&[&str]]) -> PdfText {
        let mut d = doc();
        d.lines = texts
            .iter()
            .enumerate()
            .map(|(i, l)| PdfLine {
                y: 1000 - i as i32 * 10,
                items: l
                    .iter()
                    .enumerate()
                    .map(|(j, t)| PdfItem {
                        x: 40 + j as i32 * 100,
                        text: (*t).into(),
                    })
                    .collect(),
            })
            .collect();
        d
    }

    #[test]
    fn edge_19_the_period_end_holdings_cash_and_exact_numbers() {
        assert!(is_positions_pdf(&doc()));
        let p = parse_robinhood_pdf(&doc()).unwrap();
        assert_eq!(p.broker, Broker::Robinhood);
        assert_eq!(p.as_of, Some(d("2026-10-31")));
        let a = &p.accounts[0];
        assert_eq!((a.number.as_str(), a.name.as_str()), ("1234", "Individual"));
        let syms: Vec<_> = a
            .holdings
            .iter()
            .map(|h| (h.symbol.as_str(), h.description.as_str(), h.kind))
            .collect();
        assert_eq!(
            syms,
            [
                ("AAPL", "Apple", HoldingKind::Ticker),
                ("HOOD", "Robinhood Markets", HoldingKind::Ticker),
                ("VOO", "Vanguard S&P 500 ETF", HoldingKind::Ticker),
                ("", "Brokerage Cash Balance", HoldingKind::Cash),
            ]
        );
        let voo = &a.holdings[2];
        assert_eq!(
            (
                voo.quantity_micros,
                voo.price_micros,
                voo.value_cents,
                voo.cost_cents
            ),
            (Some(1_075_509), Some(650_123_450), 69_921, None)
        );
        assert_eq!(a.holdings[3].value_cents, 79);
        assert_eq!(
            a.holdings.iter().map(|h| h.value_cents).sum::<i64>(),
            170_000
        );
    }

    #[test]
    fn edge_19_the_opening_value_is_a_point_the_day_before_the_period() {
        let p = parse_robinhood_pdf(&doc()).unwrap();
        assert_eq!(p.accounts[0].opening, Some((d("2026-09-30"), 160_000)));
    }

    #[test]
    fn the_name_numbers_and_yield_on_three_lines_read_the_same() {
        let d = lines_of(&[
            &["10/01/2026 to 10/31/2026"],
            &["Individual Account #:*****1234"],
            &["Portfolio Value", "$1,600.00", "$1,700.00"],
            &[
                "Securities Held in Account",
                "Sym/Cusip",
                "Acct Type",
                "Qty",
                "Price",
                "Mkt Value",
                "Est. Dividend Yield",
                "% of Total Portfolio",
            ],
            &["Apple"],
            &[
                "AAPL",
                "Margin",
                "8.5",
                "$200.00000",
                "$1,700.00",
                "$5.10",
                "100.00%",
            ],
            &["Estimated Yield: 0.30%"],
            &["Total Securities", "$1,700.00", "$5.10", "100.00%"],
            &["Brokerage Cash Balance", "$0.00", "0.00%"],
            &["Total Priced Portfolio", "$1,700.00"],
        ]);
        let p = parse_robinhood_pdf(&d).unwrap();
        assert_eq!(p.accounts[0].holdings[0].description, "Apple");
        assert_eq!(p.accounts[0].holdings[0].quantity_micros, Some(8_500_000));
    }

    #[test]
    fn a_month_with_nothing_held_is_a_cash_only_snapshot_not_an_error() {
        let d = lines_of(&[
            &["10/01/2026 to 10/31/2026"],
            &["Individual Account #:*****1234"],
            &["Portfolio Value", "$5.00", "$12.34"],
            &[
                "Securities Held in Account",
                "Sym/Cusip",
                "Acct Type",
                "Qty",
                "Price",
                "Mkt Value",
            ],
            &["Total Securities", "$0.00", "$0.00", "0.00%"],
            &["Brokerage Cash Balance", "$12.34", "100.00%"],
            &["Total Priced Portfolio", "$12.34"],
        ]);
        let p = parse_robinhood_pdf(&d).unwrap();
        assert_eq!(
            p.accounts[0]
                .holdings
                .iter()
                .map(|h| (h.kind, h.value_cents))
                .collect::<Vec<_>>(),
            [(HoldingKind::Cash, 1_234)]
        );
    }

    #[test]
    fn totals_that_do_not_add_up_stop_the_import() {
        let mut d = doc();
        for l in &mut d.lines {
            if l.items[0].text == "Total Priced Portfolio" {
                l.items[1].text = "$1,800.00".into();
            }
        }
        let fixed: Vec<_> = d
            .lines
            .iter()
            .map(|l| {
                l.items
                    .iter()
                    .map(|i| i.text.clone())
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .collect();
        assert!(fixed
            .iter()
            .any(|t| t == "Total Priced Portfolio $1,800.00"));
        assert!(parse_robinhood_pdf(&d).is_err());
    }

    #[test]
    fn edge_21_account_activity_is_not_read_as_holdings() {
        let p = parse_robinhood_pdf(&doc()).unwrap();
        assert!(p.accounts[0]
            .holdings
            .iter()
            .all(|h| !h.description.contains("Dividend Reinvestment")));
        assert_eq!(p.accounts[0].holdings.len(), 4);
    }

    #[test]
    fn a_bank_statement_pdf_is_not_positions() {
        let d = lines_of(&[&["Citi"], &["Statement period"], &["Total Securities"]]);
        assert!(!is_positions_pdf(&d));
    }
}

mod ofx_positions {
    use super::*;
    use slaybudget_core::import::positions::{is_positions_ofx, parse_positions_ofx, Broker};

    const FILE: &str = include_str!("fixtures/positions.ofx");

    #[test]
    fn edge_15_holdings_names_tickers_cash_date_and_currency() {
        assert!(is_positions_ofx(FILE));
        let p = parse_positions_ofx(FILE).unwrap();
        assert_eq!(p.broker, Broker::Ofx("Example Brokerage".into()));
        assert_eq!(p.as_of, Some(d("2026-11-30")));
        let a = &p.accounts[0];
        assert_eq!(
            (a.number.as_str(), a.currency.as_deref()),
            ("X99995678", Some("USD"))
        );
        let rows: Vec<_> = a
            .holdings
            .iter()
            .map(|h| {
                (
                    h.symbol.as_str(),
                    h.description.as_str(),
                    h.kind,
                    h.value_cents,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                ("AAPL", "APPLE INC", HoldingKind::Ticker, 210_000),
                (
                    "123456789",
                    "TARGET 2055 FUND",
                    HoldingKind::Fund,
                    1_500_019
                ),
                ("", "Cash", HoldingKind::Cash, 25_000),
            ]
        );
        // More decimals than millionths round to the nearest.
        assert_eq!(a.holdings[1].quantity_micros, Some(100_001_235));
        assert_eq!(a.holdings[0].price_micros, Some(200_000_000));
    }

    #[test]
    fn a_bank_ofx_is_not_positions() {
        assert!(!is_positions_ofx("<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKTRANLIST></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>"));
    }
}

#[test]
fn scaled_round_rounds_extra_decimals_to_the_nearest_on_both_sides_of_zero() {
    use slaybudget_core::import::positions::scaled_round;
    assert_eq!(scaled_round("1.0000005", 6), Some(1_000_001));
    assert_eq!(scaled_round("-1.0000005", 6), Some(-1_000_001));
    assert_eq!(scaled_round("-0.0000005", 6), Some(-1));
    assert_eq!(scaled_round("0.0000004", 6), Some(0));
    assert_eq!(scaled_round("2.5", 6), Some(2_500_000));
}

mod pipeline {
    use super::*;
    use slaybudget_core::accounts::{Choice, NewAccount};
    use slaybudget_core::import::pdf::PdfText;
    use slaybudget_core::import::pipeline::StatementFile;
    use slaybudget_core::import::review::{
        import_with, ImportOptions, PositionsChoice, ReviewMode,
    };

    const FIDELITY: &str = include_str!("fixtures/positions_fidelity.csv");

    fn db() -> (rusqlite::Connection, i64) {
        let conn = open_in_memory().unwrap();
        let p = profiles::create(&conn, "Alex", None).unwrap();
        (conn, p)
    }
    fn new(name: &str) -> Choice {
        Choice::New {
            account: NewAccount {
                name: name.into(),
                institution: Some("Fidelity".into()),
                account_type: None,
                color: None,
                default_tag_id: None,
            },
            remember: true,
        }
    }
    fn tx_count(conn: &rusqlite::Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM transactions", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn edge_9_the_first_file_asks_then_saves_and_the_next_is_matched_with_no_question() {
        let (conn, p) = db();
        let first = import_with(
            &conn,
            p,
            "Portfolio_Positions_Nov-30-2026.csv",
            StatementFile::Csv(FIDELITY),
            None,
            &ImportOptions::default(),
        )
        .unwrap();
        let preview = first
            .needs_positions
            .expect("a review of the file's accounts");
        assert_eq!(preview.as_of, Some(d("2026-11-30")));
        let accts: Vec<_> = preview
            .accounts
            .iter()
            .map(|a| {
                (
                    a.ending.as_str(),
                    a.suggested_name.as_str(),
                    a.matched_source,
                    a.total_cents,
                )
            })
            .collect();
        assert_eq!(
            accts,
            [
                ("0001", "Fidelity Individual - TOD", None, 2_377_698),
                ("2345", "ACME CORP 401(k)", None, 2_500_015)
            ]
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM holdings_snapshots", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0,
            "nothing saved before you answer"
        );

        let opts = ImportOptions {
            reviewed_hash: Some(preview.file_hash.clone()),
            positions: vec![
                PositionsChoice {
                    number: "Z99990001".into(),
                    choice: new("Fidelity Individual"),
                },
                PositionsChoice {
                    number: "12345".into(),
                    choice: new("ACME 401(k)"),
                },
            ],
            ..ImportOptions::default()
        };
        let done = import_with(
            &conn,
            p,
            "Portfolio_Positions_Nov-30-2026.csv",
            StatementFile::Csv(FIDELITY),
            None,
            &opts,
        )
        .unwrap();
        let saved = done.positions.expect("what was saved");
        assert_eq!(
            saved
                .accounts
                .iter()
                .map(|a| (a.name.as_str(), a.total_cents))
                .collect::<Vec<_>>(),
            [
                ("Fidelity Individual", 2_377_698),
                ("ACME 401(k)", 2_500_015)
            ]
        );
        assert_eq!(
            tx_count(&conn),
            0,
            "a positions file creates no transactions"
        );

        // A month later: matched by account number, saved with no question.
        let later = FIDELITY.replace("Nov-30-2026", "Dec-31-2026");
        let next = import_with(
            &conn,
            p,
            "Portfolio_Positions_Dec-31-2026.csv",
            StatementFile::Csv(&later),
            None,
            &ImportOptions::default(),
        )
        .unwrap();
        assert!(next.needs_positions.is_none());
        assert_eq!(next.positions.unwrap().accounts.len(), 2);
        let s = saved.accounts[0].source_id;
        assert_eq!(
            snapshots(&conn, s)
                .unwrap()
                .iter()
                .map(|x| x.as_of)
                .collect::<Vec<_>>(),
            [d("2026-11-30"), d("2026-12-31")]
        );
    }

    #[test]
    fn edge_10_the_same_file_twice_is_already_imported() {
        let (conn, p) = db();
        let first = import_with(
            &conn,
            p,
            "a.csv",
            StatementFile::Csv(FIDELITY),
            None,
            &ImportOptions::default(),
        )
        .unwrap();
        let hash = first.needs_positions.unwrap().file_hash;
        let opts = ImportOptions {
            reviewed_hash: Some(hash),
            positions: vec![
                PositionsChoice {
                    number: "Z99990001".into(),
                    choice: new("Fidelity Individual"),
                },
                PositionsChoice {
                    number: "12345".into(),
                    choice: new("ACME 401(k)"),
                },
            ],
            ..ImportOptions::default()
        };
        import_with(&conn, p, "a.csv", StatementFile::Csv(FIDELITY), None, &opts).unwrap();
        let again = import_with(
            &conn,
            p,
            "a.csv",
            StatementFile::Csv(FIDELITY),
            None,
            &ImportOptions::default(),
        )
        .unwrap();
        assert!(again.already_imported);
    }

    #[test]
    fn a_file_without_its_date_asks_for_it_and_uses_your_answer() {
        let (conn, p) = db();
        let undated = FIDELITY.replace("\"Date downloaded Nov-30-2026 9:05 a.m ET\"", "");
        let first = import_with(
            &conn,
            p,
            "a.csv",
            StatementFile::Csv(&undated),
            None,
            &ImportOptions::default(),
        )
        .unwrap();
        let preview = first.needs_positions.unwrap();
        assert_eq!(preview.as_of, None);
        let opts = ImportOptions {
            reviewed_hash: Some(preview.file_hash),
            as_of: Some(d("2026-11-28")),
            positions: vec![
                PositionsChoice {
                    number: "Z99990001".into(),
                    choice: new("Fidelity Individual"),
                },
                PositionsChoice {
                    number: "12345".into(),
                    choice: new("ACME 401(k)"),
                },
            ],
            ..ImportOptions::default()
        };
        let done =
            import_with(&conn, p, "a.csv", StatementFile::Csv(&undated), None, &opts).unwrap();
        assert_eq!(done.positions.unwrap().as_of, d("2026-11-28"));
    }

    #[test]
    fn review_every_import_reviews_a_matched_positions_file_too() {
        let (conn, p) = db();
        let hash = import_with(
            &conn,
            p,
            "a.csv",
            StatementFile::Csv(FIDELITY),
            None,
            &ImportOptions::default(),
        )
        .unwrap()
        .needs_positions
        .unwrap()
        .file_hash;
        let opts = ImportOptions {
            reviewed_hash: Some(hash),
            positions: vec![
                PositionsChoice {
                    number: "Z99990001".into(),
                    choice: new("Fidelity Individual"),
                },
                PositionsChoice {
                    number: "12345".into(),
                    choice: new("ACME 401(k)"),
                },
            ],
            ..ImportOptions::default()
        };
        import_with(&conn, p, "a.csv", StatementFile::Csv(FIDELITY), None, &opts).unwrap();
        let later = FIDELITY.replace("Nov-30-2026", "Dec-31-2026");
        let always = ImportOptions {
            review: ReviewMode::Always,
            ..ImportOptions::default()
        };
        let r = import_with(&conn, p, "b.csv", StatementFile::Csv(&later), None, &always).unwrap();
        let preview = r.needs_positions.unwrap();
        assert!(preview.accounts.iter().all(|a| a.matched_source.is_some()));
    }

    #[test]
    fn edge_20_a_robinhood_statement_is_matched_next_month_by_its_last_four() {
        let (conn, p) = db();
        let doc: PdfText =
            serde_json::from_str(include_str!("fixtures/positions_robinhood.json")).unwrap();
        let first = import_with(
            &conn,
            p,
            "oct.pdf",
            StatementFile::Pdf {
                doc: &doc,
                hash: "h-oct",
            },
            None,
            &ImportOptions::default(),
        )
        .unwrap();
        let preview = first.needs_positions.unwrap();
        assert_eq!(preview.accounts[0].suggested_name, "Robinhood Individual");
        let opts = ImportOptions {
            reviewed_hash: Some(preview.file_hash),
            positions: vec![PositionsChoice {
                number: "1234".into(),
                choice: new("Robinhood"),
            }],
            ..ImportOptions::default()
        };
        let saved = import_with(
            &conn,
            p,
            "oct.pdf",
            StatementFile::Pdf {
                doc: &doc,
                hash: "h-oct",
            },
            None,
            &opts,
        )
        .unwrap()
        .positions
        .unwrap();
        let s = saved.accounts[0].source_id;
        // The opening value is a point the day before the period.
        assert_eq!(
            snapshots(&conn, s)
                .unwrap()
                .iter()
                .map(|x| (x.as_of, x.total_cents, x.opening))
                .collect::<Vec<_>>(),
            [
                (d("2026-09-30"), 160_000, true),
                (d("2026-10-31"), 170_000, false)
            ]
        );
        let mut nov = doc.clone();
        for l in &mut nov.lines {
            for i in &mut l.items {
                i.text = i
                    .text
                    .replace("10/01/2026 to 10/31/2026", "11/01/2026 to 11/30/2026");
            }
        }
        let next = import_with(
            &conn,
            p,
            "nov.pdf",
            StatementFile::Pdf {
                doc: &nov,
                hash: "h-nov",
            },
            None,
            &ImportOptions::default(),
        )
        .unwrap();
        assert!(next.needs_positions.is_none());
        assert_eq!(next.positions.unwrap().accounts[0].source_id, s);
        assert_eq!(tx_count(&conn), 0);
    }

    #[test]
    fn an_ofx_positions_file_imports_the_same_way() {
        let (conn, p) = db();
        let text = include_str!("fixtures/positions.ofx");
        let preview = import_with(
            &conn,
            p,
            "x.qfx",
            StatementFile::Ofx(text),
            None,
            &ImportOptions::default(),
        )
        .unwrap()
        .needs_positions
        .unwrap();
        assert_eq!(
            preview.accounts[0].suggested_name,
            "Example Brokerage ••5678"
        );
        let opts = ImportOptions {
            reviewed_hash: Some(preview.file_hash),
            positions: vec![PositionsChoice {
                number: "X99995678".into(),
                choice: new("Brokerage"),
            }],
            ..ImportOptions::default()
        };
        let saved = import_with(&conn, p, "x.qfx", StatementFile::Ofx(text), None, &opts)
            .unwrap()
            .positions
            .unwrap();
        assert_eq!(saved.accounts[0].total_cents, 210_000 + 1_500_019 + 25_000);
    }

    #[test]
    fn edge_22_the_fixtures_hold_only_made_up_account_numbers() {
        let csv_numbers: Vec<&str> = FIDELITY
            .lines()
            .skip(1)
            .filter_map(|l| l.split(',').next())
            .filter(|n| !n.is_empty() && !n.starts_with('"'))
            .collect();
        assert!(
            csv_numbers
                .iter()
                .all(|n| ["Z99990001", "12345"].contains(n)),
            "{csv_numbers:?}"
        );
        let pdf = include_str!("fixtures/positions_robinhood.json");
        let acct = regex::Regex::new(r"Account #:\*+(\d+)").unwrap();
        assert!(acct.captures_iter(pdf).all(|c| &c[1] == "1234"));
        assert!(pdf.contains("Alex Sample") && pdf.contains("1 Example Street"));
        let ofx = include_str!("fixtures/positions.ofx");
        assert!(
            ofx.contains("<ACCTID>X99995678</INVACCTFROM>") && ofx.matches("<ACCTID>").count() == 1
        );
    }
}

/// Edge case 18: the shared fixture, which the memory IPC reads too (src/lib/positions-fixture.test.ts).
#[test]
fn edge_18_rust_reads_the_shared_fixture() {
    use slaybudget_core::import::positions::parse_fidelity_csv;
    let f: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/positions.json")).unwrap();
    let p = parse_fidelity_csv(include_str!("fixtures/positions_fidelity.csv")).unwrap();
    assert_eq!(serde_json::to_value(p.as_of).unwrap(), f["asOf"]);
    for (a, want) in p.accounts.iter().zip(f["accounts"].as_array().unwrap()) {
        assert_eq!(a.number, want["number"].as_str().unwrap());
        assert_eq!(
            a.holdings.iter().map(|h| h.value_cents).sum::<i64>(),
            want["totalCents"].as_i64().unwrap()
        );
        assert_eq!(serde_json::to_value(&a.holdings).unwrap(), want["holdings"]);
    }
}

#[test]
fn two_accounts_with_the_same_name_get_names_told_apart_by_their_last_four() {
    use slaybudget_core::import::pipeline::StatementFile;
    use slaybudget_core::import::review::{import_with, ImportOptions};
    let conn = open_in_memory().unwrap();
    let p = profiles::create(&conn, "Alex", None).unwrap();
    profiles::find_or_create_source(&conn, p, "ACME CORP 401(k)", SourceKind::Csv).unwrap();
    let head = include_str!("fixtures/positions_fidelity.csv")
        .lines()
        .next()
        .unwrap();
    let file = format!(
        "{head}\nZ99990001,Individual - TOD,AAPL,APPLE INC,1,$10.00,,$10.00,,,,,,,,Cash,\nZ99990002,Individual - TOD,VOO,VOO ETF,1,$20.00,,$20.00,,,,,,,,Cash,\n12345,ACME CORP,DOXFX,FUND,1,$5.00,,$5.00,,,,,,,,,\n\"Date downloaded Nov-30-2026 9:05 a.m ET\"\n"
    );
    let preview = import_with(
        &conn,
        p,
        "p.csv",
        StatementFile::Csv(&file),
        None,
        &ImportOptions::default(),
    )
    .unwrap()
    .needs_positions
    .unwrap();
    let names: Vec<_> = preview
        .accounts
        .iter()
        .map(|a| a.suggested_name.as_str())
        .collect();
    assert_eq!(
        names,
        [
            "Fidelity Individual - TOD ••0001",
            "Fidelity Individual - TOD ••0002",
            "ACME CORP 401(k) ••2345"
        ]
    );
}
