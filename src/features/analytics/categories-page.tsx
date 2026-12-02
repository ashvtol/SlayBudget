import { useScreen } from '@/app/shell/screen';
import { PasteReview } from '@/features/paste-budget/paste-review';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SplitPage } from '@/app/shell/page';
import { Money } from '@/components/money';
import { ToolbarButton } from '@/components/toolbar-button';
import { pillColors } from '@/components/category-pill';
import { BudgetHistoryChart } from '@/features/charts/svg/budget-history-chart';
import { ipc } from '@/lib/ipc';
import { MONTH_START_SETTING, cycleLabel, cycleOf, readStartDay } from '@/lib/cycle';
import { useProfileStore } from '@/lib/stores/profile-store';
import type { BudgetPlan, Category, CategoryGroup, Recurring, Source, Transaction } from '@/lib/types';
import { TransactionRow } from '@/features/transactions/transaction-row';
import { TransactionDrawer } from '@/features/transactions/transaction-drawer';
import { BudgetEditor, GroupBudgetEditor, RebalanceDialog } from './budget-editors';
import { useAnalyticsStore } from './analytics-store';
import { BudgetSummary } from './budget-summary';
import { useDashboardData } from './use-dashboard-data';
import { PlanSection } from './plan-section';
import { buildCategories, type Row, type Selection } from './categories-model';
import { CategoryLine } from './category-line';
import { AddCategoryMenu } from '@/features/categories/add-category-menu';
import { CategoryActionsMenu } from '@/features/categories/category-actions-menu';
import { GroupActionsMenu } from '@/features/categories/group-actions-menu';
import { EditableTitle } from '@/features/categories/editable-title';
import { EmojiPicker } from '@/features/categories/emoji-picker';
import { DeleteCategoryDialog } from '@/features/categories/delete-category-dialog';
import { normalizedName, realGroups } from '@/lib/category-names';
import { useNavStore } from '@/lib/stores/nav-store';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import { CleanUpOther } from './clean-up-other';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');
const same = (a: Selection, b: Selection) => a.kind === b.kind && (a.kind === 'all' || (b.kind !== 'all' && a.id === b.id));

function useCategoriesSource() {
  const profileId = useProfileStore((s) => s.activeProfileId);
  const today = useAnalyticsStore((s) => s.today);
  const { activation } = useScreen();
  const [version, setVersion] = useState(0);
  const [src, setSrc] = useState<{ transactions: Transaction[]; categories: Category[]; groups: CategoryGroup[]; recurring: Recurring[]; plan: BudgetPlan; rolloversOn: boolean; sources: Source[]; startDay: number } | null>(null);
  useEffect(() => {
    let live = true;
    const [y, m] = today.split('-').map(Number);
    void Promise.all([
      ipc().listTransactions({ profileId, from: `${y - 2}-${pad(m)}-01`, to: today }),
      ipc().listCategories(),
      ipc().listCategoryGroups(),
      ipc().listRecurring(profileId),
      ipc().getBudgetPlan(),
      ipc().getSetting('budgets.rollovers'),
      ipc().listSources(),
      ipc().getSetting(MONTH_START_SETTING),
    ]).then(
      ([transactions, categories, groups, recurring, plan, rollovers, sources, start]) =>
        live && setSrc({ transactions, categories, groups, recurring, plan, rolloversOn: rollovers === '1', sources, startDay: readStartDay(start) }),
    );
    return () => {
      live = false;
    };
  }, [profileId, today, version, activation]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { src, today, reload, version };
}

export function CategoriesPage() {
  const { src, today, reload, version } = useCategoriesSource();
  // This month's "left", as the Dashboard works it out (bills, set-aside shares and spending outside them).
  const dash = useDashboardData(version);
  const profileId = useProfileStore((s) => s.activeProfileId);
  const [selection, setSelection] = useState<Selection>({ kind: 'all' });
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [editing, setEditing] = useState(false);
  const [rebalancing, setRebalancing] = useState(false);
  // Paste a list: from the header, or asked by another screen (Get started's Set budgets).
  const [pasting, setPasting] = useState(() => useNavStore.getState().pasteList);
  const askedToPaste = useNavStore((s) => s.pasteList);
  const clearPaste = useNavStore((s) => s.clearPasteList);
  if (askedToPaste && !pasting) setPasting(true);
  useEffect(() => {
    if (askedToPaste) clearPaste();
  }, [askedToPaste, clearPaste]);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!pasteNotice) return;
    const t = setTimeout(() => setPasteNotice(null), 6000);
    return () => clearTimeout(t);
  }, [pasteNotice]);
  // A month picked on the detail's history chart ('YYYY-MM'); null shows this month.
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  // A transaction opened from a category's list, shown in a side pane.
  const [openTx, setOpenTx] = useState<number | null>(null);
  const closeTx = useCallback(() => setOpenTx(null), []);
  // Asked from the Dashboard: open Clean up and select Other once the data is in.
  const [cleaning, setCleaning] = useState(() => useNavStore.getState().cleanUpOther);
  const [pendingOther, setPendingOther] = useState(cleaning);
  const clearCleanUp = useNavStore((s) => s.clearCleanUpOther);
  // The screen stays open in the background, so a later ask (the Dashboard's Clean up) must be noticed too.
  // Each ask is handled once, even when Clean up was left on with another category selected.
  const askedToClean = useNavStore((s) => s.cleanUpOther);
  const [handledAsk, setHandledAsk] = useState(cleaning);
  if (askedToClean && !handledAsk) {
    setHandledAsk(true);
    setCleaning(true);
    setPendingOther(true);
  } else if (!askedToClean && handledAsk) setHandledAsk(false);
  useEffect(() => {
    if (askedToClean) clearCleanUp();
  }, [askedToClean, clearCleanUp]);
  const go = useNavStore((s) => s.go);
  const applyTxFilter = useTransactionsStore((s) => s.applyFilter);
  // A notification asked for a category (or All) in a month: show it once the data is in.
  const intent = useNavStore((s) => s.intent);
  const clearIntent = useNavStore((s) => s.clearIntent);
  const [handledIntent, setHandledIntent] = useState(0);
  if (src && intent?.target.kind === 'category' && intent.seq !== handledIntent) {
    const { id, month } = intent.target;
    setHandledIntent(intent.seq);
    setSelection(id == null ? { kind: 'all' } : { kind: 'category', id });
    setPickedMonth(month === cycleOf(today, src.startDay) ? null : month);
  }
  useEffect(() => {
    if (intent?.target.kind === 'category' && intent.seq === handledIntent) clearIntent();
  }, [intent, handledIntent, clearIntent]);

  const model = useMemo(() => (src ? buildCategories({ ...src, today, selection, month: pickedMonth ?? undefined }) : null), [src, today, selection, pickedMonth]);
  const selectedCategory = selection.kind === 'category' ? src?.categories.find((c) => c.id === selection.id) : undefined;
  const monthName = MONTHS[Number(today.slice(5, 7)) - 1];

  const selectedGroup = selection.kind === 'group' ? src?.groups.find((g) => g.id === selection.id) : undefined;
  // After an ungroup, delete or move, the selected item may be gone: fall back to All.
  // Only when it was there before; a just-created category is not loaded yet.
  const previous = useRef<typeof src>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = src;
    if (!src || !before || selection.kind === 'all') return;
    const has = (data: NonNullable<typeof src>) =>
      selection.kind === 'category' ? data.categories.some((c) => c.id === selection.id) : data.groups.some((g) => g.id === selection.id);
    if (has(before) && !has(src)) setSelection({ kind: 'all' });
  }, [src, selection]);
  if (pendingOther && src) {
    setPendingOther(false);
    const other = src.categories.find((c) => c.isOther);
    // Without an Other category, Clean up shows on All.
    setSelection(other ? { kind: 'category', id: other.id } : { kind: 'all' });
  }
  const [deleting, setDeleting] = useState<{ category: Category; count: number } | null>(null);
  const startDelete = async (category: Category) => {
    const count = await ipc().categoryUsage(category.id);
    setDeleting({ category, count });
  };
  const confirmDelete = async () => {
    if (!deleting) return;
    await ipc().deleteCategory(deleting.category.id);
    setDeleting(null);
    setSelection({ kind: 'all' });
    reload();
  };

  return (
    <SplitPage
      title="Categories"
      toolbar={
        src && (
          <>
          <ToolbarButton
            aria-label="Rebalance"
            title={(model?.rebalanceLines.length ?? 0) >= 2 ? 'Move budget toward where money is going' : 'Set budgets on two or more categories to rebalance'}
            disabled={(model?.rebalanceLines.length ?? 0) < 2}
            onClick={() => setRebalancing(true)}
          >
            Rebalance
          </ToolbarButton>
          <ToolbarButton onClick={() => setPasting(true)}>Paste a list</ToolbarButton>
          <AddCategoryMenu
            groups={realGroups(src.groups, src.categories)}
            existingNames={src.categories.map((c) => c.name)}
            takenGroupNames={src.groups.map((g) => g.name)}
            onCreated={(id) => {
              reload();
              setSelection({ kind: 'category', id });
            }}
          />
          {pasteNotice && (
            <span role="status" className="text-[12px]" style={{ color: 'var(--pos)' }}>
              {pasteNotice}
            </span>
          )}
          </>
        )
      }
      list={
        model && (
          <div className="flex flex-col gap-6 px-8 py-8">
            <BudgetSummary model={model} month={dash?.model.month} today={today} label={cycleLabel(cycleOf(today, src?.startDay ?? 1), src?.startDay ?? 1)} />
            {src && (
              <PlanSection
                transactions={src.transactions}
                categories={src.categories}
                plan={src.plan}
                recurring={src.recurring}
                today={today}
                profileId={profileId}
                startDay={src.startDay}
                onBudgets={() => document.getElementById('regular-categories')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              />
            )}

            <div id="regular-categories">
              <div className="mb-2 flex items-center text-[11px] font-semibold uppercase tracking-[0.04em]" style={{ color: 'var(--muted)' }}>
                <button type="button" className="flex-1 text-left text-[14px] font-semibold normal-case tracking-normal" style={{ color: 'var(--text)' }} onClick={() => setSelection({ kind: 'all' })}>
                  Regular categories
                </button>
                <span className="w-[64px] text-right">Spent</span>
                <span className="mx-3 w-[110px]" />
                <span className="w-[56px] text-right">Budget</span>
                <span className="w-[60px] text-right">Left</span>
              </div>
              <div role="grid" aria-label="Categories">
                {model.tree.map((g) => {
                  const open = !collapsed[g.group.id];
                  // A category alone in a group of its own name is a top-level category: one row.
                  const solo = g.children.length === 1 && normalizedName(g.children[0].category.name) === normalizedName(g.group.name);
                  if (solo) {
                    const c = g.children[0];
                    return (
                      <div key={g.group.id} role="rowgroup">
                        <CategoryLine
                          depth={0}
                          name={c.category.name}
                          emoji={c.category.emoji}
                          color={c.category.color ?? g.group.color}
                          spentCents={c.spentCents}
                          expectedCents={c.expectedCents}
                          budgetCents={c.budgetCents}
                          selected={same(selection, { kind: 'category', id: c.category.id })}
                          onSelect={() => setSelection({ kind: 'category', id: c.category.id })}
                          barWidth={110}
                          leftCents={leftOf(c)}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={g.group.id} role="rowgroup">
                      <CategoryLine
                        depth={0}
                        name={g.group.name}
                        emoji={g.group.emoji}
                        color={g.group.color}
                        badge={g.children.length}
                        spentCents={g.spentCents}
                        expectedCents={g.expectedCents}
                        budgetCents={g.budgetCents}
                        toggle={() => setCollapsed({ ...collapsed, [g.group.id]: open })}
                        open={open}
                        selected={same(selection, { kind: 'group', id: g.group.id })}
                        onSelect={() => setSelection({ kind: 'group', id: g.group.id })}
                        barWidth={110}
                          leftCents={leftOf(g)}
                      />
                      {open &&
                        g.children.map((c) => (
                          <CategoryLine
                            key={c.category.id}
                            depth={1}
                            name={c.category.name}
                            emoji={c.category.emoji}
                            color={c.category.color ?? g.group.color}
                            spentCents={c.spentCents}
                            expectedCents={c.expectedCents}
                            budgetCents={c.budgetCents}
                            selected={same(selection, { kind: 'category', id: c.category.id })}
                            onSelect={() => setSelection({ kind: 'category', id: c.category.id })}
                            barWidth={92}
                            leftCents={leftOf(c)}
                          />
                        ))}
                    </div>
                  );
                })}
              </div>
            </div>

            {model.income.length > 0 && (
              <div>
                <div className="mb-2 text-[14px] font-semibold">Income</div>
                <div role="grid" aria-label="Income">
                  {model.income.map((c) => (
                    <CategoryLine
                      key={c.category.id}
                      depth={0}
                      name={c.category.name}
                      emoji={c.category.emoji}
                      color={c.category.color ?? src?.groups.find((g) => g.id === c.category.groupId)?.color ?? '#57bd57'}
                      spentCents={c.spentCents}
                      budgetCents={null}
                      selected={same(selection, { kind: 'category', id: c.category.id })}
                      onSelect={() => setSelection({ kind: 'category', id: c.category.id })}
                      barWidth={110}
                    />
                  ))}
                </div>
              </div>
            )}

            {model.excluded.length > 0 && (
              <div>
                <div className="mb-2 text-[14px] font-semibold">Excluded</div>
                <div role="grid" aria-label="Excluded">
                  {model.excluded.map((c) => (
                    <CategoryLine
                      key={c.category.id}
                      depth={0}
                      name={c.category.name}
                      emoji={c.category.emoji}
                      color={c.category.color ?? src?.groups.find((g) => g.id === c.category.groupId)?.color ?? '#617598'}
                      spentCents={c.spentCents}
                      budgetCents={null}
                      selected={same(selection, { kind: 'category', id: c.category.id })}
                      onSelect={() => setSelection({ kind: 'category', id: c.category.id })}
                      barWidth={110}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      }
      detailActions={
        <>
          <ToolbarButton active={editing} aria-pressed={editing} onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : 'Edit budget'}
          </ToolbarButton>
          {selectedCategory?.isOther && (
            <ToolbarButton active={cleaning} aria-pressed={cleaning} onClick={() => setCleaning(!cleaning)}>
              Clean up
            </ToolbarButton>
          )}
          {selectedCategory && src && (
            <CategoryActionsMenu category={selectedCategory} groups={realGroups(src.groups, src.categories)} onChanged={reload} onDelete={() => void startDelete(selectedCategory)} />
          )}
          {selectedGroup && <GroupActionsMenu group={selectedGroup} onChanged={reload} />}
        </>
      }
      detail={
        cleaning && src && (selectedCategory?.isOther || (selection.kind === 'all' && !src.categories.some((c) => c.isOther))) ? (
          <CleanUpOther
            categories={src.categories}
            categoriesById={Object.fromEntries(src.categories.map((c) => [c.id, c]))}
            onChanged={reload}
            onReviewEach={(platform) => {
              go('transactions');
              void applyTxFilter({ text: platform });
            }}
          />
        ) : model && (
          <CategoryDetail
            model={model}
            monthName={monthName}
            editing={editing}
            onSaved={reload}
            onSelect={setSelection}
            category={selectedCategory}
            group={selectedGroup}
            plan={src?.plan ?? { months: [], groups: [], rollovers: [] }}
            rolloversOn={src?.rolloversOn ?? false}
            thisMonth={cycleOf(today, src?.startDay ?? 1)}
            onPickMonth={setPickedMonth}
            sources={src?.sources ?? []}
            onOpenTransaction={setOpenTx}
            freeLeftCents={selection.kind === 'all' ? dash?.model.month.freeLeftCents : undefined}
          />
        )
      }
      overlay={
        pasting ? (
          <PasteReview
            open
            onClose={() => setPasting(false)}
            onDone={(n) => {
              setPasting(false);
              setPasteNotice(`Added ${n} ${n === 1 ? 'item' : 'items'}. ⌘Z takes ${n === 1 ? 'it' : 'them'} back.`);
              reload();
            }}
          />
        ) : rebalancing && model && src ? (
          <RebalanceDialog
            lines={model.rebalanceLines}
            categories={src.categories}
            colorOf={(c) => c.color ?? src.groups.find((g) => g.id === c.groupId)?.color ?? '#77a5f2'}
            thisMonth={cycleOf(today, src?.startDay ?? 1)}
            onClose={() => setRebalancing(false)}
            onSaved={reload}
          />
        ) : deleting ? (
          <DeleteCategoryDialog category={deleting.category} count={deleting.count} otherName={src?.categories.find((c) => c.isOther)?.name} onConfirm={() => void confirmDelete()} onCancel={() => setDeleting(null)} />
        ) : (
          openTx != null && <TransactionDrawer id={openTx} onOpen={setOpenTx} onClose={closeTx} onChanged={reload} />
        )
      }
    />
  );
}

/** What's left of a line's budget after spending and bills still due (with any rollover); null without a budget. */
const leftOf = (l: { budgetCents: number | null; spentCents: number; expectedCents: number; rolloverCents: number }) =>
  l.budgetCents == null ? null : l.budgetCents + l.rolloverCents - l.spentCents - l.expectedCents;

function CategoryDetail({
  model,
  monthName,
  editing,
  onSaved,
  onSelect,
  category,
  group,
  plan,
  rolloversOn,
  thisMonth,
  onPickMonth,
  sources,
  onOpenTransaction,
  freeLeftCents,
}: {
  model: NonNullable<ReturnType<typeof buildCategories>>;
  monthName: string;
  editing: boolean;
  onSaved: () => void;
  onSelect: (s: Selection) => void;
  /** The selected category, when one is selected: its name and emoji are editable here. */
  category?: Category;
  /** The selected group, when one is selected. */
  group?: CategoryGroup;
  plan: BudgetPlan;
  rolloversOn: boolean;
  thisMonth: string;
  /** Pick a month on the history chart; null goes back to this month. */
  onPickMonth: (month: string | null) => void;
  sources: Source[];
  onOpenTransaction: (id: number) => void;
  /** All categories, this month: the Dashboard's "left" (bills and set-aside shares out), so both pages agree. */
  freeLeftCents?: number;
}) {
  const d = model.detail;
  const picked = d.month !== thisMonth ? d.month : undefined;
  const groupLine = group ? model.tree.find((g) => g.group.id === group.id) : undefined;
  const sharedGroups = new Set(plan.groups.map((g) => g.groupId));
  // Hovering a month on the history shows it in the header (without picking it).
  const [hovered, setHovered] = useState<number | null>(null);
  // After scrubbing the header changes at once (no rolling digits back), until the data changes.
  const [scrubbed, setScrubbed] = useState(false);
  const [seen, setSeen] = useState(d);
  if (seen !== d) {
    setSeen(d);
    setScrubbed(false);
  }
  const onHover = (i: number | null) => {
    setHovered(i);
    if (i != null) setScrubbed(true);
  };
  const hoveredMonth = hovered != null ? d.history[hovered] : undefined;
  const headerMonth = hoveredMonth?.month ?? picked;
  const headerSpent = hoveredMonth ? hoveredMonth.spentCents : d.spentCents;
  const headerLeft = hoveredMonth ? (hoveredMonth.budgetCents != null ? hoveredMonth.budgetCents - hoveredMonth.spentCents : null) : !picked && freeLeftCents != null ? freeLeftCents : d.leftCents;
  const shown = d.members.slice(0, 4);
  return (
    <article className="flex flex-col gap-7 px-8 py-8">
      <header className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          {category ? (
            <div className="mb-3 flex items-center gap-3">
              <EmojiPicker value={category.emoji} size={26} onChange={(emoji) => void ipc().updateCategory(category.id, { emoji }).then(onSaved)} />
              <EditableTitle key={category.id} value={category.name} onSave={async (name) => { await ipc().updateCategory(category.id, { name }); onSaved(); }} />
            </div>
          ) : (
            <h2 className="m-0 mb-3 text-[24px] font-semibold">{d.title}</h2>
          )}
          <div className="flex flex-wrap gap-1.5">
            {shown.map((mb) => (
              <span key={mb.name} className="rounded-full px-2.5 py-[3px] text-[10px] font-semibold uppercase" style={pillColors(mb.color)}>
                {mb.emoji ? `${mb.emoji} ` : ''}
                {mb.name}
              </span>
            ))}
            {d.members.length > shown.length && (
              <span className="rounded-full px-2.5 py-[3px] text-[10px] font-semibold" style={pillColors('var(--accent)')}>+{d.members.length - shown.length}</span>
            )}
          </div>
        </div>
        {/* Wide enough for "Spent in September 2026", so hovering months doesn't push the pills around. */}
        <div className="w-[170px] shrink-0 text-right">
          <div className="text-[12px] font-semibold">Spent in {headerMonth ? `${FULL_MONTHS[Number(headerMonth.slice(5, 7)) - 1]} ${headerMonth.slice(0, 4)}` : monthName}</div>
          <div className="text-[20px] font-semibold"><Money cents={headerSpent} still={scrubbed} /></div>
          {headerLeft != null && (
            <div className="text-[12px]" style={{ color: headerLeft < 0 ? 'var(--warn)' : 'var(--muted)' }}>
              <Money cents={Math.abs(headerLeft)} decimals={false} tone={headerLeft < 0 ? 'neg' : 'muted'} still={scrubbed} /> {headerLeft < 0 ? 'over' : 'left'}
            </div>
          )}
          {rolloversOn && d.rolloverCents !== 0 && (
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Rollover {d.rolloverCents > 0 ? '+' : '-'}
              <Money cents={Math.abs(d.rolloverCents)} decimals={false} tone="muted" />
            </div>
          )}
        </div>
      </header>

      {editing && category && category.kind === 'expense' && !category.excluded && (
        sharedGroups.has(category.groupId) ? (
          <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>This category shares its group's budget. Edit the group to change it.</p>
        ) : (
          <BudgetEditor key={`${category.id}-${category.budgetCents}`} category={category} plan={plan} thisMonth={thisMonth} rolloversOn={rolloversOn} onSaved={onSaved} />
        )
      )}
      {editing && group && groupLine && groupLine.children.length >= 2 && (
        <GroupBudgetEditor
          key={group.id}
          groupId={group.id}
          name={group.name}
          currentCents={plan.groups.find((g) => g.groupId === group.id)?.amountCents ?? null}
          sumCents={groupLine.children.reduce<number | null>((s, c) => (c.category.budgetCents == null ? s : (s ?? 0) + c.category.budgetCents), null)}
          onSaved={onSaved}
        />
      )}

      <BudgetHistoryChart
        months={d.history}
        picked={picked}
        height={120}
        onHover={onHover}
        onPick={(month) => onPickMonth(month === thisMonth || month === picked ? null : month)}
      />
      {picked && (
        <button type="button" onClick={() => onPickMonth(null)} className="-mt-5 self-start text-[12px] font-semibold" style={{ color: 'var(--accent)' }}>
          Back to this month
        </button>
      )}

      <table aria-label="Key metrics" className="w-full border-t text-[13px]" style={{ borderColor: 'var(--line)' }}>
        <thead>
          <tr style={{ color: 'var(--muted)' }}>
            <th className="pb-2 pt-5 text-left font-semibold" style={{ color: 'var(--text)' }}>Key metrics</th>
            <th className="pb-2 pt-5 text-right font-medium">Spent per year</th>
            <th className="pb-2 pt-5 text-right font-medium">Avg monthly spend</th>
          </tr>
        </thead>
        <tbody>
          {d.years.map((y) => (
            <tr key={y.year}>
              <td className="py-1.5" style={{ color: 'var(--accent)' }}>
                {y.year}
                {y.from && <span style={{ color: 'var(--muted)' }}>{` · from ${FULL_MONTHS[Number(y.from.slice(5, 7)) - 1].slice(0, 3)} ${Number(y.from.slice(8, 10))}`}</span>}
              </td>
              <td className="py-1.5 text-right font-semibold"><Money cents={y.spendCents} /></td>
              <td className="py-1.5 text-right font-semibold">
                {y.months > 0 ? <Money cents={y.avgMonthlySpendCents} /> : <span style={{ color: 'var(--muted)' }}>No history</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {category ? (
        <CategoryTransactions name={category.name} category={category} months={d.transactionsByMonth} sources={sources} onOpen={onOpenTransaction} />
      ) : !picked && !editing ? (
        <Biggest rows={d.rows} monthName={FULL_MONTHS[Number(thisMonth.slice(5, 7)) - 1]} onSelect={onSelect} />
      ) : (
      <table aria-label="Category budgets" className="w-full border-t text-[13px]" style={{ borderColor: 'var(--line)' }}>
        <thead>
          <tr className="text-[11px] uppercase tracking-[0.04em]" style={{ color: 'var(--muted)' }}>
            <th className="pb-2 pt-5 text-left text-[14px] font-semibold normal-case tracking-normal" style={{ color: 'var(--text)' }}>{d.title}</th>
            <th className="pb-2 pt-5 text-right font-semibold">Spent</th>
            <th className="pb-2 pt-5 text-right font-semibold">Budget</th>
            <th className="pb-2 pt-5 text-right font-semibold">Left</th>
          </tr>
        </thead>
        <tbody>
          {d.rows.map((r) => (
            <BudgetRow key={`${r.selection.kind}-${r.name}`} row={r} editing={editing && !category} onSaved={onSaved} onSelect={onSelect} plan={plan} categories={model.tree.flatMap((g) => g.children.map((c) => c.category))} />
          ))}
        </tbody>
      </table>
      )}
    </article>
  );
}

/** This month's biggest categories (spent, and what's left), the five largest; the list on the left has them all. */
function Biggest({ rows, monthName, onSelect }: { rows: Row[]; monthName: string; onSelect: (s: Selection) => void }) {
  const leaves = rows.filter((r) => r.selection.kind === 'category' && r.spentCents > 0).sort((a, b) => b.spentCents - a.spentCents).slice(0, 5);
  return (
    <section className="flex flex-col gap-1 border-t pt-5" style={{ borderColor: 'var(--line)' }}>
      <h3 className="m-0 mb-1 text-[14px] font-semibold">Biggest in {monthName}</h3>
      {leaves.length === 0 ? (
        <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>Nothing spent yet.</p>
      ) : (
        <ul aria-label={`Biggest in ${monthName}`} className="m-0 flex list-none flex-col p-0">
          {leaves.map((r) => (
            <li key={r.name}>
              <button type="button" onClick={() => onSelect(r.selection)} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-[var(--hover)]">
                <span className="truncate">{r.emoji ? `${r.emoji} ` : ''}{r.name}</span>
                <span className="flex shrink-0 items-baseline gap-3">
                  <Money cents={r.spentCents} decimals={false} />
                  {r.leftCents != null && (
                    <span className="w-[88px] text-right text-[12px]" style={{ color: r.leftCents < 0 ? 'var(--warn)' : 'var(--muted)' }}>
                      <Money cents={Math.abs(r.leftCents)} decimals={false} tone={r.leftCents < 0 ? 'neg' : 'muted'} /> {r.leftCents < 0 ? 'over' : 'left'}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Copilot's list under a category: its transactions, a heading per month, newest first. */
function CategoryTransactions({ name, category, months, sources, onOpen: open }: { name: string; category: Category; months: { month: string; transactions: Transaction[] }[]; sources: Source[]; onOpen: (id: number) => void }) {
  return (
    <div role="grid" aria-label={`${name} transactions`} className="-mx-8 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
      {months.length === 0 && (
        <p className="m-0 px-8 pt-4 text-[13px]" style={{ color: 'var(--muted)' }}>No transactions.</p>
      )}
      {months.map((m) => (
        <div key={m.month} role="rowgroup" className="pb-2">
          <h3 className="m-0 px-8 pb-2 pt-5 text-[14px] font-semibold">{FULL_MONTHS[Number(m.month.slice(5, 7)) - 1]} {m.month.slice(0, 4)}</h3>
          <div className="pl-4">
            {m.transactions.map((t) => (
              <TransactionRow
                key={t.id}
                tx={t}
                category={category}
                source={sources.find((x) => x.id === t.sourceId)}
                selected={false}
                active={false}
                selectable={false}
                showDate
                onToggleSelect={() => {}}
                onOpen={() => open(t.id)}
                onPickCategory={() => open(t.id)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function BudgetRow({ row, editing, onSaved, onSelect, plan, categories }: { row: Row; editing: boolean; onSaved: () => void; onSelect: (s: Selection) => void; plan: BudgetPlan; categories: Category[] }) {
  const id = row.selection.kind === 'category' ? row.selection.id : null;
  const groupId = categories.find((c) => c.id === id)?.groupId;
  // Under a shared group budget a category has no budget of its own to edit here.
  const sharedMember = groupId != null && plan.groups.some((g) => g.groupId === groupId);
  // With budgets per month, the table would overwrite them: edit those in the category's panel.
  const perMonth = id != null && plan.months.some((m) => m.categoryId === id);
  const editable = editing && row.selection.kind === 'category' && !sharedMember;
  return (
    <tr className="h-[26px]">
      <td style={{ paddingLeft: row.depth * 18 }}>
        <button type="button" onClick={() => onSelect(row.selection)} className="rounded-full px-2 py-[2px] text-[10px] font-semibold uppercase" style={pillColors(row.color)}>
          {row.emoji ? `${row.emoji} ` : ''}
          {row.name}
        </button>
      </td>
      <td className="text-right font-semibold"><Money cents={row.spentCents} /></td>
      <td className="text-right font-semibold">
        {editable && row.selection.kind === 'category' ? (
          <BudgetInput categoryId={row.selection.id} name={row.name} budgetCents={row.budgetCents} onSaved={onSaved} disabled={perMonth} />
        ) : row.budgetCents != null ? (
          <Money cents={row.budgetCents} />
        ) : (
          <span style={{ color: 'var(--subtle)' }}>-</span>
        )}
      </td>
      <td className="text-right font-semibold">
        {row.leftCents != null ? (
          <span className="inline-flex items-center gap-1.5">
            <Money cents={row.leftCents} sign="negative" tone={row.leftCents < 0 ? 'neg' : 'default'} />
            <span className="h-[5px] w-[5px] rounded-full" style={{ background: row.leftCents < 0 ? 'var(--warn)' : 'var(--pos)' }} />
          </span>
        ) : (
          <span style={{ color: 'var(--subtle)' }}>-</span>
        )}
      </td>
    </tr>
  );
}

/** Dollar input for one category's budget; saves on Enter or blur. Empty clears the budget. */
function BudgetInput({ categoryId, name, budgetCents, onSaved, disabled = false }: { categoryId: number; name: string; budgetCents: number | null; onSaved: () => void; disabled?: boolean }) {
  const [draft, setDraft] = useState(budgetCents != null ? String(Math.round(budgetCents / 100)) : '');
  const commit = async () => {
    const trimmed = draft.trim().replace(/[$,]/g, '');
    const next = trimmed === '' ? null : Math.round(Number(trimmed) * 100);
    if (next != null && Number.isNaN(next)) return;
    if (next === budgetCents || disabled) return;
    await ipc().setBudget(categoryId, null, next);
    onSaved();
  };
  return (
    <input
      aria-label={`Budget for ${name}`}
      disabled={disabled}
      title={disabled ? 'This category has budgets per month: edit it in its own panel' : undefined}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => e.key === 'Enter' && void commit()}
      inputMode="decimal"
      className="w-[80px] rounded-md border bg-transparent px-2 py-0.5 text-right text-[13px] outline-none"
      style={{ borderColor: 'var(--line-strong)', color: 'var(--text)' }}
    />
  );
}
