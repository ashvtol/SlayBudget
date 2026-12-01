import { useState } from 'react';
import { formatMoney, formatWholeMoney as whole } from '@/lib/format';
import { dayHeat, stackHeights, type Outlook } from './recurring-outlook';

/** "Tue, Dec 1". */
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};

/** Recurrings' next 30 days: a block for each bill due on each day (stacked, sized by amount after credits), the totals due, a month
 *  and a year, and one fixed-height line under the bars: the hovered or focused day, else the clicked one, else the next
 *  bill due. Only its text changes, so nothing on the page moves as the pointer crosses the bars. */
export function RecurringOutlookStrip({ outlook, currency, onOpen }: { outlook: Outlook & { setAsideCents?: number }; currency: string; onOpen: (key: string) => void }) {
  /** The day under the pointer or keyboard focus, and the one clicked (it stays when the pointer leaves). */
  const [hovered, setHovered] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const max = Math.max(1, ...outlook.days.map((d) => d.totalCents));
  const anything = outlook.days.some((d) => d.bills.length > 0);
  const shownIndex = hovered ?? picked;
  const day = shownIndex != null ? outlook.days[shownIndex] : null;
  const next = outlook.days.find((d) => d.bills.length > 0);
  const lineDay = day ?? next;

  return (
    <section aria-label="Next 30 days" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="m-0 whitespace-nowrap text-[14px] font-semibold">Next 30 days</h2>
        <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
          {whole(outlook.dueCents, currency)} due · bills now {whole(outlook.monthCents, currency)} a month · {whole(outlook.yearCents, currency)} a year
          {(outlook.setAsideCents ?? 0) > 0 && ` · ${whole(outlook.setAsideCents!, currency)} set aside each month`}
        </span>
      </div>
      {!anything ? (
        <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>No bills expected in the next 30 days.</p>
      ) : (
        <>
          <div className="flex h-[60px] items-end gap-[3px]">
            {outlook.days.map((d, i) => {
              const label = d.bills.length
                ? `${dayLabel(d.date)}: ${d.bills.map((b) => `${b.name}, ${formatMoney(b.cents, currency)}`).join('; ')}`
                : `${dayLabel(d.date)}: nothing due`;
              return (
                <button
                  key={d.date}
                  type="button"
                  aria-label={label}
                  aria-pressed={picked === i}
                  onClick={() => setPicked(i)}
                  onFocus={() => setHovered(i)}
                  onBlur={() => setHovered(null)}
                  onMouseEnter={() => setHovered(i)}
                  onMouseLeave={() => setHovered(null)}
                  className="flex h-full min-w-0 flex-1 items-end rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1"
                >
                  <span
                    aria-hidden="true"
                    className="flex w-full flex-col-reverse gap-px"
                    // The day shown stands out because the others dim: no box, no tooltip (the line says it).
                    style={{ opacity: shownIndex == null || shownIndex === i ? 1 : 0.4, transition: 'opacity 120ms ease' }}
                  >
                    {d.bills.length === 0 ? (
                      <span className="block h-[3px] w-full rounded-[2px]" style={{ background: 'var(--line)' }} />
                    ) : (
                      // One block per bill, biggest at the bottom, each green to red by its own amount.
                      stackHeights(d.bills.map((b) => b.cents), max).map((h, n) => (
                        <span
                          key={d.bills[n].key}
                          data-part="segment"
                          data-bill={d.bills[n].key}
                          className="block w-full rounded-[2px]"
                          style={{ height: h, background: dayHeat(d.bills[n].cents, max) }}
                        />
                      ))
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex justify-between text-[11px]" style={{ color: 'var(--muted)' }}>
            <span>{dayLabel(outlook.days[0].date)}</span>
            <span>{dayLabel(outlook.days[outlook.days.length - 1].date)}</span>
          </div>
          {/* Always here and always one line high: only its words change. Not announced on every hover (each day's
              button already says its bills). */}
          <div role="group" aria-label="Day details" className="flex h-[24px] min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[12px]">
            {lineDay && (
              <>
                <span style={{ color: 'var(--muted)' }}>
                  {!day && 'Next: '}
                  {dayLabel(lineDay.date)}
                  {' · '}
                </span>
                {lineDay.bills.length === 0 ? (
                  <span style={{ color: 'var(--muted)' }}>Nothing due</span>
                ) : (
                  lineDay.bills.map((b, n) => (
                    <span key={b.key} className="flex shrink-0 items-center gap-1.5">
                      {n > 0 && <span style={{ color: 'var(--muted)' }}>·</span>}
                      <button type="button" aria-label={`Open ${b.name}`} onClick={() => onOpen(b.key)} className="rounded px-1 hover:bg-[var(--hover)]">
                        {b.name} <span className="tabular-nums">{formatMoney(b.cents, currency)}</span>
                      </button>
                    </span>
                  ))
                )}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
