// "Your money habits" on Insights: your money style (FIRE or Soft saving) with its figures, a suggested budget toward
// a savings target, and tips, all from every month of history. The time range at the top of the page doesn't apply.

import { useCallback, useEffect, useRef, useState } from 'react';
import { planGrades } from './plan-grades';
import { PlanGradesCard } from './plan-grades-card';
import { formatCurrency } from '@/lib/format';
import { Card } from '@/components/card';
import { Money } from '@/components/money';
import { Button } from '@/components/button';
import { SegmentedControl } from '@/components/segmented-control';
import { IconClose, IconHelp } from '@/components/icons';
import { ipc } from '@/lib/ipc';
import { useNavStore } from '@/lib/stores/nav-store';
import { useProfileStore } from '@/lib/stores/profile-store';
import { displayCurrency } from '@/features/currency/currency-store';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import {
  buildTips,
  completeMonths,
  defaultTarget,
  fiAt35,
  fiNumber,
  guiltFree,
  MAX_TARGET,
  MIN_TARGET,
  monthlyRates,
  savingsRate,
  suggestBudget,
  visibleTips,
  yearlySpend,
  yearsToFi,
  avgIncome,
  avgSpend,
  type HabitsContext,
  type Split,
  type Style,
  type SuggestionRow,
  type Tip,
  type TipAction,
} from './habits-model';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import { clearAllPatch } from '@/features/transactions/filter-model';
import { useHabitsData, useHabitsStore } from './habits-store';
import { WatchSettings } from './watch-settings';
import { useUndoStore } from '@/features/undo/undo-store';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym: string) => `${SHORT_MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** Suggested-budget rows shown before Show all. */
const SHOWN_ROWS = 10;
export const TONE_COLOR: Record<Tip['tone'], string> = { good: 'var(--pos)', warn: 'var(--warn)', info: 'var(--accent)' };

/** The context every figure is worked out from, or null while loading or without history. */
export function useHabitsContext(): HabitsContext | null {
  useHabitsData();
  const s = useHabitsStore();
  const today = useAnalyticsStore((x) => x.today);
  if (!s.data || !s.data.firstMonth) return null;
  const rate = savingsRate(completeMonths(s.data));
  return {
    style: s.style,
    target: s.targets[s.style] ?? defaultTarget(s.style, rate),
    data: s.data,
    categories: s.categories,
    recurring: s.recurring,
    hasSavings: s.hasSavings,
    today,
    currency: displayCurrency(),
    choices: s.choices,
    budgets: s.budgets,
    statuses: s.statuses,
    startDay: s.startDay,
    bills: s.bills,
    unwatched: new Set(s.unwatched),
    cover: s.cover ?? undefined,
  };
}

export function MoneyHabits() {
  const ctx = useHabitsContext();
  const loaded = useHabitsStore((s) => s.data != null);
  return (
    <section aria-label="Your money habits" className="mt-4 flex flex-col gap-6 border-t pt-8" style={{ borderColor: 'var(--line)' }}>
      <header>
        <h2 className="m-0 text-[18px] font-semibold">Your money habits</h2>
        {ctx && (
          <p className="m-0 mt-1 text-[12.5px]" style={{ color: 'var(--muted)' }}>
            Based on all your history, {monthLabel(ctx.data.firstMonth!)} to {monthLabel(ctx.data.currentMonth)}. The time range at the top doesn't change this section.
          </p>
        )}
      </header>
      {!ctx ? (
        loaded && <p className="m-0 text-sm" style={{ color: 'var(--muted)' }}>Import a few months of statements to see your money habits.</p>
      ) : (
        <>
          <PlanGrades ctx={ctx} />
          <div className="grid grid-cols-2 items-start gap-6">
            <StyleCard ctx={ctx} />
            <div id="suggested-budget" className="scroll-mt-4">
              <SuggestedBudget ctx={ctx} />
            </div>
          </div>
          <TipsList ctx={ctx} />
          <WatchSettings />
        </>
      )}
    </section>
  );
}

// ---------- Plan grades ----------

function PlanGrades({ ctx }: { ctx: HabitsContext }) {
  const cashCents = useHabitsStore((s) => s.cashCents);
  const spending = useHabitsStore((s) => s.gradeSpending);
  // Hide amounts redraws the card through the app's subscription.
  const grades = planGrades({ data: ctx.data, cashCents, ...spending, currency: ctx.currency, today: ctx.today });
  return <PlanGradesCard grades={grades} />;
}

// ---------- Your money style ----------

function StyleCard({ ctx }: { ctx: HabitsContext }) {
  const setStyle = useHabitsStore((s) => s.setStyle);
  const [info, setInfo] = useState(false);
  const complete = completeMonths(ctx.data);
  const rate = savingsRate(complete);
  const yearly = yearlySpend(complete);
  const income = avgIncome(complete);
  const years = rate == null ? null : yearsToFi(rate);
  return (
    <Card
      title="Your money style"
      actions={
        <button type="button" aria-label="About the two styles" onClick={() => setInfo(!info)} className="hover:opacity-80" style={{ color: 'var(--muted)' }}>
          <IconHelp size={15} />
        </button>
      }
    >
      <div className="relative flex flex-col gap-4">
        <SegmentedControl
          aria-label="Money style"
          fill
          options={[
            { id: 'fire', label: 'FIRE' },
            { id: 'soft', label: 'Soft saving' },
          ]}
          value={ctx.style}
          onChange={(s: Style) => void setStyle(s)}
        />
        {info && <StylesInfo onClose={() => setInfo(false)} />}
        {rate == null ? (
          <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>Needs 3 months of income to work this out.</p>
        ) : (
          <>
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="label-caps" style={{ color: 'var(--muted)' }}>Savings rate</div>
                <div className="text-[28px] font-semibold leading-tight">{rate}%</div>
                <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                  {income >= avgSpend(complete) ? (
                    <>
                      <Money cents={income - avgSpend(complete)} decimals={false} tone="muted" /> of <Money cents={income} decimals={false} tone="muted" /> a month, last 12 months
                    </>
                  ) : (
                    <>
                      <Money cents={avgSpend(complete) - income} decimals={false} tone="neg" /> more spent than came in, a month, last 12 months
                    </>
                  )}
                </div>
              </div>
              <RateBars rates={monthlyRates(complete)} goal={ctx.target} />
            </div>
            {ctx.style === 'fire' ? (
              <div className="grid grid-cols-2 gap-3">
                <Stat
                  label="Your FI number"
                  value={<Money cents={fiNumber(yearly)} decimals={false} />}
                  note={
                    <>
                      25 × <Money cents={yearly} decimals={false} tone="muted" /> a year · at 3.5%: <Money cents={fiAt35(yearly)} decimals={false} tone="muted" />
                    </>
                  }
                />
                <Stat label="Years to FI at this rate" value={years == null ? 'Not reachable at this rate' : `about ${Math.round(years)}`} note="from zero, 5% real growth (illustration)" />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Saving for later" value={rate >= 20 ? '✓ over 20%' : `${rate}% (aim for 20%)`} note="the 20 in 50/30/20" />
                <Stat label="Guilt-free this month" value={<Money cents={guiltFree(ctx.data)} decimals={false} />} note="left for wants after needs and saving" />
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function StylesInfo({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-label="About the two styles" className="absolute left-0 right-0 top-10 z-30 flex flex-col gap-3 rounded-lg border p-4 text-[12.5px] shadow-2xl" style={{ background: 'var(--panel)', borderColor: 'var(--line-strong)' }}>
      <div className="flex items-center justify-between">
        <span className="font-semibold">Two ways to save</span>
        <button type="button" aria-label="Close" onClick={onClose} style={{ color: 'var(--muted)' }}>
          <IconClose size={14} />
        </button>
      </div>
      <div>
        <div className="font-semibold">🔥 FIRE: Financial Independence, Retire Early</div>
        <p className="m-0 mt-1" style={{ color: 'var(--muted)' }}>
          Save a big share of income so work becomes optional sooner. Your FI number is 25 times a year of spending (the 4% rule). Raising your savings rate is
          the fastest lever: about 17 years at 50% saved, from zero. Tips push harder on cuts.
        </p>
      </div>
      <div>
        <div className="font-semibold">🌿 Soft saving</div>
        <p className="m-0 mt-1" style={{ color: 'var(--muted)' }}>
          Save steadily (around 20%), keep an emergency fund, and spend the rest on what matters to you now without guilt. Tips focus on spending that crept up
          and on bills you forgot, not on cutting the fun.
        </p>
      </div>
      <p className="m-0 text-[11px]" style={{ color: 'var(--subtle)' }}>Rules of thumb calculated on your Mac, not financial advice. You can switch any time.</p>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note: React.ReactNode }) {
  return (
    <div className="rounded-lg p-3" style={{ background: 'var(--field-fill)' }}>
      <div className="label-caps" style={{ color: 'var(--muted)' }}>{label}</div>
      <div className="mt-1 text-[17px] font-semibold">{value}</div>
      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>{note}</div>
    </div>
  );
}

function RateBars({ rates, goal }: { rates: (number | null)[]; goal: number }) {
  const h = 44;
  const top = Math.max(goal, ...rates.map((r) => r ?? 0), 1) * 1.1;
  const y = (v: number) => h - (Math.max(0, v) / top) * h;
  return (
    <svg width={rates.length * 9} height={h} role="img" aria-label={`Savings rate, last ${rates.length} months`} className="shrink-0">
      {rates.map((v, i) => {
        const bh = Math.max(3, h - y(v ?? 0));
        return <rect key={i} x={i * 9} y={h - bh} width={5} height={bh} rx={2.5} style={{ fill: (v ?? 0) >= goal ? 'var(--pos)' : 'var(--spend)', opacity: i === rates.length - 1 ? 1 : 0.55 }} />;
      })}
      <line x1={0} x2={rates.length * 9} y1={y(goal)} y2={y(goal)} strokeDasharray="2 3" style={{ stroke: 'var(--muted)' }} />
    </svg>
  );
}

// ---------- Suggested budget ----------

function SuggestedBudget({ ctx }: { ctx: HabitsContext }) {
  const setTarget = useHabitsStore((s) => s.setTarget);
  const loadData = useHabitsStore((s) => s.loadData);
  const choose = useHabitsStore((s) => s.choose);
  const chooseAll = useHabitsStore((s) => s.chooseAll);
  const undoSteps = useUndoStore((s) => s.steps);
  const profileId = useProfileStore((s) => s.activeProfileId);
  const [editing, setEditing] = useState<Record<number, string> | null>(null);
  const [all, setAll] = useState(false);
  const [doneAt, setDone] = useState<{ text: string; steps: number } | null>(null);
  // After ⌘Z or ⇧⌘Z the confirmation no longer describes your budgets.
  const done = doneAt && doneAt.steps === undoSteps ? doneAt.text : null;
  const [error, setError] = useState<string | null>(null);
  // Escape leaves editing, like Cancel.
  const isEditing = editing != null;
  useEffect(() => {
    if (!isEditing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditing(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEditing]);
  const s = suggestBudget(ctx);
  const names = new Map(ctx.categories.map((c) => [c.id, `${c.emoji ? `${c.emoji} ` : ''}${c.name}`]));
  const years = yearsToFi(ctx.target);
  const step = (d: number) => {
    setEditing(null);
    setDone(null);
    void setTarget(ctx.style, ctx.target + d);
  };
  const apply = async () => {
    if (!s) return;
    // Only the budgets that actually change.
    const items = s.rows
      .filter((r) => r.included)
      .map((r) => {
        const typed = editing?.[r.categoryId];
        const dollars = typed == null ? NaN : Number(typed.replace(/[^0-9.]/g, ''));
        return { categoryId: r.categoryId, amountCents: Number.isFinite(dollars) && typed?.trim() ? Math.round(dollars * 100) : r.suggestedCents, currentCents: r.currentCents };
      })
      .filter((i) => i.amountCents !== i.currentCents);
    if (items.length === 0) return;
    const added = items.filter((i) => i.currentCents == null).length;
    const changed = items.length - added;
    const parts = [changed && `${changed} changed`, added && `${added} new`].filter(Boolean).join(', ');
    try {
      await ipc().applyBudgets(ctx.data.currentMonth, items.map(({ categoryId, amountCents }) => ({ categoryId, amountCents })));
      setEditing(null);
      setError(null);
      setDone({ text: `Budgets set: ${parts}. ⌘Z undoes it.`, steps: useUndoStore.getState().steps });
      void loadData(profileId, ctx.today);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Card title="Suggested budget" actions={<span className="label-caps" style={{ color: 'var(--muted)' }}>{ctx.style === 'fire' ? 'FIRE' : 'Soft saving'}</span>}>
      {!s ? (
        <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>Needs income in your history to suggest a budget.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12.5px]" style={{ color: 'var(--muted)' }}>Target savings rate</div>
            <div className="flex items-center gap-2">
              <Button aria-label="Lower target" disabled={ctx.target <= MIN_TARGET} onClick={() => step(-5)}>−</Button>
              <span className="w-12 text-center text-[17px] font-semibold tabular-nums">{ctx.target}%</span>
              <Button aria-label="Raise target" disabled={ctx.target >= MAX_TARGET} onClick={() => step(5)}>+</Button>
            </div>
          </div>
          <div className="text-[13px]">
            Spend about <Money cents={s.goalSpendCents} decimals={false} /> a month{' '}
            {s.cutCents > 0 ? (
              <>
                (<Money cents={s.cutCents} decimals={false} tone="neg" /> less than your average)
              </>
            ) : (
              <span style={{ color: 'var(--pos)' }}>(you already do)</span>
            )}
            {ctx.style === 'fire' && years != null && <span style={{ color: 'var(--muted)' }}> · about {Math.round(years)} years to FI</span>}
          </div>
          {s.rows.length > 0 && (
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="label-caps" style={{ color: 'var(--muted)' }}>
                  <th className="w-8 pb-1.5 text-left">
                    {/* Like a Mac list's header checkbox: ticked when all are in, a dash when some are. */}
                    <input
                      type="checkbox"
                      aria-label="Include all categories"
                      checked={s.rows.every((r) => r.included)}
                      ref={(el) => {
                        if (el) el.indeterminate = s.rows.some((r) => r.included) && !s.rows.every((r) => r.included);
                      }}
                      onChange={() => {
                        setDone(null);
                        void chooseAll(s.rows.map((r) => r.categoryId), !s.rows.every((r) => r.included));
                      }}
                    />
                  </th>
                  <th className="whitespace-nowrap pb-1.5 text-left font-semibold">Flexible spending</th>
                  <th className="w-[80px] pb-1.5 text-right font-semibold">Average</th>
                  <th className="w-[80px] pb-1.5 text-right font-semibold">Budget</th>
                  <th className="w-[130px] pb-1.5 text-right font-semibold">Suggested</th>
                </tr>
              </thead>
              <tbody>
                {(all ? s.rows : s.rows.slice(0, SHOWN_ROWS)).map((r) => {
                  const name = names.get(r.categoryId) ?? 'Category';
                  const plain = ctx.categories.find((c) => c.id === r.categoryId)?.name ?? name;
                  return (
                    <tr key={r.categoryId} className="border-t" style={{ borderColor: 'var(--line)', opacity: r.included ? 1 : 0.55 }}>
                      <td className="py-1.5 pr-2 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Include ${plain} in the budget`}
                          checked={r.included}
                          onChange={(e) => {
                            setDone(null);
                            void choose(r.categoryId, e.target.checked);
                          }}
                        />
                      </td>
                      <td className="py-1.5">
                        {name}
                        {ctx.style === 'soft' && r.creptUp && <span className="ml-1.5 text-[11px]" style={{ color: 'var(--warn)' }}>crept up</span>}
                      </td>
                      <td className="py-1.5 text-right">
                        <Money cents={r.avgCents} decimals={false} tone="muted" />
                      </td>
                      <td className="py-1.5 text-right">
                        {r.currentCents == null ? <span style={{ color: 'var(--subtle)' }}>—</span> : <Money cents={r.currentCents} decimals={false} tone="muted" />}
                      </td>
                      <td className="py-1.5 text-right font-semibold">
                        {!r.included ? (
                          <span className="text-[12px] font-normal" style={{ color: 'var(--muted)' }}>Not budgeted</span>
                        ) : editing ? (
                          <input
                            aria-label={`Suggested budget for ${plain}`}
                            className="field w-[84px] text-right"
                            value={editing[r.categoryId] ?? String(r.suggestedCents / 100)}
                            onChange={(e) => setEditing({ ...editing, [r.categoryId]: e.target.value })}
                          />
                        ) : (
                          <>
                            <Money cents={r.suggestedCents} decimals={false} tone={r.suggestedCents < r.avgCents ? 'pos' : 'default'} />
                            <ChangeMark row={r} />
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {s.reachablePct != null && (
            <div className="text-[12px]" style={{ color: 'var(--warn)' }}>Even halving flexible spending gets you to {s.reachablePct}%.</div>
          )}
          {s.rows.length > SHOWN_ROWS && (
            <button type="button" onClick={() => setAll(!all)} className="-mt-2 self-start text-[12px] font-semibold" style={{ color: 'var(--accent)' }}>
              {all ? 'Show fewer' : `Show all ${s.rows.length}`}
            </button>
          )}
          <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
            {ctx.style === 'fire'
              ? 'Needs and bills stay as they are; flexible spending is trimmed in proportion to its size, never by more than half.'
              : 'Needs and bills stay as they are; spending that grew over the year is trimmed back first.'}{' '}
            Untick a category to leave it out (small ones start out).
          </div>
          {done && (
            <div role="status" className="text-[12px]" style={{ color: 'var(--pos)' }}>
              {done}
            </div>
          )}
          {error && (
            <div role="alert" className="text-[12px]" style={{ color: 'var(--neg)' }}>
              {error}
            </div>
          )}
          {s.rows.length > 0 && (
            <div className="flex justify-end gap-2">
              {editing ? (
                <Button onClick={() => setEditing(null)}>Cancel</Button>
              ) : (
                <Button onClick={() => { setEditing({}); setDone(null); }}>Adjust</Button>
              )}
              <Button variant="primary" disabled={!editing && !s.rows.some((r) => r.included && r.change !== 'same')} onClick={() => void apply()}>
                Use these budgets
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

const wholeMoney = (cents: number) =>
  formatCurrency(cents / 100, displayCurrency(), { maximumFractionDigits: 0, minimumFractionDigits: 0 });

/** Next to a suggestion: how it compares with the budget you have now. */
function ChangeMark({ row }: { row: SuggestionRow }) {
  const by = Math.abs(row.suggestedCents - (row.currentCents ?? 0));
  const mark =
    row.change === 'lower' ? { text: `↓ ${wholeMoney(by)}`, color: 'var(--pos)', title: 'Lower than your budget now' }
    : row.change === 'raise' ? { text: `↑ ${wholeMoney(by)}`, color: 'var(--warn)', title: 'Your budget now is below what you can realistically keep to' }
    : row.change === 'same' ? { text: 'same', color: 'var(--subtle)', title: 'Already your budget' }
    : row.change === 'new' ? { text: 'new', color: 'var(--subtle)', title: 'No budget yet' }
    : null;
  if (!mark) return null;
  return (
    <span title={mark.title} className="ml-1.5 inline-block min-w-[44px] text-left text-[11px] font-normal" style={{ color: mark.color }}>
      {mark.text}
    </span>
  );
}

// ---------- Tips ----------

/** "Took $80 from Fun for Dining. Undo": after covering an overrun from a card. */
export function CoveredNote() {
  const covered = useHabitsStore((s) => s.covered);
  const undoCover = useHabitsStore((s) => s.undoCover);
  if (!covered) return null;
  return (
    <p className="m-0 flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--muted)' }}>
      <span>{covered}</span>
      <button type="button" onClick={() => void undoCover()} className="font-semibold" style={{ color: 'var(--accent)' }}>
        Undo
      </button>
    </p>
  );
}

/** "Stopped watching Dining. Undo": after Stop watching in a card's why. */
export function StoppedNote() {
  const stopped = useHabitsStore((s) => s.stopped);
  const undoStop = useHabitsStore((s) => s.undoStop);
  if (!stopped) return null;
  return (
    <p className="m-0 flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--muted)' }}>
      <span>Stopped watching {stopped.name}.</span>
      <button type="button" onClick={() => void undoStop()} className="font-semibold" style={{ color: 'var(--accent)' }}>
        Undo
      </button>
    </p>
  );
}

function TipsList({ ctx }: { ctx: HabitsContext }) {
  const hiddenList = useHabitsStore((s) => s.hidden);
  const hide = useHabitsStore((s) => s.hide);
  const unhide = useHabitsStore((s) => s.unhide);
  const [open, setOpen] = useState(false);
  const { shown, hidden } = visibleTips(buildTips(ctx), hiddenList);
  return (
    <section aria-label="Tips for you" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h3 className="m-0 text-[14px] font-semibold">Tips for you</h3>
        <span className="text-[11.5px]" style={{ color: 'var(--subtle)' }}>Updated after every import</span>
      </div>
      <StoppedNote />
      <CoveredNote />
      {shown.length === 0 && <p className="m-0 text-sm" style={{ color: 'var(--muted)' }}>No tips right now.</p>}
      <div className="grid grid-cols-2 gap-3">
        {shown.map((t) => (
          <TipCard key={t.id} tip={t} onHide={() => void hide(t, ctx.today)} />
        ))}
      </div>
      {hidden.length > 0 && (
        <div className="flex flex-col gap-2">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="self-start text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>
            {open ? '▾' : '▸'} {hidden.length} hidden {hidden.length === 1 ? 'tip' : 'tips'}
          </button>
          {open && (
            <>
              {hidden.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--line)' }}>
                  <span style={{ color: 'var(--muted)' }}>{t.title}</span>
                  <button type="button" onClick={() => void unhide(t.id)} className="text-[12px] font-semibold" style={{ color: 'var(--accent)' }}>
                    Show again
                  </button>
                </div>
              ))}
              <p className="m-0 text-[11.5px]" style={{ color: 'var(--subtle)' }}>A hidden tip also comes back by itself when its numbers change a lot.</p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** Goes where a card's one action says: a category's budget, its transactions this month, Recurrings or Categories. */
export function useTipAction() {
  const go = useNavStore((s) => s.go);
  const openIntent = useNavStore((s) => s.openIntent);
  return (a: TipAction) => {
    if (a.to === 'cover') void useHabitsStore.getState().applyCover(a);
    else if (a.to === 'category') openIntent({ kind: 'category', id: a.categoryId, month: a.month });
    else if (a.to === 'transactions') {
      go('transactions');
      void useTransactionsStore.getState().applyFilter({ ...clearAllPatch(), categoryIds: [a.categoryId], months: [a.month] });
    } else go(a.to === 'recurrings' ? 'recurring' : 'categories');
  };
}

/** Closes a floating panel on Escape or a click outside it. */
function useDismiss(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [ref, onClose]);
}

/** "Other ways": every way to act on a card, in a menu floating under its link (it moves nothing on the page). */
function OtherWaysMenu({ ways, onPick, onClose }: { ways: TipAction[]; onPick: (a: TipAction) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose);
  return (
    <div ref={ref} role="menu" aria-label="Other ways" className="absolute left-0 top-full z-30 mt-1 flex w-[280px] flex-col rounded-lg border py-1 text-[12.5px] shadow-2xl" style={{ background: 'var(--panel)', borderColor: 'var(--line-strong)' }}>
      {ways.map((a) => (
        <button
          key={a.label}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onPick(a);
          }}
          className="px-3.5 py-1.5 text-left hover:bg-[var(--hover)]"
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

/** "Why am I seeing this?": the facts behind a card, floating under its link (it moves nothing on the page). Escape
 *  or a click outside closes it. */
function WhyPopover({ lines, onClose, stop }: { lines: string[]; onClose: () => void; stop?: { label: string; onClick: () => void } }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Why am I seeing this?"
      className="absolute left-0 top-full z-30 mt-1 w-[320px] whitespace-normal rounded-lg border px-3.5 py-3 text-[12.5px] shadow-2xl"
      style={{ background: 'var(--panel)', borderColor: 'var(--line-strong)' }}
    >
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {stop && (
        <button type="button" onClick={stop.onClick} className="mt-2 text-[12px] font-semibold" style={{ color: 'var(--accent)' }}>
          {stop.label}
        </button>
      )}
    </div>
  );
}

/** A tip or insight: a tone dot, the title and one line, then "Why am I seeing this?" and its one action. */
export function TipCard({ tip: t, onHide, compact = false }: { tip: Tip; onHide?: () => void; compact?: boolean }) {
  const act = useTipAction();
  const stopWatching = useHabitsStore((s) => s.stopWatching);
  const [why, setWhy] = useState(false);
  const [ways, setWays] = useState(false);
  const close = useCallback(() => setWhy(false), []);
  const closeWays = useCallback(() => setWays(false), []);
  return (
    <article aria-label={t.title} className={compact ? 'flex gap-2.5' : 'flex gap-3 rounded-xl border p-4'} style={compact ? undefined : { borderColor: 'var(--line)', background: 'var(--panel)' }}>
      <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_COLOR[t.tone] }} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={compact ? 'text-[13px] font-medium' : 'font-medium'}>{t.title}</span>
        <span className={compact ? 'text-[12px]' : 'text-sm'} style={{ color: 'var(--muted)' }}>{t.detail}</span>
        {!compact && t.split && <SplitBar split={t.split} />}
        {(t.why?.length || t.action) && (
          <div className="relative mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 whitespace-nowrap text-[12px]">
            {t.action && (
              <button type="button" onClick={() => act(t.action!)} className="font-semibold" style={{ color: 'var(--accent)' }}>
                {t.action.label} <span aria-hidden="true">›</span>
              </button>
            )}
            {!!t.otherWays?.length && (
              <button type="button" aria-haspopup="menu" aria-expanded={ways} onClick={() => setWays(!ways)} className="hover:text-[var(--text)]" style={{ color: 'var(--muted)' }}>
                Other ways
              </button>
            )}
            {ways && t.otherWays && <OtherWaysMenu ways={t.otherWays} onPick={act} onClose={closeWays} />}
            {!!t.why?.length && (
              <button type="button" aria-expanded={why} onClick={() => setWhy(!why)} className="hover:text-[var(--text)]" style={{ color: 'var(--muted)' }}>
                Why am I seeing this?
              </button>
            )}
            {why && t.why && (
              <WhyPopover
                lines={t.why}
                onClose={close}
                stop={t.watch && { label: `Stop watching ${t.watch.name}`, onClick: () => void stopWatching(t.watch!.categoryId, t.watch!.name) }}
              />
            )}
          </div>
        )}
      </div>
      {onHide && (
        <button type="button" aria-label="Hide this tip" title="Hide this tip" onClick={onHide} className="self-start opacity-50 hover:opacity-100" style={{ color: 'var(--muted)' }}>
          <IconClose size={12} />
        </button>
      )}
    </article>
  );
}

function SplitBar({ split }: { split: Split }) {
  const parts = [
    { label: 'Needs', pct: split.needs, aim: 50, color: 'var(--spend)' },
    { label: 'Wants', pct: split.wants, aim: 30, color: 'var(--warn)' },
    { label: 'Saved', pct: split.saved, aim: 20, color: 'var(--pos)' },
  ];
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <div className="flex h-2 overflow-hidden rounded-full" style={{ background: 'var(--track)' }}>
        {parts.map((p) => (
          <span key={p.label} style={{ width: `${(Math.max(0, p.pct) / Math.max(100, parts.reduce((t, x) => t + Math.max(0, x.pct), 0))) * 100}%`, background: p.color }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--muted)' }}>
        {parts.map((p) => (
          <span key={p.label}>
            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
            {p.label} {p.pct}% <span style={{ color: 'var(--subtle)' }}>(aim {p.aim}%)</span>
          </span>
        ))}
      </div>
    </div>
  );
}
