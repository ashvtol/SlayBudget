// Insights' Flow view: one source on the left (income, or a group's spending) flowing into what it went on, each a
// ribbon as thick as its amount, with names and amounts on the right. Pointing at a ribbon or a name shows it in a
// fixed caption line above (nothing moves); a group's name opens its categories.

import { useEffect, useId, useState } from 'react';
import { formatWholeMoney } from '@/lib/format';
import { displayCurrency } from '@/features/currency/currency-store';
import type { IncomeFlow } from '@/features/analytics/income-flow';
import { useMeasuredWidth } from './bar-chart';
import { prefersReducedMotion } from '../tokens';

/** How long the fan-out takes to play in. */
const PLAY_MS = 600;
/** The names fade in (once) as the ribbons reach them, not after: at this much of the eased wipe, about 0.2 s in. */
const NAMES_AT = 0.7;

const LABELS = 240;
const BAR = 14;
/** Space between the blocks on the right: wide, so the flow fans out from the narrow source. */
const GAP = 12;
/** The source bar on the left is this share of the height, centered: the flow fans out from it. */
const SOURCE_SHARE = 0.5;
const LINE = 18;

export function IncomeFlowChart({
  label,
  sourceName,
  flow,
  height = 340,
  onOpen,
}: {
  /** The accessible name ("Where your income went"). */
  label: string;
  /** The left side's name ("Income", or the group's). */
  sourceName: string;
  flow: IncomeFlow;
  height?: number;
  /** Open an item (a group's categories); absent for items that don't open. */
  onOpen?: (key: string) => void;
}) {
  const [ref, w] = useMeasuredWidth();
  const [hover, setHover] = useState<string | null>(null);
  // The fan-out plays in once (the parent remounts it for a new range or group): the source bar fades in, a wipe
  // reveals the ribbons from left to right, and the names show as it reaches them. Reduce motion: all at once.
  const [play, setPlay] = useState(() => (prefersReducedMotion() ? 1 : 0));
  useEffect(() => {
    if (prefersReducedMotion()) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / PLAY_MS);
      setPlay(1 - (1 - k) ** 3);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  const clipId = `flow-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  const currency = displayCurrency();
  const money = (c: number) => formatWholeMoney(c, currency);
  const total = flow.incomeCents + flow.fromSavingsCents;
  const top = LINE + 6;
  const plotH = Math.max(40, height - top);
  const nodeX = Math.max(BAR + 80, w - LABELS);
  // Right side: each item a block as tall as its share, with a gap between.
  const usable = Math.max(10, plotH - GAP * Math.max(0, flow.outs.length - 1));
  const scale = total > 0 ? usable / total : 0;
  const nodes: (IncomeFlow['outs'][number] & { y: number; h: number })[] = [];
  for (let i = 0, y = top; i < flow.outs.length; i++) {
    const h = Math.max(3, flow.outs[i].cents * scale);
    nodes.push({ ...flow.outs[i], y, h });
    y += h + GAP;
  }
  // Left side: one narrow bar, centered, cut in the same order so each ribbon leaves from its own slice and fans
  // out to its wider, spaced-out block on the right.
  const leftH = plotH * SOURCE_SHARE;
  const leftTop = top + (plotH - leftH) / 2;
  const ribbons: ((typeof nodes)[number] & { ly: number; lh: number })[] = [];
  let leftBottom = leftTop;
  for (const n of nodes) {
    const lh = total > 0 ? (n.cents / total) * leftH : 0;
    ribbons.push({ ...n, ly: leftBottom, lh });
    leftBottom += lh;
  }
  const savingsH = total > 0 ? (leftH * flow.fromSavingsCents) / total : 0;
  const x0 = 8 + BAR;
  const x1 = nodeX;
  // Control points well in from each end: an S-curve that fans out rather than a near-straight band.
  const c0 = x0 + (x1 - x0) * 0.55;
  const c1 = x1 - (x1 - x0) * 0.55;
  // Labels on the right, centered on their block, never on top of each other.
  const labels: ((typeof nodes)[number] & { cy: number })[] = [];
  for (const n of nodes) {
    const prev = labels.length ? labels[labels.length - 1].cy : -Infinity;
    labels.push({ ...n, cy: Math.max(n.y + n.h / 2, prev + LINE) });
  }
  const hovered = nodes.find((n) => n.key === hover);
  const caption = hovered
    ? `${hovered.name} · ${money(hovered.cents)}${flow.incomeCents > 0 ? ` · ${Math.round((hovered.cents * 100) / flow.incomeCents)}% of ${sourceName.toLowerCase()}` : ''}`
    : `${sourceName} ${money(flow.incomeCents)}${flow.fromSavingsCents > 0 ? ` · ${money(flow.fromSavingsCents)} from savings` : ''}`;

  return (
    <div ref={ref} role="group" aria-label={label} className="relative" style={{ height }} onPointerLeave={() => setHover(null)}>
      <div className="absolute left-0 top-0 text-[12px] font-semibold" style={{ lineHeight: `${LINE}px` }}>
        {caption}
      </div>
      <svg aria-hidden="true" width={w} height={height} className="block">
        <defs>
          <clipPath id={clipId}>
            <rect data-part="reveal" x={0} y={0} width={play >= 1 ? w : x0 + (w - x0) * play} height={height} />
          </clipPath>
        </defs>
        <g style={{ opacity: Math.min(1, play * 4) }}>
        <rect x={8} y={leftTop} width={BAR} height={Math.max(0, leftBottom - leftTop - savingsH)} rx={3} style={{ fill: 'var(--text)', opacity: 0.75 }} />
        {savingsH > 0 && <rect x={8} y={leftBottom - savingsH} width={BAR} height={savingsH} rx={3} style={{ fill: 'var(--warn)' }} />}
        </g>
        <g clipPath={`url(#${clipId})`}>
        {ribbons.map((r) => (
          <path
            key={r.key}
            d={`M${x0} ${r.ly} C${c0} ${r.ly}, ${c1} ${r.y}, ${x1} ${r.y} L${x1} ${r.y + r.h} C${c1} ${r.y + r.h}, ${c0} ${r.ly + r.lh}, ${x0} ${r.ly + r.lh} Z`}
            onPointerEnter={() => setHover(r.key)}
            style={{ fill: r.color, opacity: hover == null ? 0.45 : hover === r.key ? 0.75 : 0.15, transition: 'opacity 80ms linear' }}
          />
        ))}
        {nodes.map((n) => (
          <rect key={n.key} x={x1} y={n.y} width={6} height={n.h} rx={2} style={{ fill: n.color }} onPointerEnter={() => setHover(n.key)} />
        ))}
        </g>
      </svg>
      <ul className="absolute m-0 list-none p-0" style={{ left: x1 + 14, top: 0, width: LABELS - 20, opacity: play >= NAMES_AT ? 1 : 0, transition: 'opacity 180ms ease-out', transform: 'translateZ(0)' }}>
        {labels.map((n) => {
          const opens = onOpen && n.kind === 'spend';
          const content = (
            <>
              <span className="truncate font-medium" style={{ color: n.kind === 'saved' ? 'var(--pos)' : 'var(--text)' }}>
                {n.name}
              </span>
              <span className="shrink-0 tabular-nums" style={{ color: 'var(--muted)' }}>
                {money(n.cents)}
              </span>
            </>
          );
          return (
            <li key={n.key} className="absolute left-0 right-0 flex text-[12.5px]" style={{ top: n.cy - LINE / 2, height: LINE }} onPointerEnter={() => setHover(n.key)}>
              {opens ? (
                <button type="button" onClick={() => onOpen(n.key)} className="flex min-w-0 items-baseline gap-2 text-left hover:underline">
                  {content}
                </button>
              ) : (
                <span className="flex min-w-0 items-baseline gap-2">{content}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
