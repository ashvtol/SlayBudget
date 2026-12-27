# Changelog

All notable changes to SlayBudget are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.27.0] - 2026-12-26
### Added
- **↑ and ↓ move through every list**: Recurrings, Categories, Net worth and Investments open the previous or next row with
  the arrow keys, the details following, as Transactions does. Closed sections are skipped, and the list scrolls just
  enough to show the row (in Transactions too, where the highlight could leave the screen).

## [0.26.1] - 2026-12-26
### Fixed
- **Keys act on the highlighted transaction**: in Transactions, clicking a row and pressing R (reviewed), X (select),
  C (category), Enter or an arrow key now works from that row. Before, the keys worked from the row the arrow keys were
  last on, so R could mark a different transaction reviewed.
- **⌘R only refreshes**: it no longer also flips the highlighted transaction's reviewed state, and ⌘C and ⌘F no longer
  open the category picker or the filters.

## [0.26.0] - 2026-12-06
### Added
- **Merge accounts**: the same card as two accounts (a CSV under one name, its PDFs under another) can be put back
  together. In Settings → Accounts, **⋯ › Merge into** shows what will happen first ("98 are already in Amex Gold and are
  combined, 14 move over"), then combines the transactions both have (keeping your categories, notes and tags), moves
  the rest along with the account's balances, holdings, statement clues and goals, and removes it. One step; ⌘Z undoes
  it.
- **Investment accounts and guessed types**: an account can be an Investment account, and brokerage files make them. An
  account with no type says what it looks like and why, "Looks like a card: it gets card payments ("PAYMENT THANK
  YOU")", from what it holds, its name, or what comes into it, with **Set as Card**; **Set all** takes every guess in
  one undo step. Nothing is set until you click. The database is copied beside itself before this update.

### Fixed
- **A new account isn't growth**: adding an account (importing a brokerage statement, say) no longer reads as a jump in
  net worth. Before an account's first value, the Net worth and Investments charts count it at that first value, drawn
  dashed as an estimate, and the change compares like with like: "Fidelity is new since Oct 31, 2026, so it isn't counted as
  growth." Before, the account counted as $0 until it was added, so the change read +999%.

## [0.25.0] - 2026-12-06
### Fixed
- **Escape keeps your place**: typing in a field (a transaction's notes, a category's name), opening quick search with ⌘K
  and pressing Escape puts you back in that field with the cursor where it was, so the next key isn't lost. The same goes
  for every menu, list and dialog that Escape closes.
- **The Edit menu follows the cursor** (Mac): while you're typing in a field, Undo and Redo say just "Undo" and "Redo",
  since ⌘Z undoes your typing there; anywhere else they still name your last change ("Undo Change Category").

## [0.24.0] - 2026-12-02
### Added
- **Overspending without shame**: a budget gone over says how to cover it and does it in one click, in neutral words
  and color. **Take $80 from Fun** moves budget from the category that can spare the most this month (counting where it
  is heading, so it won't run short later), keeping your total; **Cover from savings** raises this month's budget to the
  spend when none can; and when the category went over in one of the last 2 months too, **Set the budget to $520** (the
  middle of the last 3 months) from now on. **Other ways** lists them all. A note says what changed, with Undo, and
  the Edit menu names the step ("Undo Cover Dining from Fun"). Only budgets change; no money moves.

### Fixed
- **A narrow window**: Transactions, Categories and Recurrings keep their details readable (the list gives way, down
  to its minimum, so the details keep at least 360px); a transaction row lets its category pill, then its account,
  step aside before a merchant's name is cut, in every list; and the Dashboard stacks its cards in one column when two
  wouldn't fit.
- **Monthly spending**: early in the month the "$9 under" pill sits above today's ring instead of over the day labels.
- **Cash flow**: hovering the month still going compares it with the same days a year earlier ("vs $2,342 in Dec 1,
  2025 - Dec 2, 2025"), not the whole month, so 2 days of December no longer read as spending 41% less.

## [0.23.0] - 2026-12-01
### Added
- **Projected month-end**: the Dashboard's Monthly spending says where the month is heading ("On track to end around
  $4,450 · about $237 under budget": green, amber within 5%, red over) and draws it as a dashed estimate to the month's
  end; Cash flow's current month shows it above its bar ("Projected"). Spent so far + bills still due + everyday
  spending at this month's pace from day 7 (the "on pace" card's rule), or your usual month before then (each
  category's middle month, so a trip doesn't make every month look like one).
- **Budget from a pasted list**: Paste a list in Categories (or Get started's "Set budgets") turns lines like "Rent
  1200" or "Car insurance 600 yearly" into budgets, bills and any new categories they need. Every line shows what it
  becomes first; Add saves them as one step, and ⌘Z takes them back.

### Fixed
- A bill's details in a narrow window: each charge keeps its full row (name, R, account, category pill, amount), and
  only when the pane is too narrow does the pill, then the account, step aside, so the amount is never cut off; Key
  metrics' columns no longer run together ("Avg charge").
- A card credit shared by several bills (one "Platinum Digital" credit for the New York Times and the Wall Street
  Journal): each credit now says the bill it pays back by its amount and day, as Recurrings pairs them, instead of every
  credit with that name claiming the first bill linked. A credit with the same amount as a bill's charge within 2 days
  suggests that bill ("Looks like it pays back NYTimes: same amount on Nov 25", Yes), even with only one charge so far,
  and lists it first in the picker. A bill you said isn't paid back isn't suggested again.
- "Pays back a bill" on a credit: with many bills the list ran past the bottom of the window, so the bills below
  couldn't be picked. The list now scrolls inside the popup, with a search box ("walm" finds Walmart+); every popup of
  this kind keeps to the window, and a long form (New recurring) scrolls inside it with Save in reach.

## [0.22.0] - 2026-12-01
### Added
- **Get started and monthly check-in** at the top of the Dashboard: five setup steps that tick themselves ("3 of 5
  done"), then a short check-in on each month's first 7 days (new transactions, last month's Other, bill questions,
  last month, this month's budgets). Each row opens its screen; hide either in a click, and Settings → Notifications
  and reminders turns the check-in off.
- **Plan grades** at the top of Your money habits (Insights): Weak, Fair, Good or Excellent on your savings rate, needs,
  emergency fund (checking and savings over a month of essentials) and how much is categorized, each with why, what the
  next level takes in money, and a link to act on it. The thresholds are in the FAQ.
### Fixed
- A charge waiting on "New price?" is easy to find in Recurrings: its bill's row says **⚠ New price?** in amber, and
  To review lists it with the two prices and opens the bill to answer (it was only asked inside the bill's page).
- The Dashboard's bill count matches Recurrings' To review, including "Do they pay it back?" questions.
- Recurrings' look-alike check in the browser preview groups each bill's charges once instead of once per pair of
  bills (141 ms to 6 ms on the medium benchmark data).
- A bill's history includes the months before its current price: earlier charges with its name, one per period on its
  rhythm, at up to twice or half the price that followed, join the bill and add their price steps (a gym membership
  that changed plans showed only the months since).

## [0.21.0] - 2026-12-01
### Added
- **Copy for AI**: on the Dashboard's Monthly spending card (or "copy" in ⌘K), copies this month so far or last month
  as plain text for any chatbot: totals against the month before, categories against budgets, bills, biggest changes
  and top merchants. The app sends nothing, and the text has no account names, numbers or notes.

## [0.20.0] - 2026-12-01
### Added
- **Hide amounts**: the eye beside Settings in the sidebar, ⌘⇧H (View › Hide Amounts), or Settings → Privacy shows every amount as ••• (totals,
  lists, charts, tips) for sharing your screen or using the app in public. It stays on until you turn it off.

## [0.19.0] - 2026-12-01
### Added
- **Flow** on Insights: switch "Where your money went" between the map and a flow of your income into each group of
  spending (the six biggest, then the rest together as "N more"), with what was left as Saved, or what came from savings when you spent more.
  Pointing shows an amount and its share; a group opens into its categories. Your choice is remembered. Each flow has
  its own color, and it plays in: the income bar fades in and the ribbons fan out from it (at once with Reduce motion).

## [0.18.0] - 2026-12-01
### Changed
- **Insights**: map labels fit their tiles and are never cut off: names are measured in the real font, wrap onto two
  lines when that fits, read sideways in tall, narrow tiles (emoji upright), and a small tile shows its emoji or first
  letter (pointing shows it all); the highlights under the map sit side by side; "What to watch" folds into one line with Choose…; the
  no-spend days tip waits for the first week of the month.
- **Recurrings** has one monthly average (the chart's line is the year table's "Monthly average"), and the next 30
  days say "bills now $2,738 a month" for what your bills cost today; a bill's paid months are filled green, with a key
  (Paid · Upcoming · Missed); questions to merge look-alike bills or link credits sit together in one "To review" box.
- **Categories** says what's left to spend the same way the Dashboard does ("$1,728 left to spend", with the same sum
  and the bills behind it) instead of a different "left of budget"; each category shows what's left beside its budget;
  and the detail shows the month's biggest categories instead of repeating the list.
- **This year against last** (Categories and Recurrings) says "Not enough history to compare" when your history starts
  partway through last year, and averages count only the months you have ("over the last 3 months", "from Nov 1").
- **Cash flow** is clearer: a comparison your history doesn't cover says "Not enough history to compare: it starts
  Nov 1, 2025" instead of a huge percent, and last year's average counts only the months you have; the month in
  progress is drawn lighter and marked "So far"; months read one way ("Jan '26, Feb … Dec '26"), the two-year chart
  names its months, and Spend has a key for its colors.

### Fixed
- A range of months is exactly that many months: on the 1st, "3M" runs from the 2nd three months back, so it holds
  three rents, not four, and a monthly bill no longer looks like it went up.
- Paying a card or moving money is never suggested as a recurring bill (in the browser preview too, as in the app).

## [0.17.0] - 2026-12-01
### Added
- **Every bill in this month's bills**: click the bills amount on Monthly spending to see each one, grouped as paid,
  still due and set aside (for bills that aren't monthly), with its date, amount and each group's subtotal.

### Changed
- **Net worth** looks like Copilot's: the total centered with its change over the range, assets and debts each with
  theirs, the ranges (now with YTD) under the chart, each account, asset and loan with its change (a debt going down
  is green), the daily-prices line under Investments instead of a box, and the first line open on arrival.
- **Monthly spending** on the Dashboard shows how what's left adds up, once: "$4,687 budgeted − $2,912 bills − $47
  spent", then "Bills include $183 set aside for IRS (due Apr) and 1 other." (the bills total was said twice).
- **Investments** looks like Copilot's: the total centered with today's change and the ranges under the chart, the
  day's movers as cards, a list of your investment accounts with each one's change, allocation as one bar per type,
  holdings as a compact list (shares, price and its close, today's change, value and gain), and a holding's page with
  its type, price, today's change, chart and positions.

### Fixed
- A fund known only by its CUSIP is named by its description on Investments, and its page says it keeps the value
  from your file (no "No prices yet").
- A gain or loss under 1% shows a decimal ("-$335 (-0.1%)") instead of "-0%", on Investments and Net worth.
- A holding whose cost one account doesn't know says "Cost unknown in 1 account" instead of a bare dash; a position's
  account name shows in full.
- With daily prices on, a ticker the source doesn't know no longer says to turn daily prices on.
- A page that fails to draw shows "Something went wrong on this page" with a Reload, instead of blanking the app.
- A build tool's dependency (cross-spawn) is updated for a security advisory; the app itself was not affected.

## [0.16.0] - 2026-12-01
### Added
- **Daily prices for your investments** (off until you turn it on, from Net worth or Settings → Privacy). Holdings are
  valued at each day's closing price, with quantities from your latest file: "Prices from Dec 1 close · shares from
  your Nov 30 file", the day's change, each price's date, and the chart following the closes. Coinbase's estimates
  become real prices; money-market funds count as cash. Only ticker symbols are sent, to Yahoo Finance (Kraken for
  crypto), once a day after the close; price requests can reach nothing else, and the app works the same offline.
- **Investments** (⌘9): every investment account on one page. The total with the day's change and a chart from your
  first file ("including money you added or took out"); allocation by type (stocks, ETFs, mutual funds, crypto,
  options, cash) that filters the list; the day's top movers; one row per holding added up across accounts, sorted by
  value, today or gain; and a page per holding with its price over time, each account's part, and what changed since
  your last file (more, fewer, new or sold). Net worth links to it. Nothing new is fetched or sent.

## [0.15.0] - 2026-11-30
### Added
- **Net worth** (⌘8). Every account's balance, from your statement when it says one or set by you once ("I owe" for a
  card), moving with your transactions since and saying where it comes from ("From your Nov 28 statement · + 6
  transactions since"). Add your home, car and other assets, and loans with their rate, payment and payoff date; a loan
  paid by one of your bills goes down with each payment, less its interest (an estimate until you set it again). A
  chart from 1 month to all time, debts as a share of assets, and what you paid down this month. Every change can be
  undone.
- **Investments from your brokerage's files**: Fidelity's positions CSV (several accounts in one file, money-market
  cash, funds without a ticker), Robinhood's monthly statements (holdings and cash at the month's end, and its opening
  value the day before), and OFX/QFX investment downloads. The first file asks which accounts they are; later ones go
  straight in. Net worth shows them under Investments with each holding's value, gain and share, and keeps each file
  as history. No transactions are created and nothing is fetched from the internet.
- **More brokerages and crypto**: holdings CSVs from Schwab (one account or All accounts), Vanguard, E*TRADE and
  Merrill; Kraken's balance export (Spot and Earn wallets added up, fiat as cash) and Coinbase's transaction history
  (quantities from every buy, send, reward and convert, valued at each asset's last price and marked as estimates).
  Fidelity files are read whatever the header's capitals, with options and pending activity. Crypto and options are
  holdings of their own.
- **Import says what each file is** ("Schwab positions · 3 accounts · as of Jan 15"), takes statement and holdings
  reviews one at a time, and has a **What can I import?** list with where to download each file. Robinhood's activity
  CSV is refused with where to get a statement (it used to import as about a hundred tiny transactions); Excel files
  are told to save as CSV; any other CSV it doesn't know is refused with the list of what works.
- **Savings goals**: a target, a date if you like, and progress by hand or from an account ("$6,300 of $15,000 · 42% ·
  $670 a month to reach it by Dec 2027"), with an emergency fund suggested at 6 months of spending.

## [0.14.0] - 2026-11-30
### Added
- **Left to plan.** A Plan block on Categories checks that your budget fits your pay: take-home (suggested from your
  paychecks, or your 3-month average income; saved only when you click) minus budgets, bills no budget covers and what
  you save each month. "$1,403 left to plan", "All planned" in green, or "Over-planned by $97".
- **Months can start on payday.** Settings → Rollovers → **Month starts on** (the 1st to the 28th, suggested from when
  your pay arrives). With the 15th, November runs Nov 15 to Dec 14 for budgets, rollovers, Free to spend, Cash flow,
  budget alerts, the over-budget card and the monthly recap. Transactions, Recurrings and Money habits keep calendar
  months.

## [0.13.1] - 2026-11-30
### Added
- **Payment plans become bills on their own.** A charge that says where it is in a plan ("MONTHLY INSTALLMENTS (8 OF
  12)", "PAYMENT 3 of 4") is saved as a bill the first time it's seen, ending with its last payment ("· 4 left", then
  Ended). A bill you already have takes its end date from such a charge; an end date you set is kept.
- **Each payment plan is its own bill.** A card that writes every plan the same way ("MONTHLY INSTALLMENTS (n OF 12)")
  no longer piles them into one bill: plans are told apart by price and by the count, each with its own first and last
  payment. A bill that already held several keeps the newest (your name and category stay); the older ones become
  their own bills, ended. A bill with a first payment date no longer claims charges from before it. The last payment
  can be a smaller remainder, and a plan you paid ahead (4 OF 24, then 22 OF 24) stays one plan; a plan charged at
  month end ends at a month end.
### Changed
- **Changing a category asks first.** On Transactions, the merchant's other transactions no longer move by themselves:
  "Apply Coffee to other transactions?" lists them behind an ⓘ, all ticked, and they move only when you say (or keep
  Just this one). SlayBudget still remembers the choice for future imports.
- **An amount range when applying a category to others** ("Amount from $0.50 to $1"): only those rows are listed and
  ticked, for a merchant whose prices are different things. **Also file future transactions this way** saves a rule
  for that range: Apple at $0.99 to Productivity and at $21.57 to Insurance are two rules, and future imports follow
  each.
- **Reviewing a statement: a category you set follows right away.** The file's other rows from that merchant show it
  before you import, with a note listing them ("Also in Transfer: 5 other ACH DEPOSIT rows") to untick any or keep
  Only this one. Two categories for one merchant (AppleCare and iCloud from Apple) each go to the rows closest in
  amount.

## [0.13.0] - 2026-11-29
### Added
- **Bills that aren't monthly are spread over the year.** A quarterly, yearly (up to every 4 years) or one-time bill sets
  aside a share each month in Free to spend, instead of taking the whole charge in the month it lands: $600 car
  insurance once a year is $50 a month. A line under Monthly spending says what's set aside ("Bills $430 this month,
  including $50 set aside for Car insurance (due Mar)"); a charge that comes early adds what wasn't set aside yet.
  Recurrings shows each bill's share ("Set aside $50/mo") and about what should be saved by now, and Next 30 days what
  they all set aside each month. Turn it off in Settings → Rollovers to set aside only the bills due this month.
- **One-time bills and payment plans.** A bill can repeat **Once** (a due date, and when to start saving), and any bill
  can end: give it an end date or a number of payments ("· 9 left", then Ended). A bill you add yourself can have its
  first payment date, and with several profiles, whose bill it is. A bill with no charges yet says "Not charged yet".
  Your database is backed up before the update.

## [0.12.2] - 2026-11-29
### Fixed
- **Faster start and imports with a long history.** Checking for double charges (part of every start and import)
  compared every charge with every later one; it now looks only at this month's charges, by merchant. With 20,000
  transactions it took 17 seconds and now takes 0.03.
- **Imports are faster with a long history.** Three database indexes (added on update; nothing else changes): a
  500-row statement into 20,000 transactions took 2.8 seconds and now takes about 0.5.

## [0.12.1] - 2026-11-29
### Added
- **Review before saving.** The first statement for a new account (or one you just picked in "Which account is this?")
  opens a review before anything is saved: new rows with the category each would get, possible duplicates with why,
  rows already imported folded away, and the statement's closing balance. Untick rows to leave them out, set
  categories, then Import, or Cancel and nothing is saved. Several come one at a time, with Import all without review.
  **Review every import** (Settings → Import sources) reviews every statement. Statements found in your folders still
  go straight in.
- **Statement balances:** the closing balance of OFX/QFX/QBO statements, CSVs with a Balance column and the PDF layouts
  SlayBudget reads is saved with each import (for net worth, coming later). Your database is backed up first.
### Changed
- **A bill's price change, clearer:** a tinted "↓ 20%", the new price, and what it was with the difference ("was
  $327.90 · −$64.88"). Pointing at the arrow beside a bill shows the same.
- **"New price?" for a charge you didn't confirm:** when a bill's latest charge is 10% off the one before but still inside
  its range, it asks instead of just saying the price changed. **Yes** makes the bill expect the new price (next
  payment, yearly cost and the next 30 days follow); **No** keeps it as it was and stops asking about that charge.
### Fixed
- **The Import page no longer works the Mac hard while a statement waits.** With "Which account is this?" or a review
  showing, the page redrew itself endlessly (hundreds of times a second), using CPU for nothing.
- **A bill's transactions open with one click from anywhere on the row.** In Recurrings, a click on a transaction's
  category pill did nothing, so it could take several clicks to open one.
- **Changing a category asks about the rows you set yourself.** Your own choices still never move on their own, but
  they're no longer skipped silently: when a merchant's other rows are in a category you set (say, all moved together
  earlier), the change asks "Apply to other transactions?" with them listed and ticked, so one click moves them all.

## [0.11.0] - 2026-11-29
### Added
- **Insight cards.** The Dashboard's Tips card is now **Insights**: the three things most worth your attention this
  month, then your tips. A budget gone over (by $5, or 10% of a small budget) or on pace to (bills count as paid, so
  rent never looks "on pace"), a category already above what it usually costs in a whole month, and two or more video,
  music or cloud storage services. Each card has **Why am I seeing this?** with the numbers and one next step (Review
  budget, Show the transactions, Review in Recurrings). Every money habit tip says why too.
- **What to watch** (Insights): choose the categories "higher than usual" watches and the tags it ignores, or **Stop
  watching** from a card (with Undo).
- **Starter tags:** Trip, One-off, Gift and Reimbursable, each with an example of what it's for, ignored by "higher than
  usual" so a vacation doesn't look like overspending. Added once; delete one and it stays deleted, and a tag you
  already had with the same name is kept.
### Changed
- The top of Insights no longer repeats "budgets over" and "on track to overspend": the cards say it once.

## [0.10.8] - 2026-11-28
### Added
- **Next 30 days on Recurrings.** A bar on each day a bill is due, sized by what it costs and colored green to yellow,
  amber and red by how heavy the day is, with what's due in the next 30 days and what all your bills cost a month and a
  year. Bills due the same day stack, one block each. Pick a day to see its bills and open one. Each bill row shows
  its yearly cost too ("$216 a year"), after any credit, so a bill your card pays back in full costs $0.

## [0.10.7] - 2026-11-28
### Added
- **Search results say which account each came from.** Beside the date, in muted text ("Sep 1, 2025 · Amex Gold").

## [0.10.6] - 2026-11-28
### Added
- **Search by amount.** Type an amount ("42.50", "$42", "1,675") in search or the Transactions search field: exact
  matches come first (a whole dollar matches any cents of it), then amounts close to it (within 10%, at least $1),
  closest first, under "Close to $42.50". Words and an amount work together ("venmo 40"), money in and out both match,
  and a foreign-currency charge matches on its own amount too. A number that matches no amount is searched as a word,
  so "sr 520" still finds the toll.
### Fixed
- **A bill paid around a month's end counts in the month it's for.** Rent due on the 1st and paid on the 31st counts in
  the next month, in Recurrings, Cash flow, Categories, budgets and your money habits, so a month no longer shows two
  rents and the next none. Only bills with a due day, paid within 7 days of it, move; Transactions still show the real
  date, and the detail says "Counts in November: it pays the bill due Nov 1st". Your database is backed up first.

## [0.10.5] - 2026-11-27
### Added
- **Choose exactly which transactions a change takes.** Make recurring lists the charges a new bill would claim behind
  an ⓘ, all ticked: untick any (or Select none) and they stay out of the bill for good. Applying a category to other
  transactions works the same way, with Select all and Select none.
- **Wise, Zelle, PayPal and other payment apps get the same choices as any merchant.** Changing one offers the others
  with the same name, or with names containing what you type ("rent llc"), with nothing ticked, since each payment can
  be for something different.
- **Change several transactions at once, and the others follow if you want.** After setting a category on a selection,
  the other transactions with those names are offered together.
### Fixed
- **A bill that should have been charged by now says "Not seen yet".** Once the statements from its account go past
  its due day (and the few days a charge takes to post) without it, This month marks it in orange, and hovering says
  why. A bill still within those days, or due after your newest statement, says nothing yet.
- **A subscription renamed for a few months and back is suggested for merging.** Hulu billed as "Hulu Santa" most
  months and "HLU*HULUPLUS" in August and September now shows as one subscription to merge, so those months don't look
  missed. Two bills count as one when they take turns (never both in one billing period) and share a name of four
  letters or more ("hulu" in "huluplus"), or the same price on the same day.

## [0.10.4] - 2026-11-26
### Added
- **15 more default categories.** Coffee, Bars & Alcohol, Rent & Mortgage, Utilities, Home & Household, Clothing,
  Fitness, Pets, Kids & Childcare (in a new Family group), Taxes, Interest, Cash & ATM, Loan Payments (a transfer, out of
  spending), Charity and Reimbursements (income). Existing users get the ones they don't already have, once; delete one
  and it stays deleted. The built-in merchant list points at them: Starbucks to Coffee, Planet Fitness to Fitness,
  Petco to Pets, Home Depot to Home & Household, utilities to Utilities, the IRS to Taxes and so on. Transactions you
  already categorized stay where they are.
- **Quicken and QuickBooks files import.** Quicken's QIF files (bank and card, including multi-account exports, split
  transactions and older dates like 1/ 5' 6), QuickBooks Web Connect (.qbo) files, OFX 2 (XML) files, and the CSV
  exports from QuickBooks (bank uploads and Transaction Detail reports) and Quicken (Windows and Mac). Drop them in or
  let a watched folder pick them up; card files are recognized as cards.
### Fixed
- **Credits count against what they paid back, everywhere.** A card's statement credit for a bill (Amex Platinum's
  YouTube or Walmart+ credit) and a refund matched to its purchase are now filed in the charge's category, so
  Subscriptions, Categories, Cash flow, budgets and total spending show what you really spent. Before, credits sat in
  Credits & Refunds, which is left out of totals, so they reduced nothing. A credit you filed yourself (by hand, with a
  rule, or locked) stays where you put it, and your database is backed up before the first move. In Recurrings, this
  month's row shows what the bill cost after its credit ("$0.00", "$14.28 back"); the price arrow still follows the
  charge itself.
- **The app moves to the new day while it stays open.** Left open past midnight or a month's end, Recurrings,
  Categories, Cash flow and the dashboard kept showing the old date; they now follow the clock.
- **Recurrings doesn't call a bill "not seen" when your statements simply end before it.** A bill due after the newest
  statement from its account stays in This month, waiting, and This month says where your statements end so you can
  import newer ones.
- **More banks' CSV files import.** The generic reader knows more names for the amount column ("Transaction Amount",
  "Amt") and reads a Debit/Credit (or DR/CR) column for which way an amount went, so statements like Capital One's,
  where every amount is positive, import with withdrawals as money out.
- **CSV files from 20+ banks and apps import with the right signs and dates.** Tested against the export layouts of
  Chase, Bank of America, Wells Fargo, Capital One, Discover, Apple Card, US Bank, Ally, Navy Federal, Schwab, PNC, TD
  Bank, SoFi, USAA, Chime, Venmo, PayPal, Revolut, Monzo and Wise. The reader now finds the header below any title or
  summary lines, reads files with no header row, knows more column names (Posting Date, Trans. Date, Withdrawals and
  Deposits, PayPal's Net), drops the time from a date and time, reads day/month/year files, and flips cards that list
  purchases as positive (Discover, Apple Card).

## [0.10.3] - 2026-11-25
### Changed
- **Removed the unused visx chart packages.** The charts draw their own SVG, with d3 only for the spending map's layout.
### Added
- **The Categories summary tells the same story.** This month's spending against your budget (left or over) and
  against last month at the same point, a thick ring with the percent of budget spent, and this year against last.
- **A better Recurrings summary.** This month shows what you've paid and what's left, against last month at the same
  point (up in red, down in green), with a thick ring that shows the paid share in green and the percent paid. The
  last 12 months use the same chart as Categories, with the average as its line: months above it are orange, at or
  under it green, this month yellow (the ⓘ explains the colors; click a month for its total). This year sits against
  the same time last year, beside the monthly average and last year's total. All after credits.
### Fixed
- **The budget tag no longer covers this month's bar.** On the Categories and Recurrings charts it sits past the last
  month.

## [0.10.2] - 2026-11-25
### Added
- **Choose what Cash flow counts.** Spend and Income details each have **Choose categories**: untick a category (say
  reimbursements, or money moved from savings) and it leaves the totals, the charts and Net income. Your choice is
  remembered.
- **Every income source, and where spending went.** Income details list each source with who paid it (Paycheck · your
  employer), and Spend details list each category with its top merchants.
### Fixed
- **Cash flow details show the month you click.** Click a month in Spend, Income or Net income's details to see its
  total and categories; click it again to go back to this month. Pointing only highlights the bar.
- **Income details show the average monthly income**, not spend.

## [0.10.1] - 2026-11-25
### Changed
- **Reviewed shows at a glance.** The transaction's button reads **Mark as Reviewed**, and turns green as **Reviewed**
  once it is, like a macOS toggle (no tick).

## [0.10.0] - 2026-11-25
### Added
- **Bills that are paid back.** When a card's statement credit refunds a subscription (a card's Walmart+ credit,
  say), the bill shows each charge with its credit, "Fully credited" or "Partly credited", and what it cost you. It
  stays in Recurrings with a Credited tag and doesn't count toward "left to pay". SlayBudget asks "Do they pay it
  back?" when credits keep matching, and a credit can be linked from its own detail with **Pays back a bill**.
- **Every ⓘ looks like macOS's info symbol**: a thin outlined circle, filled with the accent while its details show.
- **An ⓘ on "Is this … at a new price?"** shows the charge as the statement has it, so you can see who it was to.
- **Shared and partial credits.** One credit can pay back several bills (a card's monthly entertainment credit split
  between two streaming services): each credit counts once, for the nearest charge. A credit that covers part of a
  purchase on the same day (a store credit) shows as "Partly credited". "Do they pay it back?" asks about both, and its ⓘ
  lists each charge beside the credit that matched it.
- **A subscription whose statement name changed is suggested for merging** (HBO Max, then Max): one bill's charges
  end as the other's start, with related names or the same price on the same day. Two bills running at once are
  never suggested.
- **A bill can match several names**, for subscriptions whose statement name changed. Merging bills keeps every name.
- **Compare look-alike bills.** An ⓘ on "look like the same subscription" lays the bills side by side (what each
  matches, amount, frequency, due day, category, charges), with the differences standing out.
- **A bill's charges open in Transactions** when you click them, and show their full date (Sep 30, 2025) on one line.
- **A warning before saving a second copy of a bill** that has the same rule as one you already have.
### Fixed
- **Payment apps match the person, not the app.** "Make recurring" on a Venmo, Zelle or PayPal payment matches who it
  went to ("contains Sam Rivera"), and a payment to someone else is never asked about as the bill's new price.
- **A bill charged off its usual day still gets its tick.** A charge with the bill's name and amount links even away
  from the due day, when that billing period has no other charge (a coffee subscription billed on a different day each month).
  Payment apps (Venmo, Zelle, PayPal) still need the due day, since a payment there can be to anyone.
  Opening the app links charges older rules skipped.
- **Merging a renamed bill no longer invents a price change.** It compared the old bill's last price with the newer
  bill's latest one, so a later upgrade showed up as a change where the name changed; now it compares at the hand-over.
- **A price drop or rise inside a bill's range shows its arrow.** When a bill's latest charge is 10% or more off the
  one before (car insurance going from $120 to $96, say), Recurrings shows ↑ or ↓ and "Price went down" for 30 days.
  A drop's arrow is red.
- **A bill paid this month shows what you paid**, not its usual amount.
- **Opening a transaction from another screen works on the first visit** to Transactions (it showed the newest row).
- **A bill follows its charges' category.** Recategorizing a bill's latest charge moves the bill too, so it no longer
  keeps the category it was first detected with.
- **Copies of one bill make one merge suggestion**, not one for every pair. Merge joins them all; "Not the same"
  stops asking about the whole group.

## [0.9.0] - 2026-11-24
### Added
- **Smart categorization.** Imports use what SlayBudget learned from your own choices and a built-in list of about 900
  common merchants, all on your Mac. Money moved between your own accounts is paired as a transfer. Your history was
  sorted once (with a backup and Undo), and when SlayBudget isn't sure it suggests a category for you to accept,
  reject or change ("Choose another"). Settings → Categorization shows what it learned and can start over.
- **Changing a category fixes the rest of history**, with Undo and "Only this one". For payment apps (Wise, Zelle,
  PayPal) it asks which other payments go there too, since each can be for something different.
- **Set category** for several selected transactions at once.
- **Statement details behind an ⓘ** in lists you choose from and beside each name in Clean up Other, with a × to
  close them.
- **Bills every 2, 3 or 4 years**, for subscriptions bought several years at a time.
- **Import several statements at once.** Statements waiting for an account are grouped by bank and last 4 digits, so
  you answer once per account, with Import all and Skip all.
### Changed
- **Category menus are searchable everywhere.** Typing "S" used to jump to Restaurants because every option started
  with an emoji.
- **No focus ring around text fields and dropdowns.** They show the caret (or their normal look) when focused.
- **"Where your money went"**: tile colours blend evenly with the card, and the hover card stands out on a lighter
  surface.
### Fixed
- **Clean up Other**: "Just this one" now moves the transaction; the offer opens under the row you picked and counts
  only what's left in Other; transfers are left out; it shows what is left when you come back; and the Dashboard's
  Clean up always opens it.
- **⌘K results show their categories** even before you've opened Transactions.
- **The spending map's hover card and the emoji picker are never cut off** at the edge of their panel.

## [0.8.4] - 2026-11-23
### Fixed
- **"Needs category" no longer breaks onto two lines** next to a long transaction name (in search and lists).
### Changed
- **Suggested budget shows your budget now.** A Budget column sits next to the average, and each suggestion says how it
  compares: ↓ lower, ↑ raise (when your budget is below what you can realistically keep to), same, or new. Use these
  budgets changes only the ones that differ and says how many ("2 changed, 1 new").

## [0.8.3] - 2026-11-23
### Fixed
- **No more hard focus box around the search row.** Fields with no box of their own (transaction search, the search
  palette, renaming a tag, a new category's name and budget) now show just the caret while you type.

## [0.8.2] - 2026-11-23
### Fixed
- **Save budget looked greyed out in the Graphite theme.** It had white text on Graphite's white accent; it (and the
  group budget and Rebalance saves) is now a standard Mac button, readable in every theme.

## [0.8.1] - 2026-11-23
### Added
- **Money tip notifications.** When Your money habits has a new tip, one comes back after you hid it, or one turns into
  a warning, it goes to the bell (and a Mac banner, if they're on). Clicking it opens the tips on Insights. More than 3
  at once arrive as one; Settings → Notifications → Money tips turns them off. The first check after updating stays
  quiet.

## [0.8.0] - 2026-11-23
### Added
- **Your money habits** on Insights, below "Where your money went" and based on all your history (the time range at
  the top doesn't change it):
  - **Your money style**: FIRE (Financial Independence, Retire Early) or Soft saving, with a ? that explains both.
    FIRE shows your savings rate, your FI number (25 times a year of spending, and the 3.5% version) and about how many
    years to independence; Soft saving shows whether you're saving 20% and what's guilt-free to spend this month.
  - **Suggested budget**: pick a target savings rate and SlayBudget suggests budgets for your flexible spending (needs
    and bills stay as they are). FIRE trims in proportion, never more than half; Soft saving trims what crept up first.
    Untick any category to leave it out (small ones and Other start out; the header checkbox ticks all or none), adjust
    the amounts (or Cancel), then **Use these budgets**; ⌘Z takes them all back.
  - **Tips**: the 50/30/20 split, an emergency fund target, spending growing faster than income, what subscriptions
    cost a year, small purchases that add up, no-spend days and paying yourself first. Hide a tip and it comes back if
    its numbers change a lot.
- **Tips on the Dashboard**: your savings rate against your goal and the two most useful tips.
- **Essential categories**: mark a category as a need (rent, groceries, bills you can't skip) from its ⋯ menu. Rent,
  groceries, utilities, phone, internet, insurance, fuel and the like start out marked.

### Changed
- **Faster Insights and Dashboard.** Totals that leave out split transactions now look them up once instead of for
  every row, so screens that add up all your history open without a pause.
- **Dashboard:** Next two weeks moves to the left column, under Net this month.
- Insights no longer shows the "recurring charges" card; the subscriptions tip replaces it (and leaves out rent and
  other needs).

## [0.7.0] - 2026-11-23
### Changed
- **New charts everywhere.** Every chart is redrawn in Copilot's style and follows your pointer with no lag:
  - **Cash flow**: move across a chart and the card's header shows that month against the same month last year; the
    month lights up (a brighter green or red) while the others dim, with no tooltip box. **Spend** stacks each month by
    category and lists that month's categories in a small card.
  - **Dashboard**: the monthly spending line turns from green to yellow to orange as you get ahead of your budget's
    pace, with a "$37 over" or "$120 under" pill at today, money and day axes, and a card for any day showing what you'd
    spent and what the budget allowed by then.
  - **Categories**: 24 months as rounded bars (green within budget, orange over), the budget as a stepped line with
    its amount, and months with nothing spent shown as dashes. Point at a month to see it, click to open it.
  - **Insights**: the spending map keeps its tiles, colors and drill-in, with a matching hover card.

### Fixed
- **Rolling numbers no longer jump when they stop.** The digits rolled a few pixels lower than the number's resting
  place, so the whole number hopped once the roll ended.
- **Charts follow your pointer smoothly.** Dragging across any chart (Dashboard, Cash flow, Categories, Insights), the
  tooltip and guide line now stay with the pointer instead of trailing behind and stuttering.

## [0.6.2] - 2026-11-23
### Fixed
- **Mac banners pop up even while SlayBudget is in front.** Before, macOS only put them in Notification Center.

### Added
- Notification settings say what macOS does with SlayBudget's banners (shows them, only in Notification Center,
  blocked, or not asked yet) and how to fix it, with **Allow banners** and **Open System Settings**.
- With banners on, SlayBudget asks macOS once at launch, so the first banner isn't lost.

## [0.6.1] - 2026-11-23
### Added
- **Resizable panes.** Drag the line between a list and its detail (Transactions, Categories, Recurrings) to give
  either side more room. It's remembered per page; double-click to reset, or use the arrow keys.
- **Send a test banner**, at the bottom of Notification settings. If it doesn't show, SlayBudget tells you where to
  allow its banners (with a button to open System Settings > Notifications).
- Notification settings say when quiet hours are holding banners right now.

### Changed
- A recent price change on Recurrings is a green arrow beside the bill's tag, so names are no longer cut short.

## [0.6.0] - 2026-11-22
### Added
- **Subscriptions that change price.** When a bill's merchant charges well above or below its usual amount (an
  upgrade, a downgrade), SlayBudget asks once: "Is this Equinox at a new price?" **Yes, new price** moves the bill to
  the new amount and due day and keeps a price history; **No, a one-off** leaves it alone; **A separate
  subscription** makes it its own bill. The question shows on the charge, on the bill and in the bell, and Recurrings
  shows "Price went up" or "Price went down" for 30 days.
- **Merge look-alike bills.** Two bills for the same subscription can be merged on the Recurrings page (or marked
  "Not the same"). Undoable.
- **Amounts in your currency, offline.** Pick a display currency in Settings > Currency and every amount converts:
  transactions, totals, budgets, charts, recurring bills and notifications, each at the rate of its own month (or the
  latest month, if you prefer). The rates (the European Central Bank's monthly averages for 30 currencies and the
  euro) are built into the app and refreshed with each update: nothing goes online to convert. Your data keeps its
  own currency, so switching back is exact, and a converted transaction shows what it originally was. Rupees group
  the Indian way (₹12,34,567).
- **Budgets in your currency.** Set a budget while showing rupees and your budgets move to rupees, so what you type
  is what you see.
- **Rolling numbers.** When amounts change, their digits roll like a ticker. Turn it off in Settings > Accessibility;
  it's always off with Reduce motion.
- The Import page explains how to keep statements organized: a folder for each account in your watched folder,
  with an example, and a **Set up folders** button. The README has the same guide.

### Changed
- Buttons, checkboxes, radio buttons, menus and text fields now look and feel like macOS: filled push buttons that
  press in, blue checkboxes and radio buttons, pop-up menus with the ↕ badge, a sliding segmented control and a
  soft focus ring.
- Notification settings: "Price went up" is now "Price changes", and also covers a possible new price and drops.

### Fixed
- Opening a notification about a transaction (a paycheck, a large charge) now shows that transaction.
- Editing a bill after its price changed keeps its older charges.

### Removed
- "Update rates", and the online exchange-rate service it used (it had stopped working).

## [0.5.0] - 2026-11-22
### Added
- **Statements land in the right account.** SlayBudget recognizes which account a statement belongs to from the file
  (the last 4 digits, the bank, its columns, or the account folder it's in). When it isn't sure, it asks once, "Which
  account is this?", showing what's in the file and its best guess, or lets you make a new account. It remembers your
  answer. Two cards from the same bank aren't mixed up.
- **Settings > Accounts**: name, bank, type (card, checking, savings), a default tag for everything an account imports
  (and, if you like, what it already has), what each account is recognized by, and a folder for each account in your
  watched folder.
- **Move an import** to another account from Recent imports (rows that account already has are dropped). Undoable.
- **Statements from your folders, automatically**: the watched folder is checked every few minutes (including account
  folders inside it), and optionally your Downloads folder too. The bell tells you what was imported, or which
  statement needs an account. Nothing else in those folders is touched.
- **Windows and Linux builds (untested).** Each release now includes a Windows installer (.exe and .msi) and Linux
  packages (.AppImage and .deb), built automatically from the same code. They haven't been tried on a real Windows or
  Linux machine yet: if something doesn't work, please open an issue. Shortcuts there use Ctrl (Ctrl+Z / Ctrl+Y).

## [0.4.0] - 2026-11-22
### Added
- **Undo and redo.** ⌘Z takes back your last change and ⇧⌘Z puts it back, up to 15 steps: categories (including
  "apply to others"), reviews, notes, tags, splits, deletes, budgets, recurring bills, rules and imports. The Edit menu
  names the step ("Undo Change Category"), and a short note says what was undone. While you're typing, ⌘Z still
  undoes your typing.

### Fixed
- Choosing a category (or a tag) after typing in the search takes one click again. macOS autocorrect no longer pops up
  under search, name and amount fields, where its bubble swallowed the first click.
- Dismissing a notification with × works again. After you'd visited more than one screen, the click closed the panel
  instead and the notification stayed.

## [0.3.0] - 2026-11-22
### Added
- **Possible duplicates.** When an import brings in a row that looks like one you already have but doesn't match
  exactly, it's tagged "Possible duplicate" (amber), marked to review, and explained: the same charge worded
  differently, a tip added later, a card hold replaced by the final charge, or a pending charge that posted up to a
  week later. Rows the new file repeats exactly are never flagged, so weekly habits stay quiet.
  - The import results list them ("3 to check"), and the bell gets one item per import.
  - In a flagged transaction: **Delete this one**, **Delete the other one**, or **Not a duplicate** (that pair is
    never flagged again).
- **Delete transactions**, one or many, from the selection bar or the trash button next to Review.
- **Undo an import** from the new Recent imports list on the Import page. It removes only what that file added, so
  you can import it again.
- A backup of your data is made before every delete or undo (the newest 3 of each are kept).

## [0.2.1] - 2026-11-22
### Changed
- Toggles slide smoothly, the way macOS switches do.

### Removed
- The "Send a test banner" button in notification settings.

## [0.2.0] - 2026-11-22
### Added
- **Notifications.** A bell in the top bar of every screen collects alerts, with an unread count; click one to jump
  straight to it.
  - Upcoming bills (you choose how many days before, and again on the due day) and bills that look missed.
  - Subscription price increases, possible double charges and large transactions.
  - Over budget or on pace to overspend, a monthly recap on the 1st, and a weekly "to review" reminder.
  - Paychecks and refunds arriving, and new versions of SlayBudget.
- **Mac banners** for the same alerts while SlayBudget is open; clicking one opens exactly what it's about. Quiet
  hours hold them overnight, and a burst of alerts arrives as one summary.
- **Notification settings**: turn each kind on or off for the bell and banners, and tune every threshold.

### Changed
- Bill reminders now follow the recurring bills you've saved, instead of guessing from your history.
- Settings switches are now macOS-style slide toggles.

## [0.1.0] - 2026-11-22

The first public release.

### Added
- Import bank and card statements: CSV, PDF and QFX/OFX, with built-in layouts for American Express, Citi credit
  cards and Citi checking, a generic CSV importer, duplicate detection and a watched folder.
- Automatic categorization that learns from your corrections, explicit rules, bank-provided categories, and a
  Clean up Other review.
- Dashboard with free to spend, net income, transactions to review, top categories and upcoming bills.
- Transactions with instant search, filters, splits, refunds, notes, tags, transaction types and statement details.
- Categories with budgets per category or group, per-month overrides, rollovers, rebalancing and 24 months of
  history; click a month to see it, and edit any transaction in a side pane.
- Cash flow, recurring bills and subscriptions with reminders, and an Insights spending map.
- Profiles for household members, four themes, accessibility settings and keyboard shortcuts.
- One-click database backup, and export of categorization rules with nothing that identifies you.
- Automatic update checks that show what's new between your version and the latest one.
