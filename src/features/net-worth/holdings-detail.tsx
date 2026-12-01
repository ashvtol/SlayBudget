import { useEffect, useState } from 'react';
import { formatCurrency } from '@/lib/format';
import { Money } from '@/components/money';
import { displayCurrency } from '@/features/currency/currency-store';
import { ipc } from '@/lib/ipc';
import type { Priced } from '@/lib/prices';
import { usePriceStore } from '@/features/prices/price-store';
import { gainWords } from './net-worth-model';

const LONG = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => `${LONG[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;
/** Millionths as a plain number: 10500000 → "10.5". */
const units = (micros: number | null) => (micros == null ? '' : String(micros / 1_000_000));
const price = (micros: number | null, currency: string) =>
  micros == null ? '' : formatCurrency(micros / 1_000_000, currency, { minimumFractionDigits: 2, maximumFractionDigits: 4 }, 'en-US');

const short = (d: string) => `${LONG[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** An investment account's holdings on its latest snapshot, at daily prices when they're on: what each is worth, its
 *  price and the price's date, the day's change, its gain over cost and its share. */
export function HoldingsDetail({ sourceId, today }: { sourceId: number; today: string }) {
  const [snap, setSnap] = useState<Priced | null | undefined>(undefined);
  const version = usePriceStore((s) => s.version);
  useEffect(() => {
    let live = true;
    void ipc()
      .pricedHoldings(sourceId, today)
      .then((v) => {
        if (live) setSnap(v && !v.opening ? v : null);
      });
    return () => {
      live = false;
    };
  }, [sourceId, today, version]);
  const currency = displayCurrency();
  if (snap === undefined) return null;
  if (snap === null)
    return (
      <p className="m-0 px-8 py-8 text-[13px]" style={{ color: 'var(--muted)' }}>
        Import a positions file or a statement to see what this account holds.
      </p>
    );
  const rows = [...snap.holdings].sort((a, b) => Number(a.kind === 'cash') - Number(b.kind === 'cash') || b.valueCents - a.valueCents);
  const cell = 'px-2 py-1.5 text-right tabular-nums';
  return (
    <div className="flex flex-col gap-3 px-8 py-6">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px]" style={{ color: 'var(--muted)' }}>
          {snap.pricedOn ? `Shares from ${day(snap.asOf)} · prices from ${short(snap.pricedOn)} close` : `Holdings on ${day(snap.asOf)}`}
        </span>
        <span className="text-[17px] font-semibold">
          <Money cents={snap.totalCents} decimals={false} />
        </span>
      </div>
      <table aria-label="Holdings" className="w-full border-collapse text-[12px]">
        <thead>
          <tr style={{ color: 'var(--muted)' }}>
            <th className="px-2 py-1 text-left font-medium">Holding</th>
            <th className="px-2 py-1 text-right font-medium">Quantity</th>
            <th className="px-2 py-1 text-right font-medium">Price</th>
            {snap.pricedOn && <th className="px-2 py-1 text-right font-medium">Today</th>}
            <th className="px-2 py-1 text-right font-medium">Value</th>
            <th className="px-2 py-1 text-right font-medium">Gain</th>
            <th className="px-2 py-1 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((h, i) => {
            const gain = h.kind === 'cash' ? null : gainWords(h.valueCents, h.costCents, currency);
            return (
              <tr key={`${h.symbol}-${i}`} className="border-t" style={{ borderColor: 'var(--line)' }}>
                <td className="px-2 py-1.5">
                  <div>{h.kind === 'cash' ? 'Cash' : h.description}</div>
                  <div style={{ color: 'var(--muted)' }}>{h.kind === 'cash' ? h.description : h.symbol}</div>
                </td>
                <td className={cell}>{units(h.quantityMicros)}</td>
                <td className={cell}>
                  <div>{price(h.priceMicros, currency)}</div>
                  {h.priceOn && <div style={{ color: 'var(--muted)' }}>{short(h.priceOn)}</div>}
                </td>
                {snap.pricedOn && (
                  <td className={cell} style={{ color: h.changeCents == null ? undefined : h.changeCents >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
                    {h.changeCents == null ? '' : <Money cents={h.changeCents} sign="always" className="text-inherit" />}
                  </td>
                )}
                <td className={cell}>
                  <Money cents={h.valueCents} sign="negative" />
                </td>
                <td className={cell} style={{ color: gain ? `var(--${gain.tone === 'muted' ? 'muted' : gain.tone})` : undefined }}>
                  {gain?.words ?? ''}
                </td>
                <td className={cell} style={{ color: 'var(--muted)' }}>
                  {snap.totalCents > 0 ? `${((h.valueCents * 100) / snap.totalCents).toFixed(1)}%` : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {snap.unpriced.map((s) => (
        <p key={s} className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>{`No price for ${s}; using your file's value`}</p>
      ))}
    </div>
  );
}
