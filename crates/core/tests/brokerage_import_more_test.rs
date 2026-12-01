//! brokerage-import-more: more brokerages and crypto. Every fixture is made up in a layout from a public source (named
//! in each module); no real account number, name or figure appears here.

use chrono::NaiveDate;
use slaybudget_core::db::{open_at_version, open_db};
use slaybudget_core::import::positions::parse_fidelity_csv;
use slaybudget_core::net_worth::holdings::{
    save_snapshot, snapshots, Holding, HoldingKind, Snapshot,
};
use slaybudget_core::profiles::{self, SourceKind};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

mod kinds {
    use super::*;

    #[test]
    fn migration_27_backs_up_and_holdings_can_be_crypto_or_options() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("slaybudget.db");
        drop(open_at_version(&path, 26).unwrap());
        let conn = open_db(&path).unwrap();
        let backups = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .filter(|n| n.contains("before-crypto"))
            .count();
        assert_eq!(backups, 1);
        let p = profiles::create(&conn, "Alex", None).unwrap();
        let s = profiles::find_or_create_source(&conn, p, "Kraken", SourceKind::Csv).unwrap();
        let h = |kind| Holding {
            symbol: "X".into(),
            description: "X".into(),
            kind,
            quantity_micros: Some(1),
            price_micros: Some(1),
            value_cents: 100,
            cost_cents: None,
        };
        save_snapshot(
            &conn,
            s,
            &Snapshot {
                as_of: d("2027-02-01"),
                opening: false,
                total_cents: None,
                holdings: vec![h(HoldingKind::Crypto), h(HoldingKind::Option)],
            },
            None,
        )
        .unwrap();
        let kinds: Vec<_> = snapshots(&conn, s).unwrap()[0]
            .holdings
            .iter()
            .map(|h| h.kind)
            .collect();
        assert_eq!(kinds, [HoldingKind::Crypto, HoldingKind::Option]);
    }

    #[test]
    fn holdings_saved_before_keep_their_kinds() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("slaybudget.db");
        {
            let conn = open_at_version(&path, 26).unwrap();
            conn.execute_batch(
                "INSERT INTO profiles (id, name) VALUES (1, 'Alex');
                 INSERT INTO sources (id, profile_id, name, kind) VALUES (1, 1, 'Fidelity', 'csv');
                 INSERT INTO holdings_snapshots (id, source_id, as_of, total_cents) VALUES (1, 1, '2026-11-30', 300);
                 INSERT INTO holdings (snapshot_id, symbol, description, kind, value_cents) VALUES (1, 'FZFXX', 'CASH', 'cash', 100), (1, 'AAPL', 'APPLE', 'ticker', 200);",
            )
            .unwrap();
        }
        let conn = open_db(&path).unwrap();
        let kinds: Vec<_> = snapshots(&conn, 1).unwrap()[0]
            .holdings
            .iter()
            .map(|h| h.kind)
            .collect();
        assert_eq!(kinds, [HoldingKind::Cash, HoldingKind::Ticker]);
    }
}

/// Layout: a Fidelity positions download variant (capital-N header, options, pending activity, Treasury bills), as in
/// gloomberb's fixtures (MIT, github.com/gloom-sh/gloomberb, src/portfolio/positions-import/fixtures/fidelity.csv).
mod fidelity_variant {
    use super::*;
    const FILE: &str = include_str!("fixtures/positions/fidelity_variant.csv");

    #[test]
    fn the_capitalised_header_reads_the_same() {
        let p = parse_fidelity_csv(FILE).unwrap();
        assert_eq!(p.as_of, Some(d("2027-02-03")));
        assert_eq!(
            p.accounts
                .iter()
                .map(|a| (a.number.as_str(), a.holdings.len()))
                .collect::<Vec<_>>(),
            [("Y00000011", 5), ("Y00000012", 1)]
        );
    }

    #[test]
    fn an_option_keeps_its_sign_and_is_an_option() {
        let p = parse_fidelity_csv(FILE).unwrap();
        let o = &p.accounts[0].holdings[2];
        assert_eq!(
            (o.symbol.as_str(), o.kind, o.quantity_micros, o.value_cents),
            (
                "-MSFT270115C500",
                HoldingKind::Option,
                Some(-2_000_000),
                -30_000
            )
        );
    }

    #[test]
    fn pending_activity_is_cash_and_a_treasury_bill_is_a_fund_by_its_cusip() {
        let p = parse_fidelity_csv(FILE).unwrap();
        let pending = &p.accounts[0].holdings[4];
        assert_eq!(
            (
                pending.description.as_str(),
                pending.kind,
                pending.value_cents
            ),
            ("Pending activity", HoldingKind::Cash, -29_125)
        );
        let bill = &p.accounts[0].holdings[3];
        assert_eq!(
            (bill.kind, bill.price_micros, bill.value_cents),
            (HoldingKind::Fund, Some(99_875_000), 699_125)
        );
        assert_eq!(
            p.accounts[0]
                .holdings
                .iter()
                .map(|h| h.value_cents)
                .sum::<i64>(),
            100_000 + 160_000 - 30_000 + 699_125 - 29_125
        );
    }

    #[test]
    fn the_variant_is_still_positions_not_a_statement() {
        assert!(slaybudget_core::import::positions::is_positions_csv(FILE));
    }
}

/// Layout: Schwab's positions export, one account ("Individual-Positions-….CSV") and all accounts
/// ("All-Accounts-Positions-….CSV"), from FINporterChuck's tests (Apache 2.0, github.com/open-portfolio/FINporterChuck)
/// and gloomberb's fixtures (MIT).
mod schwab {
    use super::*;
    use slaybudget_core::import::positions::{is_schwab_csv, parse_schwab_csv, Broker};

    const ONE: &str = include_str!("fixtures/positions/schwab_individual.csv");
    const ALL: &str = include_str!("fixtures/positions/schwab_all_accounts.csv");

    #[test]
    fn one_account_its_date_holdings_and_cash() {
        assert!(is_schwab_csv(ONE));
        let p = parse_schwab_csv(ONE).unwrap();
        assert_eq!(p.broker, Broker::Schwab);
        assert_eq!(p.as_of, Some(d("2027-02-03")));
        let a = &p.accounts[0];
        assert_eq!((a.name.as_str(), a.number.as_str()), ("Individual", "321"));
        let rows: Vec<_> = a
            .holdings
            .iter()
            .map(|h| {
                (
                    h.symbol.as_str(),
                    h.kind,
                    h.quantity_micros,
                    h.price_micros,
                    h.value_cents,
                    h.cost_cents,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                (
                    "SCHB",
                    HoldingKind::Ticker,
                    Some(100_000_000),
                    Some(50_250_000),
                    502_500,
                    Some(450_000)
                ),
                ("", HoldingKind::Cash, None, None, 97_500, None),
            ]
        );
    }

    #[test]
    fn all_accounts_one_block_each_with_the_other_date_style_an_option_and_a_cash_only_account() {
        let p = parse_schwab_csv(ALL).unwrap();
        assert_eq!(p.as_of, Some(d("2027-01-15")));
        let accts: Vec<_> = p
            .accounts
            .iter()
            .map(|a| {
                (
                    a.name.as_str(),
                    a.number.as_str(),
                    a.holdings.iter().map(|h| h.value_cents).sum::<i64>(),
                )
            })
            .collect();
        assert_eq!(
            accts,
            [
                ("Individual", "111", 155_000),
                ("Roth IRA", "222", 95_188),
                ("Contributory IRA", "333", 200_000)
            ]
        );
        let option = &p.accounts[0].holdings[1];
        assert_eq!(
            (option.kind, option.quantity_micros, option.value_cents),
            (HoldingKind::Option, Some(-1_000_000), -15_000)
        );
        assert_eq!(p.accounts[1].holdings[0].quantity_micros, Some(15_553_600));
    }

    #[test]
    fn an_account_total_that_does_not_add_up_stops_the_import() {
        let bad = ONE.replace("\"$6,000.00\"", "\"$6,100.00\"");
        assert!(parse_schwab_csv(&bad).is_err());
    }

    #[test]
    fn a_block_without_its_account_total_still_reads() {
        let no_total: String = ONE
            .lines()
            .filter(|l| !l.starts_with("\"Account Total\""))
            .collect::<Vec<_>>()
            .join("\n");
        assert_eq!(
            parse_schwab_csv(&no_total).unwrap().accounts[0]
                .holdings
                .len(),
            2
        );
    }
}

/// Layout: Vanguard's holdings download (a holdings section, then transactions), from gloomberb's fixtures (MIT).
mod vanguard {
    use super::*;
    use slaybudget_core::import::positions::{is_vanguard_csv, parse_vanguard_csv, Broker};
    const FILE: &str = include_str!("fixtures/positions/vanguard.csv");

    #[test]
    fn holdings_by_account_no_date_money_market_as_cash_transactions_ignored() {
        assert!(is_vanguard_csv(FILE));
        let p = parse_vanguard_csv(FILE).unwrap();
        assert_eq!(p.broker, Broker::Vanguard);
        assert_eq!(p.as_of, None, "the file doesn't say: the review asks");
        let accts: Vec<_> = p
            .accounts
            .iter()
            .map(|a| {
                (
                    a.number.as_str(),
                    a.holdings.len(),
                    a.holdings.iter().map(|h| h.value_cents).sum::<i64>(),
                )
            })
            .collect();
        assert_eq!(accts, [("88880001", 2, 650_025), ("88880002", 2, 408_750)]);
        let mm = &p.accounts[0].holdings[1];
        assert_eq!((mm.kind, mm.symbol.as_str()), (HoldingKind::Cash, "VMFXX"));
        let vfiax = &p.accounts[1].holdings[1];
        assert_eq!(
            (vfiax.kind, vfiax.quantity_micros, vfiax.price_micros),
            (HoldingKind::Ticker, Some(2_125_000), Some(500_000_000))
        );
    }
}

/// Layout: E*TRADE's portfolio download (Account Summary, then All Positions with CASH and TOTAL), from gloomberb's
/// fixtures (MIT).
mod etrade {
    use super::*;
    use slaybudget_core::import::positions::{is_etrade_csv, parse_etrade_csv, Broker};
    const FILE: &str = include_str!("fixtures/positions/etrade.csv");

    #[test]
    fn the_account_its_positions_cash_an_option_cost_scaled_by_price_paid_and_the_date() {
        assert!(is_etrade_csv(FILE));
        let p = parse_etrade_csv(FILE).unwrap();
        assert_eq!(p.broker, Broker::Etrade);
        assert_eq!(p.as_of, Some(d("2027-02-03")));
        let a = &p.accounts[0];
        assert_eq!(
            (a.name.as_str(), a.number.as_str()),
            ("Individual Brokerage", "4321")
        );
        let rows: Vec<_> = a
            .holdings
            .iter()
            .map(|h| (h.symbol.as_str(), h.kind, h.value_cents, h.cost_cents))
            .collect();
        assert_eq!(
            rows,
            [
                ("NVDA", HoldingKind::Ticker, 300_000, Some(200_000)),
                (
                    "QQQ Mar 19 '27 $500 Call",
                    HoldingKind::Option,
                    100_000,
                    Some(90_000)
                ),
                ("", HoldingKind::Cash, 30_000, None),
            ]
        );
    }

    #[test]
    fn a_total_that_does_not_add_up_stops_the_import() {
        assert!(parse_etrade_csv(
            &FILE.replace("TOTAL,,,,,,,,,4300.00,", "TOTAL,,,,,,,,,4400.00,")
        )
        .is_err());
    }
}

/// Layout: Merrill's holdings download (one row per holding with its COB Date and Account #), from gloomberb's
/// fixtures (MIT).
mod merrill {
    use super::*;
    use slaybudget_core::import::positions::{is_merrill_csv, parse_merrill_csv, Broker};
    const FILE: &str = include_str!("fixtures/positions/merrill.csv");

    #[test]
    fn the_cob_date_the_account_a_bond_by_its_cusip_and_the_bank_deposit_as_cash() {
        assert!(is_merrill_csv(FILE));
        let p = parse_merrill_csv(FILE).unwrap();
        assert_eq!(p.broker, Broker::Merrill);
        assert_eq!(p.as_of, Some(d("2027-02-03")));
        let a = &p.accounts[0];
        assert_eq!(
            (a.name.as_str(), a.number.as_str()),
            ("CMA-Edge", "9XX-12345")
        );
        let rows: Vec<_> = a
            .holdings
            .iter()
            .map(|h| {
                (
                    h.symbol.as_str(),
                    h.kind,
                    h.quantity_micros,
                    h.value_cents,
                    h.cost_cents,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                (
                    "KO",
                    HoldingKind::Ticker,
                    Some(50_000_000),
                    300_000,
                    Some(250_000)
                ),
                (
                    "912828ZZ0",
                    HoldingKind::Fund,
                    Some(1_000_000_000),
                    97_500,
                    Some(100_000)
                ),
                ("", HoldingKind::Cash, None, 125_000, None),
            ]
        );
    }
}

/// Layout: Kraken's Balance Export (fields Currency/Symbol, Wallet, Quantity, Price (USD), Total Value (USD), and a
/// total), per support.kraken.com/articles/balance-export. The exact header text isn't published: matched loosely.
mod kraken {
    use super::*;
    use slaybudget_core::import::positions::{is_kraken_csv, parse_kraken_csv, Broker};
    const FILE: &str = include_str!("fixtures/positions/kraken_balances.csv");

    #[test]
    fn crypto_by_asset_with_its_wallets_merged_fiat_as_cash_and_the_date() {
        assert!(is_kraken_csv(FILE));
        let p = parse_kraken_csv(FILE).unwrap();
        assert_eq!(p.broker, Broker::Kraken);
        assert_eq!(p.as_of, Some(d("2027-02-02")));
        let rows: Vec<_> = p.accounts[0]
            .holdings
            .iter()
            .map(|h| {
                (
                    h.symbol.as_str(),
                    h.description.as_str(),
                    h.kind,
                    h.quantity_micros,
                    h.value_cents,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                ("", "USD", HoldingKind::Cash, None, 25_000),
                (
                    "BTC",
                    "BTC (Spot, Earn)",
                    HoldingKind::Crypto,
                    Some(17_346),
                    156_111
                ),
                (
                    "ETH",
                    "ETH (Spot)",
                    HoldingKind::Crypto,
                    Some(1_500_000),
                    450_000
                ),
            ]
        );
    }

    #[test]
    fn a_total_that_does_not_add_up_stops_the_import() {
        assert!(parse_kraken_csv(&FILE.replace("Total,,,,6311.11", "Total,,,,9999.99")).is_err());
    }
}

/// Layout: Coinbase's transaction history, both header variants ("Price at Transaction" and the older "Spot Price at
/// Transaction"), per BittyTax's parser (github.com/BittyTax/BittyTax, src/bittytax/conv/parsers/coinbase.py).
mod coinbase {
    use super::*;
    use slaybudget_core::import::positions::{is_coinbase_csv, parse_coinbase_csv, Broker};
    const NEW: &str = include_str!("fixtures/positions/coinbase_new.csv");
    const OLD: &str = include_str!("fixtures/positions/coinbase_old.csv");

    #[test]
    fn quantities_from_the_whole_history_valued_at_their_last_price_as_estimates() {
        assert!(is_coinbase_csv(NEW));
        let p = parse_coinbase_csv(NEW).unwrap();
        assert_eq!(p.broker, Broker::Coinbase);
        assert_eq!(p.as_of, Some(d("2027-01-06")));
        let a = &p.accounts[0];
        // BTC: 0.02 − 0.005 − 0.001 = 0.014 at $88,000. ETH: 2 − 1 (converted) + 0.01 = 1.01 at $3,100.
        // USDC: 3000 from the Convert, at $1. SOL: received and sent, 0: left out.
        let rows: Vec<_> = a
            .holdings
            .iter()
            .map(|h| {
                (
                    h.symbol.as_str(),
                    h.kind,
                    h.quantity_micros,
                    h.price_micros,
                    h.value_cents,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                (
                    "BTC",
                    HoldingKind::Crypto,
                    Some(14_000),
                    Some(88_000_000_000),
                    123_200
                ),
                (
                    "ETH",
                    HoldingKind::Crypto,
                    Some(1_010_000),
                    Some(3_100_000_000),
                    313_100
                ),
                (
                    "USDC",
                    HoldingKind::Crypto,
                    Some(3_000_000_000),
                    Some(1_000_000),
                    300_000
                ),
            ]
        );
        assert_eq!(a.holdings[0].description, "BTC · price from Dec 1, 2026");
        assert!(a
            .note
            .as_deref()
            .unwrap()
            .contains("quantities assume this file starts when the account opened"));
    }

    #[test]
    fn the_older_header_reads_the_same_with_positive_sells() {
        assert!(is_coinbase_csv(OLD));
        let p = parse_coinbase_csv(OLD).unwrap();
        let rows: Vec<_> = p.accounts[0]
            .holdings
            .iter()
            .map(|h| (h.symbol.as_str(), h.quantity_micros, h.value_cents))
            .collect();
        assert_eq!(
            rows,
            [
                ("BTC", Some(15_000), 127_500),
                ("XLM", Some(10_000_000), 400)
            ]
        );
        assert_eq!(p.as_of, Some(d("2026-12-15")));
    }
}

/// Edge: Robinhood's account activity (transactions, from a real file's layout, 2026-11-30) is recognized and refused:
/// it can't give holdings, and it must not import as a bank statement.
mod robinhood_activity {
    use super::*;
    use slaybudget_core::db::open_in_memory;
    use slaybudget_core::import::pipeline::StatementFile;
    use slaybudget_core::import::review::{import_with, ImportOptions};

    #[test]
    fn it_is_refused_with_where_to_get_holdings_and_nothing_is_saved() {
        let conn = open_in_memory().unwrap();
        let p = profiles::create(&conn, "Alex", None).unwrap();
        let file = include_str!("fixtures/positions/robinhood_activity.csv");
        let err = import_with(
            &conn,
            p,
            "activity.csv",
            StatementFile::Csv(file),
            None,
            &ImportOptions::default(),
        )
        .unwrap_err()
        .to_string();
        assert!(
            err.contains("This is Robinhood's account activity, not your holdings"),
            "{err}"
        );
        assert!(err.contains("monthly statement"), "{err}");
        let n: i64 = conn
            .query_row("SELECT count(*) FROM transactions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }
}

/// Every fixture is recognized as exactly its own format, bank statements as none.
mod detection_matrix {
    use slaybudget_core::import::pdf::PdfText;
    use slaybudget_core::import::pipeline::StatementFile;
    use slaybudget_core::import::positions::detect;

    fn csv(name: &str) -> String {
        std::fs::read_to_string(format!(
            "{}/tests/fixtures/{name}",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap()
    }

    #[test]
    fn each_file_is_its_own_format_and_statements_are_none() {
        let cases: &[(&str, Option<&str>)] = &[
            ("positions_fidelity.csv", Some("Fidelity positions")),
            ("positions/fidelity_variant.csv", Some("Fidelity positions")),
            ("positions/schwab_individual.csv", Some("Schwab positions")),
            (
                "positions/schwab_all_accounts.csv",
                Some("Schwab positions"),
            ),
            ("positions/vanguard.csv", Some("Vanguard holdings")),
            ("positions/etrade.csv", Some("E*TRADE positions")),
            ("positions/merrill.csv", Some("Merrill holdings")),
            ("positions/kraken_balances.csv", Some("Kraken balances")),
            ("positions/coinbase_new.csv", Some("Coinbase history")),
            ("positions/coinbase_old.csv", Some("Coinbase history")),
            (
                "positions/robinhood_activity.csv",
                Some("Robinhood activity"),
            ),
            ("amex.csv", None),
            ("citi-costco-2025.csv", None),
            ("citi-costco-2026.csv", None),
            ("generic.csv", None),
        ];
        for (name, want) in cases {
            assert_eq!(detect(&StatementFile::Csv(&csv(name))), *want, "{name}");
        }
        assert_eq!(
            detect(&StatementFile::Ofx(&csv("positions.ofx"))),
            Some("OFX holdings")
        );
        assert_eq!(detect(&StatementFile::Ofx(&csv("sample.qfx"))), None);
        let doc: PdfText = serde_json::from_str(&csv("positions_robinhood.json")).unwrap();
        assert_eq!(
            detect(&StatementFile::Pdf {
                doc: &doc,
                hash: "h"
            }),
            Some("Robinhood statement")
        );
    }

    #[test]
    fn an_unknown_csv_says_what_works() {
        use slaybudget_core::db::open_in_memory;
        use slaybudget_core::import::review::{import_with, ImportOptions};
        let conn = open_in_memory().unwrap();
        let p = slaybudget_core::profiles::create(&conn, "Alex", None).unwrap();
        let err = import_with(
            &conn,
            p,
            "x.csv",
            StatementFile::Csv("Name,Color\nA,red\n"),
            None,
            &ImportOptions::default(),
        )
        .unwrap_err()
        .to_string();
        assert!(
            err.contains("Not a statement or holdings file SlayBudget knows"),
            "{err}"
        );
        assert!(err.contains("Schwab"), "{err}");
    }

    #[test]
    fn the_preview_says_the_format_and_carries_coinbase_s_note() {
        use slaybudget_core::db::open_in_memory;
        use slaybudget_core::import::review::{import_with, ImportOptions};
        let conn = open_in_memory().unwrap();
        let p = slaybudget_core::profiles::create(&conn, "Alex", None).unwrap();
        let preview = import_with(
            &conn,
            p,
            "cb.csv",
            StatementFile::Csv(&csv("positions/coinbase_new.csv")),
            None,
            &ImportOptions::default(),
        )
        .unwrap()
        .needs_positions
        .unwrap();
        assert_eq!(preview.format, "Coinbase history");
        assert!(preview.accounts[0]
            .note
            .as_deref()
            .unwrap()
            .contains("last transaction price"));
        let vanguard = import_with(
            &conn,
            p,
            "v.csv",
            StatementFile::Csv(&csv("positions/vanguard.csv")),
            None,
            &ImportOptions::default(),
        )
        .unwrap()
        .needs_positions
        .unwrap();
        assert_eq!(
            (vanguard.format.as_str(), vanguard.as_of),
            ("Vanguard holdings", None)
        );
    }
}

/// The shared fixture: what every CSV format reads as (the memory IPC reads the same files, src/lib/positions-formats.test.ts).
mod shared_formats {
    use slaybudget_core::import::pipeline::StatementFile;
    use slaybudget_core::import::positions::{detect, read};

    pub const FILES: [&str; 9] = [
        "positions/fidelity_variant.csv",
        "positions/schwab_individual.csv",
        "positions/schwab_all_accounts.csv",
        "positions/vanguard.csv",
        "positions/etrade.csv",
        "positions/merrill.csv",
        "positions/kraken_balances.csv",
        "positions/coinbase_new.csv",
        "positions/coinbase_old.csv",
    ];

    pub fn reading() -> serde_json::Value {
        let dir = format!("{}/tests/fixtures", env!("CARGO_MANIFEST_DIR"));
        let all: Vec<serde_json::Value> = FILES
            .iter()
            .map(|f| {
                let text = std::fs::read_to_string(format!("{dir}/{f}")).unwrap();
                let file = StatementFile::Csv(&text);
                let p = read(&file).unwrap().unwrap();
                serde_json::json!({ "file": f, "format": detect(&file), "asOf": p.as_of, "accounts": p.accounts.iter().map(|a| serde_json::json!({
                    "number": a.number, "name": a.name, "note": a.note, "holdings": a.holdings,
                })).collect::<Vec<_>>() })
            })
            .collect();
        serde_json::Value::Array(all)
    }

    #[test]
    fn rust_reads_the_shared_fixture() {
        let path = format!(
            "{}/tests/fixtures/positions_formats.json",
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
