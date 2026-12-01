import { useState } from 'react';
import { CategoryIcon } from '@/components/category-icon';
import { Page } from '@/app/shell/page';
import { Card } from '@/components/card';
import { Money, moneyParts } from '@/components/money';
import { useCurrencyStore } from '@/features/currency/currency-store';
import { DeltaBadge, percentChange } from '@/components/delta-badge';
import { PaceLine } from '@/features/charts/svg/pace-line';
import { useAnalyticsStore } from './analytics-store';
import { TransactionRow } from '@/features/transactions/transaction-row';
import { cleanMerchant } from '@/lib/merchant';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import { useNavStore } from '@/lib/stores/nav-store';
import type { Recurring } from '@/lib/types';
import { billsLine, dueLabel, spendingSum, type DashboardModel, type TopGroup } from './dashboard-model';
import { useDashboardData, type DashboardData } from './use-dashboard-data';
import { CategoryLine } from './category-line';
import { DashboardTips } from '@/features/habits/dashboard-tips';
import { openTarget } from '@/features/notifications/route';

export function DashboardPage() {
  const data = useDashboardData();
  const go = useNavStore((s) => s.go);

  return (
    <Page title="Dashboard">
      {data && (
        <div className="grid grid-cols-2 items-start gap-8">
          <div className="flex flex-col gap-8">
            <MonthlySpending month={data.model.month} onLink={() => go('transactions')} />
            <ToReview data={data} onLink={() => go('transactions')} />
            <NetThisMonth net={data.model.net} onLink={() => go('cashflow')} />
            <NextTwoWeeks upcoming={data.model.upcoming} categoriesById={data.categoriesById} onLink={() => go('recurring')} />
          </div>
          <div className="flex flex-col gap-8">
            <DashboardTips />
            <TopCategories groups={data.model.topCategories} onLink={() => go('categories')} />
          </div>
        </div>
      )}
    </Page>
  );
}

/** Why the bills figure is what it is, when bills that aren't monthly are spread over the year. */
function BillsLine({ month, today }: { month: DashboardModel['month']; today: string }) {
  const currency = useCurrencyStore((s) => s.displayCurrency);
  const fmt = (cents: number) => {
    const { symbol, number } = moneyParts(cents, currency, { decimals: false });
    return `${symbol}${number}`;
  };
  const line = billsLine(month.setAside, today, fmt);
  if (!line) return null;
  return (
    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--muted)' }}>
      {line}
    </div>
  );
}

/** How "left" adds up, once: budgeted, less bills, less what was spent outside them. */
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (d: string) => `${SHORT[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** How "left" adds up, once: budgeted, less bills, less what was spent outside them. The bills open their breakdown. */
function SpendingSum({ month, open, onToggle }: { month: DashboardModel['month']; open: boolean; onToggle: () => void }) {
  const currency = useCurrencyStore((s) => s.displayCurrency);
  const fmt = (cents: number) => {
    const { symbol, number } = moneyParts(cents, currency, { decimals: false });
    return `${cents < 0 ? '-' : ''}${symbol}${number}`;
  };
  const text = spendingSum(month, fmt);
  const bills = `${fmt(month.billsCents)} bills`;
  const at = month.billsCents > 0 ? text.indexOf(bills) : -1;
  return (
    <div className="mt-0.5 text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>
      {at < 0 ? (
        text
      ) : (
        <>
          {text.slice(0, at)}
          <button
            type="button"
            aria-expanded={open}
            aria-controls="bills-this-month"
            onClick={onToggle}
            className="underline decoration-dotted underline-offset-2 hover:text-[var(--text)]"
            style={{ color: open ? 'var(--text)' : 'inherit' }}
          >
            {bills}
          </button>
          {text.slice(at + bills.length)}
        </>
      )}
    </div>
  );
}

/** Each bill behind this month's bills total, one line each, in three groups with their subtotals: paid, still due,
 *  and set aside for bills that aren't monthly. */
function BillsBreakdown({ month, today }: { month: DashboardModel['month']; today: string }) {
  type Row = { key: string; name: string; when: string; cents: number };
  const groups: { label: string; rows: Row[] }[] = [
    { label: 'Paid', rows: month.paidBills.map((b) => ({ key: `p${b.name}${b.on}`, name: b.name, when: dayLabel(b.on), cents: b.cents })) },
    { label: 'Still due', rows: month.dueBills.map((b) => ({ key: `d${b.name}${b.on}`, name: b.name, when: dayLabel(b.on), cents: b.cents })) },
    {
      label: 'Set aside',
      rows: month.setAside.map((i) => ({ key: `s${i.name}`, name: i.name, when: `due ${dueLabel(i.due, today)}${i.catchUpCents > 0 ? ', came early' : ''}`, cents: i.cents + i.catchUpCents })),
    },
  ].filter((g) => g.rows.length > 0);
  return (
    <section id="bills-this-month" aria-label="Bills this month" className="mt-3 flex flex-col gap-2 rounded-[8px] border px-3 py-2.5 text-left text-[12px]" style={{ borderColor: 'var(--line)' }}>
      {groups.map((g) => (
        <div key={g.label} role="group" aria-label={g.label} className="flex flex-col">
          <div className="label-caps flex justify-between pb-0.5" style={{ color: 'var(--muted)', fontSize: 10 }}>
            <span>{g.label}</span>
            <Money cents={g.rows.reduce((t, r) => t + r.cents, 0)} decimals={false} tone="muted" />
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.rows.map((r) => (
              <li key={r.key} className="grid grid-cols-[1fr_auto_72px] items-baseline gap-3 py-[3px]">
                <span className="truncate" style={{ color: 'var(--text)' }}>
                  {r.name}
                </span>
                <span style={{ color: 'var(--muted)' }}>{r.when}</span>
                <span className="text-right">
                  <Money cents={r.cents} decimals={false} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="flex justify-between border-t pt-1.5 font-semibold" style={{ borderColor: 'var(--line)' }}>
        <span>Total</span>
        <Money cents={month.billsCents} decimals={false} />
      </div>
    </section>
  );
}

function MonthlySpending({ month, onLink }: { month: DashboardModel['month']; onLink: () => void }) {
  const today = useAnalyticsStore((s) => s.today);
  const [billsOpen, setBillsOpen] = useState(false);
  const over = month.freeLeftCents < 0;
  const budgeted = month.budgetCents > 0;
  return (
    <Card title="Monthly spending" linkLabel="Transactions" onLink={onLink}>
      <div className="text-center">
        {budgeted ? (
          <>
            <div className="text-[18px] font-semibold">
              <Money cents={Math.abs(month.freeLeftCents)} decimals={false} tone={over ? 'neg' : 'default'} /> {over ? 'over' : 'left'}
            </div>
            <SpendingSum month={month} open={billsOpen} onToggle={() => setBillsOpen((o) => !o)} />
            <BillsLine month={month} today={today} />
            {billsOpen && month.billsCents > 0 && <BillsBreakdown month={month} today={today} />}
          </>
        ) : (
          <>
            {/* Without a budget there is nothing to be over: show what was spent. */}
            <div className="text-[18px] font-semibold">
              <Money cents={month.spentCents} decimals={false} /> spent
            </div>
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>No budget set · add budgets in Categories</div>
          </>
        )}
      </div>
      <div className="mt-2">
        <PaceLine daily={month.daily} daysInMonth={month.daysInMonth} budgetCents={month.freeBudgetCents} month={month.firstDay.slice(0, 7)} firstDay={month.firstDay} height={170} />
      </div>
    </Card>
  );
}

function ToReview({ data, onLink }: { data: DashboardData; onLink: () => void }) {
  const focusById = useTransactionsStore((s) => s.focusById);
  const go = useNavStore((s) => s.go);
  return (
    <Card title="Transactions to review" linkLabel="View all" onLink={onLink} padded={false}>
      <div className="pb-3" role="grid" aria-label="Transactions to review">
        {data.toReview.length === 0 ? (
          <p className="m-0 px-5 pb-2 text-[13px]" style={{ color: 'var(--muted)' }}>All caught up.</p>
        ) : (
          data.toReview.map((t) => (
            <TransactionRow
              key={t.id}
              tx={t}
              category={t.categoryId != null ? data.categoriesById[t.categoryId] : undefined}
              source={data.sourcesById[t.sourceId]}
              selected={false}
              active={false}
              selectable={false}
              onToggleSelect={() => {}}
              onOpen={() => {
                go('transactions');
                void focusById(t.id);
              }}
              onPickCategory={() => {
                go('transactions');
                void focusById(t.id);
              }}
            />
          ))
        )}
        {data.suggestedCount > 0 && <SuggestedRow count={data.suggestedCount} />}
        {data.otherCount > 0 && <OtherRow count={data.otherCount} />}
      </div>
    </Card>
  );
}

/** "N suggested categories · Check": opens Transactions filtered to them. */
function SuggestedRow({ count }: { count: number }) {
  return (
    <div className="mx-5 mt-2 flex items-center justify-between border-t pt-3 text-[12px]" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
      <span>
        {count.toLocaleString()} suggested {count === 1 ? 'category' : 'categories'}
      </span>
      <button type="button" aria-label="Check suggested categories" onClick={() => void openTarget({ kind: 'transactions', filter: 'suggested' })} className="font-semibold" style={{ color: 'var(--accent)' }}>
        Check
      </button>
    </div>
  );
}

/** "N in Other · Clean up": opens Categories with Clean up Other. */
function OtherRow({ count }: { count: number }) {
  const openCleanUpOther = useNavStore((s) => s.openCleanUpOther);
  return (
    <div className="mx-5 mt-2 flex items-center justify-between border-t pt-3 text-[12px]" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
      <span>{count.toLocaleString()} in Other</span>
      <button type="button" aria-label="Clean up Other" onClick={openCleanUpOther} className="font-semibold" style={{ color: 'var(--accent)' }}>
        Clean up
      </button>
    </div>
  );
}

function NetThisMonth({ net, onLink }: { net: DashboardModel['net']; onLink: () => void }) {
  const total = net.incomeCents + net.spendCents;
  const incomeShare = total > 0 ? (net.incomeCents / total) * 100 : 0;
  return (
    <Card title="Net this month" linkLabel="Cash flow" onLink={onLink}>
      <div className="text-[22px] font-semibold">
        <Money cents={net.netCents} sign="negative" tone={net.netCents < 0 ? 'neg' : 'default'} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--muted)' }}>
        <DeltaBadge pct={percentChange(net.netCents, net.previousNetCents)} />
        <span>
          vs <Money cents={net.previousNetCents} sign="negative" className="font-semibold" /> in {net.previousLabel}
        </span>
      </div>
      <div className="mt-5 flex h-[6px] overflow-hidden rounded-full" style={{ background: 'var(--track)' }} aria-hidden="true">
        <div style={{ width: `${incomeShare}%`, background: 'var(--income)' }} />
        <div style={{ width: `${100 - incomeShare}%`, background: total > 0 ? 'var(--spend)' : 'transparent', opacity: 0.6 }} />
      </div>
      <div className="mt-4 flex gap-8 text-[12px]">
        <div>
          <div style={{ color: 'var(--muted)' }}>Income</div>
          <div className="mt-1 flex items-center gap-1.5 font-semibold">
            <span className="h-[6px] w-[6px] rounded-full" style={{ background: 'var(--income)' }} />
            <Money cents={net.incomeCents} tone="pos" />
          </div>
        </div>
        <div>
          <div style={{ color: 'var(--muted)' }}>Spend</div>
          <div className="mt-1 flex items-center gap-1.5 font-semibold">
            <span className="h-[6px] w-[6px] rounded-full" style={{ background: 'var(--spend)' }} />
            <Money cents={net.spendCents} />
          </div>
        </div>
      </div>
    </Card>
  );
}

function TopCategories({ groups, onLink }: { groups: TopGroup[]; onLink: () => void }) {
  const [open, setOpen] = useState<Record<number, boolean>>({});
  return (
    <Card title="Top categories" linkLabel="View all" onLink={onLink}>
      {groups.length === 0 ? (
        <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>No spending yet this month.</p>
      ) : (
        <div role="table" aria-label="Top categories" className="flex flex-col">
          {groups.map((g) => {
            const isOpen = open[g.group.id] ?? true;
            const single = g.children.length === 1 && g.children[0].category.name === g.group.name;
            return (
              <div key={g.group.id} role="rowgroup">
                <CategoryLine
                  depth={0}
                  name={g.group.name}
                  emoji={g.group.emoji}
                  color={g.group.color}
                  badge={single ? undefined : g.children.length}
                  spentCents={g.spentCents}
                  budgetCents={g.budgetCents}
                  toggle={single ? undefined : () => setOpen({ ...open, [g.group.id]: !isOpen })}
                  open={isOpen}
                />
                {!single && isOpen &&
                  g.children.map((c) => (
                    <CategoryLine
                      key={c.category.id}
                      depth={1}
                      name={c.category.name}
                      emoji={c.category.emoji}
                      color={c.category.color ?? g.group.color}
                      spentCents={c.spentCents}
                      budgetCents={c.budgetCents}
                    />
                  ))}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function NextTwoWeeks({ upcoming, categoriesById, onLink }: { upcoming: Recurring[]; categoriesById: DashboardData['categoriesById']; onLink: () => void }) {
  return (
    <Card title="Next two weeks" linkLabel="Recurrings" onLink={onLink}>
      {upcoming.length === 0 ? (
        <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>Nothing due in the next two weeks.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {upcoming.map((r) => {
            const [, m, d] = r.nextDate.split('-').map(Number);
            const cat = r.categoryId != null ? categoriesById[r.categoryId] : undefined;
            return (
              <li key={`${r.merchant}-${r.nextDate}`} className="flex h-[24px] items-center gap-3 text-[13px]">
                <span className="w-[52px] shrink-0" style={{ color: 'var(--muted)' }}>{SHORT_MONTHS[m - 1]} {d}</span>
                <CategoryIcon emoji={cat?.emoji} color={cat?.color} className="w-4" />
                <span className="min-w-0 flex-1 truncate">{cleanMerchant(r.merchant)}</span>
                <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{r.cadence[0].toUpperCase() + r.cadence.slice(1)}</span>
                <Money cents={Math.abs(r.typicalAmountCents)} className="w-[72px] text-right font-semibold" />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
