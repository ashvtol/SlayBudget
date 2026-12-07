/** Shared DTOs mirroring the Rust core types. Money is integer cents. */

export interface Profile {
  id: number;
  name: string;
  color: string;
  sortOrder: number;
}

export interface Source {
  id: number;
  profileId: number;
  name: string;
  kind: 'csv' | 'pdf' | 'ofx' | 'bank' | 'manual';
  institution: string | null;
  currency: string;
  /** Card, checking or savings (null until you say). */
  accountType?: AccountType | null;
  color?: string | null;
  /** Put on every transaction imported into this account. */
  defaultTagId?: number | null;
}

export type AccountType = 'card' | 'checking' | 'savings' | 'investment';

/** What an account with no type looks like, and why ("from its name", "it holds investments"). */
export interface TypeGuess {
  sourceId: number;
  accountType: AccountType;
  reason: string;
}

/** What a statement says about its account (crates/core/src/import/clues.rs). */
export interface StatementClues {
  last4: string | null;
  bank: string | null;
  layout: string | null;
  folder: string | null;
}

export interface NewAccount {
  name: string;
  institution: string | null;
  accountType: AccountType | null;
  color: string | null;
  defaultTagId: number | null;
}

/** What an account is recognized by: "last4" ("<bank>|1004") or "layout" (a file layout). */
export interface AccountClue {
  id: number;
  kind: 'last4' | 'layout';
  value: string;
}

/** Changes to an account (left out: unchanged; null: cleared). */
export interface AccountPatch {
  name?: string;
  institution?: string | null;
  accountType?: AccountType | null;
  color?: string | null;
}

/** A file that may be a statement, found in the watched folder or Downloads. */
export interface StatementCandidate {
  path: string;
  name: string;
  modifiedMs: number;
  size: number;
  from: 'watched' | 'downloads';
}

/** What merging one account into another did, or would do (crates/core/src/sources_merge.rs). */
export interface MergeReport {
  /** Copies combined with the same transaction already in the kept account. */
  merged: number;
  /** Transactions moved over. */
  moved: number;
  sourceDeleted: boolean;
  /** Statement clues, balances, holdings snapshots, savings goals and account rules moved over. */
  clues: number;
  balances: number;
  holdings: number;
  goals: number;
  rules: number;
}

export interface MoveReport {
  moved: number;
  /** Rows the account already had, removed instead of moved. */
  dropped: number;
}

/** Your answer to "Which account is this?". */
export type AccountChoice =
  | { kind: 'existing'; sourceId: number; remember: boolean }
  | { kind: 'new'; account: NewAccount; remember: boolean };

/** The import paused: which account is this file? */
export interface NeedsAccount {
  clues: StatementClues;
  /** The likeliest account, listed first. */
  guess: number | null;
  suggestedName: string;
  preview: {
    rows: number;
    first: string | null;
    last: string | null;
    sample: { postedOn: string; description: string; amountCents: number }[];
  };
}

export interface CategoryGroup {
  id: number;
  name: string;
  emoji: string | null;
  color: string;
  sortOrder: number;
}

export interface Category {
  id: number;
  groupId: number;
  name: string;
  emoji: string | null;
  color: string | null;
  budgetCents: number | null;
  excluded: boolean;
  kind: 'expense' | 'income' | 'transfer';
  sortOrder: number;
  archived: boolean;
  /** The fallback category: can be renamed, never deleted. */
  isOther?: boolean;
  /** A need (rent, groceries, bills you can't skip) rather than a want. */
  essential?: boolean;
}

export interface Transaction {
  /** The amount and currency it was imported in, when shown converted to the display currency. */
  originalAmountCents?: number | null;
  originalCurrency?: string | null;
  id: number;
  profileId: number;
  sourceId: number;
  postedOn: string; // YYYY-MM-DD
  description: string;
  merchant: string;
  amountCents: number;
  currency: string;
  categoryId: number | null;
  categoryLocked: boolean;
  reviewed: boolean;
  notes: string | null;
  refundOf: number | null;
  /** Regular spending, Income, or an internal Transfer. Absent means regular. */
  txType?: TxType;
  /** The saved recurring bill this charge belongs to. */
  recurringId?: number | null;
  /** Tags on this row, by id ascending. Absent means none. */
  tagIds?: number[];
  /** Where the category came from; automatic changes never touch 'user'. Absent means 'keyword'. */
  categorySource?: CategorySource;
  /** Why an automatic category was chosen. */
  categoryReason?: string | null;
  /** A category to check, and why. */
  suggestedCategoryId?: number | null;
  suggestedReason?: string | null;
  /** The other side of a transfer between your own accounts. */
  transferPairId?: number | null;
  /** A bill's charge paid around a month's end counts on the due date it pays (rent paid Oct 31: Nov 1). */
  countsOn?: string | null;
}

export type CategorySource = 'user' | 'rule' | 'learned' | 'model' | 'transfer' | 'bank' | 'credit' | 'keyword';

/** Budgets beyond each category's default (`Category.budgetCents`, "all months"). */
export interface BudgetPlan {
  /** Per-month overrides ('YYYY-MM'). */
  months: { categoryId: number; month: string; amountCents: number }[];
  /** Shared group budgets: the group has one budget, its categories none of their own. */
  groups: { groupId: number; amountCents: number }[];
  /** Categories rolling leftovers forward, from a month on. */
  rollovers: { categoryId: number; since: string }[];
}

export type RebalanceScope = 'thisMonth' | 'fromNowOn';

/** Where a transaction came from: its statement file and extra statement columns. */
export interface StatementInfo {
  fileName: string | null;
  importedAt: string | null;
  sourceName: string;
  /** Extra statement columns as [label, value], in file order. */
  fields: [string, string][];
}

/** A label for transactions (Copilot's tags), shared by all profiles. */
export interface Tag {
  id: number;
  name: string;
  color: string;
  /** How many transactions carry it. */
  count: number;
}

export interface TagPatch {
  name?: string;
  color?: string;
}

export type TxType = 'regular' | 'income' | 'transfer';

export interface TransactionFilter {
  profileId?: number | null; // undefined/null = combined view
  from?: string;
  to?: string;
  categoryIds?: number[];
  sourceIds?: number[];
  reviewed?: boolean;
  /** Only rows with (or without) a suggested category to check. */
  suggested?: boolean;
  text?: string;
  /** Calendar months ("2026-06"); a row matches any of them. */
  months?: string[];
  /** Merchant keys; a row matches any of them. */
  merchants?: string[];
  /** Transaction types; a row matches any of them. */
  types?: TxType[];
  /** Saved recurring bills; a row linked to any of them matches. */
  recurringIds?: number[];
  /** Tags; a row with any of them matches. */
  tagIds?: number[];
  limit?: number;
  offset?: number;
}

export interface TransactionPatch {
  categoryId?: number | null;
  categoryLocked?: boolean;
  reviewed?: boolean;
  notes?: string | null;
}

export interface SplitPart {
  amountCents: number;
  categoryId: number | null;
  description?: string | null;
}

export type TimeRange = 'week' | 'month' | 'threeMonths' | 'sixMonths' | 'ytd' | 'year' | 'all';

export interface MonthlyTotal {
  month: string; // YYYY-MM
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

export interface CategoryTotal {
  categoryId: number | null;
  totalCents: number;
  count: number;
}

export interface BudgetStatus {
  categoryId: number;
  budgetCents: number;
  spentCents: number;
  remainingCents: number;
  projectedCents: number;
  overBudget: boolean;
  /** What its bills charged this month (a projection counts them as they are). */
  billCents: number;
}

export interface Flow {
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

export interface CashFlow {
  current: Flow;
  previous: Flow;
  netDeltaCents: number;
}

/** biennial, triennial, quadrennial: every 2, 3 and 4 years (multi-year subscriptions). */
/** Budget from a pasted list: one reviewed line (amounts in the display currency). */
export interface PastedItem {
  name: string;
  cents: number;
  cadence: Cadence;
  /** A bill (else a monthly budget). */
  asBill: boolean;
  categoryId: number | null;
  newCategory: { groupId: number; emoji: string | null; color: string | null } | null;
  billId: number | null;
}

export type Cadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | 'biennial' | 'triennial' | 'quadrennial' | 'once';
/** "Spread bills that aren't monthly over the year" in Free to spend: absent or '1' on, '0' off. */
export const SPREAD_BILLS_SETTING = 'spread_bills';
/** Left to plan: your take-home and what you save each month, integer cents as text; absent until you set them. */
export const PLAN_INCOME_SETTING = 'plan_income_cents';
export const PLAN_SAVINGS_SETTING = 'plan_savings_cents';

/** A charge that may be a bill at a new price, asked about once (amounts are positive cents). */
export interface PriceCheck {
  id: number;
  txId: number;
  recurringId: number;
  oldCents: number;
  newCents: number;
  direction: 'up' | 'down';
  answered: boolean;
}
/** "Is this the same subscription at a new price?" */
export type PriceAnswer = 'new_price' | 'one_off' | 'separate';
/** One change in a bill's price, on the day of its first charge at the new price. */
export interface PriceChange {
  changedOn: string;
  fromCents: number;
  toCents: number;
}
export interface BillPriceChange extends PriceChange {
  recurringId: number;
}

export interface Recurring {
  merchant: string;
  categoryId: number | null;
  typicalAmountCents: number;
  cadence: Cadence;
  lastDate: string;
  nextDate: string;
  occurrences: number;
  /** The charge before `lastDate`, if any. */
  previousDate?: string | null;
  /** What came back for the latest charge (its "paid back by" credit), positive cents. */
  creditCents?: number;
  /** The saved bill behind this view; absent for a detected suggestion. */
  saved?: SavedRecurring | null;
}

export type RecurringStatus = 'active' | 'paused' | 'archived';
export type RecurringMatch = 'merchant' | 'contains';

/** A recurring bill's rules (Copilot): what it matches and when it's due. */
export interface NewRecurring {
  name: string;
  categoryId: number | null;
  matchKind: RecurringMatch;
  pattern: string;
  /** Charge size bounds, positive cents. */
  minCents: number;
  maxCents: number;
  frequency: Cadence;
  /** Expected day of the month (±3 days); null = any day. */
  dayOfMonth: number | null;
  /** Other names it matches the same way (its statement name changed over time). */
  alsoMatches?: string[];
  /** Names of credits that pay it back; null = never decided, [] = not paid back. */
  paidBackBy?: string[] | null;
  /** A one-time bill's due date (frequency 'once'). */
  dueOn?: string | null;
  /** When to start saving for a one-time bill; null = the day it was added. */
  saveFrom?: string | null;
  /** A repeating bill's last payment (included); null = no end. */
  endsOn?: string | null;
  /** A hand-added bill's first payment date, before any charge links. */
  firstDue?: string | null;
  /** Whose bill it is, when profiles exist. */
  profileId?: number | null;
}

export interface SavedRecurring extends NewRecurring {
  id: number;
  status: RecurringStatus;
  createdOn: string;
  alsoMatches: string[];
  paidBackBy: string[] | null;
}

export interface MatchReport {
  added: number;
  removed: number;
}

/** Minimal category shape the pure analytics layer needs for budgets. */
export interface CategoryMeta {
  id: number;
  budgetCents: number | null;
  excluded: boolean;
}

/** Where a category goes: an existing group, a new group, or its own (top-level). */
export type GroupTarget = { existing: number } | { new: string } | 'own';

export interface NewCategory {
  group: string;
  /** When set, the name must be unique and the category goes here (ignores `group`). */
  groupTarget?: GroupTarget;
  name: string;
  emoji?: string | null;
  color?: string | null;
  budgetCents?: number | null;
  excluded?: boolean;
  kind?: 'expense' | 'income' | 'transfer';
}

export interface CategoryPatch {
  name?: string;
  emoji?: string | null;
  color?: string | null;
  budgetCents?: number | null;
  excluded?: boolean;
  archived?: boolean;
  essential?: boolean;
}

/** What the Edit menu shows next to Undo and Redo. */
export interface UndoState {
  undo: string | null;
  redo: string | null;
}

/** A row that looks like one you already had (crates/core/src/duplicates.rs). */
export interface DuplicateFlag {
  id: number;
  /** The new row, and the existing row it looks like (null once deleted). */
  txId: number | null;
  otherId: number | null;
  importId: number | null;
  confidence: 'certain' | 'likely';
  reason: string;
  createdAt: string;
  resolvedAt: string | null;
  resolution: DuplicateResolution | null;
}
export type DuplicateResolution = 'deleted' | 'kept' | 'other_deleted';

export interface ImportReport {
  importId?: number | null;
  /** The account the file went into (0 when it is still waiting for one). */
  sourceId?: number;
  sourceName: string;
  inserted: number;
  duplicates: number;
  skipped: number;
  alreadyImported: boolean;
  /** Rows tagged "Possible duplicate" by this import. */
  flags?: DuplicateFlag[];
  /** Set when the account couldn't be recognized: nothing was imported yet. */
  needsAccount?: NeedsAccount | null;
  /** Set when the import paused for review (a new account, or Review every import): nothing was saved yet. */
  needsReview?: ImportPreview | null;
  /** A positions file was saved: each account's total, as of the file's date. */
  positions?: PositionsReport | null;
  /** A positions file paused for review (an account seen for the first time, or no date): nothing was saved. */
  needsPositions?: PositionsPreview | null;
}

/** How an import is reviewed (mirrors `import::review`). */
export type ReviewMode = 'auto' | 'always' | 'never';
export interface ImportOptions {
  /** auto: new accounts and an account just picked; always: every import; never: straight in. */
  review?: ReviewMode;
  /** Rows (by their place in the file) left out. */
  leaveOut?: number[];
  categories?: { place: number; categoryId: number }[];
  /** The file you reviewed: the same file imports with these choices, a different one is reviewed again. */
  reviewedHash?: string | null;
  /** A positions file: which SlayBudget account each of its accounts is (by its number as the file writes it). */
  positions?: { number: string; choice: AccountChoice }[];
  /** A positions file's date, when the file doesn't say. */
  asOf?: string | null;
}
export type RowStatus = 'new' | 'alreadyImported' | 'possibleDuplicate';
export interface PreviewRow {
  place: number;
  postedOn: string;
  description: string;
  /** The merchant it's filed under (as Transactions groups them): look-alikes follow a category you set. */
  merchant: string;
  amountCents: number;
  status: RowStatus;
  categoryId: number | null;
  categorySource: string | null;
  suggestedCategoryId: number | null;
  duplicateReason: string | null;
  duplicateOf: { postedOn: string; description: string; amountCents: number } | null;
}
export interface ImportPreview {
  fileHash: string;
  /** The account it goes into; null for a new one (made on Import). */
  sourceId: number | null;
  sourceName: string;
  /** The statement's closing balance: held positive, owed negative. */
  balance: { cents: number; on: string } | null;
  first: string | null;
  last: string | null;
  rows: PreviewRow[];
}

/** "Review every import": "1" when on (mirrors `review::REVIEW_ALL_SETTING`). */
export const REVIEW_ALL_SETTING = 'import_review_all';

export interface PdfItemDto { x: number; text: string }
export interface PdfLineDto { y: number; items: PdfItemDto[] }
export interface PdfTextDto { lines: PdfLineDto[]; filename: string }

export interface FxRate {
  base: string;
  quote: string;
  asOf: string; // YYYY-MM-DD
  rate: number;
}

export interface LegacyReport {
  transactionsInserted: number;
  transactionsDuplicate: number;
  profilesCreated: number;
  sourcesCreated: number;
  categoriesCreated: number;
  merchantsLearned: number;
}

export interface WatchScan {
  filesScanned: number;
  filesImported: number;
  transactionsInserted: number;
  transactionsDuplicate: number;
}

// ----- recategorizing with rules -----
export type RecatTarget = { kind: 'merchant' | 'contains'; value: string };
export interface RecatMatch {
  transaction: Transaction;
  /** A near spelling of the merchant (fuzzy match); starts unticked. */
  similar: boolean;
  locked: boolean;
}
export interface RuleInputDto {
  kind: 'merchant' | 'contains';
  pattern: string;
  categoryId: number;
  /** Only amounts in this range (positive cents; either end left out = no limit). */
  minCents?: number;
  maxCents?: number;
}
export interface OtherGroup {
  merchant: string;
  count: number;
  totalCents: number;
  platform: boolean;
  sampleDescription: string;
  /** The bank's own category for these rows (Amex "Restaurant-Restaurant"), when the statement had one. */
  bankCategory?: string | null;
  /** The category that bank category points to here. */
  suggestedCategoryId?: number | null;
}
export type FtTarget = { kind: 'existing'; value: number } | { kind: 'new'; value: string };
export interface FtProposal {
  merchant: string;
  ftCategory: string;
  target: FtTarget;
  moves: number;
}
export interface FtChoice {
  merchant: string;
  target: FtTarget;
}
export interface FtReport {
  learned: number;
  moved: number;
  created: number;
}

/** Notification center (mirrors crates/core/src/notifications.rs). */
export type NotificationKind =
  | 'update'
  | 'billUpcoming'
  | 'billMissed'
  | 'priceUp'
  | 'doubleCharge'
  | 'largeTransaction'
  | 'overBudget'
  | 'monthlyRecap'
  | 'reviewDigest'
  | 'moneyIn'
  | 'possibleDuplicates'
  | 'statements'
  | 'moneyTips';

/** Where clicking a notification goes. */
export type NotificationTarget =
  | { kind: 'update' }
  | { kind: 'recurring'; id: number }
  | { kind: 'transaction'; id: number }
  | { kind: 'category'; id: number | null; month: string }
  | { kind: 'transactions'; filter: 'review' | 'search' | 'duplicates' | 'suggested'; text?: string }
  | { kind: 'import' }
  | { kind: 'insights' };

export interface NewNotification {
  key: string;
  kind: NotificationKind;
  title: string;
  body: string;
  target: NotificationTarget;
  profileId: number | null;
}

export interface AppNotification extends NewNotification {
  id: number;
  createdAt: string;
  read: boolean;
  delivered: boolean;
}

/** A past import, for the Import page's Recent imports (mirrors imports.rs). */
export interface ImportRecord {
  id: number;
  sourceId: number;
  sourceName: string;
  fileName: string;
  importedAt: string;
  importedRows: number;
  skippedRows: number;
  /** Rows from this file still present. */
  remaining: number;
  /** The statement's closing balance when the file said one (held positive, owed negative). */
  balanceCents?: number | null;
  balanceOn?: string | null;
}

/** Everything "Your money habits" needs from all of history (crates/core/src/habits.rs). */
export interface HabitMonth {
  month: string;
  incomeCents: number;
  spendCents: number;
  essentialCents: number;
  toSavingsCents: number;
}
export interface FlexMonth {
  categoryId: number;
  month: string;
  cents: number;
}
/** A spending category's total in one month and how many transactions made it (needs, wants and bill charges). */
export interface CategoryMonth {
  categoryId: number;
  month: string;
  cents: number;
  count: number;
  /** How much of it was charges on an active bill (paid once, not at a daily pace). */
  billCents: number;
}
export interface DaySpend {
  day: string;
  cents: number;
}
export interface MerchantStat {
  name: string;
  visits: number;
  totalCents: number;
}
export interface HabitsData {
  firstMonth: string | null;
  currentMonth: string;
  months: HabitMonth[];
  flexible: FlexMonth[];
  /** Every spending category per month, this month and the 6 before it, minus ignored tags ("higher than usual"). */
  spending: CategoryMonth[];
  daysThisMonth: DaySpend[];
  merchants: MerchantStat[];
  billsRaisedLast12: number;
}

/** What a category change did to the rest of history. */
export interface CategoryChange {
  /** Other rows from the same merchant that moved with it. */
  moved: number;
  merchant: string;
  /** Rows from similar merchants that got it as a suggestion. */
  suggested: number;
  /** A payment app or gas station: nothing moved; ask about the others with sameMerchant. */
  platform: boolean;
  /** The merchant's other rows in another category that didn't move because you set them yourself: ask about them. */
  held: number;
  /** Asked first: the merchant's other rows that would move, waiting for your answer (nothing else moved). */
  waiting: number;
  /** The undo step this change made (for the note's Undo and Only this one); null when nothing changed. */
  step: number | null;
}

// ----- net worth (crates/core/src/net_worth) -----

export type AssetKind = 'home' | 'vehicle' | 'cash' | 'metals' | 'investments' | 'other';
export type DebtKind = 'mortgage' | 'car' | 'student' | 'personal' | 'other';

/** An account's balance on a day: its newest statement or set balance, rolled with its own transactions. */
export interface AccountBalance {
  sourceId: number;
  /** In the account's currency: held positive, owed negative. */
  cents: number;
  currency: string;
  /** In your display currency, at the day's rate. */
  displayCents: number;
  origin: 'statement' | 'set';
  anchorOn: string;
  /** Transactions added since it (0 when rolled back). */
  since: number;
}

export interface AccountLine {
  sourceId: number;
  name: string;
  accountType: AccountType | null;
  profileId: number;
  balance: AccountBalance | null;
  /** An investment account (it has holdings snapshots): its latest snapshot on or before the day. */
  investment?: InvestmentValue | null;
}

export interface AssetLine {
  id: number;
  name: string;
  kind: AssetKind;
  profileId: number | null;
  /** Its latest value on or before the day; null before its first. */
  cents: number | null;
  on: string | null;
}

export interface DebtDetails {
  name: string;
  kind: DebtKind;
  profileId: number | null;
  /** Yearly rate in basis points (6.10% = 610). */
  aprBp: number | null;
  paymentCents: number | null;
  /** The bill that pays it. */
  paidBy: number | null;
}

export interface DebtBalance {
  /** Owed, positive. */
  cents: number;
  anchorOn: string;
  /** Worked out from payments since, not set by you. */
  estimate: boolean;
  payments: number;
}

export interface DebtLine extends DebtDetails {
  id: number;
  balance: DebtBalance | null;
  /** Months left, or null when the payment doesn't cover the interest (or there's no payment). */
  payoffMonths: number | null;
  monthInterestCents: number | null;
}

export interface NetWorth {
  accounts: AccountLine[];
  assets: AssetLine[];
  debts: DebtLine[];
  missingBalances: number;
  assetsCents: number;
  debtsCents: number;
  /** What debts owed when this month began less what they owe now (negative: they grew). */
  paidDownCents: number;
}

export interface NetWorthPoint {
  on: string;
  assetsCents: number;
  debtsCents: number;
  /** Something isn't known yet this day (added later): its first value is carried back, drawn as an estimate. */
  estimated: boolean;
}

export interface NewAsset {
  name: string;
  kind: AssetKind;
  profileId: number | null;
  cents: number;
  on: string;
}

export interface NewDebt extends DebtDetails {
  /** Owed, positive. */
  cents: number;
  on: string;
}

export interface NewGoal {
  name: string;
  targetCents: number;
  byDate: string | null;
  /** Progress by hand, when not linked to an account. */
  haveCents: number | null;
  /** The account whose balance is the progress. */
  sourceId: number | null;
  profileId: number | null;
}

export interface Goal extends NewGoal {
  id: number;
}

// ----- brokerage import (crates/core/src/import/positions.rs, net_worth/holdings.rs) -----

export type HoldingKind = 'cash' | 'ticker' | 'fund' | 'crypto' | 'option';

export interface Holding {
  symbol: string;
  description: string;
  kind: HoldingKind;
  /** Millionths of a share. */
  quantityMicros: number | null;
  /** Millionths of a dollar. */
  priceMicros: number | null;
  valueCents: number;
  costCents: number | null;
}

export interface SavedSnapshot {
  id: number;
  sourceId: number;
  asOf: string;
  totalCents: number;
  costCents: number | null;
  /** Only a total (a statement's opening value), no holdings. */
  opening: boolean;
  /** From a statement (a PDF) rather than a positions file. */
  fromStatement: boolean;
  holdings: Holding[];
}

export interface InvestmentValue {
  asOf: string;
  totalCents: number;
  costCents: number | null;
  displayCents: number;
  fromStatement: boolean;
  opening: boolean;
  snapshotId: number;
  /** Valued at daily closes up to this day (prices on); null: the file's values. */
  pricedOn?: string | null;
  dayChangeCents?: number | null;
}

export interface PreviewAccount {
  number: string;
  /** Something the review should say (Coinbase's estimate). */
  note?: string | null;
  ending: string;
  name: string;
  suggestedName: string;
  matchedSource: number | null;
  totalCents: number;
  holdings: number;
}

export interface PositionsPreview {
  fileHash: string;
  broker: string;
  /** What the file is ("Schwab positions"). */
  format?: string;
  asOf: string | null;
  accounts: PreviewAccount[];
}

export interface PositionsReport {
  asOf: string;
  format?: string;
  accounts: { sourceId: number; name: string; totalCents: number }[];
}

/** A symbol whose daily prices are due (price-updates), and where to ask. */
export interface PriceDue {
  symbol: string;
  yahooUrl: string;
  krakenUrl: string | null;
}

/** One account's part of a combined holding (investments-view). */
export interface HoldingPart {
  sourceId: number;
  name: string;
  asOf: string;
  quantityMicros: number | null;
  /** In your display currency. */
  valueCents: number;
  costCents: number | null;
}

export type AssetType = 'stocks' | 'etfs' | 'stocks_etfs' | 'funds' | 'crypto' | 'options' | 'cash' | 'other';

/** A holding across every account that holds it. */
export interface CombinedHolding {
  /** The symbol (upper case); `cash`; or `desc:` and the description. */
  key: string;
  symbol: string;
  description: string;
  assetType: AssetType;
  quantityMicros: number | null;
  priceMicros: number | null;
  priceOn: string | null;
  changeCents: number | null;
  valueCents: number;
  costCents: number | null;
  costUnknown: number;
  accounts: HoldingPart[];
}

export interface AllocationSlice {
  assetType: AssetType;
  valueCents: number;
  /** Of the positive slices' sum; 0 for a negative slice. */
  shareBp: number;
}

export interface Mover {
  key: string;
  changeCents: number;
  valueCents: number;
  changeBp: number;
}

/** One investment account on a day. */
export interface AccountValue {
  sourceId: number;
  name: string;
  asOf: string;
  valueCents: number;
  dayChangeCents: number | null;
  pricedOn: string | null;
}

/** Every investment account on a day. */
export interface Investments {
  accounts: number;
  /** Each account, largest first. */
  accountValues: AccountValue[];
  totalCents: number;
  dayChangeCents: number | null;
  pricedOn: string | null;
  asOf: string | null;
  allocation: AllocationSlice[];
  holdings: CombinedHolding[];
  gainers: Mover[];
  losers: Mover[];
}

export interface InvestmentsPoint {
  on: string;
  cents: number;
  /** An account not known yet this day is counted at its first value. */
  estimated: boolean;
}

/** What changed in one account since its previous file. */
export interface HoldingChange {
  sourceId: number;
  name: string;
  change: 'more' | 'fewer' | 'new' | 'sold';
  since: string;
  quantityDeltaMicros: number | null;
  previousValueCents: number | null;
}

/** A holding's page. */
export interface HoldingDetail {
  holding: CombinedHolding | null;
  closes: { day: string; closeMicros: number }[];
  changes: HoldingChange[];
}
