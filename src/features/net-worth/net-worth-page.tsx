import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCurrency } from '@/lib/format';
import { useScreen } from '@/app/shell/screen';
import { SplitPage } from '@/app/shell/page';
import { Money } from '@/components/money';
import { DeltaBadge, percentChange } from '@/components/delta-badge';
import { Segmented } from '@/components/segmented';
import { ToolbarButton } from '@/components/toolbar-button';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { displayName } from '@/features/analytics/recurrings-model';
import { LineChart } from '@/features/charts/svg/line-chart';
import { displayCurrency } from '@/features/currency/currency-store';
import { completeMonths } from '@/features/habits/habits-model';
import { ipc } from '@/lib/ipc';
import { useNavStore } from '@/lib/stores/nav-store';
import { useProfileStore } from '@/lib/stores/profile-store';
import type { Goal, NetWorth, NetWorthPoint, Recurring, Source } from '@/lib/types';
import { emergencySuggestion, goalProgress } from './goals';
import { assetSourceLine, balanceSourceLine, debtLines, estimateNote, groups, investmentSourceLine, lineChanges, newSince, newSinceWords, paidDownWords, ratioState, type Group } from './net-worth-model';
import { HoldingsDetail } from './holdings-detail';
import { usePriceStore } from '@/features/prices/price-store';
import { PRICES_WHAT_IS_SENT } from '@/features/settings/privacy-pane';
import { AccountEditor, AssetEditor, DebtEditor, GoalEditor } from './net-worth-editors';

type Range = '1M' | '3M' | 'YTD' | '1Y' | 'All';
const RANGES: { id: Range; label: string }[] = [
  { id: '1M', label: '1M' },
  { id: '3M', label: '3M' },
  { id: 'YTD', label: 'YTD' },
  { id: '1Y', label: '1Y' },
  { id: 'All', label: 'All' },
];
/** Days back and the step between points for each range (YTD: back to Jan 1). */
const SPAN: Record<Exclude<Range, 'YTD'>, [number, number]> = { '1M': [30, 1], '3M': [91, 3], '1Y': [365, 7], All: [365 * 3, 14] };
const spanOf = (range: Range, today: string): [number, number] => {
  if (range !== 'YTD') return SPAN[range];
  const back = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${today.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000);
  return [back, back > 200 ? 7 : back > 60 ? 3 : 1];
};

export type Selection =
  | { kind: 'account'; id: number }
  | { kind: 'asset'; id: number }
  | { kind: 'debt'; id: number }
  | { kind: 'goal'; id: number }
  | { kind: 'newAsset' }
  | { kind: 'newDebt' }
  | { kind: 'newGoal' };

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

interface Source_ {
  nw: NetWorth;
  history: NetWorthPoint[];
  /** Where you stood at the start of the range (All: the first day anything was known). */
  then: NetWorth;
  goals: Goal[];
  bills: Recurring[];
  sources: Source[];
  spendMonths: number[];
}

function useNetWorthSource(range: Range) {
  const priceVersion = usePriceStore((s) => s.version);
  const profileId = useProfileStore((s) => s.activeProfileId);
  const today = useAnalyticsStore((s) => s.today);
  const { activation } = useScreen();
  const [version, setVersion] = useState(0);
  const [src, setSrc] = useState<Source_ | null>(null);
  useEffect(() => {
    let live = true;
    const [back, step] = spanOf(range, today);
    void Promise.all([
      ipc().netWorth(profileId, today),
      ipc().netWorthHistory(profileId, addDays(today, -back), today, step),
      ipc().listGoals(),
      ipc().listRecurring(profileId),
      ipc().listSources(),
      ipc().moneyHabits(profileId, today),
    ]).then(async ([nw, history, goals, recurring, sources, habits]) => {
      if (!live) return;
      // "All": from the first day anything was known.
      const first = history.findIndex((p) => p.assetsCents !== 0 || p.debtsCents !== 0);
      const shown = range === 'All' && first > 0 ? history.slice(first) : history;
      const then = await ipc().netWorth(profileId, shown[0]?.on ?? today);
      if (!live) return;
      setSrc({
        nw,
        history: range === 'All' && first > 0 ? history.slice(first) : history,
        then,
        goals: goals.filter((g) => profileId == null || g.profileId === profileId),
        bills: recurring.filter((r) => r.saved),
        sources,
        spendMonths: completeMonths(habits).map((m) => m.spendCents),
      });
    });
    return () => {
      live = false;
    };
  }, [profileId, today, range, version, activation, priceVersion]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { src, today, profileId, reload };
}

function GroupList({
  label,
  items,
  lines,
  changes,
  picked,
  onPick,
  footers,
}: {
  label: string;
  items: Group[];
  lines: Map<string, string | null>;
  /** Each line's change over the range, in percent. */
  changes: Map<string, number>;
  picked: string | null;
  onPick: (key: string) => void;
  /** Something to show under a group's lines, by group name. */
  footers?: Record<string, React.ReactNode>;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-label={label} className="flex flex-col gap-3">
      <h2 className="m-0 text-[14px] font-semibold">{label}</h2>
      {items.map((g) => (
        <div key={g.name} className="flex flex-col">
          <div className="flex items-center justify-between py-1 text-[12px] font-semibold uppercase tracking-[0.04em]" style={{ color: 'var(--muted)' }}>
            <span>{g.name}</span>
            <Money cents={g.cents} decimals={false} tone="muted" />
          </div>
          {g.lines.map((l) => (
            <button
              key={l.key}
              type="button"
              aria-current={picked === l.key ? 'true' : undefined}
              data-nav-row={picked === l.key ? 'current' : ''}
              onClick={() => onPick(l.key)}
              className="flex items-center justify-between gap-4 rounded-md px-2 py-1.5 text-left hover:bg-[var(--hover)]"
              style={{ background: picked === l.key ? 'var(--hover)' : undefined }}
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[13px]">{l.name}</span>
                {lines.get(l.key) && (
                  <span className="truncate text-[11px]" style={{ color: 'var(--muted)' }}>
                    {lines.get(l.key)}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-3">
                {changes.has(l.key) && <DeltaBadge pct={changes.get(l.key)!} upIsGood={label !== 'Debts'} />}
                <span className="w-[110px] text-right text-[13px]">
                  <Money cents={l.cents} decimals={false} />
                </span>
              </span>
            </button>
          ))}
          {footers?.[g.name]}
        </div>
      ))}
    </section>
  );
}

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Investments at your files' values, or at daily prices: what's on, and one click to turn it on. */
function PricesBar({ accounts, onChanged }: { accounts: NetWorth['accounts']; onChanged: () => void }) {
  const { enabled, loaded, load, setEnabled } = usePriceStore();
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  const priced = accounts.map((a) => a.investment).filter((v) => v?.pricedOn);
  const latest = priced.map((v) => v!.pricedOn!).sort().pop();
  const change = priced.reduce((t, v) => t + (v!.dayChangeCents ?? 0), 0);
  const when = latest ? `${SHORT[Number(latest.slice(5, 7)) - 1]} ${Number(latest.slice(8, 10))}` : '';
  return (
    <section aria-label="Daily prices" className="flex items-center justify-between gap-4 px-2 text-[12px]">
      {enabled ? (
        <span style={{ color: 'var(--muted)' }}>
          {latest ? (
            <>
              {`Prices from ${when} close · `}
              <Money cents={change} sign="always" decimals={false} tone={change >= 0 ? 'pos' : 'default'} className="text-inherit" />
              {' today'}
            </>
          ) : (
            'Daily prices are on. The first ones arrive in a minute or so.'
          )}
        </span>
      ) : (
        <>
          <span className="flex min-w-0 flex-col gap-0.5" style={{ color: 'var(--muted)' }}>
            <span>Values are from your files.</span>
            <span className="text-[11px]">{PRICES_WHAT_IS_SENT}</span>
          </span>
          <button
            type="button"
            className="shrink-0 text-[12px] font-medium"
            style={{ color: 'var(--accent)' }}
            onClick={async () => {
              await setEnabled(true);
              onChanged();
            }}
          >
            Get daily prices
          </button>
        </>
      )}
    </section>
  );
}

export function NetWorthPage() {
  const [range, setRange] = useState<Range>('1Y');
  const { src, today, profileId, reload } = useNetWorthSource(range);
  const [selection, setSelection] = useState<Selection | null>(null);
  const currency = displayCurrency();
  const g = useMemo(() => (src ? groups(src.nw) : null), [src]);

  // Where each line's number comes from.
  const lines = useMemo(() => {
    const m = new Map<string, string | null>();
    if (!src) return m;
    for (const a of src.nw.accounts) {
      if (a.investment) m.set(`a${a.sourceId}`, investmentSourceLine(a.investment));
      else if (a.balance) m.set(`a${a.sourceId}`, balanceSourceLine(a.balance));
    }
    for (const a of src.nw.assets) if (a.on) m.set(`s${a.id}`, assetSourceLine(a.on));
    for (const d of src.nw.debts) m.set(`d${d.id}`, debtLines(d, today, currency).filter(Boolean).join(' · '));
    return m;
  }, [src, today, currency]);

  const pick = (key: string) => {
    const id = Number(key.slice(1));
    setSelection(key[0] === 'a' ? { kind: 'account', id } : key[0] === 's' ? { kind: 'asset', id } : { kind: 'debt', id });
  };

  const done = () => {
    setSelection(null);
    reload();
  };

  const net = src ? src.nw.assetsCents - src.nw.debtsCents : 0;
  // The change compares the chart's ends: an account added during the range is counted at its first value at the start
  // too, so adding it isn't growth.
  const start = src?.history[0];
  const startAssets = start?.assetsCents ?? 0;
  const startDebts = start?.debtsCents ?? 0;
  const thenNet = startAssets - startDebts;
  const added = src ? newSince(src.nw, src.then) : [];
  const ratio = src ? ratioState(src.nw.assetsCents, src.nw.debtsCents) : null;
  const suggestion = src ? emergencySuggestion(src.spendMonths) : null;
  const hasEmergency = !!src?.goals.some((x) => x.name.toLowerCase() === 'emergency fund');
  const balanceOf = (sourceId: number | null) => src?.nw.accounts.find((a) => a.sourceId === sourceId)?.balance?.displayCents ?? null;

  // Nothing picked: the first line is open, as Copilot opens its first account.
  const firstKey = g ? ([...g.assets, ...g.debts][0]?.lines[0]?.key ?? null) : null;
  const toSelection = (key: string): Selection => {
    const id = Number(key.slice(1));
    return key[0] === 'a' ? { kind: 'account', id } : key[0] === 's' ? { kind: 'asset', id } : { kind: 'debt', id };
  };
  const shown: Selection | null = selection ?? (firstKey ? toSelection(firstKey) : null);
  const shownKey = shown && 'id' in shown ? `${shown.kind === 'account' ? 'a' : shown.kind === 'asset' ? 's' : shown.kind === 'debt' ? 'd' : 'g'}${shown.id}` : null;
  const changes = src ? lineChanges(src.nw, src.then) : new Map<string, number>();

  let detail: React.ReactNode = (
    <p className="m-0 px-8 py-8 text-[13px]" style={{ color: 'var(--muted)' }}>
      Pick a line to set its balance or value, or add an asset, a loan or a goal.
    </p>
  );
  let detailTitle = '';
  if (src && shown) {
    const selection = shown;
    if (selection.kind === 'account') {
      const a = src.nw.accounts.find((x) => x.sourceId === selection.id);
      if (a) {
        detailTitle = a.name;
        detail = a.investment ? <HoldingsDetail key={a.sourceId} sourceId={a.sourceId} today={today} /> : <AccountEditor key={a.sourceId} account={a} today={today} onDone={done} />;
      }
    } else if (selection.kind === 'asset' || selection.kind === 'newAsset') {
      const a = selection.kind === 'asset' ? src.nw.assets.find((x) => x.id === selection.id) : undefined;
      detailTitle = a ? a.name : 'New asset';
      detail = <AssetEditor key={a?.id ?? 'new'} asset={a} today={today} profileId={profileId} onDone={done} />;
    } else if (selection.kind === 'debt' || selection.kind === 'newDebt') {
      const d = selection.kind === 'debt' ? src.nw.debts.find((x) => x.id === selection.id) : undefined;
      detailTitle = d ? d.name : 'New loan';
      detail = <DebtEditor key={d?.id ?? 'new'} debt={d} bills={src.bills.map((b) => ({ id: b.saved!.id, name: displayName(b) }))} today={today} profileId={profileId} onDone={done} />;
    } else {
      const goal = selection.kind === 'goal' ? src.goals.find((x) => x.id === selection.id) : undefined;
      detailTitle = goal ? goal.name : 'New goal';
      detail = <GoalEditor key={goal?.id ?? 'new'} goal={goal} sources={src.sources.filter((s) => profileId == null || s.profileId === profileId)} profileId={profileId} onDone={done} />;
    }
  }

  return (
    <SplitPage
      title="Net worth"
      toolbar={
        <>
          <ToolbarButton aria-label="Add asset" onClick={() => setSelection({ kind: 'newAsset' })}>
            Add asset
          </ToolbarButton>
          <ToolbarButton aria-label="Add loan" onClick={() => setSelection({ kind: 'newDebt' })}>
            Add loan
          </ToolbarButton>
          <ToolbarButton aria-label="Add goal" onClick={() => setSelection({ kind: 'newGoal' })}>
            Add goal
          </ToolbarButton>
        </>
      }
      list={
        src &&
        g && (
          <div className="flex flex-col gap-7 px-8 py-8">
            <section aria-label="Net worth" className="flex flex-col gap-3 rounded-[10px] border px-6 py-5" style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}>
              <div className="flex flex-col items-center gap-1 text-center">
                <div className="label-caps" style={{ color: 'var(--muted)' }}>
                  Net worth
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[28px] font-semibold">
                    <Money cents={net} sign="negative" decimals={false} />
                  </span>
                  {thenNet > 0 && <DeltaBadge pct={percentChange(net, thenNet)} />}
                </div>
                <div className="mt-1 flex gap-8 text-[13px]">
                  <div role="group" aria-label="Assets" className="flex flex-col items-center gap-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                      Assets
                    </span>
                    <span className="flex items-center gap-1.5 font-medium">
                      <Money cents={src.nw.assetsCents} decimals={false} />
                      {startAssets > 0 && <DeltaBadge pct={percentChange(src.nw.assetsCents, startAssets)} />}
                    </span>
                  </div>
                  <div role="group" aria-label="Debts" className="flex flex-col items-center gap-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                      Debts
                    </span>
                    <span className="flex items-center gap-1.5 font-medium">
                      <Money cents={src.nw.debtsCents} decimals={false} />
                      {startDebts > 0 && <DeltaBadge pct={percentChange(src.nw.debtsCents, startDebts)} upIsGood={false} />}
                    </span>
                  </div>
                </div>
              </div>
              <LineChart
                label="Net worth over time"
                points={src.history.map((p) => ({ on: p.on, cents: p.assetsCents - p.debtsCents, estimated: p.estimated }))}
                estimateNote={estimateNote(added)}
              />
              {start && newSinceWords(added, start.on) && (
                <p className="m-0 text-center text-[12px]" style={{ color: 'var(--muted)' }}>
                  {newSinceWords(added, start.on)}
                </p>
              )}
              <div className="flex justify-center">
                <Segmented aria-label="Range" options={RANGES} value={range} onChange={setRange} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                {ratio ? (
                  <span style={{ color: `var(--${ratio.tone})` }} title="A rule of thumb: under half is healthy">
                    {ratio.words}
                  </span>
                ) : (
                  <span style={{ color: 'var(--muted)' }}>Add an asset to see the ratio</span>
                )}
                <span style={{ color: 'var(--muted)' }}>{paidDownWords(src.nw.paidDownCents, currency)}</span>
              </div>
            </section>

            {g.missing.length > 0 && (
              <section aria-label="Accounts without a balance" className="flex flex-col gap-1">
                <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                  {g.missing.length === 1 ? '1 account has no balance' : `${g.missing.length} accounts have no balance`}
                </div>
                {g.missing.map((m) => (
                  <button
                    key={m.sourceId}
                    type="button"
                    aria-label={`Add a balance for ${m.name}`}
                    aria-current={shownKey === `a${m.sourceId}` ? 'true' : undefined}
                    data-nav-row={shownKey === `a${m.sourceId}` ? 'current' : ''}
                    style={{ background: shownKey === `a${m.sourceId}` ? 'var(--hover)' : undefined }}
                    onClick={() => setSelection({ kind: 'account', id: m.sourceId })}
                    className="flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-[var(--hover)]"
                  >
                    <span>{m.name}</span>
                    <span className="text-[12px] font-medium" style={{ color: 'var(--accent)' }}>
                      Add a balance
                    </span>
                  </button>
                ))}
              </section>
            )}

            <GroupList
              label="Assets"
              items={g.assets}
              lines={lines}
              changes={changes}
              picked={shownKey}
              onPick={pick}
              footers={{
                Investments: (
                  <div className="mt-1 flex flex-col gap-1.5">
                    <PricesBar accounts={src.nw.accounts} onChanged={reload} />
                    <button type="button" className="self-end px-2 text-[12px] font-medium" style={{ color: 'var(--accent)' }} onClick={() => useNavStore.getState().go('investments')}>
                      See all investments
                    </button>
                  </div>
                ),
              }}
            />
            <GroupList label="Debts" items={g.debts} lines={lines} changes={changes} picked={shownKey} onPick={pick} />

            <section aria-label="Goals" className="flex flex-col gap-2">
              <h2 className="m-0 text-[14px] font-semibold">Goals</h2>
              {src.goals.map((goal) => {
                const p = goalProgress(goal, today, balanceOf(goal.sourceId), currency);
                return (
                  <button key={goal.id} type="button" aria-current={shownKey === `g${goal.id}` ? 'true' : undefined} data-nav-row={shownKey === `g${goal.id}` ? 'current' : ''} style={{ background: shownKey === `g${goal.id}` ? 'var(--hover)' : undefined }} onClick={() => setSelection({ kind: 'goal', id: goal.id })} className="flex flex-col gap-1 rounded-md px-2 py-1.5 text-left hover:bg-[var(--hover)]">
                    <span className="flex justify-between text-[13px]">
                      <span>{goal.name}</span>
                      <span style={{ color: p.reached ? 'var(--pos)' : 'var(--text)' }}>{p.words}</span>
                    </span>
                    <span className="h-[4px] w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
                      <span className="block h-full rounded-full" style={{ width: `${p.pct}%`, background: p.reached ? 'var(--pos)' : 'var(--accent)' }} />
                    </span>
                    {p.pace && (
                      <span className="text-[11px]" style={{ color: p.reached ? 'var(--pos)' : 'var(--muted)' }}>
                        {p.pace}
                      </span>
                    )}
                  </button>
                );
              })}
              {suggestion != null && !hasEmergency && (
                <div className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-[12px]" style={{ color: 'var(--muted)' }}>
                  <span>{`Suggested: ${formatCurrency(suggestion / 100, currency, { maximumFractionDigits: 0 }, 'en-US')}, 6 months of spending`}</span>
                  <button
                    type="button"
                    aria-label="Add Emergency fund"
                    className="font-medium"
                    style={{ color: 'var(--accent)' }}
                    onClick={async () => {
                      await ipc().addGoal({ name: 'Emergency fund', targetCents: suggestion, byDate: null, haveCents: 0, sourceId: null, profileId });
                      reload();
                    }}
                  >
                    Add Emergency fund
                  </button>
                </div>
              )}
              {src.goals.length === 0 && suggestion == null && (
                <p className="m-0 px-2 text-[12px]" style={{ color: 'var(--muted)' }}>
                  A goal tracks a target, like an emergency fund or a trip.
                </p>
              )}
            </section>
          </div>
        )
      }
      detailTitle={detailTitle}
      detail={detail}
    />
  );
}
