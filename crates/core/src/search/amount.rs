//! An amount typed into a search: "42.50", "$42.50", "42", "1,675". Exact matches come first (to the cent, or any cents
//! of a whole dollar typed without them), then amounts close to it: within 10%, at least $1 either side. Money in and
//! out both match, and a foreign-currency row matches on its own amount as well as the converted one.

use rusqlite::types::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AmountQuery {
    /// What was typed, in cents.
    pub target: i64,
    /// Exact: these cents, or a whole dollar's 0–99 cents.
    pub exact_lo: i64,
    pub exact_hi: i64,
    /// Close: the exact range widened by 10% of the target (at least 100 cents) each side.
    pub near_lo: i64,
    pub near_hi: i64,
}

/// The integer part: digits, or thousands grouped by commas ("1,675").
fn whole_part(s: &str) -> Option<i64> {
    if s.is_empty() {
        return None;
    }
    if s.contains(',') {
        let groups: Vec<&str> = s.split(',').collect();
        let first_ok = (1..=3).contains(&groups[0].len());
        let rest_ok = groups[1..].iter().all(|g| g.len() == 3);
        if !first_ok || !rest_ok {
            return None;
        }
    }
    let digits: String = s.chars().filter(|c| *c != ',').collect();
    if !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

/// Read one word as an amount, or `None` when it isn't one.
pub fn parse_amount(word: &str) -> Option<AmountQuery> {
    let s = word.trim();
    let s = s.strip_prefix('-').unwrap_or(s);
    let s = s.strip_prefix('$').unwrap_or(s);
    let s = s.strip_prefix('-').unwrap_or(s);
    let (whole, frac) = match s.split_once('.') {
        Some((w, f)) => (w, Some(f)),
        None => (s, None),
    };
    let dollars = whole_part(whole)?;
    let cents = match frac {
        None => 0,
        Some(f) if (1..=2).contains(&f.len()) && f.chars().all(|c| c.is_ascii_digit()) => {
            let n: i64 = f.parse().ok()?;
            if f.len() == 1 {
                n * 10
            } else {
                n
            }
        }
        Some(_) => return None,
    };
    let target = dollars.checked_mul(100)?.checked_add(cents)?;
    if target == 0 {
        return None;
    }
    let (exact_lo, exact_hi) = if frac.is_none() {
        (target, target + 99)
    } else {
        (target, target)
    };
    let band = (target / 10).max(100);
    Some(AmountQuery {
        target,
        exact_lo,
        exact_hi,
        near_lo: (exact_lo - band).max(0),
        near_hi: exact_hi + band,
    })
}

/// The first word that reads as an amount, and the other words.
pub fn split_amount(text: &str) -> (Option<AmountQuery>, String) {
    let mut amount = None;
    let mut rest = Vec::new();
    for w in text.split_whitespace() {
        match (amount, parse_amount(w)) {
            (None, Some(a)) => amount = Some(a),
            _ => rest.push(w),
        }
    }
    (amount, rest.join(" "))
}

impl AmountQuery {
    /// SQL for a transactions row (alias `t`): a condition (close or exact) and the order (exact first, newest first
    /// among them; then the closest), with their arguments in order.
    pub fn sql(&self, t: &str) -> (String, Vec<Value>, String, Vec<Value>) {
        let own = format!("abs({t}.amount_cents)");
        let shown = format!("abs(display_cents({t}.amount_cents, {t}.currency, {t}.posted_on))");
        let between = |v: &str| format!("({v} BETWEEN ? AND ?)");
        let condition = format!("({} OR {})", between(&own), between(&shown));
        let near = vec![
            Value::from(self.near_lo),
            Value::from(self.near_hi),
            Value::from(self.near_lo),
            Value::from(self.near_hi),
        ];
        // Distance from the exact range, the nearer of the two amounts.
        let off = |v: &str| format!("max(? - {v}, {v} - ?, 0)");
        let order = format!(
            "CASE WHEN {} OR {} THEN 0 ELSE 1 END,
             CASE WHEN {} OR {} THEN 0 ELSE min({}, {}) END",
            between(&own),
            between(&shown),
            between(&own),
            between(&shown),
            off(&own),
            off(&shown)
        );
        let e = || vec![Value::from(self.exact_lo), Value::from(self.exact_hi)];
        let mut order_args = Vec::new();
        for _ in 0..4 {
            order_args.extend(e());
        }
        order_args.extend(e());
        order_args.extend(e());
        (condition, near, order, order_args)
    }
}
