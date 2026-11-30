use chrono::NaiveDate;
use slaybudget_core::import::balance::{from_csv, from_ofx, from_pdf, Balance};
use slaybudget_core::import::pdf::{PdfItem, PdfLine, PdfText};

fn d(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}
fn bal(cents: i64, on: &str) -> Option<Balance> {
    Some(Balance { cents, on: d(on) })
}
fn pdf(lines: &[&str]) -> PdfText {
    PdfText {
        lines: lines
            .iter()
            .enumerate()
            .map(|(i, l)| PdfLine {
                y: 1000 - i as i32 * 10,
                items: vec![PdfItem {
                    x: 0,
                    text: l.to_string(),
                }],
            })
            .collect(),
        filename: "statement.pdf".into(),
        today: d("2026-11-16"),
    }
}

#[test]
fn ofx_ledger_balance_with_its_date() {
    let qfx = include_str!("fixtures/sample.qfx");
    // A card statement: OFX already writes what you owe as negative.
    assert_eq!(from_ofx(qfx), bal(-120000, "2026-06-15"));
}

#[test]
fn ofx_without_a_balance_has_none() {
    let qfx = include_str!("fixtures/sample.qfx");
    let bare = qfx.replace(
        "<LEDGERBAL><BALAMT>-1200.00<DTASOF>20260615</LEDGERBAL>",
        "",
    );
    assert_eq!(from_ofx(&bare), None);
    assert_eq!(
        from_ofx("!Type:Bank\nD01/05/2026\nT-4.50\nPCOFFEE\n^\n"),
        None
    );
}

#[test]
fn csv_balance_column_oldest_first() {
    let csv = "Date,Description,Type,Amount,Current balance,Status\n\
               2026-01-05,COFFEE SHOP,Debit Card,-4.50,995.50,Posted\n\
               2026-01-06,PAYROLL DEPOSIT,Direct Deposit,100.00,1095.50,Posted\n";
    assert_eq!(from_csv(csv), bal(109550, "2026-01-06"));
}

#[test]
fn csv_balance_column_newest_first_takes_the_days_latest_row() {
    // Newest first: on Jan 6 the later row is listed first.
    let csv = "Date,Description,Amount,Balance\n\
               01/06/2026,PAYROLL,100.00,\"1,095.50\"\n\
               01/06/2026,LUNCH,-12.00,995.50\n\
               01/05/2026,COFFEE,-4.50,\"1,007.50\"\n";
    assert_eq!(from_csv(csv), bal(109550, "2026-01-06"));
}

#[test]
fn csv_several_rows_on_the_last_day_oldest_first_takes_the_last() {
    let csv = "Date,Description,Amount,Running Balance\n\
               2026-01-05,COFFEE,-4.50,995.50\n\
               2026-01-06,LUNCH,-12.00,983.50\n\
               2026-01-06,PAYROLL,100.00,1083.50\n";
    assert_eq!(from_csv(csv), bal(108350, "2026-01-06"));
}

#[test]
fn csv_without_a_balance_column_has_none() {
    let csv = "Date,Description,Amount\n2026-01-05,COFFEE,-4.50\n";
    assert_eq!(from_csv(csv), None);
}

#[test]
fn pdf_card_new_balance_is_owed_on_the_closing_date() {
    let doc = pdf(&[
        "Citi Costco Anywhere Visa",
        "Billing Period: 12/10/2025-01/09/2026",
        "New Balance $1,284.10",
        "Payments, Credits and Adjustments",
    ]);
    assert_eq!(from_pdf(&doc), bal(-128410, "2026-01-09"));
}

#[test]
fn pdf_checking_ending_balance_is_held() {
    let doc = pdf(&[
        "Citibank Checking",
        "Statement Period Dec 10 - Jan 9, 2026",
        "Checking Activity",
        "Ending Balance $8,412.77",
    ]);
    assert_eq!(from_pdf(&doc), bal(841277, "2026-01-09"));
}

#[test]
fn pdf_without_a_balance_line_has_none() {
    let doc = pdf(&[
        "Citi Costco Anywhere Visa",
        "Billing Period: 12/10/2025-01/09/2026",
        "Standard Purchases",
    ]);
    assert_eq!(from_pdf(&doc), None);
}
