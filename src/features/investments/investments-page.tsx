import { useEffect, useMemo, useState } from 'react';
import { useScreen } from '@/app/shell/screen';
import { SplitPage } from '@/app/shell/page';
import { Button } from '@/components/button';
import { Money } from '@/components/money';
import { SegmentedControl } from '@/components/segmented-control';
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
import { addDays, changeWords, percent, RANGES, rangeWords, share, shortDay, span, TYPE_COLOR, TYPE_LABEL, units, type Range } from './investments-model';

type Sort = 'value' | 'today' | 'gain';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'value', label: 'Value' },
  { id: 'today', label: 'Today' },
  { id: 'gain', label: 'Gain' },
];

const price = (micros: number | null, currency: string) =>
  micros == null ? '' : new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(micros / 1_000_000);
const unitOf = (h: CombinedHolding) => (h.assetType === 'crypto' ? h.symbol : 'shares');
/** Gain since cost, summed only when every account knows the cost. */
function gainOf(h: CombinedHolding, currency: string): { words: string; tone: string; note?: string } | null {
  if (h.assetType === 'cash') return null;
  if (h.costCents != null) return gainWords(h.valueCents, h.costCents, currency);
  if (h.costUnknown === h.accounts.length) return { words: 'No cost basis', tone: 'muted' };
  return { words: '—', tone: 'muted', note: `Cost unknown in ${h.costUnknown === 1 ? '1 account' : `${h.costUnknown} accounts`}` };
}
const nameOf = (h: CombinedHolding) => (h.key === 'cash' ? 'Cash' : h.symbol || h.description);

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

/** The total, the day's change or where values come from, and the chart over a range. */
function TotalCard({ inv, history, sinceFirst, range, onRange }: { inv: Investments; history: InvestmentsPoint[]; sinceFirst: boolean; range: Range; onRange: (r: Range) => void }) {
  const { enabled, loaded, load, setEnabled } = usePriceStore();
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  const currency = displayCurrency();
  const change = inv.dayChangeCents;
  const base = change == null ? 0 : inv.totalCents - change;
  let status: React.ReactNode;
  if (inv.pricedOn) {
    status = (
      <span style={{ color: 'var(--muted)' }}>
        {change != null && (
          <>
            <Money cents={change} sign="always" decimals={false} tone={change >= 0 ? 'pos' : 'default'} className="text-inherit" />
            {base > 0 ? ` · ${percent(Math.trunc((change * 10_000) / base), true)}` : ''}
            {' today · '}
          </>
        )}
        {`Prices from ${shortDay(inv.pricedOn)} close`}
      </span>
    );
  } else if (enabled) {
    status = <span style={{ color: 'var(--muted)' }}>Daily prices are on. The first ones arrive in a minute or so.</span>;
  } else {
    status = (
      <span className="flex items-center justify-between gap-4">
        <span className="flex flex-col gap-0.5">
          <span>{`Values from your files${inv.asOf ? ` · latest ${shortDay(inv.asOf)}` : ''}`}</span>
          <span style={{ color: 'var(--muted)' }}>{PRICES_WHAT_IS_SENT}</span>
        </span>
        {loaded && (
          <Button variant="primary" onClick={() => void setEnabled(true)}>
            Get daily prices
          </Button>
        )}
      </span>
    );
  }
  const first = history[0]?.cents ?? 0;
  const last = history[history.length - 1]?.cents ?? 0;
  return (
    <section aria-label="Investments total" className="flex flex-col gap-3 rounded-[10px] border px-6 py-5" style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="label-caps" style={{ color: 'var(--muted)' }}>
            Investments
          </div>
          <div className="text-[26px] font-semibold">
            <Money cents={inv.totalCents} sign="negative" decimals={false} />
          </div>
        </div>
      </div>
      <div className="text-[12px]">{status}</div>
      <div className="flex justify-end">
        <SegmentedControl aria-label="Range" options={RANGES} value={range} onChange={onRange} />
      </div>
      <LineChart label="Investments over time" points={history} />
      <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
        {rangeWords(first, last, sinceFirst ? 'All' : range, currency)}
      </div>
    </section>
  );
}

/** One bar split by type, and its legend; a slice filters the holdings. */
function Allocation({ inv, filter, onFilter }: { inv: Investments; filter: AssetType | null; onFilter: (t: AssetType | null) => void }) {
  const positive = inv.allocation.filter((s) => s.valueCents > 0);
  return (
    <section aria-label="Allocation" className="flex flex-col gap-3">
      <h2 className="m-0 text-[14px] font-semibold">Allocation</h2>
      <div className="flex h-[10px] w-full overflow-hidden rounded-full" style={{ background: 'var(--track)' }} aria-hidden="true">
        {positive.map((s) => (
          <span key={s.assetType} style={{ width: `${s.shareBp / 100}%`, background: TYPE_COLOR[s.assetType], opacity: filter && filter !== s.assetType ? 0.35 : 1 }} />
        ))}
      </div>
      <div className="flex flex-col">
        {inv.allocation.map((s) => (
          <button
            key={s.assetType}
            type="button"
            aria-pressed={filter === s.assetType}
            onClick={() => onFilter(filter === s.assetType ? null : s.assetType)}
            className="flex items-center gap-3 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-[var(--hover)]"
            style={{ background: filter === s.assetType ? 'var(--hover)' : undefined }}
          >
            <span className="h-[10px] w-[10px] shrink-0 rounded-[3px]" style={{ background: TYPE_COLOR[s.assetType] }} />
            <span className="flex-1">{TYPE_LABEL[s.assetType]}</span>
            <span className="w-[110px] text-right">
              <Money cents={s.valueCents} sign="negative" decimals={false} />
            </span>
            <span className="w-[64px] text-right text-[12px]" style={{ color: 'var(--muted)' }}>
              {s.valueCents < 0 ? 'negative' : share(s.shareBp)}
            </span>
          </button>
        ))}
      </div>
      {inv.allocation.some((s) => s.assetType === 'stocks_etfs') && (
        <p className="m-0 px-2 text-[12px]" style={{ color: 'var(--muted)' }}>
          Turn on daily prices to tell stocks from ETFs.
        </p>
      )}
    </section>
  );
}

function Movers({ inv, onPick }: { inv: Investments; onPick: (key: string) => void }) {
  if (!inv.gainers.length && !inv.losers.length) return null;
  const col = (label: string, list: Investments['gainers']) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="label-caps px-2" style={{ color: 'var(--muted)', fontSize: 10 }}>
        {label}
      </div>
      {list.map((m) => (
        <button key={m.key} type="button" onClick={() => onPick(m.key)} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-[var(--hover)]">
          <span className="truncate">{m.key}</span>
          <span className="tabular-nums" style={{ color: m.changeBp > 0 ? 'var(--pos)' : 'var(--neg)' }}>
            {percent(m.changeBp, true)}
          </span>
        </button>
      ))}
      {!list.length && (
        <span className="px-2 text-[12px]" style={{ color: 'var(--muted)' }}>
          None today
        </span>
      )}
    </div>
  );
  return (
    <section aria-label="Top movers" className="flex flex-col gap-2">
      <h2 className="m-0 text-[14px] font-semibold">Top movers today</h2>
      <div className="flex gap-6">
        {col('Up', inv.gainers)}
        {col('Down', inv.losers)}
      </div>
    </section>
  );
}

function HoldingsTable({ inv, rows, picked, onPick }: { inv: Investments; rows: CombinedHolding[]; picked: string | null; onPick: (key: string) => void }) {
  const currency = displayCurrency();
  const cell = 'px-2 py-1.5 text-right tabular-nums';
  const priced = !!inv.pricedOn;
  return (
    <table aria-label="Holdings" className="w-full border-collapse text-[12px]">
      <thead>
        <tr style={{ color: 'var(--muted)' }}>
          <th className="px-2 py-1 text-left font-medium">Holding</th>
          <th className="px-2 py-1 text-right font-medium">Quantity</th>
          <th className="px-2 py-1 text-right font-medium">Price</th>
          {priced && <th className="px-2 py-1 text-right font-medium">Today</th>}
          <th className="px-2 py-1 text-right font-medium">Value</th>
          <th className="px-2 py-1 text-right font-medium">Gain</th>
          <th className="px-2 py-1 text-right font-medium">Share</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((h) => {
          const gain = gainOf(h, currency);
          return (
            <tr key={h.key} className="border-t" style={{ borderColor: 'var(--line)', background: picked === h.key ? 'var(--hover)' : undefined }}>
              <td className="px-2 py-1.5">
                <button type="button" onClick={() => onPick(h.key)} className="flex min-w-0 flex-col text-left">
                  <span className="font-medium">{nameOf(h)}</span>
                  <span className="truncate" style={{ color: 'var(--muted)' }}>
                    {h.key === 'cash' ? '' : h.description}
                    {h.accounts.length > 1 ? `${h.key === 'cash' ? '' : ' · '}${h.accounts.length} accounts` : ''}
                  </span>
                </button>
              </td>
              <td className={cell}>{units(h.quantityMicros)}</td>
              <td className={cell}>
                <div>{price(h.priceMicros, currency)}</div>
                {h.priceOn && <div style={{ color: 'var(--muted)' }}>{shortDay(h.priceOn)}</div>}
              </td>
              {priced && (
                <td className={cell} style={{ color: h.changeCents == null ? undefined : h.changeCents >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
                  {h.changeCents == null ? '' : <Money cents={h.changeCents} sign="always" className="text-inherit" />}
                </td>
              )}
              <td className={cell}>
                <Money cents={h.valueCents} sign="negative" />
              </td>
              <td className={cell} style={{ color: gain ? `var(--${gain.tone})` : undefined }}>
                {gain?.words.includes(' (') ? (
                  <>
                    <div className="whitespace-nowrap">{gain.words.split(' (')[0]}</div>
                    <div className="whitespace-nowrap">{gain.words.slice(gain.words.indexOf(' (') + 2, -1)}</div>
                  </>
                ) : (
                  <div>{gain?.words ?? ''}</div>
                )}
                {gain?.note && <div style={{ color: 'var(--muted)' }}>{gain.note}</div>}
              </td>
              <td className={cell} style={{ color: 'var(--muted)' }}>
                {inv.totalCents > 0 ? `${((h.valueCents * 100) / inv.totalCents).toFixed(1)}%` : ''}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const PRICE_RANGES: { id: '1M' | '3M' | '1Y' | 'All'; label: string }[] = [
  { id: '1M', label: '1M' },
  { id: '3M', label: '3M' },
  { id: '1Y', label: '1Y' },
  { id: 'All', label: 'All' },
];
const PRICE_BACK = { '1M': 30, '3M': 91, '1Y': 365, All: Infinity } as const;

/** A holding's page: its price over time, each account's part, and what changed since each previous file. */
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
  return (
    <div className="flex flex-col gap-5 px-8 py-6">
      {h && (
        <div className="flex flex-col gap-1">
          <span className="text-[22px] font-semibold">
            <Money cents={h.valueCents} sign="negative" decimals={false} />
          </span>
          {gain && (
            <span className="text-[12px]" style={{ color: `var(--${gain.tone})` }}>
              {gain.note ? `${gain.words} · ${gain.note}` : gain.words}
            </span>
          )}
          <span className="text-[13px]">{h.key === 'cash' ? 'Cash' : h.description}</span>
          <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
            {[h.quantityMicros != null && h.key !== 'cash' ? `${units(h.quantityMicros)} ${unit}` : '', h.priceMicros != null ? `${price(h.priceMicros, currency)}${h.priceOn ? ` (${shortDay(h.priceOn)} close)` : ''}` : '']
              .filter(Boolean)
              .join(' at ')}
          </span>
        </div>
      )}
      {holdingKey !== 'cash' && !holdingKey.startsWith('desc:') && (
        <section aria-label="Price" className="flex flex-col gap-2">
          {enabled && closes.length > 1 ? (
            <>
              <div className="flex justify-end">
                <SegmentedControl aria-label="Price range" options={PRICE_RANGES} value={range} onChange={setRange} />
              </div>
              <LineChart label={`${symbol} price`} points={closes} height={130} />
            </>
          ) : (
            <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
              {enabled ? `No prices for ${symbol} yet.` : 'Turn on daily prices to see this price over time.'}
            </p>
          )}
        </section>
      )}
      {h && (
        <section aria-label="Accounts" className="flex flex-col">
          <h3 className="m-0 mb-1 text-[13px] font-semibold">{h.accounts.length === 1 ? 'Account' : `${h.accounts.length} accounts`}</h3>
          {h.accounts.map((a) => {
            const g = h.assetType === 'cash' ? null : gainWords(a.valueCents, a.costCents, currency);
            return (
              <div key={a.sourceId} className="flex items-start justify-between gap-3 border-t py-2 text-[12px]" style={{ borderColor: 'var(--line)' }}>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[13px]">{a.name}</span>
                  <span style={{ color: 'var(--muted)' }}>
                    {[a.quantityMicros != null && h.key !== 'cash' ? `${units(a.quantityMicros)} ${unit}` : '', `from your ${shortDay(a.asOf)} file`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end">
                  <Money cents={a.valueCents} sign="negative" />
                  {g && <span style={{ color: `var(--${g.tone})` }}>{g.words}</span>}
                </span>
              </div>
            );
          })}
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
            <Allocation inv={data.inv} filter={filter} onFilter={setFilter} />
            <Movers inv={data.inv} onPick={setPicked} />
            <section aria-label="Holdings list" className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-4">
                <h2 className="m-0 text-[14px] font-semibold">{filter ? TYPE_LABEL[filter] : 'Holdings'}</h2>
                <div className="flex items-center gap-3">
                  {filter && (
                    <button type="button" className="text-[12px] font-medium" style={{ color: 'var(--accent)' }} onClick={() => setFilter(null)}>
                      Show all
                    </button>
                  )}
                  <SegmentedControl aria-label="Sort" options={data.inv.pricedOn ? SORTS : SORTS.filter((o) => o.id !== 'today')} value={data.inv.pricedOn || sort !== 'today' ? sort : 'value'} onChange={setSort} />
                </div>
              </div>
              <HoldingsTable inv={data.inv} rows={rows} picked={picked} onPick={setPicked} />
            </section>
          </div>
        ))
      }
      detailTitle={picked ? (pickedRow ? nameOf(pickedRow) : picked) : ''}
      detail={detail}
    />
  );
}
