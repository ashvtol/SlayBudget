import { formatWholeMoney } from '@/lib/format';
import { displayCurrency } from '@/features/currency/currency-store';
import { useMeasuredWidth } from './bar-chart';
import { valueScale } from './geometry';

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => `${SHORT[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;
const LEFT = 52;
const PAD = 8;

/** One amount over time as a line (net worth): money on the left with dotted gridlines, the first and last day below,
 *  and every value in a table for VoiceOver. */
export function LineChart({ points, label, width, height = 150 }: { points: { on: string; cents: number }[]; label: string; width?: number; height?: number }) {
  const [ref, w] = useMeasuredWidth(width);
  const plotW = Math.max(0, w - LEFT - PAD);
  const plotH = Math.max(0, height - PAD - 22);
  const scale = valueScale(points.map((p) => p.cents), plotH);
  const x = (i: number) => LEFT + (points.length > 1 ? (i / (points.length - 1)) * plotW : plotW / 2);
  const y = (c: number) => PAD + scale.y(c);
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.cents).toFixed(1)}`).join(' ');
  const currency = displayCurrency();
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={w} height={height} className="block overflow-visible">
        {scale.ticks.map((t) => (
          <g key={t.value}>
            <line x1={LEFT} x2={LEFT + plotW} y1={PAD + t.y} y2={PAD + t.y} stroke="var(--line)" strokeDasharray="2 4" />
            <text x={LEFT - 8} y={PAD + t.y + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
              {t.label}
            </text>
          </g>
        ))}
        {points.length > 1 && <path data-part="line" d={d} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
        {points.length === 1 && <path data-part="line" d={d} fill="none" />}
        {points.length > 0 && <circle data-part="dot" cx={x(points.length - 1)} cy={y(points[points.length - 1].cents)} r={4} fill="var(--accent)" />}
        {points.length > 0 && (
          <>
            <text x={LEFT} y={height - 4} fontSize={11} fill="var(--muted)">
              {day(points[0].on)}
            </text>
            <text x={LEFT + plotW} y={height - 4} textAnchor="end" fontSize={11} fill="var(--muted)">
              {day(points[points.length - 1].on)}
            </text>
          </>
        )}
      </svg>
      <table aria-label={`${label}: values`} className="sr-only">
        <thead>
          <tr>
            <th>Day</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.on}>
              <td>{day(p.on)}</td>
              <td>{(p.cents < 0 ? '-' : '') + formatWholeMoney(p.cents, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
