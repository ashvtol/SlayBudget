// Budget from a pasted list (spec/SPEC-paste-budget.md): read plain lines ("Rent 1200", "Car insurance 600 yearly")
// and propose what each becomes: a budget for one of your categories (or a new one), or a bill. Plain text matching,
// on your Mac; nothing is saved until you've reviewed it.

import type { Cadence, Category, CategoryGroup, Recurring } from '@/lib/types';
import { normalizedName } from '@/lib/category-names';
import { TEMPLATES } from '@/features/categories/templates';
import { serviceGroup } from '@/features/habits/service-groups';

export type LineStatus = 'ok' | 'unreadable' | 'total' | 'other-currency';

export interface PastedLine {
  /** The line as written. */
  text: string;
  name: string | null;
  cents: number | null;
  cadence: Cadence;
  /** The line said how often (else it's monthly by default). */
  cadenceSaid: boolean;
  status: LineStatus;
}

/** How often, as people write it; checked in this order ("every 3 months" before "month"). */
const CADENCES: [Cadence, RegExp][] = [
  ['biweekly', /\b(?:bi-?weekly|fortnightly|every\s+(?:2|two|other)\s+weeks?)\b/i],
  ['quarterly', /(?:\/\s*(?:qtr|quarter)\b|\b(?:quarterly|every\s+(?:3|three)\s+months|per\s+quarter|a\s+quarter)\b)/i],
  ['yearly', /(?:\/\s*(?:yr|year|y)\b|\b(?:yearly|annually|annual|a\s+year|per\s+year|each\s+year|per\s+annum)\b)/i],
  ['weekly', /(?:\/\s*(?:wk|week|w)\b|\b(?:weekly|a\s+week|per\s+week|each\s+week)\b)/i],
  ['monthly', /(?:\/\s*(?:mo|mth|month|m)\b|\b(?:monthly|a\s+month|per\s+month|each\s+month)\b)/i],
];
const SYMBOLS: Record<string, string> = { '$': 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR', '¥': 'JPY' };
const CODES = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'NZD', 'CHF', 'SGD', 'HKD', 'MXN', 'SEK', 'NOK', 'DKK'];
/** Currencies written with "$". */
const DOLLARS = new Set(['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'MXN']);
const AMOUNT = new RegExp(`(?:([$€£₹¥])\\s*|\\b(${CODES.join('|')})\\s+)?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)(\\s*[kK]\\b)?`);

/** One item per line, or separated by semicolons or commas (a comma inside "$1,200" is part of the number). */
function items(text: string): string[] {
  return text
    .split(/\r?\n/)
    .flatMap((line) => line.split(/;|,(?!\d)/))
    .map((s) => s.replace(/\t+/g, ' ').trim())
    .filter(Boolean);
}

export function parseLines(text: string, currency: string): PastedLine[] {
  return items(text).map((raw) => {
    let rest = raw;
    let cadence: Cadence = 'monthly';
    let cadenceSaid = false;
    for (const [c, re] of CADENCES) {
      if (re.test(rest)) {
        cadence = c;
        cadenceSaid = true;
        rest = rest.replace(re, ' ');
        break;
      }
    }
    const m = AMOUNT.exec(rest);
    const line: PastedLine = { text: raw, name: null, cents: null, cadence, cadenceSaid, status: 'unreadable' };
    if (!m) return line;
    const units = Number(m[3].replace(/,/g, '')) * (m[4] ? 1000 : 1);
    const name = (rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length))
      .replace(/[:=|]+/g, ' ')
      .replace(/\s[-–—]+(\s|$)/g, ' ')
      .replace(/^[-–—\s]+|[-–—\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!name || !(units > 0)) return line;
    line.name = name;
    line.cents = Math.round(units * 100);
    const written = m[1] ? SYMBOLS[m[1]] : m[2];
    const yours = !written || written === currency || (m[1] === '$' && DOLLARS.has(currency));
    const total = normalizedName(name) === 'total' || normalizedName(name).startsWith('total ');
    line.status = total ? 'total' : yours ? 'ok' : 'other-currency';
    return line;
  });
}

// ---------- what each line becomes ----------

export interface ProposeContext {
  categories: Category[];
  groups: CategoryGroup[];
  /** Your bills (saved ones are matched by name). */
  bills: Recurring[];
  /** Groups with one shared budget. */
  sharedGroups: Set<number>;
}

export interface Proposal {
  line: PastedLine;
  ticked: boolean;
  asBill: boolean;
  categoryId: number | null;
  newCategory: { name: string; groupId: number; emoji: string | null; color: string | null } | null;
  billId: number | null;
  /** How the category was found: your category by name, a close name, a new one, or none (a bill needs none). */
  found: 'yours' | 'close' | 'new' | 'none';
  /** What it replaces: the category's budget now, or your bill's usual charge. */
  wasCents: number | null;
  /** The shared group budget this adds to. */
  sharedGroup: string | null;
}

/** Comparing names: no "and", singular ("Pets" = "Pet"). */
const key = (s: string) =>
  normalizedName(s)
    .split(' ')
    .filter((w) => w && w !== 'and')
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
    .join(' ');
const wordsOf = (s: string) => new Set(key(s).split(' ').filter((w) => w.length >= 3));

function findCategory(name: string, categories: Category[]): { category: Category; found: 'yours' | 'close' } | null {
  const live = categories.filter((c) => !c.archived && c.kind === 'expense' && !c.excluded);
  const exact = live.find((c) => normalizedName(c.name) === normalizedName(name));
  if (exact) return { category: exact, found: 'yours' };
  const k = key(name);
  const close = live.find((c) => key(c.name) === k);
  if (close) return { category: close, found: 'close' };
  // One of your category names inside the line, as whole words: the longest wins.
  const inside = live
    .filter((c) => key(c.name) && ` ${k} `.includes(` ${key(c.name)} `))
    .sort((a, b) => key(b.name).length - key(a.name).length)[0];
  return inside ? { category: inside, found: 'close' } : null;
}

function findBill(name: string, bills: Recurring[]): Recurring | null {
  const k = key(name);
  return bills.find((b) => b.saved && b.saved.status !== 'archived' && (key(b.saved.name) === k || key(b.saved.pattern) === k)) ?? null;
}

/** A new category's group: the group of a category sharing a word with it, else Other, else the first. */
function suggestGroup(name: string, ctx: ProposeContext): number {
  const words = wordsOf(name);
  const similar = ctx.categories.find((c) => !c.archived && [...wordsOf(c.name)].some((w) => words.has(w)));
  if (similar) return similar.groupId;
  return (ctx.groups.find((g) => normalizedName(g.name) === 'other') ?? ctx.groups[0]).id;
}

export function propose(lines: PastedLine[], ctx: ProposeContext): Proposal[] {
  return lines.map((line) => {
    const empty: Proposal = { line, ticked: false, asBill: false, categoryId: null, newCategory: null, billId: null, found: 'none', wasCents: null, sharedGroup: null };
    if (line.status !== 'ok' || !line.name || line.cents == null) return empty;
    const name = line.name;
    const bill = findBill(name, ctx.bills);
    const asBill = (line.cadenceSaid && line.cadence !== 'monthly') || bill != null || serviceGroup(name) != null;
    const match = findCategory(name, ctx.categories);
    const p: Proposal = { ...empty, ticked: true, asBill, billId: bill?.saved?.id ?? null };
    if (match) {
      p.categoryId = match.category.id;
      p.found = match.found;
      if (!asBill) {
        p.wasCents = match.category.budgetCents;
        const g = ctx.groups.find((x) => x.id === match.category.groupId);
        p.sharedGroup = g && ctx.sharedGroups.has(g.id) ? g.name : null;
      }
    } else if (!asBill) {
      const template = TEMPLATES.find((t) => key(t.name) === key(name));
      p.found = 'new';
      p.newCategory = { name, groupId: suggestGroup(name, ctx), emoji: template?.emoji ?? null, color: template?.color ?? null };
    }
    if (bill) p.wasCents = Math.abs(bill.typicalAmountCents);
    return p;
  });
}
