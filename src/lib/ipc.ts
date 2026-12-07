import { MONTH_START_SETTING, cycleOf, readStartDay } from './cycle';
import { emptyPriceStore, valueOn as valuePriced, type Priced, type PriceStore } from './prices';
import { readPositionsCsv, UNKNOWN_CSV, ending as positionsEnding, suggestedName as positionsName, type Positions } from './positions';
import { emptyNetWorthStore, netWorthHistory, netWorthSummary, type NetWorthData, type NetWorthStore } from './net-worth-memory';
import { planEnd, planNumbers } from './plan-end';
/**
 * The boundary between the React app and the Rust core.
 * Components never call Tauri directly; they go through `ipc()` so tests can
 * swap in the in-memory implementation.
 */

import type { BillPriceChange, HoldingDetail, Investments, InvestmentsPoint, PastedItem, PriceAnswer, PriceChange, PriceCheck, PriceDue } from './types';
import { holdingDetail, investmentsHistory, investmentsSummary } from './investments';
import type { CategoryChange, AccountChoice, AccountClue, AccountPatch, AppNotification, StatementCandidate, MergeReport, MoveReport, TypeGuess, DuplicateFlag, DuplicateResolution, ImportRecord, NewNotification, UndoState } from './types';
import { UNDO_LABELS, createUndoStack, fileName } from './undo-memory';
import { typeGuesses } from './account-types';
import { builtinRates, shownFor, type Shown } from './fx';
import { DUPLICATE_TAG_NAME, duplicatesBeforeDelete, openFlagFor, settle, stillFlagged } from './duplicates-memory';
import type {
  BudgetStatus,
  CashFlow,
  Category,
  CategoryGroup,
  CategoryPatch,
  CategoryMeta,
  CategoryTotal,
  FxRate,
  GroupTarget,
  MonthlyTotal,
  NewCategory,
  Profile,
  LegacyReport,
  Recurring,
  Source,
  ImportOptions,
  ImportPreview,
  ImportReport,
  PdfTextDto,
  SplitPart,
  TimeRange,
  Transaction,
  TransactionFilter,
  TransactionPatch,
  WatchScan,
  RecatTarget,
  RecatMatch,
  RuleInputDto,
  OtherGroup,
  FtProposal,
  FtChoice,
  FtReport,
  FtTarget,
  TxType,
  NewRecurring,
  SavedRecurring,
  MatchReport,
  RecurringStatus,
  BudgetPlan,
  RebalanceScope,
  AssetKind,
  DebtDetails,
  Goal,
  NetWorth,
  NetWorthPoint,
  NewAsset,
  NewDebt,
  NewGoal,
  SavedSnapshot,
  StatementInfo,
  Tag,
  TagPatch,
  HabitsData,
} from './types';
import { createNotificationInbox } from './notifications-memory';
import { defaultEssential } from './essential';
import { IGNORED_TAGS_SETTING, moneyHabitsFrom } from './habits-memory';
import { configFrom, KEY as NOTIFICATION_CONFIG_KEY, OLD_HORIZON_KEY } from './notification-config';
import { produceCandidates } from './notification-producers';

const BASELINED_KEY = 'notifications.baselined_at';
import { MIN_CONTAINS, isPaymentPlatform, normalizeDescription } from './recategorize';
import { REVIEW_ALL_SETTING } from './types';
import {
  budgetStatus,
  cashFlow,
  categoryTotals,
  detectRecurring,
  monthlyTotals,
  resolveRange,
} from './analytics';
import { amountOff, byAmount, parseQuery, runSearch, splitAmount, type AmountQuery } from './search';
import { normalizedName } from './category-names';
import { budgetsForMonth } from './budget-plan';

export type { Profile } from './types';

export interface Ipc {
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  listProfiles(): Promise<Profile[]>;
  createProfile(name: string, color?: string | null): Promise<number>;
  renameProfile(id: number, name: string): Promise<void>;
  deleteProfile(id: number): Promise<void>;
  listSources(): Promise<Source[]>;

  listTransactions(filter: TransactionFilter): Promise<Transaction[]>;
  countTransactions(filter: TransactionFilter): Promise<number>;
  updateTransaction(id: number, patch: TransactionPatch): Promise<void>;
  bulkUpdateTransactions(ids: number[], patch: TransactionPatch): Promise<number>;
  splitTransaction(id: number, parts: SplitPart[]): Promise<number[]>;
  unsplitTransaction(id: number): Promise<void>;
  transactionChildren(id: number): Promise<Transaction[]>;

  listCategoryGroups(): Promise<CategoryGroup[]>;
  listCategories(): Promise<Category[]>;
  createCategory(cat: NewCategory): Promise<number>;
  updateCategory(id: number, patch: CategoryPatch): Promise<void>;
  /** Delete a category; its transactions move to Other. Other can't be deleted. */
  deleteCategory(id: number): Promise<{ moved: number }>;
  /** How many transactions (including split parts) deleting the category would move. */
  categoryUsage(id: number): Promise<number>;
  moveCategoryToGroup(id: number, target: GroupTarget): Promise<void>;
  renameGroup(id: number, name: string): Promise<void>;
  /** Give each category in the group its own group and remove the group. */
  ungroup(id: number): Promise<void>;

  /** Change the type of transactions; categories that don't fit the new type are cleared. */
  setTransactionType(ids: number[], type: TxType): Promise<number>;
  /** A manual change: set the category, mark it yours, learn the merchant, and move the merchant's other rows
   *  (not yours or locked ones) with it; similar merchants get it as a suggestion. */
  setTransactionCategory(id: number, categoryId: number): Promise<CategoryChange>;
  /** "Only this one" after a change that moved other rows: take that change back, then change just this row
   *  (no merchant saved). One undo step. */
  keepOnlyThisOne(id: number, categoryId: number, step: number): Promise<void>;
  /** The other transactions with exactly this one's name, not already in the category (yours included): what to
   *  ask about after a payment app's change. */
  sameMerchant(id: number, categoryId: number): Promise<RecatMatch[]>;
  /** One category for the transactions you selected: each becomes yours, nothing else moves. Returns how many. */
  setCategories(ids: number[], categoryId: number): Promise<number>;
  /** Undo step `step` only while it is still the latest; rejects otherwise. Returns its label. */
  undoStep(step: number): Promise<string | null>;
  /** Take the suggested categories; the other side of a suggested transfer comes too. Returns rows changed. */
  acceptSuggestions(ids: number[]): Promise<number>;
  /** Keep the current categories (they become yours) and drop the suggestions. Returns rows changed. */
  rejectSuggestions(ids: number[]): Promise<number>;
  /** Rows with a category to check, in one profile or all (null). */
  suggestionCount(profileId: number | null): Promise<number>;
  /** Forget learned merchants and what the classifier learned (the starter list is taught again). */
  resetLearning(): Promise<void>;
  /** Transactions (all profiles) a change would move, newest first; rows already in the category are left out. */
  previewRecategorize(target: RecatTarget, categoryId: number): Promise<RecatMatch[]>;
  /** Move the unlocked transactions among `ids`, marking them reviewed. Returns how many changed. */
  applyRecategorize(ids: number[], categoryId: number): Promise<number>;
  /** Save a rule for future imports, replacing one with the same kind and pattern. */
  saveRule(rule: RuleInputDto): Promise<number>;
  /** Other's transactions grouped by merchant, largest first. */
  otherGroups(): Promise<OtherGroup[]>;
  previewFtModel(modelJson: string): Promise<FtProposal[]>;
  /** Learn the chosen merchants and move their Other transactions (the app backs up first). */
  importFtModel(choices: FtChoice[]): Promise<FtReport>;
  /** Delete transactions (with their split parts and tags; refund links cleared). Backs up first in the app. */
  deleteTransactions(ids: number[]): Promise<number>;
  /** Past imports, newest first. */
  listImports(): Promise<ImportRecord[]>;
  /** Remove what an import added (never rows it skipped) so the file can be imported again. Backs up first. */
  undoImport(id: number): Promise<number>;
  /** The open possible-duplicate flag a transaction is part of (as either row), or null. */
  duplicateFlagFor(txId: number): Promise<DuplicateFlag | null>;
  /** Delete this one, delete the other one, or keep both (the pair is never flagged again). */
  resolveDuplicate(flagId: number, resolution: DuplicateResolution): Promise<void>;
  /** Move what an import brought in to another account (rows it already has are dropped). */
  moveImport(importId: number, sourceId: number): Promise<MoveReport>;
  /** What merging one account into another would do (nothing changes). */
  previewMergeAccounts(from: number, into: number): Promise<MergeReport>;
  /** Merge one account into another (Settings › Accounts): one undo step, "Merge A into B". */
  mergeAccounts(from: number, into: number): Promise<MergeReport>;
  /** What each account with no type looks like, and why (nothing changes). */
  accountTypeGuesses(profileId: number | null): Promise<TypeGuess[]>;
  /** Set every guessed type: one undo step ("Set Account Types"). Returns how many. */
  applyTypeGuesses(profileId: number | null): Promise<number>;
  /** Set or clear an account's default tag; returns how many existing transactions were tagged. */
  setAccountDefaultTag(sourceId: number, tagId: number | null, alsoExisting: boolean): Promise<number>;
  accountClues(sourceId: number): Promise<AccountClue[]>;
  /** The built-in exchange rates: currencies and the last month they cover. */
  fxInfo(): Promise<{ currencies: string[]; latestMonth: string }>;
  /** Statement-looking files in the watched folder and (if on) Downloads. */
  statementCandidates(): Promise<StatementCandidate[]>;
  /** A found file's bytes (only files in those places can be read). */
  readStatement(path: string): Promise<ArrayBuffer>;
  updateAccount(sourceId: number, patch: AccountPatch): Promise<void>;
  /** Make a folder for each account in the watched folder (desktop app). */
  createAccountFolders(profileId: number): Promise<{ folder: string; created: string[] }>;
  forgetAccountClue(clueId: number): Promise<void>;
  /** Take back the latest change; returns what was undone, or null when there's nothing to undo. */
  undo(): Promise<string | null>;
  /** Put back the latest undone change; returns what was redone, or null. */
  redo(): Promise<string | null>;
  /** What the Edit menu shows next to Undo and Redo. */
  undoState(): Promise<UndoState>;
  /** Notification center: the inbox behind the bell (see notifications.rs). */
  notificationsList(profileId: number | null): Promise<AppNotification[]>;
  /** Store an event unless its key was seen; `read` marks a quiet baseline item. Null when it already existed. */
  notificationsAdd(n: NewNotification, read: boolean): Promise<AppNotification | null>;
  notificationsMarkRead(id: number): Promise<void>;
  notificationsMarkAllRead(profileId: number | null): Promise<void>;
  notificationsDismiss(id: number): Promise<void>;
  /** Unread items whose banner hasn't been shown. */
  notificationsPending(profileId: number | null): Promise<AppNotification[]>;
  notificationsMarkDelivered(ids: number[]): Promise<void>;
  /**
   * Detect today's events and return the new notifications. Baseline mode (first run, or after the settings change)
   * stores what's already true as read, without banners.
   */
  notificationsRefresh(today: string, baseline: boolean): Promise<AppNotification[]>;
  /** Write a full copy of the database to `path` (a file the person chose). */
  backupDatabase(path: string): Promise<void>;
  /** Write learned merchants and rules to `path`, leaving out anything that identifies the person. */
  exportRules(path: string): Promise<{ learned: number; rules: number; leftOut: number }>;

  analyticsMonthly(profileId: number | null, range: TimeRange, today: string): Promise<MonthlyTotal[]>;
  analyticsCategories(profileId: number | null, range: TimeRange, today: string): Promise<CategoryTotal[]>;
  analyticsBudgets(profileId: number | null, today: string): Promise<BudgetStatus[]>;
  analyticsCashflow(profileId: number | null, range: TimeRange, today: string): Promise<CashFlow>;
  analyticsRecurring(profileId: number | null, today: string): Promise<Recurring[]>;
  /** All of history for "Your money habits", in the display currency. */
  moneyHabits(profileId: number | null, today: string): Promise<HabitsData>;
  /** Every saved recurring bill (all statuses), built from its linked charges. */
  listRecurring(profileId: number | null): Promise<Recurring[]>;
  /** Detected bills no saved recurring covers (and not dismissed). */
  recurringSuggestions(profileId: number | null): Promise<Recurring[]>;
  /** How many unlinked charges a rule would claim. */
  previewRecurring(rule: NewRecurring): Promise<number>;
  /** The unlinked charges a rule would claim, oldest first. */
  previewRecurringMatches(rule: NewRecurring): Promise<Transaction[]>;
  /** Create a bill; charges in `exclude` are left out for good ("not recurring"). */
  createRecurring(rule: NewRecurring, exclude?: number[]): Promise<number>;
  /** Save new rules and re-match past charges. */
  updateRecurring(id: number, rule: NewRecurring): Promise<MatchReport>;
  setRecurringStatus(id: number, status: RecurringStatus): Promise<void>;
  /** Which credits pay a bill back (null = undecided, [] = not paid back); its charges are left alone. */
  setRecurringPaidBackBy(id: number, names: string[] | null): Promise<void>;
  /** Remove a bill; its charges keep everything but the link. */
  deleteRecurring(id: number): Promise<void>;
  /** "Not recurring": unlink a charge so no bill claims it again. */
  unlinkRecurring(transactionId: number): Promise<void>;
  /** A prefilled bill for "Make recurring" on a transaction. */
  draftRecurring(transactionId: number): Promise<NewRecurring>;
  dismissSuggestion(merchant: string): Promise<void>;
  /** Charges that may be a bill at a new price, waiting for an answer (newest first). */
  priceChecks(): Promise<PriceCheck[]>;
  priceCheckFor(transactionId: number): Promise<PriceCheck | null>;
  /** Answer once; "separate" returns the prefilled form for the charge's own bill. */
  answerPriceCheck(id: number, answer: PriceAnswer): Promise<NewRecurring | null>;
  /** "New price? Yes" for a charge already on its bill: the bill costs this from that day. */
  confirmChargePrice(txId: number): Promise<void>;
  /** A bill's price changes, newest first. */
  priceHistory(recurringId: number): Promise<PriceChange[]>;
  /** Each bill's latest price change. */
  latestPriceChanges(): Promise<BillPriceChange[]>;
  /** Pairs of bills (older first) that look like the same subscription. */
  lookAlikeRecurrings(): Promise<[number, number][]>;
  /** Merge two bills into the older one; returns the bill kept. */
  mergeRecurrings(a: number, b: number): Promise<number>;
  /** "Not the same subscription": never suggest merging these two. */
  keepRecurringsApart(a: number, b: number): Promise<void>;

  /** Every tag in creation order, with use counts. */
  listTags(): Promise<Tag[]>;
  /** A new tag; without a color it takes the next one in the palette. Names are unique ignoring case. */
  createTag(name: string, color?: string | null): Promise<number>;
  updateTag(id: number, patch: TagPatch): Promise<void>;
  /** Remove a tag; its transactions keep everything else. */
  deleteTag(id: number): Promise<void>;
  /** Put tags on transactions; returns how many new links were made. */
  addTags(ids: number[], tagIds: number[]): Promise<number>;
  /** Take tags off transactions; returns how many links were removed. */
  removeTags(ids: number[], tagIds: number[]): Promise<number>;

  /** Budgets beyond each category's default: month overrides, shared group budgets, rollovers. */
  getBudgetPlan(): Promise<BudgetPlan>;
  /** Without a month: the default for all months (clears every override). With one: that month's override; null removes it. */
  setBudget(categoryId: number, month: string | null, amountCents: number | null): Promise<void>;
  /** A shared budget for a group; null goes back to the sum of its categories. */
  setGroupBudget(groupId: number, amountCents: number | null): Promise<void>;
  /** Roll leftovers forward from a month ('YYYY-MM'); null stops. */
  setRollover(categoryId: number, since: string | null): Promise<void>;
  /** Save a rebalance; the total budget must not change. */
  applyRebalance(changes: { categoryId: number; amountCents: number }[], scope: RebalanceScope, month: string): Promise<void>;
  /** Change budgets in one undo step named `label`, the total free to change: this month's or from `month` on (covering
   *  an overrun, or raising a budget to what it usually costs). */
  coverBudgets(label: string, changes: { categoryId: number; amountCents: number }[], scope: RebalanceScope, month: string): Promise<void>;
  // ----- net worth (crates/core/src/net_worth) -----
  /** Where you stand on `today`: accounts, assets, loans, totals and what was paid down this month. */
  netWorth(profileId: number | null, today: string): Promise<NetWorth>;
  /** Assets and debts every `stepDays` from `from`, and on `to`. */
  netWorthHistory(profileId: number | null, from: string, to: string, stepDays: number): Promise<NetWorthPoint[]>;
  /** "Balance today" on an account: held positive, owed negative. */
  setAccountBalance(sourceId: number, cents: number, on: string): Promise<void>;
  addAsset(asset: NewAsset): Promise<number>;
  setAssetValue(id: number, cents: number, on: string): Promise<void>;
  updateAsset(id: number, name: string, kind: AssetKind, profileId: number | null): Promise<void>;
  deleteAsset(id: number): Promise<void>;
  addDebt(debt: NewDebt): Promise<number>;
  updateDebt(id: number, details: DebtDetails): Promise<void>;
  setDebtBalance(id: number, cents: number, on: string): Promise<void>;
  deleteDebt(id: number): Promise<void>;
  listGoals(): Promise<Goal[]>;
  addGoal(goal: NewGoal): Promise<number>;
  updateGoal(id: number, goal: NewGoal): Promise<void>;
  deleteGoal(id: number): Promise<void>;
  /** An investment account's holdings snapshots, oldest first. */
  accountSnapshots(sourceId: number): Promise<SavedSnapshot[]>;
  /** Daily prices (price-updates): symbols due now (none while off), a fetched response saved, a failure noted, and an
   *  account's latest snapshot valued on a day. */
  pricesDue(now: string): Promise<PriceDue[]>;
  savePrices(symbol: string, source: 'yahoo' | 'kraken', text: string, now: string): Promise<number>;
  priceFailed(symbol: string, now: string): Promise<void>;
  pricedHoldings(sourceId: number, day: string): Promise<Priced | null>;
  /** Investments (investments-view): every investment account combined on a day, its total over time, and a holding's
   *  page by its key. */
  investments(profileId: number | null, day: string): Promise<Investments>;
  investmentsHistory(profileId: number | null, from: string, to: string, stepDays: number): Promise<InvestmentsPoint[]>;
  holdingDetail(profileId: number | null, key: string, day: string): Promise<HoldingDetail | null>;
  /** Set several budgets from `month` on, as one undoable change (the suggested budget). */
  applyBudgets(month: string, items: { categoryId: number; amountCents: number }[]): Promise<void>;
  /** Budget from a pasted list: the reviewed lines as budgets, bills and new categories, one undoable change. Returns
   *  how many were saved. */
  applyPastedList(month: string, items: PastedItem[]): Promise<number>;

  /** The statement file a transaction came from and the extra columns it had. */
  statementInfo(id: number): Promise<StatementInfo>;

  fxUpsertMany(rates: FxRate[]): Promise<number>;
  fxRateOn(base: string, quote: string, on: string): Promise<number | null>;
  fxLatest(base: string, quote: string): Promise<number | null>;
  fxConvertCents(cents: number, base: string, quote: string, on: string): Promise<number | null>;

  searchTransactions(profileId: number | null, query: string, today: string, limit?: number): Promise<Transaction[]>;


  migrateLegacyJson(transactionsJson: string, modelJson?: string | null): Promise<LegacyReport>;
  scanWatchedFolder(): Promise<WatchScan>;

  /** Import a statement; without `account`, an unrecognized one comes back with `needsAccount` (nothing imported). */
  /** Import a statement, or pause it for review (`needsReview`) per `options` (default: review new accounts). */
  importCsvText(profileId: number, path: string, text: string, account?: AccountChoice, options?: ImportOptions): Promise<ImportReport>;
  importOfxText(profileId: number, path: string, text: string, account?: AccountChoice, options?: ImportOptions): Promise<ImportReport>;
  importPdfDoc(profileId: number, path: string, doc: PdfTextDto, fileHash: string, account?: AccountChoice, options?: ImportOptions): Promise<ImportReport>;
}

let current: Ipc | null = null;

export function setIpc(impl: Ipc): void {
  current = impl;
}

export function ipc(): Ipc {
  if (!current) throw new Error('ipc not initialised: call setIpc() first');
  return current;
}

/** Copilot's tag colors as its picker lays them out, two rows of seven (mirrors `tags::PALETTE`). */
export const TAG_PALETTE = [
  '#e5484d', '#e35f2e', '#e8904a', '#b07a3c', '#ddb24a', '#e9d44a', '#a9b94a', '#5cb85c',
  '#6ccdc6', '#4a8ef0', '#7c6cf0', '#9a5cf0', '#d93fb8', '#b54ef0',
] as const;

/** Palette positions new tags take in turn: far-apart hues first (mirrors `tags::NEW_TAG_ORDER`). */
export const NEW_TAG_ORDER = [0, 7, 11, 9, 2, 8, 12, 4, 10, 1, 6, 13, 3, 5] as const;

export const TAG_MAX_NAME = 40;

export interface MemoryIpcSeed {
  /** Net worth to start with; a loan can name the bill that pays it (`paidByBill`), found once bills are saved. */
  /** Daily closes already fetched (the browser preview never fetches). */
  prices?: PriceStore;
  netWorth?: Partial<Omit<NetWorthStore, 'debts'>> & { debts?: (NetWorthStore['debts'][number] & { paidByBill?: string })[] };
  settings?: Record<string, string>;
  /** Bills saved before any are detected (the sample data's yearly, one-time and installment bills). */
  bills?: NewRecurring[];
  /** Past imports and the transactions each one added (imports themselves only run in the app). */
  imports?: (Omit<ImportRecord, 'remaining'> & { transactionIds: number[] })[];
  profiles?: Profile[];
  sources?: Source[];
  transactions?: Transaction[];
  groups?: CategoryGroup[];
  categories?: Category[];
  fxRates?: FxRate[];
  tags?: Omit<Tag, 'count'>[];
  /** Possible duplicates found by earlier imports. */
  duplicateFlags?: DuplicateFlag[];
  /** What each account is recognized by. */
  accountClues?: (AccountClue & { sourceId: number })[];
  /** Files in the watched folder or Downloads, for background imports. */
  files?: { path: string; text: string; modifiedMs: number; from: 'watched' | 'downloads' }[];
  /** Statement file and columns by transaction id. */
  statements?: Record<number, Omit<StatementInfo, 'sourceName'>>;
}

const DEFAULT_GROUPS: CategoryGroup[] = [
  { id: 1, name: 'Food & Drink', emoji: '🍽️', color: '#ff9500', sortOrder: 0 },
  { id: 2, name: 'Transportation', emoji: '🚗', color: '#5856d6', sortOrder: 1 },
  { id: 3, name: 'Home', emoji: '🏠', color: '#34c759', sortOrder: 2 },
];

const DEFAULT_CATEGORIES: Category[] = [
  { id: 10, groupId: 1, name: 'Groceries', emoji: '🛒', color: null, budgetCents: 60000, excluded: false, kind: 'expense', sortOrder: 0, archived: false },
  { id: 20, groupId: 2, name: 'Fuel', emoji: '⛽', color: null, budgetCents: 15000, excluded: false, kind: 'expense', sortOrder: 1, archived: false },
];

/** Mirrors `TransactionFilter::where_clause`; `wordsOnly` reads a number in the search as a word ("sr 520"). */
function matches(t: Transaction, f: TransactionFilter, wordsOnly = false): boolean {
  if (f.profileId != null && t.profileId !== f.profileId) return false;
  if (f.from && t.postedOn < f.from) return false;
  if (f.to && t.postedOn > f.to) return false;
  if (f.categoryIds?.length && (t.categoryId == null || !f.categoryIds.includes(t.categoryId))) return false;
  if (f.sourceIds?.length && !f.sourceIds.includes(t.sourceId)) return false;
  if (f.reviewed != null && t.reviewed !== f.reviewed) return false;
  if (f.suggested != null && (t.suggestedCategoryId != null) !== f.suggested) return false;
  if (f.months?.length && !f.months.includes(t.postedOn.slice(0, 7))) return false;
  if (f.types?.length && !f.types.includes(t.txType ?? 'regular')) return false;
  if (f.tagIds?.length && !(t.tagIds ?? []).some((id) => f.tagIds!.includes(id))) return false;
  if (f.recurringIds?.length && (t.recurringId == null || !f.recurringIds.includes(t.recurringId))) return false;
  if (f.merchants?.length && !f.merchants.some((m) => m.trim().toLowerCase() === t.merchant.toLowerCase())) return false;
  if (f.text?.trim()) {
    const [amount, words] = wordsOnly ? [null, f.text.trim()] : splitAmount(f.text.trim());
    if (amount && amountOff(t, amount) == null) return false;
    const q = words.toLowerCase();
    const hay = `${t.description} ${t.merchant} ${t.notes ?? ''}`.toLowerCase();
    if (q && !hay.includes(q)) return false;
  }
  return true;
}

/** Mirrors `TransactionFilter::resolved`: the amount in the search, or null when it's read as words (it matches no
 *  amount, or there's none). */
function searchAmount(rows: Transaction[], f: TransactionFilter): AmountQuery | null {
  const amount = f.text?.trim() ? splitAmount(f.text.trim())[0] : null;
  return amount && rows.some((t) => matches(t, f)) ? amount : null;
}

function newestFirst(a: Transaction, b: Transaction): number {
  if (a.postedOn !== b.postedOn) return a.postedOn < b.postedOn ? 1 : -1;
  return b.id - a.id;
}

/** In-memory implementation for tests and for the browser outside Tauri. */
/** Maps and Sets as arrays, so two snapshots can be compared as JSON. */
const serializable = (v: unknown): unknown =>
  v instanceof Map ? [...v].map(([k, x]) => [k, serializable(x)])
  : v instanceof Set ? [...v]
  : Array.isArray(v) ? v.map(serializable)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, serializable(x)]))
  : v;

/** A CSV's closing balance from its Balance column (mirrors import/balance.rs): the latest date's last transaction,
 *  last in an oldest-first file, first in a newest-first one. */
function csvBalance(lines: string[][]): { cents: number; on: string } | null {
  const head = lines[0].map((h) => h.toLowerCase());
  const dateCol = head.findIndex((h) => /date/.test(h));
  const balCol = head.findIndex((h) => ['balance', 'running balance', 'runningbalance', 'current balance', 'ending balance'].includes(h));
  if (dateCol < 0 || balCol < 0) return null;
  const rows = lines.slice(1).flatMap((c) => (c[dateCol] && c[balCol] && !Number.isNaN(Number(c[balCol])) ? [{ on: c[dateCol], cents: Math.round(Number(c[balCol]) * 100) }] : []));
  if (!rows.length) return null;
  const newestFirst = rows[0].on > rows[rows.length - 1].on;
  const latest = rows.reduce((m, r) => (r.on > m ? r.on : m), rows[0].on);
  const onLatest = rows.filter((r) => r.on === latest);
  return newestFirst ? onLatest[0] : onLatest[onLatest.length - 1];
}

/** A file's fingerprint for review (the desktop app uses SHA-256). */
function textHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `mem-${(h >>> 0).toString(16)}-${text.length}`;
}

export function createMemoryIpc(seed: MemoryIpcSeed = {}): Ipc {
  const settings = new Map(Object.entries(seed.settings ?? {}));
  const profiles = seed.profiles ?? [{ id: 1, name: 'Me', color: '#5b8cff', sortOrder: 0 }];
  const sources = seed.sources ?? [{ id: 1, profileId: 1, name: 'Imported', kind: 'csv' as const, institution: null, currency: 'USD' }];
  const transactions = (seed.transactions ?? []).map((t) => ({ ...t }));
  const groups = seed.groups ?? DEFAULT_GROUPS.map((g) => ({ ...g }));
  // Like apply_default_essentials: a category that doesn't say starts as a need by its name.
  const categories: Category[] = (seed.categories ?? DEFAULT_CATEGORIES).map((c) => ({ ...c, essential: c.essential ?? (c.kind === 'expense' && defaultEssential(c.name)) }));
  let nextCatId = Math.max(0, ...categories.map((c) => c.id), ...groups.map((g) => g.id)) + 1;
  let nextTxId = Math.max(0, ...transactions.map((t) => t.id)) + 1;
  let nextProfileId = Math.max(0, ...profiles.map((p) => p.id)) + 1;
  const children = new Map<number, Transaction[]>();
  const fxRates: FxRate[] = (seed.fxRates ?? []).map((r) => ({ ...r }));
  const inbox = createNotificationInbox();
  const importsLog = (seed.imports ?? []).map((i) => ({ ...i, transactionIds: [...i.transactionIds] }));
  // ----- net worth (mirror crates/core/src/net_worth) -----
  const worth: NetWorthStore = { ...emptyNetWorthStore(), ...structuredClone(seed.netWorth ?? {}) };
  const priceStore: PriceStore = structuredClone(seed.prices ?? emptyPriceStore());
  let nextWorthId = 1 + Math.max(0, ...[...worth.setBalances, ...worth.assets, ...worth.debts, ...worth.goals].map((x) => x.id));
  const worthName = (name: string) => {
    const n = name.trim();
    if (!n) throw new Error('A name is needed');
    return n;
  };
  const worthValue = (cents: number) => {
    if (cents < 0) throw new Error("A value can't be below $0");
  };
  const checkDebt = (d: DebtDetails) => {
    if (d.aprBp != null && (d.aprBp < 0 || d.aprBp > 10_000)) throw new Error('A rate is between 0% and 100%');
    if (d.paymentCents != null && d.paymentCents <= 0) throw new Error('A payment is more than $0');
    return worthName(d.name);
  };
  const checkGoal = (g: NewGoal) => {
    if (g.targetCents <= 0) throw new Error('A goal is more than $0');
    if (g.haveCents != null && g.haveCents < 0) throw new Error("What you have can't be below $0");
    return worthName(g.name);
  };
  /** A positions file (mirrors import/positions.rs `import`): snapshots per account, a review the first time. */
  const importPositions = async (profileId: number, path: string, text: string, p: Positions, options?: ImportOptions): Promise<ImportReport> => {
    const hash = textHash(text);
    const done = importsLog.find((i) => (i as { fileHash?: string }).fileHash === hash && sources.some((x) => x.id === i.sourceId && x.profileId === profileId));
    const base = { sourceName: '', inserted: 0, duplicates: 0, skipped: 0, alreadyImported: false };
    if (done) return { ...base, importId: done.id, sourceId: done.sourceId, sourceName: done.sourceName, alreadyImported: true };
    const bank = p.broker;
    const reviewed = options?.reviewedHash === hash;
    const asOf = p.asOf ?? (reviewed ? (options?.asOf ?? null) : null);
    const matched = p.accounts.map((a) => {
      const owners = [...new Set(accountClues.filter((c) => c.kind === 'last4' && (c.value === `${bank}|${positionsEnding(a.number)}` || c.value === `|${positionsEnding(a.number)}`)).map((c) => c.sourceId))];
      return owners.length === 1 ? owners[0] : null;
    });
    const answer = (n: string) => options?.positions?.find((c) => c.number === n)?.choice;
    const always = options?.review === 'always' || ((options?.review ?? 'auto') === 'auto' && settings.get(REVIEW_ALL_SETTING) === '1');
    const unanswered = p.accounts.some((a, i) => matched[i] == null && !(reviewed && answer(a.number)));
    if (unanswered || asOf == null || (always && !reviewed)) {
      return {
        ...base,
        sourceId: matched.find((m) => m != null) ?? 0,
        needsPositions: {
          fileHash: hash,
          broker: bank,
          format: p.format,
          asOf,
          accounts: p.accounts.map((a, i) => {
            // A suggested name already taken (another account in this file, or one you have) adds its last four.
            const plain = positionsName(bank, a);
            const twice = p.accounts.filter((b) => positionsName(bank, b) === plain).length > 1;
            const taken = matched[i] == null && sources.some((x) => x.profileId === profileId && x.name.toLowerCase() === plain.toLowerCase());
            const suggested = twice || taken ? `${plain} ••${positionsEnding(a.number)}` : plain;
            return { number: a.number, ending: positionsEnding(a.number), name: a.name, suggestedName: suggested, matchedSource: matched[i], totalCents: a.holdings.reduce((t, h) => t + h.valueCents, 0), holdings: a.holdings.length, note: a.note ?? undefined };
          }),
        },
      };
    }
    const saved: { sourceId: number; name: string; totalCents: number }[] = [];
    let firstImport: number | null = null;
    p.accounts.forEach((a, i) => {
      const c = reviewed ? answer(a.number) : undefined;
      let sourceId: number | null = matched[i];
      let remember = true;
      if (c?.kind === 'existing') [sourceId, remember] = [c.sourceId, c.remember];
      else if (c?.kind === 'new') {
        sourceId = Math.max(0, ...sources.map((x) => x.id)) + 1;
        remember = c.remember;
        sources.push({ id: sourceId, profileId, name: c.account.name.trim(), kind: 'csv', institution: c.account.institution, currency: 'USD', accountType: c.account.accountType, color: c.account.color, defaultTagId: c.account.defaultTagId });
      }
      if (sourceId == null) return;
      const value = `${bank}|${positionsEnding(a.number)}`;
      if (remember && !accountClues.some((x) => x.sourceId === sourceId && x.kind === 'last4' && x.value === value)) {
        accountClues.push({ id: Math.max(0, ...accountClues.map((x) => x.id)) + 1, sourceId, kind: 'last4', value });
      }
      const source = sources.find((x) => x.id === sourceId)!;
      const importId = Math.max(0, ...importsLog.map((x) => x.id)) + 1;
      firstImport ??= importId;
      importsLog.push({ id: importId, sourceId, sourceName: source.name, fileName: fileName(path), importedAt: new Date().toISOString(), importedRows: a.holdings.length, skippedRows: 0, transactionIds: [], fileHash: hash } as (typeof importsLog)[number]);
      // One snapshot per account per day.
      worth.snapshots = worth.snapshots.filter((x) => !(x.sourceId === sourceId && x.asOf === asOf));
      const costs = a.holdings.map((h) => h.costCents).filter((c): c is number => c != null);
      const total = a.holdings.reduce((t, h) => t + h.valueCents, 0);
      worth.snapshots.push({ id: nextWorthId++, sourceId, asOf, importId, totalCents: total, costCents: costs.length ? costs.reduce((x, y) => x + y, 0) : null, opening: false, fromStatement: false, holdings: structuredClone(a.holdings) });
      saved.push({ sourceId, name: source.name, totalCents: total });
    });
    return { ...base, importId: firstImport, sourceId: saved[0]?.sourceId ?? 0, sourceName: saved[0]?.name ?? '', positions: { asOf, format: p.format, accounts: saved } };
  };
  const worthData = (): NetWorthData => {
    // A seeded loan paid by a bill named in the seed: find the bill once bills are saved.
    for (const d of worth.debts as (NetWorthStore['debts'][number] & { paidByBill?: string })[]) {
      if (d.paidByBill == null) continue;
      ensureSeeded();
      d.paidBy = saved.find((b) => b.name === d.paidByBill)?.id ?? null;
      delete d.paidByBill;
    }
    const s = shown();
    return {
      store: worth,
      sources,
      transactions,
      statements: importsLog.flatMap((i) => (i.balanceCents != null && i.balanceOn ? [{ id: i.id, sourceId: i.sourceId, cents: i.balanceCents, on: i.balanceOn }] : [])),
      toDisplay: (cents, currency, on) => (currency === s.display.currency ? cents : s.transaction(cents, currency, on)),
      startDay: readStartDay(settings.get(MONTH_START_SETTING) ?? null),
      prices: priceStore,
      pricesOn: settings.get('daily_prices') === '1',
    };
  };

  // ----- budget plan (mirror `budgets.rs`) -----
  const plan: BudgetPlan = { months: [], groups: [], rollovers: [] };
  const checkMonth = (m: string) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new Error(`not a month: ${m}`);
  };
  const checkAmount = (a: number | null) => {
    if (a != null && a < 0) throw new Error("a budget can't be negative");
  };
  const categoryById = (id: number) => {
    const c = categories.find((x) => x.id === id);
    if (!c) throw new Error('not_found');
    return c;
  };
  const budgetIn = (id: number, month: string) => plan.months.find((m) => m.categoryId === id && m.month === month)?.amountCents ?? categoryById(id).budgetCents ?? 0;
  const setOverride = (id: number, month: string, amount: number | null) => {
    plan.months = plan.months.filter((m) => !(m.categoryId === id && m.month === month));
    if (amount != null) plan.months.push({ categoryId: id, month, amountCents: amount });
    plan.months.sort((a, b) => a.categoryId - b.categoryId || a.month.localeCompare(b.month));
  };
  /** Mirrors `budgets::set_budgets`: this month's overrides, or from `month` on (the default, later overrides gone). */
  const setBudgets = (changes: { categoryId: number; amountCents: number }[], scope: RebalanceScope, month: string) => {
    for (const c of changes) {
      if (scope === 'thisMonth') setOverride(c.categoryId, month, c.amountCents);
      else {
        categoryById(c.categoryId).budgetCents = c.amountCents;
        plan.months = plan.months.filter((m) => !(m.categoryId === c.categoryId && m.month >= month));
      }
    }
  };

  // ----- tags (mirror `tags.rs`) -----
  const tags: Omit<Tag, 'count'>[] = (seed.tags ?? []).map((t) => ({ ...t }));
  const duplicateFlags: DuplicateFlag[] = (seed.duplicateFlags ?? []).map((f) => ({ ...f }));
  const accountClues = (seed.accountClues ?? []).map((c) => ({ ...c }));
  /** Merge account `from` into `into` (crates/core/src/sources_merge.rs): identical rows combine (one to one, the copy's
   *  category, notes, review and tags carried over), the rest move, and so do clues, balances, holdings and goals; then
   *  `from` is removed. A dry run only counts. */
  const guessTypes = (profile: number | null) => typeGuesses(sources, transactions, (id) => worth.snapshots.some((x) => x.sourceId === id), profile);
  const mergeAccountsInto = (from: number, into: number, dry: boolean): MergeReport => {
    const a = sources.find((s) => s.id === from);
    const b = sources.find((s) => s.id === into);
    if (!a || !b) throw new Error('not_found');
    if (from === into) throw new Error("an account can't be merged into itself");
    if (a.profileId !== b.profileId) throw new Error(`${a.name} and ${b.name} belong to different profiles`);
    if (a.currency !== b.currency)
      throw new Error(`${a.name} is in ${a.currency} and ${b.name} in ${b.currency}; only accounts in the same currency can be merged`);
    const key = (t: Transaction) => `${t.profileId}|${t.postedOn}|${t.amountCents}|${t.description.trim().toLowerCase().split(/\s+/).join(' ')}`;
    const twins = new Map<string, Transaction[]>();
    for (const t of transactions) if (t.sourceId === into) twins.set(key(t), [...(twins.get(key(t)) ?? []), t]);
    const report: MergeReport = { merged: 0, moved: 0, sourceDeleted: true, clues: 0, balances: 0, holdings: 0, goals: 0, rules: 0 };
    const gone = new Set<number>();
    for (const copy of transactions.filter((t) => t.sourceId === from)) {
      const twin = twins.get(key(copy))?.shift();
      if (!twin) {
        report.moved++;
        if (!dry) copy.sourceId = into;
        continue;
      }
      report.merged++;
      if (dry) continue;
      if (!twin.categoryLocked && copy.categoryId != null && (copy.categoryLocked || twin.categoryId == null)) {
        twin.categoryId = copy.categoryId;
        twin.categoryLocked = copy.categoryLocked;
      }
      if (!twin.notes?.trim() && copy.notes?.trim()) twin.notes = copy.notes;
      if (copy.reviewed) twin.reviewed = true;
      if (copy.tagIds?.length) twin.tagIds = [...new Set([...(twin.tagIds ?? []), ...copy.tagIds])].sort((x, y) => x - y);
      for (const t of transactions) if (t.refundOf === copy.id) t.refundOf = twin.id;
      gone.add(copy.id);
    }
    const intoClues = new Set(accountClues.filter((c) => c.sourceId === into).map((c) => `${c.kind}|${c.value}`));
    const movingClues = accountClues.filter((c) => c.sourceId === from && !intoClues.has(`${c.kind}|${c.value}`));
    report.clues = movingClues.length;
    const intoDays = new Set(worth.setBalances.filter((x) => x.sourceId === into).map((x) => x.on));
    const movingBalances = worth.setBalances.filter((x) => x.sourceId === from && !intoDays.has(x.on));
    report.balances = movingBalances.length;
    const intoAsOf = new Set(worth.snapshots.filter((x) => x.sourceId === into).map((x) => x.asOf));
    const movingSnapshots = worth.snapshots.filter((x) => x.sourceId === from && !intoAsOf.has(x.asOf));
    report.holdings = movingSnapshots.length;
    const movingGoals = worth.goals.filter((g) => g.sourceId === from);
    report.goals = movingGoals.length;
    if (dry) return report;
    for (let i = transactions.length - 1; i >= 0; i--) if (gone.has(transactions[i].id)) transactions.splice(i, 1);
    for (const c of movingClues) c.sourceId = into;
    for (const x of movingBalances) x.sourceId = into;
    for (const x of movingSnapshots) x.sourceId = into;
    for (const g of movingGoals) g.sourceId = into;
    const keep = <T extends { sourceId: number }>(list: T[]) => {
      for (let i = list.length - 1; i >= 0; i--) if (list[i].sourceId === from) list.splice(i, 1);
    };
    keep(accountClues);
    keep(worth.setBalances);
    keep(worth.snapshots);
    for (const imp of importsLog) {
      if (imp.sourceId !== from) continue;
      imp.sourceId = into;
      imp.sourceName = b.name;
      imp.transactionIds = imp.transactionIds.filter((id) => !gone.has(id));
    }
    sources.splice(sources.indexOf(a), 1);
    return report;
  };
  /** Take "Possible duplicate" off a row once no open flag needs it. */
  const untagDuplicate = (txId: number) => {
    if (stillFlagged(duplicateFlags, txId)) return;
    const tag = tags.find((t) => t.name.toLowerCase() === DUPLICATE_TAG_NAME.toLowerCase());
    const row = transactions.find((t) => t.id === txId);
    if (tag && row?.tagIds) row.tagIds = row.tagIds.filter((g) => g !== tag.id);
  };
  let nextTagId = Math.max(0, ...tags.map((t) => t.id)) + 1;
  const checkedTagName = (name: string, except: number | null): string => {
    const n = name.trim();
    if (!n) throw new Error('a tag needs a name');
    if ([...n].length > TAG_MAX_NAME) throw new Error(`a tag name can be at most ${TAG_MAX_NAME} characters`);
    if (tags.some((t) => t.id !== except && t.name.toLowerCase() === n.toLowerCase())) throw new Error(`a tag named “${n}” already exists`);
    return n;
  };

  /** Rows that count toward totals: the profile's, minus excluded categories (as the core does). */
  // Display currency (mirrors crates/core/src/fx.rs): what the screens show, converted; data keeps its currency.
  const baseCurrency = () => settings.get('base_currency') || 'USD';
  const shown = () =>
    shownFor(
      { currency: settings.get('display_currency') || baseCurrency(), basis: settings.get('fx_basis') === 'latest' ? 'latest' : 'month' },
      settings.get('budget_currency') || baseCurrency(),
      baseCurrency(),
    );
  const show = (t: Transaction, s = shown()): Transaction =>
    t.currency === s.display.currency
      ? { ...t }
      : { ...t, amountCents: s.transaction(t.amountCents, t.currency, t.postedOn), currency: s.display.currency, originalAmountCents: t.amountCents, originalCurrency: t.currency };
  /** Before a budget is typed in another currency than budgets are kept in: move them all to it (as the app does). */
  const adoptDisplayCurrency = () => {
    const s = shown();
    if (s.budgetCurrency === s.display.currency) return;
    for (const c of categories) if (c.budgetCents != null) c.budgetCents = s.budget(c.budgetCents);
    for (const m of plan.months) m.amountCents = s.budget(m.amountCents);
    for (const g of plan.groups) g.amountCents = s.budget(g.amountCents);
    settings.set('budget_currency', s.display.currency);
  };
  /** Mirrors `recurrings::counts_on_for`: a monthly bill's charge within 7 days of a due date in another month counts on
   *  that due date (rent due on the 1st, paid Oct 31: Nov 1). */
  const countsOnOf = (t: Transaction): string | null => {
    const bill = t.recurringId == null ? undefined : saved.find((b) => b.id === t.recurringId);
    if (!bill || bill.frequency !== 'monthly' || bill.dayOfMonth == null) return null;
    const day = bill.dayOfMonth;
    const [y, m] = t.postedOn.split('-').map(Number);
    const toDay = (d: Date) => d.toISOString().slice(0, 10);
    const dues = [-1, 0, 1].map((k) => {
      const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
      return toDay(new Date(Date.UTC(y, m - 1 + k, Math.min(day, last))));
    });
    const apart = (d: string) => Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${t.postedOn}T00:00:00Z`)) / 86_400_000;
    const due = [...dues].sort((a, b) => apart(a) - apart(b) || a.localeCompare(b))[0];
    return due.slice(0, 7) !== t.postedOn.slice(0, 7) && apart(due) <= 7 ? due : null;
  };
  const counted = (t: Transaction): Transaction => ({ ...t, countsOn: countsOnOf(t) });

  const countedRows = (profileId: number | null) => {
    const excluded = new Set(categories.filter((c) => c.excluded).map((c) => c.id));
    const s = shown();
    return transactions
      .filter((t) => (profileId == null || t.profileId === profileId) && t.txType !== 'transfer' && (t.categoryId == null || !excluded.has(t.categoryId)))
      .map((t) => show(counted(t), s));
  };

  /** Most recent rate on or before `on`; falls back to the inverse pair. */
  const rateOn = (base: string, quote: string, on: string): number | null => {
    if (base === quote) return 1;
    const pick = (b: string, q: string) =>
      fxRates
        .filter((r) => r.base === b && r.quote === q && r.asOf <= on)
        .sort((a, c) => c.asOf.localeCompare(a.asOf))[0];
    const direct = pick(base, quote);
    if (direct) return direct.rate;
    const inverse = pick(quote, base);
    return inverse ? 1 / inverse.rate : null;
  };

  // ----- category management helpers (mirror the core's rules) -----
  let otherId: number | null = categories.find((c) => normalizedName(c.name) === 'other')?.id ?? null;
  const addGroup = (name: string): CategoryGroup => {
    const g = { id: nextCatId++, name: name.trim(), emoji: null, color: '#8e8e93', sortOrder: groups.length };
    groups.push(g);
    return g;
  };
  const otherCategory = (): Category => {
    const found = categories.find((c) => c.id === otherId);
    if (found) return found;
    const group = groups.find((g) => normalizedName(g.name) === 'other') ?? addGroup('Other');
    const created: Category = { id: nextCatId++, groupId: group.id, name: 'Other', emoji: '📦', color: null, budgetCents: null, excluded: false, kind: 'expense', sortOrder: categories.length, archived: false };
    categories.push(created);
    otherId = created.id;
    return created;
  };
  const ensureNameFree = (name: string, except?: number) => {
    const wanted = normalizedName(name);
    if (!wanted) throw new Error('category name is empty');
    const clash = categories.find((c) => c.id !== except && normalizedName(c.name) === wanted);
    if (clash) throw new Error(`a category named ${clash.name} already exists`);
  };
  const resolveTarget = (target: GroupTarget, catName: string, current: number | null): CategoryGroup => {
    if (target === 'own') {
      const same = groups.find((g) => normalizedName(g.name) === normalizedName(catName));
      if (!same) return addGroup(catName);
      if (same.id !== current && categories.some((c) => c.groupId === same.id)) {
        throw new Error(`a group named ${same.name} already exists`);
      }
      return same;
    }
    if ('existing' in target) {
      const g = groups.find((x) => x.id === target.existing);
      if (!g) throw new Error(`group ${target.existing} not found`);
      return g;
    }
    if (!normalizedName(target.new)) throw new Error('group name is empty');
    const clash = groups.find((g) => normalizedName(g.name) === normalizedName(target.new));
    if (clash) throw new Error(`a group named ${clash.name} already exists`);
    return addGroup(target.new);
  };
  const pruneEmptyGroups = () => {
    for (let i = groups.length - 1; i >= 0; i--) {
      if (!categories.some((c) => c.groupId === groups[i].id)) groups.splice(i, 1);
    }
  };

  // ----- saved recurrings (mirror `recurrings.rs`) -----
  const saved: SavedRecurring[] = [];
  let nextRecurringId = 1;
  // Mirrors `recurrings::seed_if_needed`: detected bills are saved once per database.
  let seeded = settings.get('recurrings_seeded') === '1';
  let billsSaved = false;
  const optedOut = new Set<number>();
  const dismissed = new Set<string>();
  // Price changes (mirror `price_changes.rs`).
  type CheckRow = Omit<PriceCheck, 'direction' | 'answered'> & { answer: PriceAnswer | null };
  const checks: CheckRow[] = [];
  const prices: (PriceChange & { id: number; recurringId: number })[] = [];
  const apart: string[] = [];
  let nextCheckId = 1;
  let nextPriceId = 1;
  const addMonths = (day: string, n: number) => {
    const [y, m, d] = day.split('-').map(Number);
    const total = y * 12 + (m - 1) + n;
    const ny = Math.floor(total / 12);
    const nm = (total % 12) + 1;
    const last = new Date(ny, nm, 0).getDate();
    return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  };
  const addDays = (day: string, n: number) => {
    const dt = new Date(`${day}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + n);
    return dt.toISOString().slice(0, 10);
  };
  const MONTHS_PER: Partial<Record<SavedRecurring['frequency'], number>> = { monthly: 1, quarterly: 3, yearly: 12, biennial: 24, triennial: 36, quadrennial: 48 };
  const nextAfter = (freq: SavedRecurring['frequency'], day: string) =>
    freq === 'weekly' ? addDays(day, 7) : freq === 'biweekly' ? addDays(day, 14) : addMonths(day, MONTHS_PER[freq] ?? 1);
  // Mirrors `recurrings::next_due`: with a due day, a charge pays the nearest due date.
  const nextDue = (s: SavedRecurring, last: string): string => {
    if (s.dayOfMonth == null || s.frequency === 'weekly' || s.frequency === 'biweekly') return nextAfter(s.frequency, last);
    const dueIn = (month: string) => {
      const [y, m] = month.split('-').map(Number);
      const days = new Date(y, m, 0).getDate();
      return `${month}-${String(Math.min(s.dayOfMonth!, days)).padStart(2, '0')}`;
    };
    const first = `${last.slice(0, 7)}-01`;
    const dayMs = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
    const paid = [addMonths(first, -1), first, addMonths(first, 1)]
      .map((d) => dueIn(d.slice(0, 7)))
      .sort((a, b) => Math.abs(dayMs(last) - dayMs(a)) - Math.abs(dayMs(last) - dayMs(b)))[0];
    return dueIn(nextAfter(s.frequency, paid).slice(0, 7));
  };
  const isCandidate = (t: Transaction) => (t.txType ?? 'regular') === 'regular' && t.amountCents < 0 && !optedOut.has(t.id);
  /** Mirrors `recurrings::join_names`: trimmed, lowercased, no blanks or repeats. */
  const cleanNames = (names: string[]) => [...new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean))];
  const oneNameFits = (kind: NewRecurring['matchKind'], pattern: string, t: Transaction) =>
    kind === 'merchant'
      ? t.merchant.trim().toLowerCase() === pattern.trim().toLowerCase()
      : normalizeDescription(t.description).includes(normalizeDescription(pattern));
  const fitsRule = (r: NewRecurring, t: Transaction) => {
    const size = -t.amountCents;
    if (size < r.minCents || size > r.maxCents) return false;
    const nameOk = [r.pattern, ...(r.alsoMatches ?? [])].some((p) => oneNameFits(r.matchKind, p, t));
    if (!nameOk) return false;
    // Mirrors `recurrings::fits`: a one-time bill's charge comes while you save for it or just after it's due; nothing
    // after an installment's last payment (and the days a charge takes to post).
    if (r.frequency === 'once') {
      if (!r.dueOn) return false;
      const from = r.saveFrom ?? addDays(r.dueOn, -30);
      if (t.postedOn < from || t.postedOn > addDays(r.dueOn, 7)) return false;
    }
    if (r.endsOn && t.postedOn > addDays(r.endsOn, 3)) return false;
    // Nothing from before its first payment (an earlier plan written the same way isn't this one).
    if (r.firstDue && t.postedOn < addDays(r.firstDue, -3)) return false;
    if (r.dayOfMonth == null) return true;
    return daysFromDue(t.postedOn, r.dayOfMonth) <= 3;
  };
  /** Mirrors `recurrings::validate` for the bill's dates, and `Schedule::for_frequency`. */
  const scheduled = (rule: NewRecurring): NewRecurring => {
    if (rule.frequency === 'once' && !rule.dueOn) throw new Error('a one-time bill needs a due date');
    if (rule.frequency === 'once' && rule.saveFrom && rule.dueOn && rule.saveFrom > rule.dueOn) throw new Error("saving can't start after the due date");
    if (rule.frequency !== 'once' && rule.firstDue && rule.endsOn && rule.endsOn < rule.firstDue) throw new Error("the last payment can't be before the first");
    const once = rule.frequency === 'once';
    return {
      ...rule,
      dueOn: once ? (rule.dueOn ?? null) : null,
      saveFrom: once ? (rule.saveFrom ?? null) : null,
      endsOn: once ? null : (rule.endsOn ?? null),
      firstDue: once ? null : (rule.firstDue ?? null),
      profileId: rule.profileId ?? null,
    };
  };
  /** Days from `day` to the nearest due date (last, this or next month; day clamped to month length). */
  const daysFromDue = (day: string, due: number) => {
    const [y, m] = day.split('-').map(Number);
    const at = Date.UTC(y, m - 1, Number(day.slice(8, 10)));
    let best = Infinity;
    for (const shift of [-1, 0, 1]) {
      const month = new Date(Date.UTC(y, m - 1 + shift, 1));
      const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
      const dueAt = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), Math.min(due, last));
      best = Math.min(best, Math.abs(at - dueAt) / 86_400_000);
    }
    return best;
  };
  /** Mirrors `recurrings::names_the_payee`: a payment app's charge is the bill's only when a name that fits it names the
   *  person (a word other than the app's), since the app's name alone is on a payment to anyone. */
  const payeeFits = (s: NewRecurring, t: Transaction) => {
    if (!isPaymentPlatform(t.merchant) && !isPaymentPlatform(t.description)) return true;
    return [s.pattern, ...(s.alsoMatches ?? [])].some(
      (p) => oneNameFits(s.matchKind, p, t) && p.toLowerCase().split(/[^a-z]+/).some((w) => w.length >= 3 && !isPaymentPlatform(w) && !['debit', 'card', 'purchase'].includes(w)),
    );
  };
  const nameFits = (s: NewRecurring, t: Transaction) => [s.pattern, ...(s.alsoMatches ?? [])].some((p) => oneNameFits(s.matchKind, p, t));
  /** Mirrors `recurrings::follow_charges`: a recategorized charge's bill takes its latest charge's category. */
  const followCharges = (ids: number[]) => {
    for (const id of ids) {
      const bill = saved.find((b) => b.id === transactions.find((t) => t.id === id)?.recurringId);
      if (!bill) continue;
      const latest = transactions.filter((t) => t.recurringId === bill.id).sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.id - a.id)[0];
      if (latest?.categoryId != null) bill.categoryId = latest.categoryId;
    }
  };
  const lastPriceChange = (id: number) =>
    prices.filter((p) => p.recurringId === id).reduce<string | null>((m, p) => (m == null || p.changedOn > m ? p.changedOn : m), null);
  /** The amount range a bill at this price claims: about ±35%, at least $5 either way. */
  const bandAround = (cents: number): [number, number] => {
    const band = Math.max(Math.trunc(cents / 100) * 35, 500);
    return [Math.max(0, cents - band), cents + band];
  };
  const rematchRecurring = (id: number): MatchReport => {
    const r = saved.find((x) => x.id === id);
    if (!r) throw new Error('not_found');
    const changed = lastPriceChange(id);
    let added = 0;
    let removed = 0;
    for (const t of transactions) {
      const was = t.recurringId === id;
      // Charges from before the last price change keep their link while the name fits (the old price).
      const oldPrice = was && changed != null && t.postedOn < changed && nameFits(r, t);
      const fits = oldPrice || (isCandidate(t) && (t.recurringId == null || was) && fitsRule(r, t));
      if (was && !fits) {
        t.recurringId = null;
        removed++;
      } else if (!was && fits) {
        t.recurringId = id;
        added++;
      }
    }
    // Mirrors `recurrings::rematch`: a charge off its usual day still belongs when that period has no other charge.
    if (r.dayOfMonth != null) {
      const dates = transactions.filter((t) => t.recurringId === id).map((t) => t.postedOn);
      const offDay = transactions
        // Not for payment apps: a payment there can be to anyone, so only the due day says it's the bill.
        .filter((t) => t.recurringId == null && isCandidate(t) && payeeFits(r, t) && fitsRule({ ...r, dayOfMonth: null }, t))
        .sort((a, b) => a.postedOn.localeCompare(b.postedOn) || a.id - b.id);
      for (const t of offDay) {
        if (dates.some((d) => samePeriod(d, t.postedOn, r))) continue;
        t.recurringId = id;
        dates.push(t.postedOn);
        added++;
      }
    }
    // Mirrors `recurrings::fill_plan_end`: a bill with no end takes one from a latest charge that says "N OF M".
    if (!r.endsOn && r.frequency !== 'once') {
      const latest = transactions.filter((t) => t.recurringId === id).sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.id - a.id)[0];
      if (latest) r.endsOn = planEnd(latest.description, latest.postedOn, r.frequency) ?? r.endsOn ?? null;
    }
    // A one-time bill keeps one charge: the nearest its due date (the earlier on a tie).
    if (r.frequency === 'once' && r.dueOn) {
      const dist = (d: string) => Math.abs(Date.parse(d) - Date.parse(r.dueOn!));
      const mine = transactions.filter((t) => t.recurringId === id).sort((a, b) => dist(a.postedOn) - dist(b.postedOn) || a.postedOn.localeCompare(b.postedOn) || a.id - b.id);
      for (const t of mine.slice(1)) {
        t.recurringId = null;
        added = Math.max(0, added - 1);
      }
    }
    return { added, removed };
  };
  /** Mirrors `recurrings::due_paid`: the due date a charge pays, the nearest one (the earlier on a tie). */
  const duePaid = (day: string, due: number) => {
    const [y, m] = day.split('-').map(Number);
    const at = Date.UTC(y, m - 1, Number(day.slice(8, 10)));
    let best = { dist: Infinity, at: 0 };
    for (const shift of [-1, 0, 1]) {
      const month = new Date(Date.UTC(y, m - 1 + shift, 1));
      const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
      const dueAt = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), Math.min(due, last));
      const dist = Math.abs(at - dueAt);
      if (dist < best.dist || (dist === best.dist && dueAt < best.at)) best = { dist, at: dueAt };
    }
    return best.at;
  };
  /** Mirrors `recurrings::same_period`. */
  const samePeriod = (a: string, b: string, r: SavedRecurring) => {
    if (r.frequency === 'once') return true;
    if (r.frequency === 'monthly' && r.dayOfMonth != null) return duePaid(a, r.dayOfMonth) === duePaid(b, r.dayOfMonth);
    const half = (Date.parse(nextAfter(r.frequency, '2026-01-01')) - Date.parse('2026-01-01')) / 86_400_000 / 2;
    return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000 < half;
  };
  const titleCase = (key: string) => key.split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  const dayFor = (freq: SavedRecurring['frequency'], day: string) => (freq === 'weekly' || freq === 'biweekly' ? null : Number(day.slice(8, 10)));
  const createSaved = (rule: NewRecurring): number => {
    const id = nextRecurringId++;
    const ruled = scheduled(rule);
    // Mirrors `recurrings::create`: a one-time bill saves from the day it's added unless told otherwise.
    if (ruled.frequency === 'once' && !ruled.saveFrom) ruled.saveFrom = '2026-01-01';
    saved.push({
      ...ruled,
      pattern: rule.pattern.trim().toLowerCase(),
      alsoMatches: cleanNames(rule.alsoMatches ?? []),
      paidBackBy: rule.paidBackBy == null ? null : cleanNames(rule.paidBackBy),
      id,
      status: 'active',
      createdOn: '2026-01-01',
    });
    rematchRecurring(id);
    return id;
  };
  const ensureSeeded = () => {
    // The seed's own bills are saved once, before any are detected.
    if (!billsSaved) {
      billsSaved = true;
      for (const b of seed.bills ?? []) createSaved(b);
    }
    if (seeded) return;
    seeded = true;
    for (const r of detectRecurring(transactions)) {
      // A bill already saved claims its charges; detection doesn't make a second one.
      if (transactions.some((t) => t.merchant === r.merchant && t.recurringId != null)) continue;
      const [minCents, maxCents] = bandAround(r.typicalAmountCents);
      const id = createSaved({
        name: titleCase(r.merchant),
        categoryId: r.categoryId,
        matchKind: 'merchant',
        pattern: r.merchant,
        minCents,
        maxCents,
        frequency: r.cadence,
        dayOfMonth: dayFor(r.cadence, r.lastDate),
      });
      const bill = saved.find((x) => x.id === id)!;
      const linked = transactions.filter((t) => t.recurringId === id).length;
      if (bill.dayOfMonth != null && linked < r.occurrences * 0.8) {
        bill.dayOfMonth = null;
        rematchRecurring(id);
      }
    }
    planBills();
  };
  /** Mirrors `recurrings::plan_bills`: a charge that says "N OF M" is a bill even the first time it's seen. */
  /** Mirrors `recurrings::plan_bills`: each payment plan is its own bill. Plans are told apart by price and by the count
   *  ("N OF M" counting up about a month apart); a bill holding several keeps the newest, older ones get their own. */
  const planBills = () => {
    type Plan = { merchant: string; cents: number; m: number; lastN: number; firstOn: string; lastOn: string; last: Transaction; ids: number[] };
    const samePrice = (a: number, b: number) => Math.abs(a - b) <= Math.max(100, Math.trunc((Math.abs(a) * 2) / 100));
    const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
    const plans: Plan[] = [];
    const charges = transactions
      .filter((t) => isCandidate(t) && planNumbers(t.description) != null)
      .sort((a, b) => a.postedOn.localeCompare(b.postedOn) || a.id - b.id);
    for (const t of charges) {
      const [n, m] = planNumbers(t.description)!;
      const cents = -t.amountCents;
      // The next month (even jumping ahead, paid extra) or after a missed statement or two; the last payment can be
      // the remainder, at a lower price.
      const follows = (p: Plan) => {
        const step = n - p.lastN;
        const gap = days(p.lastOn, t.postedOn);
        return p.merchant === t.merchant && p.m === m && step >= 1 && (gap <= 46 || (step <= 3 && gap <= 31 * step + 15));
      };
      const open = plans.find((p) => follows(p) && samePrice(p.cents, cents)) ?? (n === m ? plans.find((p) => follows(p) && cents < p.cents) : undefined);
      if (open) Object.assign(open, { lastN: n, lastOn: t.postedOn, last: t, ids: [...open.ids, t.id] });
      else plans.push({ merchant: t.merchant, cents, m, lastN: n, firstOn: t.postedOn, lastOn: t.postedOn, last: t, ids: [t.id] });
    }
    plans.sort((a, b) => b.firstOn.localeCompare(a.firstOn) || b.last.id - a.last.id);
    const taken = new Set<number>();
    const emptied = new Set<number>();
    for (const p of plans) {
      const end = planEnd(p.last.description, p.lastOn, 'monthly');
      if (!end) continue;
      const minCents = Math.min(Math.trunc((p.cents * 98) / 100), p.cents - 100);
      const maxCents = Math.max(Math.trunc((p.cents * 102) / 100), p.cents + 100);
      // The bill holding most of this plan's charges (on a tie, the newest), unless another plan took it.
      const held = new Map<number, [number, number]>();
      p.ids.forEach((id, k) => {
        const b = transactions.find((t) => t.id === id)?.recurringId;
        if (b == null) return;
        emptied.add(b);
        held.set(b, [(held.get(b)?.[0] ?? 0) + 1, k]);
      });
      const holderId = [...held].filter(([b]) => !taken.has(b)).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1])[0]?.[0];
      let bill = saved.find((b) => b.id === holderId);
      if (bill) {
        if (bill.endsOn !== end || bill.firstDue !== p.firstOn) Object.assign(bill, { minCents, maxCents, dayOfMonth: dayFor('monthly', p.lastOn), endsOn: end, firstDue: p.firstOn });
      } else if (dismissed.has(p.merchant)) {
        continue;
      } else {
        const id = createSaved({ name: titleCase(p.merchant), categoryId: null, matchKind: 'merchant', pattern: p.merchant, minCents, maxCents, frequency: 'monthly', dayOfMonth: dayFor('monthly', p.lastOn), firstDue: p.firstOn, endsOn: end });
        bill = saved.find((b) => b.id === id)!;
      }
      taken.add(bill.id);
      for (const t of transactions) if (p.ids.includes(t.id)) t.recurringId = bill.id;
    }
    for (const b of emptied) {
      if (taken.has(b) || transactions.some((t) => t.recurringId === b)) continue;
      saved.splice(saved.findIndex((s) => s.id === b), 1);
    }
  };
  const lastChargeOf = (bill: number) =>
    transactions
      .filter((t) => t.recurringId === bill)
      .sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.id - a.id)[0];
  /** Mirrors `price_changes::detect`: an unlinked charge whose name fits a bill, outside its range, not older than its last charge. */
  const detectPrices = () => {
    ensureSeeded();
    const bills = saved.filter((b) => b.status !== 'archived');
    for (const t of transactions) {
      if (!isCandidate(t) || t.recurringId != null || checks.some((c) => c.txId === t.id)) continue;
      const size = -t.amountCents;
      const bill = bills.find((b) => nameFits(b, t) && payeeFits(b, t) && (size < b.minCents || size > b.maxCents));
      if (!bill) continue;
      const last = lastChargeOf(bill.id);
      // Mirrors `price_changes::detect`: a one-time bill takes one payment; once it has it, another charge is just a charge.
      if (bill.frequency === 'once' && last) continue;
      if (t.postedOn < (last?.postedOn ?? bill.createdOn)) continue;
      const oldCents = last ? -last.amountCents : Math.trunc((bill.minCents + bill.maxCents) / 2);
      checks.push({ id: nextCheckId++, txId: t.id, recurringId: bill.id, oldCents, newCents: size, answer: null });
      t.reviewed = false;
    }
  };
  const checkOut = (c: CheckRow): PriceCheck => ({
    id: c.id, txId: c.txId, recurringId: c.recurringId, oldCents: c.oldCents, newCents: c.newCents,
    direction: c.newCents >= c.oldCents ? 'up' : 'down', answered: c.answer != null,
  });
  // Detection runs when the data loads and after an import (as `recurrings::after_import`), never on a read: a read that
  // marked a charge to review would change counts already shown (the sidebar read 12, then 13 after a refresh).
  const openChecks = () => {
    return checks
      .filter((c) => c.answer == null && transactions.find((t) => t.id === c.txId)?.recurringId == null)
      .sort((a, b) => b.id - a.id);
  };
  const historyOf = (bill: number): PriceChange[] =>
    prices
      .filter((p) => p.recurringId === bill)
      .sort((a, b) => b.changedOn.localeCompare(a.changedOn) || b.id - a.id)
      .map(({ changedOn, fromCents, toCents }) => ({ changedOn, fromCents, toCents }));
  const draftFor = (transactionId: number): NewRecurring => {
    const t = transactions.find((x) => x.id === transactionId);
    if (!t) throw new Error('not_found');
    const size = Math.abs(t.amountCents);
    const frequency = detectRecurring(transactions.filter((x) => x.merchant === t.merchant))[0]?.cadence ?? 'monthly';
    // Mirrors `recurrings::payee_of`: a payment app's charge can be to anyone, so the bill matches the person.
    const lower = t.description.toLowerCase();
    const at = ['venmo', 'zelle', 'paypal', 'cashapp', 'cash app', 'apple cash']
      .map((p) => (lower.includes(p) ? lower.indexOf(p) + p.length : Infinity))
      .reduce((a, b) => Math.min(a, b), Infinity);
    const payeeWords: string[] = [];
    if (at !== Infinity) {
      for (const w of lower.slice(at).split(/[\s*]+/).filter((x) => x && !['to', 'from', 'payment', 'inst', 'xfer'].includes(x))) {
        if (!/^[a-z.']+$/.test(w)) break;
        payeeWords.push(w);
      }
    }
    const payee = payeeWords.join(' ');
    return {
      name: titleCase(payee || t.merchant),
      categoryId: t.categoryId,
      matchKind: payee ? 'contains' : 'merchant',
      pattern: payee || t.merchant,
      minCents: Math.round(size * 0.8),
      maxCents: Math.round(size * 1.2),
      frequency,
      dayOfMonth: dayFor(frequency, t.postedOn),
    };
  };
  /** Mirrors `recurrings::latest_credit`: money in carrying one of the bill's "paid back by" names within 10 days of its
   *  latest charge and no bigger than it, the nearest (then the closest amount). */
  const latestCredit = (s: SavedRecurring, charge: Transaction | undefined, profileId: number | null): number => {
    const names = (s.paidBackBy ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean);
    if (!charge || names.length === 0) return 0;
    const size = -charge.amountCents;
    const days = (d: string) => Math.abs(Date.parse(d) - Date.parse(charge.postedOn)) / 86_400_000;
    const best = transactions
      .filter((t) => t.amountCents > 0 && t.amountCents <= size && days(t.postedOn) <= 10 && (profileId == null || t.profileId === profileId))
      .filter((t) => names.some((n) => t.merchant.trim().toLowerCase() === n || normalizeDescription(t.description).includes(normalizeDescription(n))))
      .sort((a, b) => days(a.postedOn) - days(b.postedOn) || (size - a.amountCents) - (size - b.amountCents))[0];
    return best?.amountCents ?? 0;
  };
  const recurringViews = (profileId: number | null): Recurring[] => {
    ensureSeeded();
    return saved
      // A profile sees only bills it pays, and a bill with no charges yet that's its own.
      .filter((s) => profileId == null || transactions.some((t) => t.recurringId === s.id && t.profileId === profileId) || (s.profileId === profileId && !transactions.some((t) => t.recurringId === s.id)))
      .map((s) => {
        const charges = transactions
          .filter((t) => t.recurringId === s.id && (profileId == null || t.profileId === profileId))
          .sort((a, b) => a.postedOn.localeCompare(b.postedOn));
        // After a price change, the bill costs what it has charged since.
        const since = lastPriceChange(s.id) ?? '';
        const sizes = charges.filter((t) => t.postedOn >= since).map((t) => -t.amountCents).sort((a, b) => a - b);
        const mid = Math.floor(sizes.length / 2);
        const median = sizes.length % 2 ? sizes[mid] : Math.trunc((sizes[mid - 1] + sizes[mid]) / 2);
        const typical = sizes.length ? median : Math.round((s.minCents + s.maxCents) / 2);
        const lastDate = charges.at(-1)?.postedOn ?? s.createdOn;
        // Mirrors `recurrings::views`: before its first charge a bill is due on its first payment (or a one-time bill's
        // due date); a one-time bill stays on its due date once paid.
        const nextDate = s.dueOn ?? (charges.length === 0 && s.firstDue ? s.firstDue : nextDue(s, lastDate));
        return {
          merchant: s.matchKind === 'merchant' ? s.pattern : s.name.toLowerCase(),
          categoryId: s.categoryId ?? charges.at(-1)?.categoryId ?? null,
          typicalAmountCents: typical,
          cadence: s.frequency,
          lastDate,
          nextDate,
          occurrences: charges.length,
          previousDate: charges.at(-2)?.postedOn ?? null,
          creditCents: latestCredit(s, charges.at(-1), profileId),
          saved: { ...s },
        };
      })
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.merchant.localeCompare(b.merchant));
  };

  const learned = new Map<string, number>();
  const rules: { id: number; kind: RuleInputDto['kind']; pattern: string; categoryId: number; minCents?: number; maxCents?: number }[] = [];
  let nextRuleId = 1;

  /** The type a category implies (as the core does). */
  /** One row becomes yours in this category (mirrors recategorize::set_only). */
  const setOnly = (t: Transaction, categoryId: number) => {
    t.categoryId = categoryId;
    t.txType = typeOfCategory(categoryId);
    t.reviewed = true;
    t.categorySource = 'user';
    t.categoryReason = null;
    t.suggestedCategoryId = null;
    t.suggestedReason = null;
    followCharges([t.id]);
  };
/** Answer the suggestion on each row (and on the other side of a suggested transfer). Returns rows answered. */
  const answerSuggestions = (ids: number[], answer: (t: Transaction, paired: boolean) => void): number => {
    const queue = [...ids];
    let n = 0;
    while (queue.length) {
      const id = queue.pop();
      const t = transactions.find((x) => x.id === id);
      if (!t || t.suggestedCategoryId == null) continue;
      const pair = t.transferPairId ?? null;
      answer(t, pair != null);
      n++;
      if (pair != null) queue.push(pair);
    }
    return n;
  };
    const typeOfCategory = (id: number | null): TxType => {
    const kind = categories.find((c) => c.id === id)?.kind;
    return kind === 'income' ? 'income' : kind === 'transfer' ? 'transfer' : 'regular';
  };
  const applyPatch = (t: Transaction, patch: TransactionPatch) => {
    if (patch.categoryId !== undefined) t.categoryId = patch.categoryId;
    if (patch.categoryId != null) t.txType = typeOfCategory(patch.categoryId);
    if (patch.categoryLocked !== undefined) t.categoryLocked = patch.categoryLocked;
    if (patch.reviewed !== undefined) t.reviewed = patch.reviewed;
    if (patch.notes !== undefined) t.notes = patch.notes;
  };

  const ipc: Ipc = {
    async getSetting(key) {
      return settings.get(key) ?? null;
    },
    async setSetting(key, value) {
      settings.set(key, value);
    },
    async listProfiles() {
      return profiles.map((p) => ({ ...p }));
    },
    async createProfile(name, color) {
      const id = nextProfileId++;
      profiles.push({ id, name, color: color ?? '#5b8cff', sortOrder: profiles.length });
      return id;
    },
    async renameProfile(id, name) {
      const p = profiles.find((x) => x.id === id);
      if (p) p.name = name;
    },
    async deleteProfile(id) {
      const idx = profiles.findIndex((x) => x.id === id);
      if (idx >= 0) profiles.splice(idx, 1);
    },
    async listSources() {
      return sources.map((x) => ({ ...x }));
    },

    async setTransactionCategory(id, categoryId) {
      const t = transactions.find((x) => x.id === id);
      if (!t) throw new Error('not_found');
      setOnly(t, categoryId);
      const platform = isPaymentPlatform(t.merchant) || isPaymentPlatform(t.description);
      // Mirrors `set_transaction_category` (`change_category_asking`): asks first, so nothing else moves.
      const change: CategoryChange = { moved: 0, merchant: t.merchant, suggested: 0, platform, held: 0, waiting: 0, step: null };
      if (!t.merchant || platform) return change;
      learned.set(t.merchant, categoryId);
      for (const o of transactions) {
        if (o.id === id || o.merchant !== t.merchant || o.categoryLocked || o.categoryId === categoryId) continue;
        // Yours: held back, and counted so you're asked about them.
        if (o.categorySource === 'user') {
          change.held++;
          continue;
        }
        change.waiting++;
      }
      followCharges([id]);
      return change;
    },
    async acceptSuggestions(ids) {
      return answerSuggestions(ids, (t) => setOnly(t, t.suggestedCategoryId!));
    },
    async rejectSuggestions(ids) {
      return answerSuggestions(ids, (t, paired) => {
        t.suggestedCategoryId = null;
        t.suggestedReason = null;
        t.categorySource = 'user';
        t.reviewed = true;
        if (paired) t.transferPairId = null;
      });
    },
    async suggestionCount(profileId) {
      return transactions.filter((t) => t.suggestedCategoryId != null && (profileId == null || t.profileId === profileId)).length;
    },
    async resetLearning() {
      learned.clear();
    },
    async sameMerchant(id, categoryId) {
      const t = transactions.find((x) => x.id === id);
      if (!t?.merchant.trim()) return [];
      return transactions
        .filter((o) => o.id !== id && o.merchant === t.merchant && o.categoryId !== categoryId)
        .sort(newestFirst)
        .map((o) => ({ transaction: { ...o }, similar: false, locked: o.categoryLocked }));
    },
    async setCategories(ids, categoryId) {
      let n = 0;
      for (const t of transactions) {
        if (!ids.includes(t.id)) continue;
        setOnly(t, categoryId);
        n++;
      }
      return n;
    },
    async undoStep(step) {
      return history.undoStep(step);
    },
    async keepOnlyThisOne(id, categoryId, step) {
      history.undoStep(step);
      await history.record('Change Category', async () => {
        const t = transactions.find((x) => x.id === id);
        if (t) setOnly(t, categoryId);
      });
    },
    async setTransactionType(ids, type) {
      const keep = type === 'regular' ? 'expense' : type === 'income' ? 'income' : null;
      let n = 0;
      for (const t of transactions) {
        if (!ids.includes(t.id)) continue;
        t.txType = type;
        if (type !== 'regular') t.recurringId = null;
        if (t.categoryId != null && categories.find((c) => c.id === t.categoryId)?.kind !== keep) t.categoryId = null;
        n++;
      }
      return n;
    },
    async previewRecategorize(target, categoryId) {
      const candidates = transactions.filter((t) => t.categoryId !== categoryId).sort(newestFirst);
      let hits: Transaction[];
      if (target.kind === 'merchant') {
        const key = target.value.trim().toLowerCase();
        if (!key) return [];
        hits = candidates.filter((t) => t.merchant.toLowerCase() === key);
      } else {
        const text = normalizeDescription(target.value);
        if (text.length < MIN_CONTAINS) return [];
        hits = candidates.filter((t) => normalizeDescription(t.description).includes(text));
      }
      return hits.map((t) => ({ transaction: { ...t }, similar: false, locked: t.categoryLocked }));
    },
    async applyRecategorize(ids, categoryId) {
      let n = 0;
      for (const t of transactions) {
        if (ids.includes(t.id) && !t.categoryLocked) {
          t.categoryId = categoryId;
          t.txType = typeOfCategory(categoryId);
          t.reviewed = true;
          n++;
        }
      }
      followCharges(ids);
      return n;
    },
    async saveRule(rule) {
      const pattern = normalizeDescription(rule.pattern);
      for (let i = rules.length - 1; i >= 0; i--) {
        // Mirrors `rules::save_or_replace`: the same name and amount range is replaced; another range is another rule.
        const same = rules[i].kind === rule.kind && rules[i].pattern === pattern && rules[i].minCents === rule.minCents && rules[i].maxCents === rule.maxCents;
        if (same) rules.splice(i, 1);
      }
      const id = nextRuleId++;
      rules.unshift({ id, kind: rule.kind, pattern, categoryId: rule.categoryId, minCents: rule.minCents, maxCents: rule.maxCents });
      return id;
    },
    async otherGroups() {
      const by = new Map<string, OtherGroup>();
      for (const t of transactions) {
        // Transfers need no category, so they are never left to clean up.
        if ((t.categoryId != null && t.categoryId !== otherId) || t.txType === 'transfer') continue;
        const key = t.merchant.toLowerCase();
        const g = by.get(key) ?? { merchant: key, count: 0, totalCents: 0, platform: isPaymentPlatform(key), sampleDescription: t.description };
        g.count++;
        g.totalCents += Math.abs(t.amountCents);
        by.set(key, g);
      }
      return [...by.values()].sort((a, b) => b.count - a.count || b.totalCents - a.totalCents || a.merchant.localeCompare(b.merchant));
    },
    async previewFtModel(modelJson) {
      const model = JSON.parse(modelJson) as { learningModel?: Record<string, string> };
      const out: FtProposal[] = [];
      for (const [raw, ftCategory] of Object.entries(model.learningModel ?? {})) {
        const merchant = raw.trim().toLowerCase();
        if (!merchant || isPaymentPlatform(merchant)) continue;
        const last = ftCategory.split(' - ').pop() ?? ftCategory;
        const found = categories.find((c) => normalizedName(c.name) === normalizedName(ftCategory) || normalizedName(c.name) === normalizedName(last));
        const target: FtTarget = found ? { kind: 'existing', value: found.id } : { kind: 'new', value: ftCategory.trim() };
        const moves = transactions.filter((t) => t.merchant.toLowerCase() === merchant && !t.categoryLocked && (t.categoryId == null || t.categoryId === otherId)).length;
        out.push({ merchant, ftCategory, target, moves });
      }
      return out.sort((a, b) => a.ftCategory.localeCompare(b.ftCategory) || a.merchant.localeCompare(b.merchant));
    },
    async deleteTransactions(ids) {
      const gone = new Set(ids);
      duplicatesBeforeDelete(duplicateFlags, gone, (txId) => untagDuplicate(txId));
      const before = transactions.length;
      for (let i = transactions.length - 1; i >= 0; i--) if (gone.has(transactions[i].id)) transactions.splice(i, 1);
      for (const t of transactions) if (t.refundOf != null && gone.has(t.refundOf)) t.refundOf = null;
      for (const g of gone) children.delete(g);
      for (const imp of importsLog) imp.transactionIds = imp.transactionIds.filter((x) => !gone.has(x));
      return before - transactions.length;
    },
    async duplicateFlagFor(txId) {
      return openFlagFor(duplicateFlags, txId);
    },
    async resolveDuplicate(flagId, resolution) {
      const flag = duplicateFlags.find((f) => f.id === flagId);
      if (!flag || flag.resolution) return;
      if (resolution === 'kept') {
        settle(flag, 'kept');
        if (flag.txId != null) untagDuplicate(flag.txId);
        return;
      }
      const target = resolution === 'deleted' ? flag.txId : flag.otherId;
      if (target != null) await this.deleteTransactions([target]);
    },
    async listImports() {
      return [...importsLog]
        .sort((a, b) => b.importedAt.localeCompare(a.importedAt) || b.id - a.id)
        .map(({ transactionIds, ...r }) => ({ ...r, remaining: transactionIds.filter((x) => transactions.some((t) => t.id === x)).length }));
    },
    async undoImport(id) {
      const imp = importsLog.find((i) => i.id === id);
      if (!imp) return 0;
      const removed = await this.deleteTransactions(imp.transactionIds);
      // A positions file's snapshots go with it (as ON DELETE CASCADE).
      worth.snapshots = worth.snapshots.filter((x) => x.importId !== id);
      importsLog.splice(importsLog.indexOf(imp), 1);
      return removed;
    },
    async notificationsList(profileId) {
      return inbox.list(profileId);
    },
    async notificationsAdd(n, read) {
      return inbox.add(n, read);
    },
    async notificationsMarkRead(id) {
      inbox.markRead(id);
    },
    async notificationsMarkAllRead(profileId) {
      inbox.markAllRead(profileId);
    },
    async notificationsDismiss(id) {
      inbox.dismiss(id);
    },
    async notificationsPending(profileId) {
      return inbox.pending(profileId);
    },
    async notificationsMarkDelivered(ids) {
      inbox.markDelivered(ids);
    },
    async notificationsRefresh(today, baseline) {
      const first = baseline || !settings.has(BASELINED_KEY);
      const config = configFrom(settings.get(NOTIFICATION_CONFIG_KEY) ?? null, settings.get(OLD_HORIZON_KEY) ?? null);
      const fresh: AppNotification[] = [];
      const candidates = produceCandidates({
        transactions,
        recurring: recurringViews(null),
        categories,
        plan,
        config,
        today,
        startDay: readStartDay(settings.get(MONTH_START_SETTING) ?? null),
        isSplitParent: (id) => (children.get(id)?.length ?? 0) > 0,
        duplicateFlags,
        importFileName: (id) => importsLog.find((i) => i.id === id)?.fileName,
        priceChecks: openChecks().map(checkOut),
        priceChanges: saved.flatMap((b) => {
          const latest = historyOf(b.id)[0];
          return latest ? [{ recurringId: b.id, ...latest }] : [];
        }),
      });
      for (const n of candidates) {
        if (!config.kinds[n.kind]?.bell) continue;
        const saved = inbox.add(n, first);
        if (saved && !first) fresh.push(saved);
      }
      if (first) settings.set(BASELINED_KEY, new Date().toISOString());
      inbox.prune();
      return fresh;
    },
    async backupDatabase() {
      // Nothing to copy in memory; the installed app writes the file.
    },
    async exportRules() {
      // The installed app builds and writes the file (with its privacy filter) in Rust.
      return { learned: 0, rules: 0, leftOut: 0 };
    },
    async importFtModel(choices) {
      const report: FtReport = { learned: 0, moved: 0, created: 0 };
      for (const choice of choices) {
        let categoryId: number;
        if (choice.target.kind === 'existing') categoryId = choice.target.value;
        else {
          const name = choice.target.value;
          const existing = categories.find((c) => normalizedName(c.name) === normalizedName(name));
          if (existing) categoryId = existing.id;
          else {
            const group = groups.find((g) => normalizedName(g.name) === normalizedName(name)) ?? addGroup(name);
            const created: Category = { id: nextCatId++, groupId: group.id, name, emoji: null, color: null, budgetCents: null, excluded: false, kind: 'expense', sortOrder: categories.length, archived: false };
            categories.push(created);
            categoryId = created.id;
            report.created++;
          }
        }
        const merchant = choice.merchant.trim().toLowerCase();
        if (isPaymentPlatform(merchant)) continue;
        learned.set(merchant, categoryId);
        report.learned++;
        for (const t of transactions) {
          if (t.merchant.toLowerCase() === merchant && !t.categoryLocked && (t.categoryId == null || t.categoryId === otherId)) {
            t.categoryId = categoryId;
            t.reviewed = true;
            report.moved++;
          }
        }
      }
      return report;
    },

    async listTransactions(filter) {
      // Searching an amount: exact first, then the closest; a number matching no amount is a word.
      const amount = searchAmount(transactions, filter);
      let rows = transactions.filter((t) => matches(t, filter, !amount)).sort(amount ? byAmount(amount) : newestFirst);
      const offset = filter.offset ?? 0;
      if (filter.limit != null) rows = rows.slice(offset, offset + filter.limit);
      else if (offset) rows = rows.slice(offset);
      return rows.map(counted);
    },
    async countTransactions(filter) {
      const amount = searchAmount(transactions, filter);
      return transactions.filter((t) => matches(t, filter, !amount)).length;
    },
    async updateTransaction(id, patch) {
      const t = transactions.find((x) => x.id === id);
      if (t) applyPatch(t, patch);
    },
    async bulkUpdateTransactions(ids, patch) {
      let n = 0;
      for (const t of transactions) {
        if (ids.includes(t.id)) {
          applyPatch(t, patch);
          n++;
        }
      }
      return n;
    },
    async splitTransaction(id, parts) {
      const parent = transactions.find((x) => x.id === id);
      if (!parent) throw new Error('not_found');
      if (parts.length < 2) throw new Error('a split needs at least two parts');
      const sum = parts.reduce((acc, p) => acc + p.amountCents, 0);
      if (sum !== parent.amountCents) throw new Error(`split parts sum to ${sum}, expected ${parent.amountCents}`);
      children.set(id, []);
      const ids: number[] = [];
      parts.forEach((p, i) => {
        const childId = nextTxId++;
        const child: Transaction = {
          ...parent,
          id: childId,
          description: p.description ?? `${parent.description} (split ${i + 1})`,
          amountCents: p.amountCents,
          categoryId: p.categoryId,
          categoryLocked: false,
          reviewed: true,
          refundOf: null,
        };
        children.get(id)!.push(child);
        ids.push(childId);
      });
      parent.reviewed = true;
      return ids;
    },
    async unsplitTransaction(id) {
      children.delete(id);
    },
    async transactionChildren(id) {
      return (children.get(id) ?? []).map((c) => ({ ...c }));
    },

    async analyticsMonthly(profileId, range, today) {
      const rows = countedRows(profileId);
      return monthlyTotals(rows, resolveRange(range, today));
    },
    async analyticsCategories(profileId, range, today) {
      const rows = countedRows(profileId);
      return categoryTotals(rows, resolveRange(range, today), children);
    },
    async analyticsBudgets(profileId, today) {
      const s = shown();
      const rows = transactions.filter((t) => profileId == null || t.profileId === profileId).map((t) => show(counted(t), s));
      const startDay = readStartDay(settings.get(MONTH_START_SETTING) ?? null);
      const month = budgetsForMonth(plan, categories, cycleOf(today, startDay));
      const meta: CategoryMeta[] = month.categories.map((c) => ({ id: c.id, budgetCents: c.budgetCents == null ? null : s.budget(c.budgetCents), excluded: c.excluded }));
      return budgetStatus(rows, meta, today, children, startDay);
    },
    async analyticsCashflow(profileId, range, today) {
      const rows = countedRows(profileId);
      return cashFlow(rows, resolveRange(range, today));
    },
    async listRecurring(profileId) {
      return recurringViews(profileId);
    },
    async moneyHabits(profileId, today) {
      const s = shown();
      const showKids = new Map([...children.entries()].map(([k, v]) => [k, v.map((t) => show(t, s))]));
      const ignoredTagIds = (() => {
        try {
          const v = JSON.parse(settings.get(IGNORED_TAGS_SETTING) ?? '[]');
          return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];
        } catch {
          return [];
        }
      })();
      return moneyHabitsFrom({ transactions: transactions.map((t) => show(t, s)), children: showKids, categories, sources, bills: saved, prices, today, profileId, ignoredTagIds });
    },
    async analyticsRecurring(profileId, today) {
      return recurringViews(profileId).filter((r) => r.saved?.status === 'active' && r.nextDate >= today);
    },
    async recurringSuggestions(profileId) {
      ensureSeeded();
      const covered = new Set([
        ...transactions.filter((t) => t.recurringId != null).map((t) => t.merchant),
        ...saved.filter((s) => s.matchKind === 'merchant').map((s) => s.pattern),
        ...dismissed,
      ]);
      return detectRecurring(transactions.filter((t) => profileId == null || t.profileId === profileId)).filter((r) => !covered.has(r.merchant));
    },
    async previewRecurring(rule) {
      return transactions.filter((t) => isCandidate(t) && t.recurringId == null && fitsRule(rule, t)).length;
    },
    async previewRecurringMatches(rule) {
      return transactions
        .filter((t) => isCandidate(t) && t.recurringId == null && fitsRule(rule, t))
        .sort((a, b) => a.postedOn.localeCompare(b.postedOn) || a.id - b.id)
        .map((t) => ({ ...t }));
    },
    async createRecurring(rule, exclude = []) {
      ensureSeeded();
      const id = createSaved(rule);
      for (const txId of exclude) {
        const t = transactions.find((x) => x.id === txId);
        if (t) t.recurringId = null;
        optedOut.add(txId);
      }
      return id;
    },
    async updateRecurring(id, rule) {
      const r = saved.find((x) => x.id === id);
      if (!r) throw new Error('not_found');
      const ruled = scheduled(rule);
      if (ruled.frequency === 'once' && !ruled.saveFrom) ruled.saveFrom = r.saveFrom ?? r.createdOn;
      Object.assign(r, ruled, {
        pattern: rule.pattern.trim().toLowerCase(),
        alsoMatches: cleanNames(rule.alsoMatches ?? []),
        paidBackBy: rule.paidBackBy == null ? null : cleanNames(rule.paidBackBy),
      });
      return rematchRecurring(id);
    },
    async setRecurringStatus(id, status) {
      const r = saved.find((x) => x.id === id);
      if (r) r.status = status;
    },
    async setRecurringPaidBackBy(id, names) {
      const r = saved.find((x) => x.id === id);
      if (!r) throw new Error('not_found');
      r.paidBackBy = names == null ? null : cleanNames(names);
    },
    async deleteRecurring(id) {
      for (const t of transactions) if (t.recurringId === id) t.recurringId = null;
      // A loan it paid stays, unlinked (as ON DELETE SET NULL).
      for (const d of worth.debts) if (d.paidBy === id) d.paidBy = null;
      const i = saved.findIndex((x) => x.id === id);
      if (i >= 0) saved.splice(i, 1);
    },
    async unlinkRecurring(transactionId) {
      const t = transactions.find((x) => x.id === transactionId);
      if (t) t.recurringId = null;
      optedOut.add(transactionId);
    },
    async draftRecurring(transactionId) {
      return draftFor(transactionId);
    },
    async listTags() {
      return tags.map((t) => ({ ...t, count: transactions.filter((x) => x.tagIds?.includes(t.id)).length }));
    },
    async createTag(name, color) {
      const tag = { id: nextTagId++, name: checkedTagName(name, null), color: color ?? TAG_PALETTE[NEW_TAG_ORDER[tags.length % NEW_TAG_ORDER.length]] };
      tags.push(tag);
      return tag.id;
    },
    async updateTag(id, patch) {
      const tag = tags.find((t) => t.id === id);
      if (!tag) throw new Error('not_found');
      if (patch.name != null) tag.name = checkedTagName(patch.name, id);
      if (patch.color != null) tag.color = patch.color;
    },
    async deleteTag(id) {
      const i = tags.findIndex((t) => t.id === id);
      if (i >= 0) tags.splice(i, 1);
      for (const t of transactions) if (t.tagIds?.includes(id)) t.tagIds = t.tagIds.filter((x) => x !== id);
    },
    async addTags(ids, tagIds) {
      let made = 0;
      for (const t of transactions) {
        if (!ids.includes(t.id)) continue;
        const have = new Set(t.tagIds ?? []);
        for (const g of tagIds) {
          if (!tags.some((x) => x.id === g) || have.has(g)) continue;
          have.add(g);
          made++;
        }
        t.tagIds = [...have].sort((a, b) => a - b);
      }
      return made;
    },
    async removeTags(ids, tagIds) {
      let removed = 0;
      for (const t of transactions) {
        if (!ids.includes(t.id) || !t.tagIds) continue;
        const keep = t.tagIds.filter((g) => !tagIds.includes(g));
        removed += t.tagIds.length - keep.length;
        t.tagIds = keep;
      }
      return removed;
    },
    async getBudgetPlan() {
      return structuredClone(plan);
    },
    async setBudget(categoryId, month, amountCents) {
      checkAmount(amountCents);
      if (month != null) checkMonth(month);
      const c = categoryById(categoryId);
      if (month == null) {
        c.budgetCents = amountCents;
        plan.months = plan.months.filter((m) => m.categoryId !== categoryId);
      } else setOverride(categoryId, month, amountCents);
    },
    async setGroupBudget(groupId, amountCents) {
      checkAmount(amountCents);
      if (!groups.some((g) => g.id === groupId)) throw new Error('not_found');
      plan.groups = plan.groups.filter((g) => g.groupId !== groupId);
      if (amountCents != null) plan.groups.push({ groupId, amountCents });
      plan.groups.sort((a, b) => a.groupId - b.groupId);
    },
    async setRollover(categoryId, since) {
      if (since != null) checkMonth(since);
      categoryById(categoryId);
      plan.rollovers = plan.rollovers.filter((r) => r.categoryId !== categoryId);
      if (since != null) plan.rollovers.push({ categoryId, since });
      plan.rollovers.sort((a, b) => a.categoryId - b.categoryId);
    },
    async applyBudgets(month, items) {
      checkMonth(month);
      for (const c of items) {
        checkAmount(c.amountCents);
        categoryById(c.categoryId);
      }
      for (const c of items) {
        categoryById(c.categoryId).budgetCents = c.amountCents;
        plan.months = plan.months.filter((m) => !(m.categoryId === c.categoryId && m.month >= month));
      }
    },
    async applyPastedList(month, items) {
      // Mirrors paste_budget::apply, through the calls it's made of (one undo step: nested calls join the outer one).
      for (const i of items) {
        if (!(i.cents > 0)) throw new Error(`${i.name}: the amount must be more than 0`);
        if (!i.asBill && i.categoryId == null && i.newCategory == null) throw new Error(`${i.name}: a budget needs a category`);
      }
      for (const i of items) {
        let category = i.categoryId;
        if (category == null && i.newCategory) {
          const wanted = normalizedName(i.name);
          const mine = categories.find((c) => !c.archived && normalizedName(c.name) === wanted);
          const group = groups.find((g) => g.id === i.newCategory!.groupId);
          if (!mine && !group) throw new Error(`group ${i.newCategory.groupId}`);
          category = mine
            ? mine.id
            : await ipc.createCategory({ group: group!.name, name: i.name.trim().split(/\s+/).map((w: string) => w[0].toUpperCase() + w.slice(1)).join(' '), emoji: i.newCategory.emoji, color: i.newCategory.color });
        }
        if (i.asBill) {
          const band = Math.max(Math.trunc(i.cents / 100) * 35, 500);
          const mine = i.billId != null ? saved.find((b) => b.id === i.billId) : undefined;
          if (i.billId != null && !mine) throw new Error(`bill ${i.billId}`);
          const rule = {
            name: mine?.name ?? i.name.trim(),
            categoryId: mine?.categoryId ?? category,
            matchKind: mine?.matchKind ?? ('contains' as const),
            pattern: mine?.pattern ?? normalizedName(i.name),
            minCents: Math.max(0, i.cents - band),
            maxCents: i.cents + band,
            frequency: i.cadence,
            dayOfMonth: mine?.dayOfMonth ?? null,
            alsoMatches: mine?.alsoMatches ?? [],
          };
          if (mine) await ipc.updateRecurring(mine.id, { ...mine, ...rule });
          else await ipc.createRecurring(rule as NewRecurring);
        } else if (category != null) {
          const cat = categoryById(category);
          const shared = groups.find((g) => g.id === cat.groupId && plan.groups.some((x) => x.groupId === g.id));
          if (shared) {
            const g = plan.groups.find((x) => x.groupId === shared.id)!;
            g.amountCents += i.cents;
          } else await ipc.applyBudgets(month, [{ categoryId: category, amountCents: i.cents }]);
        }
      }
      return items.length;
    },
    async netWorth(profileId, today) {
      return netWorthSummary(worthData(), profileId, today);
    },
    async netWorthHistory(profileId, from, to, stepDays) {
      return netWorthHistory(worthData(), profileId, from, to, stepDays);
    },
    async setAccountBalance(sourceId, cents, on) {
      worth.setBalances.push({ id: nextWorthId++, sourceId, cents, on });
    },
    async addAsset(a) {
      const name = worthName(a.name);
      worthValue(a.cents);
      const id = nextWorthId++;
      worth.assets.push({ id, name, kind: a.kind, profileId: a.profileId, values: [{ cents: a.cents, on: a.on }] });
      return id;
    },
    async setAssetValue(id, cents, on) {
      worthValue(cents);
      worth.assets.find((a) => a.id === id)?.values.push({ cents, on });
    },
    async updateAsset(id, name, kind, profileId) {
      const a = worth.assets.find((x) => x.id === id);
      if (a) Object.assign(a, { name: worthName(name), kind, profileId });
    },
    async deleteAsset(id) {
      worth.assets = worth.assets.filter((a) => a.id !== id);
    },
    async addDebt(d) {
      const name = checkDebt(d);
      worthValue(d.cents);
      const id = nextWorthId++;
      worth.debts.push({ id, name, kind: d.kind, profileId: d.profileId, aprBp: d.aprBp, paymentCents: d.paymentCents, paidBy: d.paidBy, balances: [{ cents: d.cents, on: d.on }] });
      return id;
    },
    async updateDebt(id, details) {
      const name = checkDebt(details);
      const d = worth.debts.find((x) => x.id === id);
      if (d) Object.assign(d, { ...details, name });
    },
    async setDebtBalance(id, cents, on) {
      worthValue(cents);
      worth.debts.find((d) => d.id === id)?.balances.push({ cents, on });
    },
    async deleteDebt(id) {
      worth.debts = worth.debts.filter((d) => d.id !== id);
    },
    async listGoals() {
      return worth.goals.map((g) => ({ ...g }));
    },
    async addGoal(g) {
      const name = checkGoal(g);
      const id = nextWorthId++;
      worth.goals.push({ ...g, name, id });
      return id;
    },
    async updateGoal(id, g) {
      const name = checkGoal(g);
      const i = worth.goals.findIndex((x) => x.id === id);
      if (i >= 0) worth.goals[i] = { ...g, name, id };
    },
    async deleteGoal(id) {
      worth.goals = worth.goals.filter((g) => g.id !== id);
    },
    // The browser preview never fetches prices: nothing is due; saved ones (seeded) value holdings as the app does.
    async pricesDue() {
      return [];
    },
    async savePrices() {
      return 0;
    },
    async priceFailed() {},
    async pricedHoldings(sourceId, day) {
      const snap = worth.snapshots
        .filter((x) => x.sourceId === sourceId && x.asOf <= day)
        .sort((a, b) => a.asOf.localeCompare(b.asOf) || a.id - b.id)
        .pop();
      return snap ? valuePriced(snap, day, priceStore, settings.get('daily_prices') === '1') : null;
    },
    async investments(profileId, day) {
      return investmentsSummary(worthData(), profileId, day);
    },
    async investmentsHistory(profileId, from, to, stepDays) {
      return investmentsHistory(worthData(), profileId, from, to, stepDays);
    },
    async holdingDetail(profileId, key, day) {
      return holdingDetail(worthData(), profileId, key, day);
    },
    async accountSnapshots(sourceId) {
      return worth.snapshots
        .filter((x) => x.sourceId === sourceId)
        .sort((a, b) => a.asOf.localeCompare(b.asOf) || a.id - b.id)
        .map((x) => {
          const copy = structuredClone(x) as Partial<typeof x>;
          delete copy.importId;
          return copy as SavedSnapshot;
        });
    },
    async applyRebalance(changes, scope, month) {
      checkMonth(month);
      for (const c of changes) checkAmount(c.amountCents);
      const before = changes.reduce((s, c) => s + budgetIn(c.categoryId, month), 0);
      const after = changes.reduce((s, c) => s + c.amountCents, 0);
      if (before !== after) throw new Error(`a rebalance must keep the total budget (${before} before, ${after} after)`);
      setBudgets(changes, scope, month);
    },
    async coverBudgets(_label, changes, scope, month) {
      checkMonth(month);
      for (const c of changes) checkAmount(c.amountCents);
      setBudgets(changes, scope, month);
    },
    async statementInfo(id) {
      const t = transactions.find((x) => x.id === id);
      if (!t) throw new Error('not_found');
      const kept = seed.statements?.[id];
      return {
        fileName: kept?.fileName ?? null,
        importedAt: kept?.importedAt ?? null,
        sourceName: sources.find((s) => s.id === t.sourceId)?.name ?? '',
        fields: kept?.fields ?? [],
      };
    },
    async dismissSuggestion(merchant) {
      dismissed.add(merchant.trim().toLowerCase());
    },
    async priceChecks() {
      return openChecks().map(checkOut);
    },
    async priceCheckFor(transactionId) {
      const c = openChecks().find((x) => x.txId === transactionId);
      return c ? checkOut(c) : null;
    },
    async answerPriceCheck(id, answer) {
      const c = checks.find((x) => x.id === id);
      if (!c) throw new Error('not_found');
      if (c.answer != null) throw new Error('this charge was already answered');
      c.answer = answer;
      if (answer === 'separate') return draftFor(c.txId);
      if (answer === 'one_off') return null;
      const bill = saved.find((b) => b.id === c.recurringId)!;
      const t = transactions.find((x) => x.id === c.txId)!;
      [bill.minCents, bill.maxCents] = bandAround(c.newCents);
      // A one-time bill is due on its date, not on a day of each month.
      if (bill.frequency !== 'once') bill.dayOfMonth = dayFor(bill.frequency, t.postedOn) ?? bill.dayOfMonth;
      bill.status = 'active';
      t.recurringId = bill.id;
      prices.push({ id: nextPriceId++, recurringId: bill.id, changedOn: t.postedOn, fromCents: c.oldCents, toCents: c.newCents });
      // Other charges waiting on this bill that fit the new price are settled with it.
      for (const o of checks.filter((x) => x.answer == null && x.recurringId === bill.id)) {
        const ot = transactions.find((x) => x.id === o.txId);
        if (ot && ot.recurringId == null && isCandidate(ot) && fitsRule(bill, ot)) {
          ot.recurringId = bill.id;
          o.answer = 'new_price';
        }
      }
      return null;
    },
    async confirmChargePrice(txId) {
      const t = transactions.find((x) => x.id === txId);
      const bill = t?.recurringId != null ? saved.find((b) => b.id === t.recurringId) : undefined;
      if (!t || !bill) throw new Error("this charge isn't on a bill");
      const before = transactions
        .filter((x) => x.recurringId === bill.id && x.amountCents < 0 && (x.postedOn < t.postedOn || (x.postedOn === t.postedOn && x.id < t.id)))
        .sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.id - a.id)[0];
      if (!before) throw new Error("there's no earlier charge to compare with");
      [bill.minCents, bill.maxCents] = bandAround(-t.amountCents);
      bill.dayOfMonth = dayFor(bill.frequency, t.postedOn) ?? bill.dayOfMonth;
      prices.push({ id: nextPriceId++, recurringId: bill.id, changedOn: t.postedOn, fromCents: -before.amountCents, toCents: -t.amountCents });
    },
    async priceHistory(recurringId) {
      return historyOf(recurringId);
    },
    async latestPriceChanges() {
      return saved
        .map((b) => ({ recurringId: b.id, latest: historyOf(b.id)[0] }))
        .filter((x) => x.latest)
        .sort((a, b) => a.recurringId - b.recurringId)
        .map((x) => ({ recurringId: x.recurringId, ...x.latest }));
    },
    async lookAlikeRecurrings() {
      ensureSeeded();
      const bills = saved
        .filter((b) => b.status !== 'archived')
        .sort((a, b) => a.createdOn.localeCompare(b.createdOn) || a.id - b.id);
      // Mirrors `price_changes::renamed`: one subscription whose statement name changed.
      const GENERIC = new Set(['platinum', 'gold', 'amex', 'american', 'express', 'card', 'credit', 'statement', 'the', 'com', 'inc', 'www', 'pos', 'ach', 'llc', 'new']);
      const words = (b: SavedRecurring) => `${b.name} ${b.pattern}`.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !GENERIC.has(w));
      const related = (a: SavedRecurring, b: SavedRecurring) =>
        words(a).some((x) => words(b).some((y) => x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)))));
      // Each bill's charges, oldest first: grouped once, not once per pair of bills.
      const charges = new Map<number, Transaction[]>();
      for (const t of transactions) {
        if (t.recurringId == null || !isCandidate(t)) continue;
        const list = charges.get(t.recurringId) ?? [];
        list.push(t);
        charges.set(t.recurringId, list);
      }
      for (const list of charges.values()) list.sort((x, y) => x.postedOn.localeCompare(y.postedOn));
      const renamed = (a: SavedRecurring, b: SavedRecurring) => {
        if (a.frequency !== b.frequency) return false;
        const [ca, cb] = [charges.get(a.id) ?? [], charges.get(b.id) ?? []];
        if (!ca.length || !cb.length) return false;
        const [aFirst, aLast, bFirst, bLast] = [ca[0].postedOn, ca.at(-1)!.postedOn, cb[0].postedOn, cb.at(-1)!.postedOn];
        const gap = aLast < bFirst ? [aLast, bFirst] : bLast < aFirst ? [bLast, aFirst] : null;
        if (gap && gap[1] > nextAfter(a.frequency, nextAfter(a.frequency, gap[0]))) return false;
        // Taking turns (the name changed for a few months and back): never both within half a billing period.
        if (!gap) {
          const days = (x: string, y: string) => Math.abs(Date.parse(`${x}T00:00:00Z`) - Date.parse(`${y}T00:00:00Z`)) / 86_400_000;
          const together = ca.some((x) => cb.some((y) => days(x.postedOn, y.postedOn) < days(x.postedOn, nextAfter(a.frequency, x.postedOn)) / 2));
          if (together) return false;
        }
        const median = (cs: Transaction[]) => cs.map((t) => -t.amountCents).sort((x, y) => x - y)[Math.floor(cs.length / 2)];
        const [ma, mb] = [median(ca), median(cb)];
        const samePrice = Math.abs(ma - mb) * 20 <= Math.max(ma, mb);
        const d = a.dayOfMonth != null && b.dayOfMonth != null ? Math.abs(a.dayOfMonth - b.dayOfMonth) : null;
        const sameDay = d != null && Math.min(d, 31 - d) <= 3;
        return related(a, b) || (samePrice && sameDay);
      };
      const fitsChargesOf = (rule: SavedRecurring, other: SavedRecurring) =>
        (charges.get(other.id) ?? []).some((t) => nameFits(rule, t));
      const out: [number, number][] = [];
      bills.forEach((a, i) => {
        for (const b of bills.slice(i + 1)) {
          if (apart.includes(`${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`)) continue;
          const sameMerchant = a.matchKind === 'merchant' && b.matchKind === 'merchant' && a.pattern === b.pattern;
          if (sameMerchant || renamed(a, b) || fitsChargesOf(a, b) || fitsChargesOf(b, a)) out.push([a.id, b.id]);
        }
      });
      return out;
    },
    async mergeRecurrings(a, b) {
      if (a === b) throw new Error('pick two different bills');
      const x = saved.find((s) => s.id === a);
      const y = saved.find((s) => s.id === b);
      if (!x || !y) throw new Error('not_found');
      const xOlder = x.createdOn < y.createdOn || (x.createdOn === y.createdOn && x.id <= y.id);
      const [keep, other] = xOlder ? [x, y] : [y, x];
      const keepLast = lastChargeOf(keep.id);
      const otherLast = lastChargeOf(other.id);
      const otherNewer = otherLast != null && (keepLast == null || otherLast.postedOn > keepLast.postedOn);
      if (otherNewer) {
        const { minCents, maxCents } = keep;
        [keep.minCents, keep.maxCents, keep.dayOfMonth] = [other.minCents, other.maxCents, other.dayOfMonth];
        // Mirrors `price_changes::merge`: compare at the hand-over, the kept bill's last price against the other's
        // first charge after it; later changes are the other bill's own history.
        const seam = keepLast
          ? transactions
              .filter((t) => t.recurringId === other.id && t.postedOn > keepLast.postedOn)
              .sort((a, b) => a.postedOn.localeCompare(b.postedOn) || a.id - b.id)[0]
          : undefined;
        if (keepLast && seam && (-seam.amountCents < minCents || -seam.amountCents > maxCents)) {
          prices.push({ id: nextPriceId++, recurringId: keep.id, changedOn: seam.postedOn, fromCents: -keepLast.amountCents, toCents: -seam.amountCents });
        }
      }
      if (other.status === 'active') keep.status = 'active';
      // The kept bill answers to every name either had, and keeps whichever credits pay it back.
      const also = [...keep.alsoMatches, ...(other.matchKind === keep.matchKind ? [other.pattern, ...other.alsoMatches] : [])];
      keep.alsoMatches = cleanNames(also).filter((n) => n !== keep.pattern.trim().toLowerCase());
      keep.paidBackBy =
        keep.paidBackBy && other.paidBackBy ? cleanNames([...keep.paidBackBy, ...other.paidBackBy]) : (keep.paidBackBy ?? other.paidBackBy);
      for (const t of transactions) if (t.recurringId === other.id) t.recurringId = keep.id;
      for (const c of checks) if (c.recurringId === other.id) c.recurringId = keep.id;
      for (const p of prices) if (p.recurringId === other.id) p.recurringId = keep.id;
      for (let i = apart.length - 1; i >= 0; i--) if (apart[i].split(':').map(Number).includes(other.id)) apart.splice(i, 1);
      saved.splice(saved.indexOf(other), 1);
      return keep.id;
    },
    async keepRecurringsApart(a, b) {
      const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
      if (!apart.includes(key)) apart.push(key);
    },

    async fxUpsertMany(incoming) {
      let n = 0;
      for (const r of incoming) {
        if (r.rate <= 0) continue;
        const existing = fxRates.find((x) => x.base === r.base && x.quote === r.quote && x.asOf === r.asOf);
        if (existing) existing.rate = r.rate;
        else fxRates.push({ ...r });
        n++;
      }
      return n;
    },
    async fxRateOn(base, quote, on) {
      return rateOn(base, quote, on);
    },
    async fxLatest(base, quote) {
      if (base === quote) return 1;
      const matches = fxRates.filter((r) => r.base === base && r.quote === quote).sort((a, b) => b.asOf.localeCompare(a.asOf));
      return matches.length ? matches[0].rate : null;
    },
    async fxConvertCents(cents, base, quote, on) {
      const rate = rateOn(base, quote, on);
      return rate == null ? null : Math.round(cents * rate);
    },

    async searchTransactions(profileId, query, today, limit = 100) {
      const rows = transactions.filter((t) => profileId == null || t.profileId === profileId);
      return runSearch(rows, parseQuery(query, today), limit);
    },

    async migrateLegacyJson(transactionsJson) {
      // Minimal mirror: count rows the way the Rust importer reports, enough for UI.
      const parseRows = (): unknown[] => {
        try {
          const parsed = JSON.parse(transactionsJson);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      };
      const rows = parseRows();
      return {
        transactionsInserted: rows.length,
        transactionsDuplicate: 0,
        profilesCreated: 0,
        sourcesCreated: 0,
        categoriesCreated: 0,
        merchantsLearned: 0,
      };
    },
    async scanWatchedFolder() {
      return { filesScanned: 0, filesImported: 0, transactionsInserted: 0, transactionsDuplicate: 0 };
    },

    async listCategoryGroups() {
      return groups.map((g) => ({ ...g })).sort((a, b) => a.sortOrder - b.sortOrder);
    },
    async listCategories() {
      return categories.map((c) => ({ ...c, isOther: c.id === otherId }));
    },
    async createCategory(cat) {
      let group: CategoryGroup;
      if (cat.groupTarget) {
        ensureNameFree(cat.name);
        group = resolveTarget(cat.groupTarget, cat.name, null);
      } else {
        group = groups.find((g) => g.name === cat.group) ?? addGroup(cat.group);
      }
      const id = nextCatId++;
      categories.push({
        id,
        groupId: group.id,
        name: cat.name.trim(),
        emoji: cat.emoji ?? null,
        color: cat.color ?? null,
        budgetCents: cat.budgetCents ?? null,
        excluded: cat.excluded ?? false,
        essential: false,
        kind: cat.kind ?? 'expense',
        sortOrder: categories.length,
        archived: false,
      });
      return id;
    },
    async updateCategory(id, patch) {
      const c = categories.find((x) => x.id === id);
      if (!c) return;
      if (patch.name !== undefined) {
        ensureNameFree(patch.name, id);
        // A top-level category lives alone in a group of its own name: keep the two in step.
        const own = groups.find((g) => g.id === c.groupId);
        const solo = own && normalizedName(own.name) === normalizedName(c.name) && categories.filter((x) => x.groupId === own.id).length === 1;
        if (own && solo) {
          const clash = groups.find((g) => g.id !== own.id && normalizedName(g.name) === normalizedName(patch.name!));
          if (clash) throw new Error(`a group named ${clash.name} already exists`);
          own.name = patch.name.trim();
        }
        c.name = patch.name.trim();
      }
      if (patch.emoji !== undefined) c.emoji = patch.emoji;
      if (patch.color !== undefined) c.color = patch.color;
      if (patch.budgetCents !== undefined) c.budgetCents = patch.budgetCents;
      if (patch.excluded !== undefined) c.excluded = patch.excluded;
      if (patch.archived !== undefined) c.archived = patch.archived;
      if (patch.essential !== undefined) c.essential = patch.essential;
    },
    async categoryUsage(id) {
      return [...transactions, ...[...children.values()].flat()].filter((t) => t.categoryId === id).length;
    },
    async deleteCategory(id) {
      if (id === otherId) throw new Error("Other can't be deleted");
      const idx = categories.findIndex((x) => x.id === id);
      if (idx === -1) throw new Error(`category ${id} not found`);
      const other = otherCategory();
      let moved = 0;
      const all = [...transactions, ...[...children.values()].flat()];
      for (const t of all) if (t.categoryId === id) { t.categoryId = other.id; moved++; }
      categories.splice(idx, 1);
      pruneEmptyGroups();
      return { moved };
    },
    async moveCategoryToGroup(id, target) {
      const c = categories.find((x) => x.id === id);
      if (!c) throw new Error(`category ${id} not found`);
      c.groupId = resolveTarget(target, c.name, c.groupId).id;
      pruneEmptyGroups();
    },
    async renameGroup(id, name) {
      if (!normalizedName(name)) throw new Error('group name is empty');
      const clash = groups.find((g) => g.id !== id && normalizedName(g.name) === normalizedName(name));
      if (clash) throw new Error(`a group named ${clash.name} already exists`);
      const g = groups.find((x) => x.id === id);
      if (g) g.name = name.trim();
    },
    async ungroup(id) {
      const members = categories.filter((c) => c.groupId === id);
      const targets = members.map((c) => resolveTarget('own', c.name, c.groupId));
      members.forEach((c, i) => (c.groupId = targets[i].id));
      pruneEmptyGroups();
    },
    // A simple CSV import for tests and the preview (date, description and amount columns), mirroring how the app
    // recognizes the account or asks which one it is. The app's importer reads many more layouts.
    async importCsvText(profileId, path, text, account, options) {
      const held = readPositionsCsv(text);
      if (held) return importPositions(profileId, path, text, held, options);
      const lines = text.trim().split(/\r?\n/).map((l) => l.split(',').map((c) => c.trim()));
      const head = lines[0].map((h) => h.toLowerCase());
      const col = (re: RegExp) => head.findIndex((h) => re.test(h));
      const [dateCol, descCol, amountCol] = [col(/date/), col(/description|memo/), col(/amount/)];
      if (dateCol < 0 || descCol < 0 || amountCol < 0) throw new Error(UNKNOWN_CSV);
      const rows = lines.slice(1).map((c) => ({ postedOn: c[dateCol], description: c[descCol], amountCents: Math.round(Number(c[amountCol]) * 100) }));
      const name = fileName(path);
      const spaced = name.replace(/[_.-]/g, ' ').replace(/([a-z])(\d)/gi, '$1 $2');
      const last4 = /[a-z](\d{4})(?:\D|$)/i.exec(name)?.[1] ?? null;
      const bank = /\bchase\b/i.test(spaced) ? 'Chase' : /\bamex\b|american express/i.test(spaced) ? 'American Express' : null;
      const layout = `csv:${[...head].sort().join('|')}`;
      const clueValue = last4 ? `${bank ?? ''}|${last4}` : null;
      let sourceId: number | null = null;
      // A new account is made on Import, not while the file waits for review.
      const makeNew = () => {
        if (account?.kind !== 'new') return;
        sourceId = Math.max(0, ...sources.map((x) => x.id)) + 1;
        sources.push({ id: sourceId, profileId, name: account.account.name.trim(), kind: 'csv', institution: account.account.institution, currency: 'USD', accountType: account.account.accountType, color: account.account.color, defaultTagId: account.account.defaultTagId });
      };
      if (account?.kind === 'existing') sourceId = account.sourceId;
      else if (account?.kind === 'new') sourceId = null;
      else {
        const owners = (kind: string, value: string | null) => [...new Set(accountClues.filter((c) => c.kind === kind && value != null && c.value.endsWith(value)).map((c) => c.sourceId))];
        const byEnding = last4 ? owners('last4', `|${last4}`) : [];
        const byLayout = owners('layout', layout);
        if (byEnding.length === 1) sourceId = byEnding[0];
        else if (byLayout.length === 1 && !(last4 && accountClues.some((c) => c.sourceId === byLayout[0] && c.kind === 'last4' && !c.value.endsWith(`|${last4}`)))) sourceId = byLayout[0];
        if (sourceId == null) {
          const dates = rows.map((r) => r.postedOn).sort();
          return {
            sourceName: '', inserted: 0, duplicates: 0, skipped: 0, alreadyImported: false,
            needsAccount: {
              clues: { last4, bank, layout, folder: null },
              guess: byEnding[0] ?? byLayout[0] ?? null,
              suggestedName: bank && last4 ? `${bank} ••${last4}` : bank ?? (last4 ? `Account ••${last4}` : 'New account'),
              preview: { rows: rows.length, first: dates[0] ?? null, last: dates.at(-1) ?? null, sample: rows.slice(0, 3) },
            },
          };
        }
      }
      // Review (mirrors import/review.rs): a new account, one just picked, or every import with Review every import on.
      const hash = textHash(text);
      const mode = options?.review ?? 'auto';
      const known = sourceId == null ? undefined : sources.find((x) => x.id === sourceId);
      const key = (r: { postedOn: string; description: string; amountCents: number }) => `${r.postedOn}|${r.description}|${r.amountCents}`;
      const saved = (sid: number | undefined) => {
        const n = new Map<string, number>();
        for (const t of transactions) if (sid != null && t.sourceId === sid) n.set(key(t), (n.get(key(t)) ?? 0) + 1);
        return n;
      };
      // Each row's place, and whether an identical row is already saved (the 2nd identical row in a file is new
      // unless two are saved).
      const placed = (sid: number | undefined) => {
        const have = saved(sid);
        const seen = new Map<string, number>();
        return rows.map((r, place) => {
          const occurrence = seen.get(key(r)) ?? 0;
          seen.set(key(r), occurrence + 1);
          return { ...r, place, already: (have.get(key(r)) ?? 0) > occurrence };
        });
      };
      if (mode !== 'never' && options?.reviewedHash !== hash) {
        const always = mode === 'always' || settings.get(REVIEW_ALL_SETTING) === '1';
        const isNew = account?.kind === 'new' || !importsLog.some((i) => i.sourceId === sourceId);
        if (always || account != null || isNew) {
          const list = placed(known?.id);
          const dates = rows.map((r) => r.postedOn).sort();
          const preview: ImportPreview = {
            fileHash: hash,
            sourceId: account?.kind === 'new' ? null : (known?.id ?? null),
            sourceName: account?.kind === 'new' ? account.account.name.trim() : (known?.name ?? ''),
            balance: csvBalance(lines),
            first: dates[0] ?? null,
            last: dates.at(-1) ?? null,
            rows: list.map((r) => ({
              place: r.place, postedOn: r.postedOn, description: r.description, merchant: r.description.toLowerCase(), amountCents: r.amountCents,
              status: r.already ? 'alreadyImported' : 'new', categoryId: null, categorySource: null, suggestedCategoryId: null, duplicateReason: null, duplicateOf: null,
            })),
          };
          return { sourceId: preview.sourceId ?? 0, sourceName: preview.sourceName, inserted: 0, duplicates: 0, skipped: 0, alreadyImported: false, needsReview: preview };
        }
      }
      makeNew();
      const target = sources.find((x) => x.id === sourceId);
      if (!target) throw new Error('not_found');
      if (!account || account.remember) {
        for (const [kind, value] of [['last4', clueValue], ['layout', layout]] as const) {
          if (value && !accountClues.some((c) => c.sourceId === target.id && c.kind === kind && c.value === value)) {
            accountClues.push({ id: Math.max(0, ...accountClues.map((c) => c.id)) + 1, sourceId: target.id, kind, value });
          }
        }
      }
      const added: number[] = [];
      let duplicates = 0;
      const leaveOut = new Set(options?.leaveOut ?? []);
      const chosen = new Map((options?.categories ?? []).map((c) => [c.place, c.categoryId]));
      for (const r of placed(target.id)) {
        if (leaveOut.has(r.place)) continue;
        if (r.already) {
          duplicates++;
          continue;
        }
        const id = nextTxId++;
        transactions.push({ id, profileId, sourceId: target.id, postedOn: r.postedOn, description: r.description, merchant: r.description.toLowerCase(), amountCents: r.amountCents, currency: 'USD', categoryId: null, categoryLocked: false, reviewed: false, notes: null, refundOf: null, tagIds: target.defaultTagId != null ? [target.defaultTagId] : [] });
        added.push(id);
      }
      // Categories you set: yours, and the merchant's other new rows follow (as changing one in Transactions does).
      for (const [place, categoryId] of chosen) {
        const merchant = rows[place]?.description.toLowerCase();
        for (const t of transactions) if (added.includes(t.id) && t.merchant === merchant) t.categoryId = categoryId;
      }
      // The statement's closing balance, when it has a balance column (mirrors import/balance.rs); net worth reads it.
      const closing = csvBalance(lines);
      importsLog.push({ id: Math.max(0, ...importsLog.map((i) => i.id)) + 1, sourceId: target.id, sourceName: target.name, fileName: name, importedAt: new Date().toISOString(), importedRows: added.length, skippedRows: duplicates, transactionIds: added, balanceCents: closing?.cents ?? null, balanceOn: closing?.on ?? null });
      // Mirrors `recurrings::after_import`: a payment plan that says "N OF M" becomes a bill, and a bill's charge at a new
      // price is asked about.
      if (seeded) {
        planBills();
        detectPrices();
      }
      return { sourceId: target.id, sourceName: target.name, inserted: added.length, duplicates, skipped: 0, alreadyImported: false };
    },
    async importOfxText() {
      throw new Error('import is only available in the desktop app');
    },
    async importPdfDoc() {
      throw new Error('import is only available in the desktop app');
    },
    async moveImport(importId, sourceId) {
      const imp = importsLog.find((i) => i.id === importId);
      const target = sources.find((s) => s.id === sourceId);
      if (!imp || !target) throw new Error('not_found');
      const key = (t: Transaction) => `${t.postedOn}|${t.description.trim().toLowerCase().split(/\s+/).join(' ')}|${t.amountCents}`;
      const report: MoveReport = { moved: 0, dropped: 0 };
      const dropped: number[] = [];
      for (const id of imp.transactionIds) {
        const row = transactions.find((t) => t.id === id);
        if (!row) continue;
        if (transactions.some((t) => t.id !== id && t.sourceId === sourceId && key(t) === key(row))) dropped.push(id);
        else {
          row.sourceId = sourceId;
          row.profileId = target.profileId;
          report.moved++;
        }
      }
      if (dropped.length) await this.deleteTransactions(dropped);
      report.dropped = dropped.length;
      imp.sourceId = sourceId;
      imp.sourceName = target.name;
      return report;
    },
    async previewMergeAccounts(from, into) {
      return mergeAccountsInto(from, into, true);
    },
    async mergeAccounts(from, into) {
      return mergeAccountsInto(from, into, false);
    },
    async accountTypeGuesses(profileId) {
      return guessTypes(profileId);
    },
    async applyTypeGuesses(profileId) {
      const guesses = guessTypes(profileId);
      for (const g of guesses) {
        const s = sources.find((x) => x.id === g.sourceId);
        if (s && s.accountType == null) s.accountType = g.accountType;
      }
      return guesses.length;
    },
    async setAccountDefaultTag(sourceId, tagId, alsoExisting) {
      const account = sources.find((s) => s.id === sourceId);
      if (!account) throw new Error('not_found');
      account.defaultTagId = tagId;
      if (tagId == null || !alsoExisting) return 0;
      let tagged = 0;
      for (const t of transactions) {
        if (t.sourceId !== sourceId || t.tagIds?.includes(tagId)) continue;
        t.tagIds = [...(t.tagIds ?? []), tagId].sort((a, b) => a - b);
        tagged++;
      }
      return tagged;
    },
    async accountClues(sourceId) {
      return accountClues.filter((c) => c.sourceId === sourceId).map(({ id, kind, value }) => ({ id, kind, value }));
    },
    async updateAccount(sourceId, patch) {
      const account = sources.find((x) => x.id === sourceId);
      if (!account) throw new Error('not_found');
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) throw new Error('an account needs a name');
        if (sources.some((x) => x.id !== sourceId && x.profileId === account.profileId && x.name.toLowerCase() === name.toLowerCase())) {
          throw new Error(`an account named “${name}” already exists`);
        }
        account.name = name;
        for (const imp of importsLog) if (imp.sourceId === sourceId) imp.sourceName = name;
      }
      if (patch.institution !== undefined) account.institution = patch.institution?.trim() || null;
      if (patch.accountType !== undefined) account.accountType = patch.accountType;
      if (patch.color !== undefined) account.color = patch.color;
    },
    async fxInfo() {
      const r = builtinRates();
      return { currencies: r.currencies(), latestMonth: r.latestMonth() };
    },
    async statementCandidates() {
      return (seed.files ?? []).map((f) => ({ path: f.path, name: fileName(f.path), modifiedMs: f.modifiedMs, size: f.text.length, from: f.from }));
    },
    async readStatement(path) {
      const f = (seed.files ?? []).find((x) => x.path === path);
      if (!f) throw new Error("that file isn't in your watched folder or Downloads");
      return new TextEncoder().encode(f.text).buffer as ArrayBuffer;
    },
    async createAccountFolders(profileId) {
      const folder = settings.get('watched_folder')?.trim();
      if (!folder) throw new Error('choose a watched folder first');
      const created = [...new Set(sources.filter((x) => x.profileId === profileId).map((x) => x.name.replace(/\s*[/\\:*?<>|]+\s*/g, ' - ').trim()))];
      return { folder, created };
    },
    async forgetAccountClue(clueId) {
      const i = accountClues.findIndex((c) => c.id === clueId);
      if (i >= 0) accountClues.splice(i, 1);
    },
    async undo() {
      return history.undo();
    },
    async redo() {
      return history.redo();
    },
    async undoState() {
      return history.state();
    },
  };

  // Reads in the display currency, typed amounts back to what's stored (mirrors src-tauri/src/commands.rs).
  const wrap = <K extends keyof Ipc>(name: K, fn: (orig: Ipc[K]) => Ipc[K]) => {
    ipc[name] = fn(ipc[name].bind(ipc) as Ipc[K]);
  };
  const recurringShown = (r: Recurring, s: Shown): Recurring => ({
    ...r,
    typicalAmountCents: s.charge(r.typicalAmountCents),
    creditCents: r.creditCents == null ? r.creditCents : s.charge(r.creditCents),
    saved: r.saved && { ...r.saved, minCents: s.charge(r.saved.minCents), maxCents: s.charge(r.saved.maxCents) },
  });
  const ruleBack = (r: NewRecurring): NewRecurring => {
    const s = shown();
    return { ...r, minCents: s.chargeBack(r.minCents), maxCents: s.chargeBack(r.maxCents) };
  };
  wrap('listTransactions', (f) => async (filter) => (await f(filter)).map((t) => show(t)));
  wrap('searchTransactions', (f) => async (...a) => (await f(...a)).map((t) => show(t)));
  wrap('transactionChildren', (f) => async (id) => (await f(id)).map((t) => show(t)));
  wrap('listCategories', (f) => async () => {
    const s = shown();
    return (await f()).map((c) => ({ ...c, budgetCents: c.budgetCents == null ? null : s.budget(c.budgetCents) }));
  });
  wrap('getBudgetPlan', (f) => async () => {
    const s = shown();
    const p = await f();
    return { ...p, months: p.months.map((m) => ({ ...m, amountCents: s.budget(m.amountCents) })), groups: p.groups.map((g) => ({ ...g, amountCents: s.budget(g.amountCents) })) };
  });
  wrap('listRecurring', (f) => async (p) => (await f(p)).map((r) => recurringShown(r, shown())));
  wrap('analyticsRecurring', (f) => async (p, t) => (await f(p, t)).map((r) => recurringShown(r, shown())));
  wrap('recurringSuggestions', (f) => async (p) => (await f(p)).map((r) => recurringShown(r, shown())));
  wrap('draftRecurring', (f) => async (id) => {
    const r = await f(id);
    const s = shown();
    return { ...r, minCents: s.charge(r.minCents), maxCents: s.charge(r.maxCents) };
  });
  const checkShown = (c: PriceCheck): PriceCheck => {
    const s = shown();
    return { ...c, oldCents: s.charge(c.oldCents), newCents: s.charge(c.newCents) };
  };
  const changeShown = <T extends PriceChange>(c: T): T => {
    const s = shown();
    return { ...c, fromCents: s.charge(c.fromCents), toCents: s.charge(c.toCents) };
  };
  wrap('priceChecks', (f) => async () => (await f()).map(checkShown));
  wrap('priceCheckFor', (f) => async (id) => {
    const c = await f(id);
    return c && checkShown(c);
  });
  wrap('priceHistory', (f) => async (id) => (await f(id)).map(changeShown));
  wrap('latestPriceChanges', (f) => async () => (await f()).map(changeShown));
  wrap('answerPriceCheck', (f) => async (id, answer) => {
    const r = await f(id, answer);
    const s = shown();
    return r && { ...r, minCents: s.charge(r.minCents), maxCents: s.charge(r.maxCents) };
  });
  wrap('previewRecurring', (f) => async (rule) => f(ruleBack(rule)));
  wrap('createRecurring', (f) => async (rule, exclude) => f(ruleBack(rule), exclude));
  wrap('previewRecurringMatches', (f) => async (rule) => (await f(ruleBack(rule))).map((t) => show(t)));
  wrap('updateRecurring', (f) => async (id, rule) => f(id, ruleBack(rule)));
  wrap('setBudget', (f) => async (...a) => {
    adoptDisplayCurrency();
    return f(...a);
  });
  wrap('setGroupBudget', (f) => async (...a) => {
    adoptDisplayCurrency();
    return f(...a);
  });
  wrap('applyBudgets', (f) => async (...a) => {
    adoptDisplayCurrency();
    return f(...a);
  });
  wrap('applyPastedList', (f) => async (...a) => {
    adoptDisplayCurrency();
    return f(...a);
  });
  wrap('applyRebalance', (f) => async (...a) => {
    adoptDisplayCurrency();
    return f(...a);
  });
  wrap('coverBudgets', (f) => async (...a) => {
    adoptDisplayCurrency();
    return f(...a);
  });
  wrap('updateCategory', (f) => async (id, patch) => {
    if (patch.budgetCents !== undefined) adoptDisplayCurrency();
    return f(id, patch);
  });
  wrap('splitTransaction', (f) => async (id, parts) => {
    const parent = transactions.find((x) => x.id === id);
    const s = shown();
    if (!parent || parent.currency === s.display.currency) return f(id, parts);
    const back = parts.map((p) => ({ ...p, amountCents: s.back(p.amountCents, parent.currency, parent.postedOn) }));
    back[back.length - 1].amountCents = parent.amountCents - back.slice(0, -1).reduce((acc, p) => acc + p.amountCents, 0);
    return f(id, back);
  });

  // Undo and redo: a snapshot of everything you can edit, per action (mirrors crates/core/src/undo.rs).
  const fill = <T,>(target: T[], from: T[]) => target.splice(0, target.length, ...structuredClone(from));
  const capture = () =>
    structuredClone({
      profiles, sources, transactions, groups, categories, children, importsLog, plan, tags, duplicateFlags, saved, accountClues,
      optedOut, dismissed, learned, rules, checks, prices, apart, worth,
      counters: { nextCatId, nextTxId, nextProfileId, nextTagId, otherId, nextRecurringId, seeded, nextRuleId, nextCheckId, nextPriceId, nextWorthId },
    });
  type Snapshot = ReturnType<typeof capture>;
  const restore = (s: Snapshot) => {
    fill(profiles, s.profiles);
    fill(sources, s.sources);
    fill(transactions, s.transactions);
    fill(groups, s.groups);
    fill(categories, s.categories);
    fill(importsLog, s.importsLog);
    fill(tags, s.tags);
    fill(duplicateFlags, s.duplicateFlags);
    fill(accountClues, s.accountClues);
    fill(saved, s.saved);
    fill(rules, s.rules);
    fill(checks, s.checks);
    fill(prices, s.prices);
    fill(apart, s.apart);
    children.clear();
    for (const [k, v] of s.children) children.set(k, structuredClone(v));
    Object.assign(plan, structuredClone(s.plan));
    optedOut.clear();
    for (const v of s.optedOut) optedOut.add(v);
    dismissed.clear();
    for (const v of s.dismissed) dismissed.add(v);
    learned.clear();
    for (const [k, v] of s.learned) learned.set(k, v);
    Object.assign(worth, structuredClone(s.worth));
    ({ nextCatId, nextTxId, nextProfileId, nextTagId, otherId, nextRecurringId, seeded, nextRuleId, nextCheckId, nextPriceId, nextWorthId } = s.counters);
  };
  const history = createUndoStack(capture, restore, (a, b) => JSON.stringify(serializable(a)) === JSON.stringify(serializable(b)));
  for (const [name, label] of Object.entries(UNDO_LABELS)) {
    const method = (ipc as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[name];
    if (!method) continue;
    (ipc as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
      const before = history.latestId();
      const value = await history.record(label(args), () => method.apply(ipc, args));
      // A category change says which undo step it made (mirrors set_transaction_category).
      if (name === 'setTransactionCategory') {
        const after = history.latestId();
        return { ...(value as CategoryChange), step: after !== before ? after : null };
      }
      return value;
    };
  }
  // Moving an import names the file and the account, as the app does.
  const moveImport = ipc.moveImport;
  ipc.moveImport = (importId, sourceId) =>
    history.record(
      `Move ${importsLog.find((i) => i.id === importId)?.fileName ?? 'import'} to ${sources.find((s) => s.id === sourceId)?.name ?? 'account'}`,
      () => moveImport.call(ipc, importId, sourceId),
    );
  // Merging names both accounts, as the app does.
  const mergeAccounts = ipc.mergeAccounts;
  ipc.mergeAccounts = (from, into) =>
    history.record(
      `Merge ${sources.find((s) => s.id === from)?.name ?? 'account'} into ${sources.find((s) => s.id === into)?.name ?? 'account'}`,
      () => mergeAccounts.call(ipc, from, into),
    );
  // Undo Import names the file, as the app does.
  const undoImport = ipc.undoImport;
  ipc.undoImport = (id) => history.record(`Undo Import ${importsLog.find((i) => i.id === id)?.fileName ?? 'import'}`, () => undoImport.call(ipc, id));
  // The seed is data already imported: its new prices are asked about from the start.
  detectPrices();
  return ipc;
}
