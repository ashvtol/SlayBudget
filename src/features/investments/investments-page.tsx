import { useEffect, useMemo, useState } from 'react';
import { formatCurrency } from '@/lib/format';
import { useScreen } from '@/app/shell/screen';
import { SplitPage } from '@/app/shell/page';
import { Button } from '@/components/button';
import { Money } from '@/components/money';
import { DeltaBadge } from '@/components/delta-badge';
import { Segmented } from '@/components/segmented';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { LineChart } from '@/features/charts/svg/line-chart';
import { displayCurrency } from '@/features/currency/currency-store';
import { gainWords } from '@/features/net-worth/net-worth-model';
import { usePriceStore } from '@/features/prices/price-store';
import { PRICES_WHAT_IS_SENT } from '@/features/settings/privacy-pane';
import { ipc } from '@/lib/ipc';
import { useNavStore } from '@/lib/stores/nav-store';
import { useProfileStore } from '@/lib/stores/profile-store';
import type { AssetType, CombinedHolding, HoldingDetail, Investments, InvestmentsPoint } from '@/lib/types';
import { addDays, changeWords, isCusip, RANGES, rangeWords, share, shortDay, span, TYPE_COLOR, TYPE_LABEL, units, type Range } from './investments-model';

type Sort = 'value' | 'today' | 'gain';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'value', label: 'Value' },
  { id: 'today', label: 'Today' },
  { id: 'gain', label: 'Gain' },
];

const price = (micros: number | null, currency: string) =>
  micros == null ? '' : formatCurrency(micros / 1_000_000, currency, { minimumFractionDigits: 2, maximumFractionDigits: 4 }, 'en-US');
const unitOf = (h: CombinedHolding) => (h.assetType === 'crypto' ? h.symbol : 'shares');
/** Gain since cost, summed only when every account knows the cost. */
function gainOf(h: CombinedHolding, currency: string): { words: string; tone: string; note?: string } | null {
  if (h.assetType === 'cash') return null;
  if (h.costCents != null) return gainWords(h.valueCents, h.costCents, currency);
  if (h.costUnknown === h.accounts.length) return { words: 'No cost basis', tone: 'muted' };
  return { words: `Cost unknown in ${h.costUnknown === 1 ? '1 account' : `${h.costUnknown} accounts`}`, tone: 'muted' };
}
/** A symbol a person reads (not a CUSIP, not cash, not a description key). */
const tickerOf = (h: { key: string; symbol: string }) => (h.key === 'cash' || h.key.startsWith('desc:') || isCusip(h.symbol) ? '' : h.symbol);
const nameOf = (h: CombinedHolding) => (h.key === 'cash' ? 'Cash' : tickerOf(h) || h.description);

function useInvestments(range: Range) {
  const priceVersion = usePriceStore((s) => s.version);
  const profileId = useProfileStore((s) => s.activeProfileId);
  const today = useAnalyticsStore((s) => s.today);
  const { activation } = useScreen();
  const [data, setData] = useState<{ inv: Investments; history: InvestmentsPoint[]; sinceFirst: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    const [from, step] = span(range, today);
    void Promise.all([ipc().investments(profileId, today), ipc().investmentsHistory(profileId, from, today, step)]).then(([inv, history]) => {
      if (!live) return;
      // From the first day anything was known: a year of $0 before your first file isn't a change.
      const first = history.findIndex((p) => p.cents !== 0);
      setData({ inv, history: first > 0 ? history.slice(first) : history, sinceFirst: first > 0 });
    });
    return () => {
      live = false;
    };
  }, [profileId, today, range, activation, priceVersion]);
  return { data, profileId, today };
}

/** Today's change as a percent of yesterday's value; null without a base. */
/** In whole basis points, as the movers count them, so a holding reads the same in both places. */
const dayPct = (change: number | null, value: number) => (change == null || value - change <= 0 ? null : Math.trunc((change * 10_000) / (value - change)) / 100);

/** A section title with an optional control on the right, as Copilot lays them out. */
function SectionHead({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
      {right}
    </div>
  );
}

/** The total, the day's change or where values come from, and the chart over a range (ranges under it). */
function TotalCard({ inv, history, sinceFirst, range, onRange }: { inv: Investments; history: InvestmentsPoint[]; sinceFirst: boolean; range: Range; onRange: (r: Range) => void }) {
  const { enabled, loaded, load, setEnabled } = usePriceStore();
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  const currency = displayCurrency();
  const change = inv.dayChangeCents;
  const first = history[0]?.cents ?? 0;
  const last = history[history.length - 1]?.cents ?? 0;
  return (
    <section aria-label="Investments total" className="flex flex-col gap-3 rounded-[10px] border px-6 py-5" style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}>
      <div className="flex flex-col items-center gap-1 text-center">
        {inv.pricedOn && change != null && <DeltaBadge pct={dayPct(change, inv.totalCents)} />}
        <div className="text-[28px] font-semibold">
          <Money cents={inv.totalCents} sign="negative" decimals={false} />
        </div>
        <div className="text-[13px]" style={{ color: 'var(--muted)' }}>
          {inv.pricedOn ? (
            <>
              {change != null && (
                <>
                  <Money cents={change} sign="always" decimals={false} tone={change >= 0 ? 'pos' : 'default'} className="text-inherit" />
                  {' today · '}
                </>
              )}
              {`Prices from ${shortDay(inv.pricedOn)} close`}
            </>
          ) : enabled ? (
            'Daily prices are on. The first ones arrive in a minute or so.'
          ) : (
            `Values from your files${inv.asOf ? ` · latest ${shortDay(inv.asOf)}` : ''}`
          )}
        </div>
      </div>
      <LineChart label="Investments over time" points={history} estimateNote="Estimated: an account added later is counted at its first value" />
      <div className="flex justify-center">
        <Segmented aria-label="Range" options={RANGES} value={range} onChange={onRange} />
      </div>
      <div className="text-center text-[12px]" style={{ color: 'var(--muted)' }}>
        {rangeWords(first, last, sinceFirst ? 'All' : range, currency)}
      </div>
      {!inv.pricedOn && !enabled && loaded && (
        <div className="flex items-center justify-between gap-4 border-t pt-3 text-[12px]" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
          <span>{PRICES_WHAT_IS_SENT}</span>
          <Button variant="primary" onClick={() => void setEnabled(true)}>
            Get daily prices
          </Button>
        </div>
      )}
    </section>
  );
}

/** The day's movers as cards: symbol, name and change. */
function Movers({ inv, onPick }: { inv: Investments; onPick: (key: string) => void }) {
  const all = [...inv.gainers, ...inv.losers];
  if (!all.length) return null;
  const nameFor = (key: string) => inv.holdings.find((h) => h.key === key)?.description ?? '';
  return (
    <section aria-label="Top movers" className="flex flex-col gap-3">
      <SectionHead title="Your top movers today" />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {all.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => onPick(m.key)}
            className="flex w-[112px] shrink-0 flex-col items-start gap-2 rounded-[10px] border px-3 py-2.5 text-left hover:bg-[var(--hover)]"
            style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}
          >
            <span className="flex w-full min-w-0 flex-col">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                {m.key}
              </span>
              <span className="truncate text-[13px]">{nameFor(m.key)}</span>
            </span>
            <DeltaBadge pct={m.changeBp / 100} />
          </button>
        ))}
      </div>
    </section>
  );
}

/** Each investment account: its value, where it comes from and today's change. */
function Accounts({ inv }: { inv: Investments }) {
  return (
    <section aria-label="Accounts" className="flex flex-col gap-2">
      <SectionHead title="Accounts" />
      <ul className="m-0 flex list-none flex-col p-0">
        {inv.accountValues.map((a) => (
          <li key={a.sourceId} className="flex items-center gap-3 px-2 py-2">
            <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-[12px] font-semibold" style={{ background: 'color-mix(in srgb, var(--accent) 22%, var(--panel))' }} aria-hidden="true">
              {a.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[13px]">{a.name}</span>
              <span className="text-[12px] italic" style={{ color: 'var(--muted)' }}>
                {a.pricedOn ? `Prices from ${shortDay(a.pricedOn)} close` : `From your ${shortDay(a.asOf)} file`}
              </span>
            </span>
            {a.dayChangeCents != null && (
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: a.dayChangeCents >= 0 ? 'var(--pos)' : 'var(--neg)', background: `color-mix(in srgb, ${a.dayChangeCents >= 0 ? 'var(--pos)' : 'var(--neg)'} 18%, transparent)` }}>
                <Money cents={a.dayChangeCents} sign="always" className="text-inherit" />
              </span>
            )}
            <span className="w-[110px] shrink-0 text-right text-[13px] font-medium">
              <Money cents={a.valueCents} sign="negative" />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One row per type with its own bar, as Copilot draws it; a row filters the holdings. */
function Allocation({ inv, filter, onFilter }: { inv: Investments; filter: AssetType | null; onFilter: (t: AssetType | null) => void }) {
  return (
    <section aria-label="Allocation" className="flex flex-col gap-2">
      <SectionHead title="Allocation" />
      <div className="flex flex-col">
        {inv.allocation.map((s) => (
          <button
            key={s.assetType}
            type="button"
            aria-pressed={filter === s.assetType}
            onClick={() => onFilter(filter === s.assetType ? null : s.assetType)}
            className="grid grid-cols-[120px_1fr_96px_56px] items-center gap-3 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-[var(--hover)]"
            style={{ background: filter === s.assetType ? 'var(--hover)' : undefined }}
          >
            <span className="truncate">{TYPE_LABEL[s.assetType]}</span>
            <span className="h-[5px] overflow-hidden rounded-full" style={{ background: 'var(--track)' }} aria-hidden="true">
              <span className="block h-full rounded-full" style={{ width: `${s.shareBp / 100}%`, background: TYPE_COLOR[s.assetType] }} />
            </span>
            <span className="text-right text-[12px]" style={{ color: 'var(--muted)' }}>
              <Money cents={s.valueCents} sign="negative" decimals={false} />
            </span>
            <span className="text-right text-[12px] tabular-nums">{s.valueCents < 0 ? 'negative' : share(s.shareBp)}</span>
          </button>
        ))}
      </div>
      {!inv.pricedOn && inv.allocation.some((s) => s.assetType === 'stocks_etfs') && (
        <p className="m-0 px-2 text-[12px]" style={{ color: 'var(--muted)' }}>
          Turn on daily prices to tell stocks from ETFs.
        </p>
      )}
    </section>
  );
}

/** Holdings as a compact list: symbol, name and what it is; today's change; value and gain. */
function HoldingsList({ inv, rows, picked, onPick }: { inv: Investments; rows: CombinedHolding[]; picked: string | null; onPick: (key: string) => void }) {
  const currency = displayCurrency();
  return (
    <ul aria-label="Holdings" className="m-0 flex list-none flex-col p-0">
      {rows.map((h) => {
        const gain = gainOf(h, currency);
        const sub = [
          h.quantityMicros != null && h.key !== 'cash' ? `${units(h.quantityMicros)} ${unitOf(h)}` : '',
          h.accounts.length > 1 ? `${h.accounts.length} accounts` : '',
          h.priceMicros != null && h.key !== 'cash' ? `${price(h.priceMicros, currency)}${h.priceOn ? ` · ${shortDay(h.priceOn)} close` : ''}` : '',
        ].filter(Boolean);
        return (
          <li key={h.key} className="rounded-md" style={{ background: picked === h.key ? 'var(--hover)' : undefined }}>
            <button type="button" aria-current={picked === h.key ? 'true' : undefined} data-nav-row={picked === h.key ? 'current' : ''} onClick={() => onPick(h.key)} className="grid w-full grid-cols-[56px_1fr_auto_auto] items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-[var(--hover)]">
              <span className="truncate text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>
                {tickerOf(h)}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[13px]">{h.key === 'cash' ? 'Cash' : h.description}</span>
                {sub.length > 0 && (
                  <span className="truncate text-[12px]" style={{ color: 'var(--muted)' }}>
                    {sub.join(' · ')}
                  </span>
                )}
              </span>
              <span>{inv.pricedOn && h.changeCents != null ? <DeltaBadge pct={dayPct(h.changeCents, h.valueCents)} /> : null}</span>
              <span className="flex min-w-[110px] flex-col items-end whitespace-nowrap">
                <span className="text-[13px] font-medium">
                  <Money cents={h.valueCents} sign="negative" />
                </span>
                {gain && (
                  <span className="text-[12px]" style={{ color: `var(--${gain.tone})` }} title={gain.note}>
                    {gain.words}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const PRICE_RANGES: { id: '1M' | '3M' | '1Y' | 'All'; label: string }[] = [
  { id: '1M', label: '1M' },
  { id: '3M', label: '3M' },
  { id: '1Y', label: '1Y' },
  { id: 'All', label: 'All' },
];
const PRICE_BACK = { '1M': 30, '3M': 91, '1Y': 365, All: Infinity } as const;
const TYPE_TAG: Record<AssetType, string> = { stocks: 'Stock', etfs: 'ETF', stocks_etfs: 'Stock or ETF', funds: 'Mutual fund', crypto: 'Crypto', options: 'Option', cash: 'Cash', other: 'Other' };

/** A holding's page, as Copilot lays it out: what it is, its price and today's change, the chart, and each position. */
function HoldingPage({ holdingKey, profileId, today }: { holdingKey: string; profileId: number | null; today: string }) {
  const { enabled } = usePriceStore();
  const priceVersion = usePriceStore((s) => s.version);
  const [detail, setDetail] = useState<HoldingDetail | null | undefined>(undefined);
  const [range, setRange] = useState<'1M' | '3M' | '1Y' | 'All'>('3M');
  useEffect(() => {
    let live = true;
    void ipc()
      .holdingDetail(profileId, holdingKey, today)
      .then((d) => {
        if (live) setDetail(d);
      });
    return () => {
      live = false;
    };
  }, [holdingKey, profileId, today, priceVersion]);
  const currency = displayCurrency();
  if (detail === undefined) return null;
  if (detail === null)
    return (
      <p className="m-0 px-8 py-8 text-[13px]" style={{ color: 'var(--muted)' }}>
        No account holds this any more.
      </p>
    );
  const h = detail.holding;
  const symbol = h?.symbol || holdingKey;
  const from = PRICE_BACK[range] === Infinity ? '' : addDays(today, -PRICE_BACK[range]);
  const closes = detail.closes.filter((c) => c.day >= from).map((c) => ({ on: c.day, cents: Math.round(c.closeMicros / 10_000) }));
  const unit = h ? unitOf(h) : 'shares';
  const gain = h ? gainOf(h, currency) : null;
  const priced = holdingKey !== 'cash' && !holdingKey.startsWith('desc:') && !isCusip(holdingKey) && h?.assetType !== 'options';
  const noTicker = !priced && h != null && h.key !== 'cash';
  return (
    <div className="flex flex-col gap-5 px-8 py-6">
      {h && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="rounded-[5px] border px-1.5 py-0.5 text-[11px]" style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}>
              {TYPE_TAG[h.assetType]}
            </span>
            {h.changeCents != null && (
              <span className="flex items-center gap-1.5">
                <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: h.changeCents >= 0 ? 'var(--pos)' : 'var(--neg)', background: `color-mix(in srgb, ${h.changeCents >= 0 ? 'var(--pos)' : 'var(--neg)'} 18%, transparent)` }}>
                  <Money cents={h.changeCents} sign="always" className="text-inherit" />
                </span>
                <DeltaBadge pct={dayPct(h.changeCents, h.valueCents)} />
              </span>
            )}
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 text-[20px] font-semibold">
              {tickerOf(h) && <span>{h.symbol} </span>}
              <span style={{ color: 'var(--muted)' }}>{h.key === 'cash' ? 'Cash' : h.description}</span>
            </span>
            {h.priceMicros != null && h.key !== 'cash' && <span className="shrink-0 text-[20px] font-semibold tabular-nums">{price(h.priceMicros, currency)}</span>}
          </div>
          <div className="text-right text-[12px]" style={{ color: 'var(--muted)' }}>
            {h.priceOn ? `Price at ${shortDay(h.priceOn)} close` : h.key !== 'cash' ? `Price from your ${shortDay(h.accounts[0].asOf)} file` : ''}
          </div>
        </div>
      )}
      {priced && (
        <section aria-label="Price" className="flex flex-col gap-2">
          {enabled && closes.length > 1 ? (
            <>
              <LineChart label={`${symbol} price`} points={closes} height={170} />
              <div className="flex justify-center">
                <Segmented aria-label="Price range" options={PRICE_RANGES} value={range} onChange={setRange} />
              </div>
            </>
          ) : (
            <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
              {enabled ? `No prices for ${symbol} yet.` : 'Turn on daily prices to see this price over time.'}
            </p>
          )}
        </section>
      )}
      {noTicker && (
        <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
          {h!.assetType === 'options' ? 'Options keep the value from your file.' : 'This fund has no ticker, so it keeps the value from your file.'}
        </p>
      )}
      {h && (
        <section aria-label="Positions" className="flex flex-col gap-1 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
          <h3 className="m-0 mb-1 text-[15px] font-semibold">Positions</h3>
          {h.accounts.map((a) => (
            <div key={a.sourceId} className="flex items-start gap-3 py-1.5 text-[13px]">
              <span className="mt-[6px] h-[8px] w-[8px] shrink-0 rounded-full" style={{ background: 'var(--pos)' }} aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate" title={a.name}>{a.name}</span>
                <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
                  {[`${shortDay(a.asOf)} file`, a.quantityMicros != null && h.key !== 'cash' ? `${units(a.quantityMicros)} ${unit}` : ''].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="shrink-0 text-right font-medium">
                <Money cents={a.valueCents} sign="negative" />
              </span>
            </div>
          ))}
          {gain && (
            <div className="flex justify-between pt-2 text-[12px]">
              <span style={{ color: 'var(--muted)' }}>Gain since cost</span>
              <span style={{ color: `var(--${gain.tone})` }}>{gain.note ? `${gain.words} · ${gain.note}` : gain.words}</span>
            </div>
          )}
        </section>
      )}
      {detail.changes.length > 0 && (
        <section aria-label="Since your last file" className="flex flex-col gap-1 text-[12px]">
          <h3 className="m-0 text-[13px] font-semibold">Since your last file</h3>
          {detail.changes.map((c) => (
            <span key={c.sourceId}>{changeWords(c, unit, currency)}</span>
          ))}
        </section>
      )}
    </div>
  );
}

export function InvestmentsPage() {
  const [range, setRange] = useState<Range>('1Y');
  const { data, profileId, today } = useInvestments(range);
  const [filter, setFilter] = useState<AssetType | null>(null);
  const [sort, setSort] = useState<Sort>('value');
  const [picked, setPicked] = useState<string | null>(null);
  const go = useNavStore((s) => s.go);

  const rows = useMemo(() => {
    if (!data) return [];
    const list = data.inv.holdings.filter((h) => !filter || h.assetType === filter);
    if (sort === 'value' || (sort === 'today' && !data.inv.pricedOn)) return list;
    const by = (h: CombinedHolding) => (sort === 'today' ? (h.changeCents ?? -Infinity) : h.costCents == null ? -Infinity : h.valueCents - h.costCents);
    return [...list].sort((a, b) => by(b) - by(a));
  }, [data, filter, sort]);

  const pickedRow = data?.inv.holdings.find((h) => h.key === picked);
  const detail = picked ? (
    <HoldingPage key={picked} holdingKey={picked} profileId={profileId} today={today} />
  ) : (
    <p className="m-0 px-8 py-8 text-[13px]" style={{ color: 'var(--muted)' }}>
      Pick a holding to see its price over time, which accounts hold it, and what changed since your last file.
    </p>
  );

  return (
    <SplitPage
      title="Investments"
      list={
        data &&
        (data.inv.accounts === 0 ? (
          <div className="flex flex-col items-start gap-3 px-8 py-8 text-[13px]">
            <p className="m-0">Import a positions file from your brokerage or exchange to see everything you hold in one place.</p>
            <p className="m-0" style={{ color: 'var(--muted)' }}>
              Fidelity, Schwab, Vanguard, E*TRADE and Merrill holdings CSVs, Robinhood statements, Kraken balances, Coinbase history, or any OFX/QFX download.
            </p>
            <Button variant="primary" onClick={() => go('import')}>
              Import
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-7 px-8 py-8">
            <TotalCard inv={data.inv} history={data.history} sinceFirst={data.sinceFirst} range={range} onRange={setRange} />
            <Movers inv={data.inv} onPick={setPicked} />
            <Accounts inv={data.inv} />
            <Allocation inv={data.inv} filter={filter} onFilter={setFilter} />
            <section aria-label="Holdings list" className="flex flex-col gap-2">
              <SectionHead
                title={filter ? TYPE_LABEL[filter] : 'Holdings'}
                right={
                  <div className="flex items-center gap-3">
                    {filter && (
                      <button type="button" className="text-[12px] font-medium" style={{ color: 'var(--accent)' }} onClick={() => setFilter(null)}>
                        Show all
                      </button>
                    )}
                    <Segmented aria-label="Sort" options={data.inv.pricedOn ? SORTS : SORTS.filter((o) => o.id !== 'today')} value={data.inv.pricedOn || sort !== 'today' ? sort : 'value'} onChange={setSort} />
                  </div>
                }
              />
              <HoldingsList inv={data.inv} rows={rows} picked={picked} onPick={setPicked} />
            </section>
          </div>
        ))
      }
      detailTitle={picked ? (pickedRow ? nameOf(pickedRow) : picked) : ''}
      detail={detail}
    />
  );
}
