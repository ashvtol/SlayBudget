// How this month's "left" adds up, once, as the Dashboard and Categories both show it: budgeted, less bills, less what
// was spent outside them; what the bills include; and every bill behind the total, opened from the bills amount.
import { useState } from 'react';
import { Money, moneyParts } from '@/components/money';
import { useCurrencyStore } from '@/features/currency/currency-store';
import { billsLine, dueLabel, spendingSum, type DashboardModel } from './dashboard-model';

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


/** The sum line, what the bills include, and (opened from the bills amount) each bill. */
export function MonthSpendingLines({ month, today }: { month: DashboardModel['month']; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SpendingSum month={month} open={open} onToggle={() => setOpen((o) => !o)} />
      <BillsLine month={month} today={today} />
      {open && month.billsCents > 0 && <BillsBreakdown month={month} today={today} />}
    </>
  );
}
