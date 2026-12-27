<div align="center">

# SlayBudget

### The free, private, local-first budgeting app for Mac

Import your bank statements, let SlayBudget categorize every transaction, and see exactly where your money goes.<br>
**No subscription. No bank login. No cloud.** Your financial data never leaves your Mac.

[![License: MIT](https://img.shields.io/badge/license-MIT-3b82f6.svg)](LICENSE)
[![Platform: macOS](https://img.shields.io/badge/platform-macOS-111827?logo=apple&logoColor=white)](#install) [![Windows and Linux: untested](https://img.shields.io/badge/Windows%20%7C%20Linux-untested-6b7280)](#windows-and-linux-untested)
[![Built with Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-core-b7410e?logo=rust&logoColor=white)](crates/core)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](src)
[![GitHub stars](https://img.shields.io/github/stars/ashvtol/SlayBudget?style=social)](https://github.com/ashvtol/SlayBudget/stargazers)

**[⬇️ Download for Mac](https://github.com/ashvtol/SlayBudget/releases/latest)** · [Website](https://ashvtol.github.io/SlayBudget/) · [Windows and Linux (untested)](#windows-and-linux-untested)<br><br>[Features](#features) · [Screenshots](#screenshots) · [Why local-first](#why-local-first) · [Install](#install) · [FAQ](#faq) · [Changelog](CHANGELOG.md) · [Contributing](#contributing)

<br>

<img alt="A 30-second tour of SlayBudget on sample data: the dashboard, searching for Netflix as you type, transactions sorted into categories, recurring bills with what's due next, the spending map, cash flow, net worth and budgets" src="docs/screenshots/tour.gif" width="100%">

</div>

---

## Why SlayBudget?

Most budgeting apps want a monthly fee, your bank password and a copy of every transaction on their servers.
SlayBudget gives you the polish of a premium personal finance app as an **open-source, offline Mac app**:

- 💸 **Free forever**: MIT licensed, no trial, no paywall, nothing to cancel.
- 🔒 **Private by design**: one SQLite file on your Mac. No account, no telemetry, no third-party data aggregator.
- ⚡ **Fast and native**: a Rust core and a Tauri app (not Electron). Every screen answers in well under a second.
- 🧠 **Learns how you categorize**: correct a transaction once and the rest of that merchant follows, history
  included. A small classifier on your Mac learns from every choice and says why it picked a category.
- 🔔 **Tells you what matters**: bills coming up or missed, price increases, double charges and budgets running over,
  in an in-app bell and Mac banners that open exactly what they're about.
- 🎨 **Beautiful**: four themes, crisp charts, keyboard shortcuts and accessibility settings.

If you've been looking for a **Copilot Money alternative, a YNAB alternative or a Mint replacement** that keeps your data
on your own computer, this is it.

## Features

| Feature | What it does |
|---|---|
| 📥 **Statement import** | CSV, PDF, QFX/OFX, QuickBooks Web Connect (QBO) and Quicken (QIF). Built-in layouts for American Express, Citi credit cards and Citi checking, plus a generic CSV importer that reads most banks' layouts: signed amounts, separate Debit and Credit (or Withdrawal and Deposit) columns, an amount with a Debit/Credit column, cards that list purchases as positive, files with no header row or summary lines on top, dates with a time, and day-first dates. Tested against the export layouts of 20+ banks and apps. Exact repeats are skipped. The first statement for a new account is **reviewed before anything is saved**: every row with the category it would get, rows already imported folded away, possible duplicates with the reason, and the statement's closing balance; untick rows, set categories, then Import (or Cancel and nothing is saved). Turn on **Review every import** to review every statement. Drop files in, or let SlayBudget pick up statements from a watched folder or, if you like, your Downloads folder. |
| 🧭 **Statements land in the right account** | SlayBudget works out which account a statement belongs to from the file itself (the account's last 4 digits, the bank, its columns, or the account folder it's in). When it isn't sure, it asks once ("Which account is this?") with its best guess first, and remembers your answer. Drop in 50 statements and it asks once per card, not once per file ("Which account is Chase ending 7781?" for all 12 Chase statements), with **Import all** and **Skip all** for the lot. Two cards from the same bank never get mixed up. Each account can have a default tag (say "Business"), and an import that went to the wrong account can be moved. |
| 🏷️ **Account types, guessed for you** | Each account is a Card, Checking, Savings or Investment account, which decides how its CSVs are read and whether a payment to it is a transfer. An account without a type says what it looks like and why ("Looks like a card: it gets card payments ("PAYMENT THANK YOU")") with **Set as Card**, from what it holds, its name, or what comes into it (card payments, your pay); **Set all** takes every guess in one step. Nothing is set until you click, and brokerage files make investment accounts. |
| 🔗 **Merge accounts** | The same card twice (a CSV under one name, its PDFs under another)? In Settings → Accounts, **⋯ › Merge into** folds one account into the other: transactions both have are combined (your categories, notes and tags kept), the rest move over, and so do its balances, holdings, statement clues and goals, so the next statement still lands in the right place. You see what will happen before anything changes, and ⌘Z undoes it. |
| 🏷️ **Smart categorization** | Learns from every category you choose, on your Mac (nothing is sent anywhere). Change one transaction and you're asked about the merchant's other ones first: they're listed behind an ⓘ, all ticked, and move only when you choose (or keep **Just this one**). An amount range narrows them, for a merchant whose prices are different things (Apple's $0.99 iCloud and $21.57 AppleCare), and **Also file future transactions this way** saves a rule for that range, so each price keeps its own category on future imports. A built-in list of about 900 common merchants helps from day one; cryptic descriptions ("TST* JOES", "SQ *BLUE BTL") are matched by their letters and words. When it's sure it sets the category and says why ("Like 6 others you put in Coffee"); otherwise it suggests one for you to accept, reject or swap for another, alone or all at once. Select several transactions to give them one category together. Money moved between your own accounts (checking to savings, paying the card) is paired and counted as a transfer, not spending. Gas stations and payment apps (Wise, Zelle, PayPal) are only ever suggested; changing one offers the others with the same name, or with names containing what you type ("rent llc"), with nothing ticked. Change several at once and the others with those names are offered together. Every offer lists the matching transactions behind an ⓘ, with Select all and Select none. Your rules and bank categories still apply, and Clean up "Other" works in bulk. |
| 🎯 **Budgets** | Monthly budgets per category or group, per-month overrides, rollovers, and one-click rebalancing. |
| 📊 **Dashboard** | Free to spend this month (with bills set aside, and bills that aren't monthly spread over the year, so a yearly bill sets aside a share each month instead of sinking the month it lands), net income, transactions to review, top categories, upcoming bills, and **Insights**: your savings rate against your goal and the three things most worth your attention, like a budget gone over, a category higher than usual or two services doing the same job, each with **Why am I seeing this?** and one next step. A budget gone over says how to cover it, in neutral words, and does it in one click: **Take $80 from Fun** (a budget that can spare it this month), **Cover from savings**, or, when it's gone over before in the last 3 months, **Set the budget to $520** (what it usually costs); **Other ways** lists them all, and Undo takes it back. The spending line turns from green to yellow to orange as you get ahead of your budget's pace; point at any day to see what you'd spent and what the budget allowed by then. |
| 🗂️ **Categories** | A summary of this month against your budget and last month, and this year against last. **Plan** the month from your pay: your take-home (suggested from your paychecks) minus budgets, bills no budget covers and what you save is **Left to plan**, "All planned" in green at $0 and "Over-planned" in orange when the plan spends more than you earn. 24 months of spending against budget, green within it and orange over. Point at a month to see it, click to open it, then open and edit any transaction in place. Months can start on payday (**Month starts on** the 15th: November runs Nov 15 to Dec 14) for budgets, Cash flow and Free to spend. |
| 💵 **Cash flow** | Income, spending and net for this month, the last 4 weeks, 3 or 12 months, or year to date, compared with the previous period or year. Move across a chart and the card shows that month against the same month last year; Spend lists that month's categories. In the details, click any month of the last two years to see each category with its top merchants, or each income source with who paid it, and choose which categories count. |
| 🏦 **Net worth** | Where you stand: every account's balance (from your statement when it says one, or set by you once) moving with your transactions since ("From your Nov 28 statement · + 6 transactions since"), your **investments and crypto** from your brokerage's and exchange's files (Fidelity, Schwab, Vanguard, E*TRADE and Merrill holdings CSVs, Robinhood's monthly statements, Kraken balances, Coinbase history, or any OFX/QFX download: each holding with its value and gain, as of the file's date, or at each day's closing price if you turn on **daily prices**), your home, car and other assets, and your loans with their payoff date. A loan paid by one of your bills goes down with each payment, less its interest (an estimate until you set it again). A chart over 1 month to all time (an account you add later is counted at its first value before then, dashed as an estimate, so adding it never reads as growth), debts as a share of assets, what you paid down this month, and **savings goals** ("$6,300 of $15,000 · 42% · $670 a month to reach it by Dec 2027", with an emergency fund suggested at 6 months of spending). Every change can be undone. |
| 📈 **Investments** | Everything you hold, across every brokerage and exchange, on one page (⌘9): the total with the day's change (with daily prices on) and a chart from your first file, what it's made of (stocks, ETFs, mutual funds, crypto, options, cash; click one to see just those), the day's biggest movers, and one row per holding added up across accounts ("VOO · 2 accounts") with its price and date, value, gain and share. Open a holding for its price over time, each account's part, and what changed since your last file ("Fidelity: +2 shares since your Oct 31 file", new or sold). A change over a range includes money you added or took out, and says so. |
| 🔁 **Recurring bills and subscriptions** | Detected automatically, with due dates, reminders, amount ranges and pause or archive. The summary shows this month against last, a 12-month trend, and this year against last. **Next 30 days** shows which days bills are due and what they add up to (green to red by how heavy the day is; bills due the same day stack), with what all your bills cost a month and a year, and each bill shows its own yearly cost (after any credit). Bills can repeat weekly up to every 4 years, for subscriptions bought 2, 3 or 4 years at a time, or **once** (a tax payment, a deposit), and a bill can **end** (a laptop in 12 payments: "· 9 left", then Ended). A payment plan that says where it is on your statement ("MONTHLY INSTALLMENTS (8 OF 12)") becomes a bill on its own, ending with its last payment, and each plan is its own bill even when the card writes every plan the same way (told apart by price and by the count). A bill that isn't monthly shows what it sets aside each month ("Set aside $50/mo") and about what should be saved toward it by now, and Next 30 days adds what they all set aside each month. When a subscription changes price (up or down), SlayBudget asks once, "Is this Equinox at a new price?", and the bill follows the new price with a price history. Charges from before you had the bill, at an older price (the plan you were on before), join it with their price steps when they keep its rhythm. Two bills that look like the same subscription are suggested for merging, including one whose statement name changed (HBO Max, then Max), with an ⓘ to compare them side by side. A bill that's paid back by a card's statement credit (Walmart+ refunded by Amex, say) shows each charge with its credit, "Fully credited" or "Partly credited", and what it actually cost you (this month's row reads "$0.00, $14.28 back"; the price arrow still follows the charge). Each credit, and each refund matched to its purchase, is filed in the charge's category, so Categories, Cash flow and budgets count what you really spent. SlayBudget finds those credits and asks "Do they pay it back?", even when one credit is shared by several bills. Make recurring lists the charges it would claim behind an ⓘ; untick any to leave them out. A bill renamed on your statement for a few months and back (Hulu as "HLU*HULUPLUS") is suggested for merging, and a bill your statements show should have been charged by now says "Not seen yet". A bill paid a few days before or after the month it's for (rent on the 31st) counts in that month everywhere. Charges join their bill even off the usual day, a price drop or rise shows an arrow, payment apps (Venmo, Zelle) match the person paid, and a bill follows its charges' category. |
| 📈 **Projected month-end** | The Dashboard's Monthly spending says where the month is heading, "On track to end around $4,450 · about $237 under budget", and draws it as a dashed line to the month's end; Cash flow's current month shows it as "Projected" above its bar. It's an estimate: what you've spent, the bills still due, and your everyday spending at this month's pace, or in the month's first week your usual month (each category's middle month, so a trip doesn't count as usual). |
| 🤖 **Copy for AI** | **Copy for AI** at the bottom of the Dashboard's Monthly spending card (or type "copy" in ⌘K) puts this month so far, or last month, on your clipboard as plain text: income, spending and net against the month before, each category against its budget, bills, the biggest changes and top merchants. Paste it into ChatGPT, Claude or any chatbot and ask where to cut back. SlayBudget sends nothing; no account names, numbers or notes are in the text. |
| ✅ **Get started and monthly check-in** | A short list at the top of the Dashboard. **Get started** (import a statement, check your categories, set budgets, confirm your bills, add your account balances) shows "3 of 5 done", and each step ticks itself when the app sees it's done. Then, for each month's first 7 days, a **check-in**: review new transactions, clean up last month's Other, answer bill questions, look back at last month and check this month's budgets. Every row opens the screen where you do it. Hide either one in a click; Settings → Notifications and reminders turns the check-in off or brings Get started back. |
| 📋 **Budget from a pasted list** | **Paste a list** in Categories (or Get started's "Set budgets") turns lines like "Rent 1200", "Groceries 450/mo" or "Car insurance 600 yearly" into budgets and bills. Each line shows what it becomes before anything is saved: your category, a close match (Pet → Pets), or a new category in a group it suggests; a bill for anything not monthly, a bill you already have, or a known subscription. Change or untick any line, then Add saves them all as one step that ⌘Z takes back. Plain text matching on your Mac, no AI. |
| 🙈 **Hide amounts** | One click on the eye beside Settings (bottom of the sidebar), or ⌘⇧H (also View › Hide Amounts), shows every amount as ••• for sharing your screen or using the app in public. It stays on until you turn it off (also in Settings → Privacy). |
| 🗺️ **Insights** | An interactive spending map for any time range: drill from category to merchant and see what grew. Or switch it to **Flow**: your income flowing into each group of spending, with what was left as **Saved** (or what came from savings), and a group opening into its categories. Below it, Your money habits looks at all your history (see the next row). |
| 🔥 **Your money habits** | Pick a money style, **FIRE** (Financial Independence, Retire Early) or **Soft saving**, and see your savings rate, your FI number (25 times a year of spending) and roughly how many years to independence, worked out from all your history. **Plan grades** come first: Weak, Fair, Good or Excellent on your savings rate, needs (share of income), emergency fund (months of essentials your checking and savings cover) and how much of your spending is categorized, each with why and what the next level takes in money, and a link to act on it. A suggested budget, next to the budgets you have now (↓ lower, ↑ raise), trims flexible spending toward a savings target you choose (needs and bills stay as they are, and you can leave any category out, or all of them, with the header checkbox); apply it in one click and ⌘Z takes it back. **Insight cards** come first: a budget gone over (by at least $5, or 10% of a small budget) or on pace to (bills count as paid, only everyday spending is projected), a category already above what it usually costs in a whole month (the middle of your last 6 months), and two or more video, music or cloud storage services. Each says why, with the numbers, and offers one next step. **What to watch** picks the categories it watches and the tags it ignores; Trip, One-off, Gift and Reimbursable come ready, ignored, so a vacation doesn't look like overspending. Tips cover the 50/30/20 split, an emergency fund target, spending that grew faster than income, what subscriptions cost a year, small purchases that add up, no-spend days and paying yourself first. Hide any tip; it comes back if its numbers change a lot. Mark categories as Essential to tell needs from wants. Rules of thumb, not financial advice. |
| ↔️ **Resizable panes** | Drag the line between a list and its detail to make either side wider (Transactions, Categories, Recurrings). SlayBudget remembers it per page; double-click puts it back. |
| 🔎 **Transactions** | Instant search, including by amount (type "42.50": exact matches first, then those close to it; "venmo 40" mixes words and an amount), filters (category, tag, account, type, amount, date), splits, refunds, notes, tags, transfers and the original statement details. |
| 👯 **Possible duplicates** | Overlapping statements (a mid-month download, then the full statement; or the CSV, then the PDF) can carry the same purchase in a slightly different form. SlayBudget flags those on import: the same charge worded differently, a tip added after the fact, a card hold replaced by the final charge, or a pending charge that posted days later. Each one gets an amber "Possible duplicate" tag and a plain explanation. Delete either one, or mark it "Not a duplicate" and it never comes back. Nothing is ever removed for you. |
| 💱 **Your currency, offline** | Show every amount in your currency (30+ to choose from): transactions, totals, budgets, charts and bills, each converted at its own month's rate. The European Central Bank's rates are built into the app, so nothing goes online to convert, and your data keeps its original currency. Changing numbers roll like a ticker. |
| ↩️ **Undo and redo** | ⌘Z takes back your last change and ⇧⌘Z puts it back, 15 steps deep, like any Mac app: a category (and the history that moved with it), a delete (with its splits and tags), a budget, an import. The Edit menu names the step ("Undo Change Category"). |
| 🗑️ **Delete and undo imports** | Delete any transactions (one or many), or undo a whole import from Recent imports. Both ask first and back up your data before changing anything. |
| 🔔 **Notifications** | A bell in every screen's top bar, plus Mac banners: upcoming and missed bills, subscription price changes, possible double charges, large transactions, budgets over or on pace to overspend, a monthly recap, a weekly review reminder, paychecks or refunds arriving, and new money tips. Click one to jump straight to it. Quiet hours, and every threshold is yours to tune. |
| ⬆️ **Automatic updates** | Signed updates from GitHub. SlayBudget shows what's new since your version and installs only when you click. |
| 👨‍👩‍👧 **Profiles** | Keep household members' accounts separate, or view everything combined. |
| 🛡️ **Your data, your rules** | One-click database backup, and a rules export that leaves out anything identifying you. |
| ♿ **Accessible** | Light, dark and system themes, reduced motion, signed amounts and full keyboard navigation: ↑ and ↓ move through every list. |

## Screenshots

> Every screenshot uses the built-in sample data. No real financial data is shown.

### Dashboard: what's left to spend, what to review and how the month is going
<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/dashboard-light.png">
  <img alt="SlayBudget dashboard: money left to spend this month, transactions to review, net income, Insights with the savings rate, two budgets gone over and Restaurants higher than usual, and top categories against budget" src="docs/screenshots/dashboard.png" width="100%">
</picture>

### Transactions: search, review and edit in one place
![SlayBudget transactions list with category pills, review dots and a transaction detail pane showing category, account, type, notes, tags and statement details](docs/screenshots/transactions.png)

### Categories: budgets against 24 months of history
![SlayBudget Categories: what's left to spend (the same as the Dashboard) and how it adds up, this year against last when your history covers it, each category's spent, budget and left, and the biggest categories this month beside a 24-month budget history](docs/screenshots/categories.png)

### Edit any transaction without leaving the page
![SlayBudget category detail with a side pane for editing a restaurant transaction](docs/screenshots/transaction-pane.png)

<table>
<tr>
<td width="50%">

**Notifications: the bell**
![SlayBudget notification bell listing an update, a missed bill, transactions to review, budgets over and a paycheck](docs/screenshots/notifications.png)

</td>
<td width="50%">

**Tune every alert**
![SlayBudget notification settings with macOS-style toggles for the bell and Mac banners, quiet hours and thresholds](docs/screenshots/notification-settings.png)

</td>
</tr>
<tr>
<td width="50%">

**Cash flow**
![SlayBudget cash flow with net income, spending (with its key) and income charts by month, this month marked So far](docs/screenshots/cash-flow.png)

</td>
<td width="50%">

**Recurring bills and subscriptions**
![SlayBudget Recurrings with a summary of what bills cost this month (98% paid, against October), the last 12 months against their average, this year against last, suggestions to merge a renamed subscription and link a card credit, and the next 30 days with what is due, a month and a year](docs/screenshots/recurrings.png)

</td>
</tr>
<tr>
<td width="50%">

**Insights: where your money went**
![SlayBudget spending map treemap by category and merchant with insights](docs/screenshots/insights.png)

</td>
<td width="50%">

**Daylight theme**
![SlayBudget categories view in the light theme](docs/screenshots/categories-light.png)

</td>
</tr>
</table>

<table>
<tr>
<td width="50%">

**Possible duplicates: why, and what to do**
![SlayBudget transaction detail with an amber Possible duplicate box explaining it matches another charge on the same day, with Delete this one, Delete the other one and Not a duplicate](docs/screenshots/possible-duplicate.png)

</td>
<td width="50%">

**Recent imports, each one undoable**
![SlayBudget import page listing recent statement imports with the account, date, rows added and an Undo button](docs/screenshots/recent-imports.png)

</td>
</tr>
</table>

### A subscription changed price? Asked once
![SlayBudget Recurrings page with Equinox selected, asking "Is this Equinox at a new price? It was $55.00, this is $89.00 (+62%)" with Yes, new price, No, a one-off and A separate subscription](docs/screenshots/price-change.png)

### Subscriptions paid back by a card credit
![SlayBudget Recurrings page with Walmart+ selected: Fully credited, a Paid back by Amex Walmart+ Credit rule, Key metrics with Credited and Cost you columns at $0.00, and each charge followed by its credit two days later](docs/screenshots/paid-back.png)

**SlayBudget finds the credits and asks first; the ⓘ shows each charge beside its credit**
![SlayBudget asking "Credits from Amex Walmart+ Credit match 14 Walmart+ charges. Do they pay it back?" with the matching charges and credits listed by date, each marked Full](docs/screenshots/paid-back-ask.png)

### A subscription renamed on your statement? Suggested for merging
![SlayBudget suggesting "HBO Max and Max look like the same subscription. Merge them?" with the two bills compared side by side: the same amount, frequency, due day and category, one ending in May and the other starting after](docs/screenshots/renamed-merge.png)

### Search by amount: exact first, then close
![SlayBudget search for 40: a $40.00 Wise transfer, then $40.11 and $40.52 (any cents of a whole dollar), then a Close to $40.00 section with $39.81, $41.19 and $41.23](docs/screenshots/search-amount.png)

### Make recurring: see every charge it would claim
![SlayBudget New recurring dialog for Petco, matching 16 transactions behind an ⓘ with Select all and Select none, one of them unticked to leave it out of the bill](docs/screenshots/make-recurring.png)

### Payment apps: choose exactly which ones move
![SlayBudget applying Restaurants to other transactions after a Wise transfer to Sam Rivera: All named Wise Us Inc, or Names containing "sam rivera", with the matching transfer listed and nothing ticked until you choose](docs/screenshots/apply-to-others.png)

### Your money habits: FIRE or Soft saving, a suggested budget and tips
![SlayBudget Insights showing Your money habits: the FIRE style with a 50% savings rate, an FI number and about 17 years to independence, a suggested budget trimming flexible categories toward a 60% target, and tips about an emergency fund, subscriptions, a coffee habit and no-spend days](docs/screenshots/money-habits.png)

### Insight cards: what needs attention, why, and one next step
![SlayBudget Insights cards: Groceries is $48 over this month with Set the budget to $380 and its why open (the budget, what's spent, the last 3 months and the middle one), three video streaming services, an emergency fund target, what subscriptions cost a year, Blue Bottle adding up and the 50/30/20 split](docs/screenshots/insight-cards.png)

### Over a budget? Covered in one click
![The Dashboard's Insights card: Groceries is $48 over this month, it has gone over 3 of the last 3 months and usually costs about $380, with Set the budget to $380 and the Other ways menu open: take it from Restaurants, Shopping, Entertainment, Rideshare or Pet (each with what it can spare), Cover from savings, and Review budget](docs/screenshots/cover-overspend.png)

### Suggested categories: why, and one click to accept
![SlayBudget Transactions filtered to Suggested category, with Accept all, and a Marinara Pizza charge that needs a category showing the suggestion Restaurants, "Like 40 others you put in Restaurants", with Reject and Accept](docs/screenshots/suggested-categories.png)

### Which account is this? Asked once, then remembered
![SlayBudget import page asking which account a Chase statement belongs to, showing its dates, first transactions and Chase ending 7781, with existing accounts or a new account with bank, type and default tag](docs/screenshots/which-account.png)

### Four themes: Navy, Daylight, Aurora and Graphite
![SlayBudget dashboard in the Navy, Daylight, Aurora and Graphite themes](docs/screenshots/themes.png)

## Why local-first?

| | SlayBudget | Typical budgeting apps |
|---|:---:|:---:|
| Price | **Free (MIT)** | Paid subscription |
| Where your transactions live | **On your Mac** | Their cloud |
| Needs your bank login | **No**: you import statements | Usually, through an aggregator |
| Works offline | **Yes** | No |
| Open source | **Yes** | No |
| Export and back up everything | **One click** | Varies |

SlayBudget reads the statements you download yourself and never sends them anywhere. You own the data, it works on a
plane, and there's nothing to cancel.

## Install

**[⬇️ Download the latest SlayBudget for Mac](https://github.com/ashvtol/SlayBudget/releases/latest)** (a universal DMG
for Apple Silicon and Intel, macOS 13 or later).

1. Open the DMG and drag **SlayBudget** to **Applications**.
2. The first time, right-click SlayBudget in Applications and choose **Open** (or go to System Settings > Privacy &
   Security > **Open Anyway**). SlayBudget isn't notarized by Apple yet, so macOS asks once.
3. If macOS says the app "is damaged", run this once in Terminal, then open it again:
   ```sh
   xattr -dr com.apple.quarantine /Applications/SlayBudget.app
   ```

**Updates are automatic.** SlayBudget checks for new versions when it opens and every 6 hours, shows you what's new
since your version, and installs only when you click. See the [changelog](CHANGELOG.md).

### Windows and Linux (untested)

Every release also builds SlayBudget for Windows and Linux, from the same code. **These builds haven't been tested on a
real Windows or Linux machine yet**, so expect rough edges. If something doesn't work, please
[open an issue](https://github.com/ashvtol/SlayBudget/issues) with your OS version and what you saw.

- **Windows 10 or 11 (64-bit):** download **SlayBudget_*_x64-setup.exe** (or the **.msi**) from the
  [latest release](https://github.com/ashvtol/SlayBudget/releases/latest) and run it. The installer isn't code-signed
  yet, so SmartScreen may say "Windows protected your PC": choose **More info > Run anyway**.
- **Linux (64-bit):** download the **.AppImage**, make it executable (`chmod +x SlayBudget_*.AppImage`) and run it, or
  install the **.deb** on Debian and Ubuntu (`sudo apt install ./SlayBudget_*.deb`).

What's different from the Mac app: shortcuts use **Ctrl** instead of ⌘ (Ctrl+Z / Ctrl+Y to undo and redo), the window
has the system's own title bar, and notifications are the system's standard ones (clicking one doesn't open the item
yet). Updates are automatic here too.

### Build from source

Prerequisites: Xcode Command Line Tools (`xcode-select --install`), [Rust](https://rustup.rs) and Node.js 22+.

```sh
git clone https://github.com/ashvtol/SlayBudget.git
cd SlayBudget
npm install
npm run dev                          # try it in your browser with sample data
npx tauri build --bundles app        # or build SlayBudget.app
```

Your data lives in `~/Library/Application Support/dev.ashvtol.slaybudget/slaybudget.db`.

### Benchmarks

```sh
npm run bench                 # everything: core (2k, 20k and 100k transactions) and screens; adds to bench/history.jsonl
npm run bench -- --only screen.recurring_to_transaction   # one benchmark, while fixing it
npm run bench:report          # rewrite bench/REPORT.md from the history
```

Core benchmarks time the app's database work in the release build on generated data (the same rows every run); screen
benchmarks time what you see in headless Chrome on the web preview with generated data (`npm run dev`, then
`?bench=M`). Every run is added to `bench/history.jsonl` with its version, commit and machine, and
[`bench/REPORT.md`](bench/REPORT.md) compares each benchmark with the last two releases on the same machine
("41 ms, was 38 ms: +3 ms (+8%)"), marking anything 20% slower or faster. The release rehearsal warns about slower
ones; nothing is blocked.

The list grows: every new feature adds benchmarks for what it does, and every "this is slow" fix starts with a
benchmark that shows it slow, then the fix, then the benchmark shows it fast and stays.

## Organizing statements with folders

You can drop statements in from anywhere: SlayBudget works out the account from what's in the file, or asks you once
and remembers. If you like folders, give each account its own folder and SlayBudget does the rest:

```text
Statements/              ← your watched folder (Settings > Import sources)
├── Amex Gold/           → imported into Amex Gold
│   └── 2026-11.csv
└── Citi Checking/       → imported into Citi Checking, tagged "Bills" (its default tag)
    └── november.pdf
```

1. Choose a watched folder in **Settings > Import sources**.
2. In **Settings > Accounts**, click **Create a folder for each account**.
3. Drop statements into the right folder. SlayBudget checks every couple of minutes and the bell tells you what it
   imported.

**Folder → account → tag.** The folder decides the account. If that account has a **default tag** (Settings >
Accounts), everything it imports gets that tag too, so a "Business" card's folder fills up your Business tag on its
own. A folder whose name doesn't match an account is asked about once, with the folder's name suggested for a new
account. Files are only read, never moved or changed.

## FAQ

<details>
<summary><b>Is SlayBudget really free?</b></summary>

Yes. It's open source under the MIT license, with no paid tier and no ads.
</details>

<details>
<summary><b>Does it have AI? Does my data go to an AI service?</b></summary>

No AI runs in SlayBudget and nothing is sent anywhere. If you want a chatbot's take on your month, **Copy for AI**
(on the Dashboard, or "copy" in ⌘K) puts a plain-text summary on your clipboard for you to paste wherever you like.
It has totals, categories, bills and merchant names, never account names, numbers or your notes.
</details>

<details>
<summary><b>How are the Plan grades worked out?</b></summary>

Fixed rules of thumb, the same for everyone, from the last 12 complete months:

| Grade | Weak | Fair | Good | Excellent |
|---|---|---|---|---|
| Savings rate | under 10% | 10–14% | 15–24% | 25% or more |
| Needs (essentials ÷ income) | over 75% | 61–75% | 51–60% | 50% or less |
| Emergency fund (checking, savings and cash ÷ a month of essentials) | under 1 month | 1 to under 3 | 3 to under 6 | 6 months or more |
| Categorized (spending not in Other) | under 80% | 80–89% | 90–97% | 98% or more |

A grade needs 3 months of history with income (and account balances, for the emergency fund); until then it says
what's missing. There's no overall score. Rules of thumb, not financial advice.
</details>

<details>
<summary><b>What happens when I go over a budget?</b></summary>

Nothing bad: a budget is a plan, and real life moves it. The Dashboard's card says how far over the category is and how
to cover it, in one click. **Take $80 from Fun** moves budget from the category that can spare the most this month (it
counts where that budget is heading by the month's end, so it won't run short later); your total budget stays the same.
If no budget can spare it, **Cover from savings** raises this month's budget to what you spent. If the same category
went over in one of the last 2 months too, the card offers **Set the budget to $520**, the middle of the last 3 months,
from now on. **Other ways** lists every option and Review budget. Only budgets change: SlayBudget never moves money, and
Undo (or ⌘Z) takes any of it back.
</details>

<details>
<summary><b>What can I paste into "Paste a list"?</b></summary>

One item per line, or separated by commas or semicolons: a name and an amount, either way round ("Rent 1200",
"1200 rent", "Rent: $1,200", "Groceries 1.2k"), with how often if it isn't monthly ("600 yearly", "/yr", "a year",
"30 weekly", "every 2 weeks", "quarterly"). Columns pasted from a spreadsheet work too. A line it can't read is shown
as "Couldn't read" and left out; a "Total" line is skipped; an amount in another currency is flagged.
</details>

<details>
<summary><b>Does it connect to my bank?</b></summary>

No. You download statements (CSV, PDF or QFX) from your bank's website and drop them in, or point SlayBudget at a
folder. Nothing logs in to your bank and no third party sees your transactions.
</details>

<details>
<summary><b>Which banks and card issuers are supported?</b></summary>

American Express and Citi (credit cards and checking) have dedicated importers. Any bank that exports CSV works with
the generic importer, which is tested against the CSV layouts of Chase (card and checking), Bank of America (card and
checking), Wells Fargo, Capital One (card and checking), Discover, Apple Card, US Bank, Ally, Navy Federal, Schwab,
PNC, TD Bank, SoFi, USAA, Chime, Venmo, PayPal, Revolut, Monzo and Wise. QFX/OFX files work from most US banks, as do QuickBooks Web Connect (.qbo) and Quicken (.qif) files and the CSV exports from QuickBooks and Quicken. If
yours doesn't import, [open an issue](https://github.com/ashvtol/SlayBudget/issues) with the header row (no
transactions needed). New layouts are easy to add: see `crates/core/tests/bank_formats_test.rs`.
</details>

<details>
<summary><b>Is my financial data private?</b></summary>

Yes. Everything is stored in one local SQLite database. There's no account, no telemetry and no server. Back it up
from Settings > Data and backup, or with Time Machine. Besides update checks, the one thing that can go online is **daily prices** for your
investments, off until you turn it on (Settings > Privacy): it sends only ticker symbols (like VOO or BTC) to Yahoo
Finance, or Kraken for crypto, and its requests are allowed to reach nothing else.
</details>

<details>
<summary><b>Can I move from another budgeting app?</b></summary>

Yes. Import transactions from a JSON export, and import categorization rules so your merchants are categorized the way
you're used to.
</details>

<details>
<summary><b>Will it remind me about bills?</b></summary>

Yes. The bell in the top bar and Mac banners tell you about upcoming bills (as many days ahead as you like), bills
that look missed, price changes, possible double charges, large purchases and budgets running over. Banners appear
while SlayBudget is open, and quiet hours hold them overnight.
</details>

<details>
<summary><b>I don't see Mac banners. What's wrong?</b></summary>

Open Settings > Notifications and reminders. Under "Mac banners" SlayBudget says what macOS does with its banners:
shows them, only puts them in Notification Center (set SlayBudget's alert style to Banners), blocks them, or hasn't
been asked yet (click **Allow banners**). **Open System Settings** takes you straight there. **Send a test banner** at
the bottom shows one right away. Banners pop up even while SlayBudget is in front. They don't while it's quit, during
quiet hours (held until they end), for kinds whose Banner switch is off, for alerts you already read in the bell, or
in a Focus mode; more than 3 at once arrive as one summary banner.
</details>

<details>
<summary><b>How does SlayBudget know which account a statement is?</b></summary>

From the file itself: the account's last 4 digits (in a PDF, a QFX file, an Amex CSV or a file name like
`Chase1004_Activity.csv`), the bank, the CSV's columns, or the account folder it sits in. When that's not enough, it
asks you once, with its best guess first, and remembers your answer, so next month's statement goes straight in. You
can see and change what each account is recognized by in Settings > Accounts, move an import to another account from
Recent imports, and have SlayBudget make a folder for each account in your watched folder.
</details>

<details>
<summary><b>I dropped in 50 statements. Do I have to answer 50 times?</b></summary>

No. Statements from the same card (same bank and last 4 digits) are asked about together, once: "Which account is
Chase ending 7781?" covers all of them, and a new account is made only once. **Import all** puts every group into its
likely account (or a new one named after the card) and **Skip all** leaves them out. Statements without an account
number are listed together with a checkbox each, so you can pick the ones that go into the same account.
</details>

<details>
<summary><b>Why does an account say "Looks like a card"?</b></summary>

It has no type yet, and SlayBudget can tell what it is. In Settings → Accounts it says why: it holds investments, its
name says so ("Citi Checking"), two or more card payments come into it ("PAYMENT THANK YOU"), or your pay does.
**Set as Card** (or Checking, Savings, Investment) saves it; **Set all** saves every guess at once, and ⌘Z undoes that.
Nothing changes until you click, and an account you already gave a type is never touched. The type matters: it tells
SlayBudget which way a CSV's amounts go and that a payment to your card is a transfer, not spending.
</details>

<details>
<summary><b>I have the same card twice. Can I merge the two accounts?</b></summary>

Yes. In Settings → Accounts, on the account you want to fold away, click **⋯**, then **Merge into** and the account to keep. You
see first what happens: "112 transactions: 98 are already in Amex Gold and are combined (your categories, notes and
tags are kept), 14 move over. Its balances and statement clues move too, then Amex (CSV) is removed." A transaction
counts as the same when the day, the amount and the description match. A CSV and a PDF sometimes word a merchant
differently; those rows move over, and SlayBudget's duplicate check flags the ones that look the same for you to
confirm. Only accounts in the same currency can be merged. ⌘Z (Edit → Undo Merge…) puts both back.
</details>

<details>
<summary><b>Can it import statements from my Downloads folder?</b></summary>

Yes, if you turn it on in Settings > Import sources. Statements you download from then on are imported on their own
(ones it can't place wait on the Import page), anything that isn't a statement is ignored, and your files are never
moved or changed.
</details>

<details>
<summary><b>Can I see everything in another currency?</b></summary>

Yes. Pick a display currency in Settings > Currency and every amount is shown in it, converted at the average rate of
its own month (or at the latest rates, if you prefer). The rates are the European Central Bank's monthly averages,
built into SlayBudget and refreshed with each update, so converting never goes online. Your data keeps the currency
it was imported in, and a converted transaction shows what it originally was.
</details>

<details>
<summary><b>A subscription changed price. Does SlayBudget notice?</b></summary>

Yes. A saved bill claims charges near its usual amount. When a charge from the same merchant comes in well above or
below that (an upgrade, a downgrade, a new plan), SlayBudget asks once: "Is this Netflix at a new price?" Say **Yes,
new price** and the bill follows the new amount and due day, keeping a price history; **No, a one-off** leaves the
bill alone; **A separate subscription** makes it its own bill. The question shows on the charge, on the bill in
Recurrings and in the bell. A smaller change that still fits the bill (say 20% lower) shows on the bill as "↓ 20%",
the new price, and what it was: "Last charge was lower. New price?" **Yes** makes the bill expect it from then on;
**No** keeps it as it was. If you end up with two bills for the same subscription, including one whose name changed
on your statement, Recurrings offers to merge them (⌘Z undoes it); the merged bill keeps every name.
</details>

<details>
<summary><b>How do I add a recurring bill?</b></summary>

Bills that repeat are found for you. To add one yourself, press **+** on Recurrings and search a transaction by name, or
open a transaction and choose **Make recurring**. The rules come filled in from that charge. Below them, the ⓘ next to
"Matches N transactions" lists every past charge the bill would claim: untick any that don't belong (or use **Select
none** and pick a few) and they stay out of the bill for good.

![New recurring for Petco with its 16 matching charges listed, one unticked](docs/screenshots/make-recurring.png)
</details>

<details>
<summary><b>When are my bills due, and what do they cost a year?</b></summary>

Recurrings shows the **next 30 days**: a bar on each day a bill is due, sized by what it costs, with what's due in those
30 days and what all your bills cost a month and a year. Pick a day to see its bills and open one. Each bill also shows
its own yearly cost, after any credit, so a subscription your card pays back in full costs $0.
</details>

<details>
<summary><b>Why did Free to spend change? (bills that aren't monthly)</b></summary>

A bill that isn't monthly (quarterly up to every 4 years, or a one-time bill) is spread over the months before it. Your
$600 yearly car insurance sets aside $50 every month, so the month it's charged isn't a disaster and the others aren't
$50 richer than they are. Monthly spending shows how what's left adds up ("$4,687 budgeted − $2,912 bills − $47 spent")
and what the bills include: "Bills include $50 set aside for Car insurance (due Mar)." Click the bills amount to see
every bill in it: paid, still due this month, and set aside, each with its date and amount. If a charge comes before its share has all been set aside (you added the bill in
February, it charged in March), the rest counts that month, so what's set aside always adds up to the charge. Paused and
archived bills count what they charge, when they charge. Money you really spent is never hidden: the charge still counts
as spent. To set aside only the bills due this month, as before, turn off **Spread bills that aren't monthly over the
year** in Settings → Rollovers.

![The Dashboard's Monthly spending card: what's left, how it adds up, and the line Bills include $183 set aside for IRS (due Apr) and 1 other](docs/screenshots/set-aside.png)
</details>

<details>
<summary><b>What is Left to plan?</b></summary>

The Plan block at the top of Categories checks that your budget fits your pay. **Take-home** is what you're paid a
month: SlayBudget suggests it from your paychecks ("Use $7,900, from your Paycheck deposits, twice a month"; every
2 weeks counts as 2 a month and weekly as 4, so the extra paycheck in a 3-payday month is a cushion) or, with no regular
paycheck, from your average income over 3 months. Nothing is saved until you click. From it come your **Budgets**, the
**Bills outside budgets** (bills in a category with no budget; a card payment isn't spending, so it never counts), and
what you **Save each month** (suggested from your Money habits target, never more than is left). What remains is
**Left to plan**: "$1,403 left to plan", "All planned" in green, or "Over-planned by $97" in orange. Saving is its own
line, so $0 left never means "spend it all".

![The Plan block on Categories: take-home $7,900, budgets $4,687, bills outside budgets $171, save each month $3,042, All planned](docs/screenshots/left-to-plan.png)
</details>

<details>
<summary><b>Can my month start on payday?</b></summary>

Yes. In **Settings → Rollovers**, set **Month starts on** to any day from the 1st to the 28th; SlayBudget suggests the
day your pay usually arrives. With the 15th, "November" runs Nov 15 to Dec 14 for budgets, rollovers, Free to spend,
Cash flow, budget alerts and the monthly recap, and the screens show the dates ("November · Nov 15 – Dec 14").
Transactions, Recurrings and Money habits keep calendar months. Changing the day recalculates every month; nothing you
saved changes.
</details>

<details>
<summary><b>How does SlayBudget know my account balances?</b></summary>

From your statements when they say one (an OFX or QFX file, a CSV with a Balance column, a PDF's "New balance"), or
from a balance you set once on **Net worth** ("Balance today", or for a card "I owe"). Whichever is newer counts, and
from its date the balance moves with every transaction you import for that account, so it stays current without
setting it again. Each line says where its number comes from: "From your Nov 28 statement · + 6 transactions since" or
"Set by you on Nov 3". An account with neither says "Add a balance" and isn't counted. Nothing is guessed: only your
own transactions move a balance.

![The Net worth page: net worth with its change, assets and debts, a 1-year chart, and each account, asset and loan with its change and where its number comes from](docs/screenshots/net-worth.png)
</details>

<details>
<summary><b>What can I import?</b></summary>

- **Banks and cards**: statements as CSV, PDF, OFX, QFX, QuickBooks Web Connect (.qbo) or Quicken (.qif).
- **Brokerages**: holdings CSVs from Fidelity, Schwab, Vanguard, E*TRADE and Merrill; Robinhood's monthly statements
  (PDF); any brokerage's OFX or QFX download.
- **Crypto**: Kraken's balance export and Coinbase's transaction history (CSV).

Drop several kinds at once: each file's line says what it was, and reviews come one at a time. Excel files: save them as
CSV first. A CSV that isn't any of these is refused with this list rather than guessed at. The Import page has the same
list, with where to download each.
</details>

<details>
<summary><b>Can SlayBudget show my investments?</b></summary>

Yes, from the files your brokerage or exchange gives you: holdings CSVs from **Fidelity**, **Schwab** (one account or
All accounts), **Vanguard**, **E*TRADE** and **Merrill**, **Robinhood**'s monthly statements (PDF), **Kraken**'s
balance export and **Coinbase**'s transaction history (crypto), or an **OFX/QFX** download, which most other brokerages
offer. Drop the file in like any statement; Import says what it recognized ("Schwab positions · 3 accounts"). The first
time, SlayBudget lists the accounts in it (one Fidelity file can hold your brokerage account and a workplace plan) and
asks which accounts they are, or makes them; after that, files for those accounts go straight in. Each file saves what
each account held on its date: every holding with its quantity, price, value and gain over cost where the file lists
cost, options and crypto included, and cash (money-market funds count as cash). Net worth shows them under
**Investments**, "From your Nov 30 positions file", and a newer file adds to their history, so the chart follows them
over time; a Robinhood statement also adds its opening value, the day before its month. Vanguard's file has no date, so
the review asks. Coinbase only exports transactions, so quantities are worked out from the whole history and valued at
each asset's last transaction price, marked as estimates. Robinhood's activity CSV lists trades, not holdings, so it's
refused with where to get a statement. A holdings file creates no
transactions.

**Daily prices** (off until you turn it on, from Net worth or Settings > Privacy) value your holdings at each day's
closing price: the quantities still come from your latest file, so an account reads "Prices from Dec 1 close · shares
from your Nov 30 file" with the day's change, and the chart follows the closes. Only ticker symbols are sent, to Yahoo
Finance (or Kraken for crypto), once a day after the market closes; options, funds without a ticker and anything the
source doesn't know keep the file's value. Offline, the last prices stay.

![Net worth with a Fidelity account under Investments and its holdings: each with its quantity, price, value, gain and share](docs/screenshots/investments.png)

The **Investments** page (⌘9, or "See all investments" on Net worth) puts every investment account together: the total
and its chart, the mix by type, today's movers when daily prices are on, and each holding added up across accounts.
With daily prices off, stocks and ETFs are one slice, since only the price source says which is which. Click a holding
for its price over time and what changed since each account's previous file. Nothing new goes online for this page.

![The Investments page: the total and its chart, allocation by type, holdings across accounts, and VOO's page with its account](docs/screenshots/investments-page.png)
</details>

<details>
<summary><b>How do loans and goals work?</b></summary>

Add a loan on **Net worth** with what it owes, and if you like its rate and monthly payment: SlayBudget says when it's
paid off ("Paid off in Mar 2041"), or that the payment doesn't cover the interest. Choose the bill that pays it
(**Paid by**) and each payment lowers the balance by the payment less a month's interest, shown as an estimate
("about $309,370, after 2 payments") until you set the balance again. A goal has a target, a date if you like, and its
progress by hand or from an account's balance: "$6,300 of $15,000 · 42% · $670 a month to reach it by Dec 2027".
SlayBudget suggests an emergency fund of 6 months of your spending; it's added only when you click.
</details>

<details>
<summary><b>Can I add a one-time bill or a payment plan?</b></summary>

Yes. Add a bill (press **+** on Recurrings) and choose **Once** as its frequency for a one-time cost, like a tax payment:
give it a **Due date** and, if you like, when to **Start saving from**. It sets aside an even share each month until then
($1,200 due in April, saving from November, is $200 a month) and claims its payment when you import it. For a payment
plan, give any repeating bill a **First payment** and an **Ends on** date, or type the **Number of payments** and the
end date is worked out ("12 payments, the last on Nov 1, 2027"). The bill counts down ("· 9 left") and shows Ended after
its last payment. A bill with no charges yet says "Not charged yet". With several profiles, choose whose bill it is.
</details>

<details>
<summary><b>How do I change a recurring bill's rules?</b></summary>

Select the bill on Recurrings and choose **Edit rules**. You can change its **name**, how it matches (the **exact name**
or **name contains**), **other names** it goes by on statements, the **amount range**, how often it comes (weekly up to
every 4 years), the **day of the month** it's due, its **category**, and the **credits that pay it back**. Saving
re-checks past charges against the new rules. The ••• menu pauses or archives a bill, and **Not recurring** on a
transaction takes that one charge out of its bill.

![Edit recurring for Rent: name, exact name or name contains, also matches, amount range, frequency, day of month, category and paid back by](docs/screenshots/edit-rules.png)
</details>

<details>
<summary><b>How do I change a transaction's category, and what happens to the others?</b></summary>

Click the category on any transaction and pick another. Nothing else changes until you say: SlayBudget asks "Apply
Coffee to other transactions?" with the merchant's other transactions behind an ⓘ, all ticked. Untick any that don't
belong, then apply, or keep **Just this one**. SlayBudget remembers the choice for future imports either way.

![Jamba Juice changed to Coffee, asking Apply Coffee to other transactions? with Just this one, All named Jamba Juice and the matches listed, ticked](docs/screenshots/change-category.png)

Payment apps like Wise, Zelle and PayPal ask the same way, but with nothing ticked, because each payment can be for
something different. You get three choices:

- **Just this one**
- **All named** the same
- **Names containing** text you type (say "rent llc" or a person's name)

The ⓘ lists every match with a checkbox, plus **Select all** and **Select none**, and nothing is ticked until you choose.
**Also file future transactions this way** saves it as a rule. Select several transactions and set a category from the
toolbar to get the same choices for all their names at once.

![Applying Restaurants to other Wise transfers: Just this one, All named Wise Us Inc, or Names containing sam rivera, with the match listed and Select all, Select none](docs/screenshots/apply-to-others.png)
</details>

<details>
<summary><b>What are the keyboard shortcuts?</b></summary>

**↑** and **↓** open the previous or next row in Transactions, Recurrings, Categories, Net worth and Investments. In
Transactions, these work on the highlighted row: **R** marks it reviewed (or not), **C** picks its category, **X** selects
it, and **F** opens the filters. Anywhere, **⌘K** searches, **⌘R** refreshes, **⌘Z** undoes, and ⌘ with a number opens a
page (hover a page in the sidebar to see its number).

</details>

<details>
<summary><b>Can I search by amount?</b></summary>

Yes. Type an amount ("42.50", "$42", "1,675") in search or the Transactions search field: exact matches come first (a
whole dollar matches any cents of it), then everything within 10% (at least $1), closest first. Add words ("venmo 40")
or dates ("42.50 last month") to narrow it. A number that matches no amount is searched as a word, so "sr 520" still
finds the toll. Each result says which account it came from.

![Searching 40: exact matches first, then Close to $40.00](docs/screenshots/search-amount.png)
</details>

<details>
<summary><b>A card pays back one of my subscriptions. Can SlayBudget show that?</b></summary>

Yes. When credits from one name keep matching a bill's charges (the same amount within 10 days, or part of a
purchase on the same day, like a store credit with each order), Recurrings asks "Do they pay it back?" The ⓘ beside it lists
each charge with the credit that matched it. Say **Link**, or set **Paid back by** in the bill's rules, or open the
credit and choose **Pays back a bill**. The bill stays in your list with a **Credited** tag, each charge shows its
credit even when it lands on another day, and Key metrics show what was credited and what it cost you. One credit can
pay back several bills (a monthly entertainment credit split between two streaming services): each piece counts once, for
the nearest charge. A bill that comes back in full doesn't count toward "left to pay".

A linked credit counts in the category of the charge it paid back, everywhere (Categories, Cash flow, budgets), so your
spending isn't overstated; this month's row shows what the bill cost after it ("$0.00, $14.28 back"). A refund from the
same store for the same amount, within 90 days, is matched to its purchase automatically.

![Credits from Amex Walmart+ Credit match 14 Walmart+ charges. Do they pay it back? With the charges and credits listed](docs/screenshots/paid-back-ask.png)

![Pays back a bill: picking which bill an Amex Walmart+ Credit pays back](docs/screenshots/pays-back.png)
</details>

<details>
<summary><b>How does SlayBudget decide a category, and can I undo it?</b></summary>

In this order: your rules, a merchant you've categorized before, then a small classifier that learns from every category
you choose (and starts from a built-in list of common merchants), then your bank's own category, then keywords. It runs
on your Mac; nothing about your transactions is sent anywhere. When the classifier is sure, it sets the category and the
transaction says why ("Like 6 others you put in Coffee" or "Known merchant: Starbucks"). When it isn't, you get a
suggestion to accept, reject or swap for another (Transactions > Filter > Review status > Suggested category, or **Check** on the
Dashboard). A category you chose yourself is never changed. Changing one transaction moves that merchant's other ones
with a note: **Undo** takes it all back (as does ⌘Z) and **Only this one** puts the others back. Turn off automatic
categorizing, or reset what it learned, in Settings > Categorization.
</details>

<details>
<summary><b>Why aren't transfers between my accounts counted as spending?</b></summary>

When money leaves one of your accounts and the same amount arrives in another within a few days (4 by default, set in
Settings > Categorization), that's money moving, not money spent. SlayBudget pairs the two sides and makes both a
Transfer, or a Payment when one side is a credit card. Pairs whose descriptions say "transfer" or "payment" are applied;
others are suggested for you to confirm. The transaction links to its other side.
</details>

<details>
<summary><b>Can I undo a mistake?</b></summary>

Yes. ⌘Z undoes your last change and ⇧⌘Z redoes it, up to 15 steps back: categories (including the history that moved with them),
reviews, notes, tags, splits, deletes, budgets, recurring bills, rules and imports. While you're typing in a field, ⌘Z
undoes your typing instead. Settings aren't part of undo, and the steps are cleared when you quit.
</details>

<details>
<summary><b>Can I see a statement before it's saved?</b></summary>

Yes. A statement for a **new account** (or one you just picked in "Which account is this?") opens a review before
anything is saved:

- **New** rows, ticked, each with the category it would get. Untick any to leave it out (a pending charge, last year's
  rows), or set a category: the merchant's other rows in the file follow right away, and a note lists them ("Also in
  Transfer: 5 other ACH DEPOSIT rows") so you can untick any, or choose **Only this one**. Set two categories for one
  merchant (AppleCare at $21.57, iCloud at $0.99) and each of its other rows follows the one closest in amount.
- **Possible duplicates**, ticked, with why ("the same charge, worded differently") and the row each looks like. Left
  ticked, they're imported and tagged to check; untick to leave them out.
- **Already imported**, counted and folded away.
- The statement's **closing balance** when the file has one ("Balance $5,074.25 on Nov 10", or "You owe" for a card),
  saved with the import for net worth later.

**Import N** saves the ticked rows; **Cancel** saves nothing. Several new statements come one at a time, with **Import
all without review** for the rest. Statements for accounts you've imported before go straight in, unless you turn on
**Review every import** (Settings → Import sources). Statements found in your folders always go straight in.

![SlayBudget Import page reviewing a new Ally Checking statement: eight new rows with their categories, one unticked, the closing balance, and Import 7](docs/screenshots/import-review.png)
</details>

<details>
<summary><b>What if I import overlapping statements?</b></summary>

Rows that match exactly are skipped, so importing the full month after a mid-month download only adds what's new.
Rows that look like ones you already have but don't match exactly (a PDF that words a merchant differently, a tip
added after the fact, a card hold, or a pending charge that posted days later) are imported, tagged "Possible
duplicate" and marked to review, with an explanation. Filter by the tag, then delete one of the pair or mark it "Not a
duplicate". SlayBudget never deletes anything on its own. If a whole import was a mistake, undo it from Recent
imports on the Import page.
</details>

<details>
<summary><b>Where do the FIRE numbers come from?</b></summary>

From your own transactions, on your Mac. Your savings rate is income minus spending over the last 12 full months.
The FI number is 25 times a year of spending (the "4% rule"; the 3.5% figure beside it is the more careful version
for early retirement). Years to FI assume you start from zero, earn 5% a year after inflation and withdraw 4%: about
17 years at a 50% savings rate. They're illustrations and rules of thumb, not financial advice.
</details>

<details>
<summary><b>What are the cards on Insights and the Dashboard?</b></summary>

Things worth your attention this month, each with **Why am I seeing this?** (the numbers behind it) and one next step:

- **Over budget:** a category's spending is past its budget by at least $5 (or 10% of a budget under $50). **Review
  budget** opens it in Categories.
- **On pace to go over:** from the 7th of the month. Bills count as paid; only everyday spending is projected, so rent
  paid in full never looks "on pace".
- **Higher than usual:** a category is already above what it usually costs in a *whole* month (the middle of the last
  6 months it had spending, by at least 50% and $50). **Show the transactions** opens them.
- **Overlapping services:** two or more video, music or cloud storage subscriptions you pay for. **Review in
  Recurrings**.

A category gets one card at most. The Dashboard shows the top three; Insights shows them all, followed by the money
habit tips.

![SlayBudget Insights with insight cards and one why open](docs/screenshots/insight-cards.png)
</details>

<details>
<summary><b>How do I stop a trip from looking like unusual spending?</b></summary>

Tag it. SlayBudget starts you with four tags that **What to watch** (at the bottom of Insights) ignores: **Trip**
(flights, hotels and meals on a vacation), **One-off** (a sofa, a laptop), **Gift** and **Reimbursable** (work expenses
you'll be paid back for). Tagged transactions don't count toward "higher than usual", this month or in the usual. Switch
any tag on or off there, switch off a category you don't want watched, or choose **Stop watching** in a card's why
(with Undo). Delete a starter tag and it stays deleted.
</details>

<details>
<summary><b>I hid a tip. Why did it come back?</b></summary>

A hidden tip stays hidden until its numbers change a lot: more than 10% (or 3 points for a percentage, like your
50/30/20 split). Then it's news again. A hidden budget or higher-than-usual card stays hidden for that month only. You can also bring any hidden tip back from "hidden tips" under the list.
</details>

<details>
<summary><b>Will SlayBudget tell me about a new tip?</b></summary>

Yes. After each import (and when the app starts) it checks Your money habits, and a tip that's new, came back after you
hid it, or turned into a warning goes to the bell, and to a Mac banner if banners are on. Clicking it opens the tips on
Insights. More than 3 at once arrive as one. Turn them off under Settings → Notifications → Money tips. The no-spend
days tip never notifies (it changes every day), and the first check after updating stays quiet.
</details>

<details>
<summary><b>Windows or Linux?</b></summary>

Yes, but untested: every release includes Windows and Linux builds, made automatically from the same code, which
haven't been tried on a real Windows or Linux machine yet. See [Windows and Linux (untested)](#windows-and-linux-untested)
for how to install them, and please open an issue if something doesn't work. SlayBudget is designed and tested on
macOS. Contributions are welcome.
</details>

## Tech stack

**Tauri 2** · **Rust** (rusqlite, SQLite) · **React 19** · **TypeScript** · **Vite** · **Tailwind CSS** · **SVG charts with d3** ·
**Zustand** · **Vitest**

```
crates/core   Rust business logic: storage and migrations, importers, categorization, budgets, analytics
src-tauri     The Tauri app shell and commands
src           The React UI
```

Money is stored as integer cents, never as floating point. [ARCHITECTURE.md](ARCHITECTURE.md) explains how the pieces
fit and when each rule runs; design decisions live in `SPEC.md`, `CONSTRAINTS.md` and `docs/adr/`.

## Contributing

Contributions are welcome: new bank importers, features and fixes. Start with
[CONTRIBUTING.md](CONTRIBUTING.md) and [ARCHITECTURE.md](ARCHITECTURE.md), and run `npm run check` before opening a pull
request.

If SlayBudget helps you, **please ⭐ star the repo**. It helps other people find a private, free budgeting app.

## License

[MIT](LICENSE) © ashvtol

<sub>SlayBudget is an independent project and is not affiliated with Copilot Money, YNAB, Intuit or Mint. Product names
are used only to describe compatibility and alternatives.</sub>
