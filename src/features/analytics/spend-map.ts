// The Insights spending map: where the money went in a period (treemap tiles sized by spend) and
// how each category changed against the period before (tile color).

import { cleanMerchant } from '@/lib/merchant';
import { isRegular, spendOf } from '@/lib/tx-type';
import type { Category, CategoryGroup, Transaction } from '@/lib/types';

export interface Window {
  from: string | null;
  to: string | null;
}

export interface SpendTile {
  categoryId: number | null;
  name: string;
  emoji: string | null;
  groupName: string;
  color: string;
  valueCents: number;
  previousCents: number;
  /** Change vs the previous period in %, or null when there was nothing before (new). */
  changePct: number | null;
  count: number;
  avgCents: number;
  /** Share of all spending in the period (0..1). */
  share: number;
  topMerchants: { name: string; cents: number }[];
  /** Every merchant in the category, largest first (the third level of the map). */
  merchants: MerchantTile[];
}

export interface MerchantTile {
  name: string;
  cents: number;
  count: number;
  previousCents: number;
  changePct: number | null;
}

export interface SpendGroup {
  name: string;
  color: string;
  valueCents: number;
  previousCents: number;
  children: SpendTile[];
}

export interface SpendMap {
  totalCents: number;
  groups: SpendGroup[];
  /** False for all time: nothing comes before, so colors show categories instead of change. */
  compared: boolean;
  /** Spending left off the map by the user's Hide choices. */
  hiddenCents: number;
  hiddenNames: string[];
}

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The window of the same length immediately before `w`; null for all time. */
export function previousWindow(w: Window): Window | null {
  if (!w.from || !w.to) return null;
  const days = Math.round((at(w.to) - at(w.from)) / DAY);
  const to = at(w.from) - DAY;
  return { from: iso(to - days * DAY), to: iso(to) };
}

const inWindow = (t: Transaction, w: Window) => (!w.from || t.postedOn >= w.from) && (!w.to || t.postedOn <= w.to);
const UNCATEGORIZED = 'Uncategorized';

export function buildSpendMap(input: {
  transactions: Transaction[];
  categories: Category[];
  groups: CategoryGroup[];
  window: Window;
  previous: Window | null;
  /** First day with any data; when it falls inside the previous period, there's nothing fair to compare. */
  dataStart?: string | null;
  /** Category keys to leave off the map: the category id as text, or "none" for uncategorized. */
  hidden?: Set<string>;
}): SpendMap {
  const previous = input.previous && (!input.dataStart || !input.previous.from || input.dataStart <= input.previous.from) ? input.previous : null;
  const catById = new Map(input.categories.map((c) => [c.id, c]));
  const groupById = new Map(input.groups.map((g) => [g.id, g]));
  // Regular spending in non-excluded categories (income, transfers and excluded categories don't count).
  const counts = (t: Transaction) => {
    if (!isRegular(t)) return false;
    if (t.categoryId == null) return true;
    const c = catById.get(t.categoryId);
    return c != null && !c.excluded && c.kind === 'expense';
  };

  const cur = new Map<string, { cents: number; count: number; merchants: Map<string, { cents: number; count: number }> }>();
  const prev = new Map<string, number>();
  const prevMerchant = new Map<string, number>();
  const key = (t: Transaction) => (t.categoryId == null ? 'none' : String(t.categoryId));
  // Merchants by the name you see: two statement spellings of one merchant ("AMAZON.COM", "AMZN MKTP") are one.
  const shown = new Map<string, string>();
  const nameOf = (t: Transaction) => {
    let n = shown.get(t.merchant);
    if (n == null) shown.set(t.merchant, (n = cleanMerchant(t.merchant)));
    return n;
  };
  for (const t of input.transactions) {
    if (!counts(t)) continue;
    if (inWindow(t, input.window)) {
      const e = cur.get(key(t)) ?? { cents: 0, count: 0, merchants: new Map<string, { cents: number; count: number }>() };
      e.cents += spendOf(t);
      e.count += 1;
      const m = e.merchants.get(nameOf(t)) ?? { cents: 0, count: 0 };
      m.cents += spendOf(t);
      m.count += 1;
      e.merchants.set(nameOf(t), m);
      cur.set(key(t), e);
    } else if (previous && inWindow(t, previous)) {
      prev.set(key(t), (prev.get(key(t)) ?? 0) + spendOf(t));
      const mk = `${key(t)}|${nameOf(t)}`;
      prevMerchant.set(mk, (prevMerchant.get(mk) ?? 0) + spendOf(t));
    }
  }
  const hidden = input.hidden ?? new Set<string>();
  let hiddenCents = 0;
  const hiddenNames: string[] = [];
  const change = (now: number, before: number) => (previous && before > 0 ? Math.round(((now - before) / before) * 100) : null);

  const tiles: (SpendTile & { groupId: number | null })[] = [];
  for (const [k, e] of cur) {
    if (e.cents <= 0) continue;
    const c = k === 'none' ? undefined : catById.get(Number(k));
    if (hidden.has(k)) {
      hiddenCents += e.cents;
      hiddenNames.push(c?.name ?? UNCATEGORIZED);
      continue;
    }
    const g = c ? groupById.get(c.groupId) : undefined;
    const previousCents = Math.max(0, prev.get(k) ?? 0);
    tiles.push({
      categoryId: c?.id ?? null,
      groupId: g?.id ?? null,
      name: c?.name ?? UNCATEGORIZED,
      emoji: c?.emoji ?? null,
      groupName: g?.name ?? UNCATEGORIZED,
      color: c?.color ?? g?.color ?? '#8e8e93',
      valueCents: e.cents,
      previousCents,
      changePct: change(e.cents, previousCents),
      count: e.count,
      avgCents: Math.round(e.cents / e.count),
      share: 0,
      topMerchants: [...e.merchants.entries()]
        .sort((a, b) => b[1].cents - a[1].cents)
        .slice(0, 3)
        .map(([m, v]) => ({ name: m, cents: Math.max(0, v.cents) })),
      merchants: [...e.merchants.entries()]
        .sort((a, b) => b[1].cents - a[1].cents)
        .map(([m, v]) => {
          const before = Math.max(0, prevMerchant.get(`${k}|${m}`) ?? 0);
          return { name: m, cents: Math.max(0, v.cents), count: v.count, previousCents: before, changePct: change(v.cents, before) };
        }),
    });
  }
  const totalCents = tiles.reduce((s, t) => s + t.valueCents, 0);
  for (const t of tiles) t.share = totalCents ? t.valueCents / totalCents : 0;

  const byGroup = new Map<string, SpendGroup>();
  for (const t of tiles) {
    const g = t.groupId != null ? groupById.get(t.groupId) : undefined;
    const name = g?.name ?? UNCATEGORIZED;
    const entry = byGroup.get(name) ?? { name, color: g?.color ?? '#8e8e93', valueCents: 0, previousCents: 0, children: [] };
    entry.valueCents += t.valueCents;
    entry.previousCents += t.previousCents;
    const { groupId: _groupId, ...tile } = t;
    void _groupId;
    entry.children.push(tile);
    byGroup.set(name, entry);
  }
  const groups = [...byGroup.values()].sort((a, b) => b.valueCents - a.valueCents);
  for (const g of groups) g.children.sort((a, b) => b.valueCents - a.valueCents);
  hiddenNames.sort((a, b) => a.localeCompare(b));
  return { totalCents, groups, compared: previous != null, hiddenCents, hiddenNames };
}

// ----- chart -----

export interface MapTokens {
  pos: string;
  neg: string;
  accent: string;
  muted: string;
  panel: string;
  text: string;
}

/** `#rrggbb` with an alpha byte. */

/** Tile color: red when spending rose, green when it fell (stronger with the change, capped at
 *  ±100%), muted when about flat (±5%), accent for new spending; category color without comparison. */
export function tileColor(tile: Pick<SpendTile, 'changePct' | 'color'>, tokens: MapTokens, compared: boolean): string {
  // Blended with the card in OKLab, not faded with transparency: equal steps look equal. OKLab, not OKLCH: the card
  // colour is a bluish near-black, and mixing toward it in OKLCH swings red to magenta and green to teal.
  const mix = (color: string, share: number) => `color-mix(in oklab, ${color.slice(0, 7)} ${Math.round(Math.max(0, Math.min(1, share)) * 100)}%, ${tokens.panel})`;
  if (!compared) return mix(tile.color, 0.85);
  if (tile.changePct == null) return mix(tokens.accent, 0.8);
  if (Math.abs(tile.changePct) <= 5) return mix(tokens.muted, 0.55);
  const strength = 0.4 + 0.6 * Math.min(1, Math.abs(tile.changePct) / 100);
  return mix(tile.changePct > 0 ? tokens.neg : tokens.pos, strength);
}

export type LabelPlan = 'full' | 'inline' | 'name' | 'wrap' | 'wrapName' | 'vertical' | 'verticalName' | 'emoji' | 'initial' | 'none';

/** A label's room to breathe inside its tile. */
const PAD = 10;
const AMOUNT_WIDTH = 64;
const LINE = 16;

/** Whether a group's name fits whole above its tiles (11px bold, about 7px a character, plus padding). */
export const groupLabelFits = (width: number, name: string) => width >= [...name].length * 7 + 8;

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** The width of a name at 12px in the app's font: measured where there's a canvas, else about 7px a character. */
const nameWidth = (name: string): number => {
  if (measureCtx === undefined) {
    measureCtx = null;
    const testing = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    if (!testing && typeof document !== 'undefined') {
      measureCtx = document.createElement('canvas').getContext('2d');
      if (measureCtx) measureCtx.font = '12px "Figtree Variable", system-ui, -apple-system, sans-serif';
    }
  }
  return measureCtx ? measureCtx.measureText(name).width : [...name].length * 7 + (name.match(/\p{Extended_Pictographic}/gu)?.length ?? 0) * 4;
};

/** How many lines a name takes wrapped at spaces in `width` (Infinity when a word is wider than the line). */
function linesFor(name: string, width: number, measure: (s: string) => number): number {
  let lines = 1;
  let line = '';
  for (const word of name.split(' ')) {
    if (measure(word) > width) return Infinity;
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) line = next;
    else {
      lines += 1;
      line = word;
    }
  }
  return lines;
}

/**
 * How a label fits its tile, never cut off: name over amount; on one line ("Name $x"), or just the name; wrapped onto
 * two lines (with the amount when there's height); on its side in a tall, narrow tile; its emoji, or its first letter
 * when it has none, in a small one; else nothing (pointing shows the card).
 */
export function labelPlan(width: number, height: number, name: string, measure: (name: string) => number = nameWidth, amount?: string): LabelPlan {
  const w = measure(name) + PAD;
  // The amount is bold and a little bigger than the name: it has to fit whole too, or it's left off.
  const amountFits = amount == null || width >= measure(amount) * 1.15 + PAD;
  if (width >= w && height >= 44 && amountFits) return 'full';
  if (height >= 18 && width >= w + AMOUNT_WIDTH) return 'inline';
  if (height >= 18 && width >= w) return 'name';
  if (width >= 40 && linesFor(name, width - PAD, measure) <= 2) {
    if (height >= LINE * 2 + 26 && amountFits) return 'wrap';
    if (height >= LINE * 2 + 4) return 'wrapName';
  }
  if (width >= 36 && height >= w + AMOUNT_WIDTH) return 'vertical';
  // Down to a 15px sliver (in a slightly smaller font) and a 16px box.
  if (width >= 15 && height >= w) return 'verticalName';
  if (width >= 16 && height >= 16) return /\p{Extended_Pictographic}/u.test(name) ? 'emoji' : 'initial';
  return 'none';
}
