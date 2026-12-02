// Copy for AI: a month of your money as plain text to paste into any chatbot. The app sends nothing; this only builds
// the text. It leaves out accounts, raw statement text and notes, and always has real amounts (Hide amounts only
// covers the screen).

import type { BudgetPlan, Category, CategoryGroup, Recurring, Transaction } from '@/lib/types';
import { formatCopiedMoney } from '@/lib/format';
import { cycleOf, cycleRange } from '@/lib/cycle';
import { isRegular, spendOf } from '@/lib/tx-type';
import { cleanMerchant } from '@/lib/merchant';
import { buildDashboard } from './dashboard-model';

export type AIMonth = 'this' | 'last';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');
const short = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)} ${Number(day.slice(8, 10))}`;
const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1];
const prevKey = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
};
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** The month a "Copy for AI" pick means, and the span it's compared with: last month against the whole month before
 *  it; this month so far against the same days of last month. */
export function aiMonthSpan(which: AIMonth, today: string, startDay: number) {
  const thisKey = cycleOf(today, startDay);
  const key = which === 'this' ? thisKey : prevKey(thisKey);
  const range = cycleRange(key, startDay);
  const end = which === 'this' ? today : range.last;
  const before = cycleRange(prevKey(key), startDay);
  const beforeEnd = which === 'this' ? [addDays(before.first, Math.round((Date.parse(end) - Date.parse(range.first)) / 86_400_000)), before.last].sort()[0] : before.last;
  return { key, first: range.first, end, beforeFirst: before.first, beforeEnd };
}

export function monthForAI(input: {
  which: AIMonth;
  today: string;
  startDay: number;
  currency: string;
  transactions: Transaction[];
  categories: Category[];
  groups: CategoryGroup[];
  recurring: Recurring[];
  plan?: BudgetPlan;
  spread?: boolean;
}): string {
  const { which, startDay, currency } = input;
  const span = aiMonthSpan(which, input.today, startDay);
  const build = (today: string) => buildDashboard({ ...input, today });
  const model = build(span.end);
  const prev = build(span.beforeEnd);
  const year = span.key.slice(0, 4);
  const label = `${monthName(span.key)} ${year}`;
  if (model.month.spentCents === 0 && model.net.incomeCents === 0) return `No spending or income in ${label}${which === 'this' ? ' yet' : ''}.`;

  const money = (c: number) => formatCopiedMoney(c, currency);
  const signed = (c: number) => `${c > 0 ? '+' : c < 0 ? '−' : ''}${money(c)}`;
  const prevLabel = which === 'last' ? monthName(prevKey(span.key)) : `${short(span.beforeFirst)} - ${short(span.beforeEnd)}`;
  const { month, net } = model;

  const lines: string[] = [];
  const soFar = which === 'this' ? `, so far (${short(span.first)} - ${short(span.end)})` : '';
  const starts = startDay === 1 ? 'the 1st' : `the ${ordinal(startDay)}`;
  lines.push(`My spending for ${label}${soFar} (month starts on ${starts}). Amounts in ${currency}.`, '');
  lines.push(`Income: ${money(net.incomeCents)} · Spent: ${money(net.spendCents)} · Net: ${signed(net.netCents)} (${prevLabel}: ${signed(prev.net.netCents)})`);
  if (month.budgetCents > 0) lines.push(`Budget: ${money(month.budgetCents)} · Left: ${signed(month.leftCents).replace(/^\+/, '')}`);

  // Each category: spent, its budget, and the change from the span it's compared with.
  const spentBefore = new Map<number, number>();
  for (const g of prev.topCategories) for (const c of g.children) spentBefore.set(c.category.id, c.spentCents);
  const rows = model.topCategories
    .flatMap((g) => g.children)
    .filter((c) => c.spentCents > 0 || (c.budgetCents ?? 0) > 0)
    .sort((a, b) => b.spentCents - a.spentCents || a.category.name.localeCompare(b.category.name));
  const changes: { name: string; cents: number }[] = [];
  if (rows.length > 0) {
    lines.push('', `By category (spent / budget, change vs ${prevLabel}):`);
    for (const c of rows) {
      const change = c.spentCents - (spentBefore.get(c.category.id) ?? 0);
      if (change !== 0) changes.push({ name: c.category.name, cents: change });
      const budget = c.budgetCents != null ? ` / ${money(c.budgetCents)}` : '';
      const vs = change === 0 ? `same as ${prevLabel}` : `${signed(change)} vs ${prevLabel}`;
      lines.push(`- ${c.category.name}: ${money(c.spentCents)}${budget} (${vs})`);
    }
  }

  const exact = (c: number) => formatCopiedMoney(c, currency, { cents: true });
  const bills = [
    ...month.paidBills.map((b) => `${b.name} ${exact(b.cents)} (paid ${short(b.on)})`),
    ...month.dueBills.map((b) => `${b.name} ${exact(b.cents)} (due ${short(b.on)})`),
    ...month.setAside.map((b) => `${b.name} ${exact(b.cents + b.catchUpCents)} set aside (due ${short(b.due)})`),
  ];
  if (bills.length > 0) lines.push('', `Bills: ${bills.join(', ')}`);

  const biggest = changes.sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents) || a.name.localeCompare(b.name)).slice(0, 3);
  if (biggest.length > 0) lines.push(`Biggest changes vs ${prevLabel}: ${biggest.map((c) => `${c.name} ${signed(c.cents)}`).join(', ')}`);

  const merchants = topMerchants(input.transactions, input.categories, span.first, span.end);
  if (merchants.length > 0) lines.push(`Top merchants: ${merchants.map((m) => `${m.name} ${money(m.cents)} (${m.count}×)`).join(', ')}`);

  lines.push('', `Questions you could ask: Where can I cut back? Is my budget realistic? What looks unusual in ${monthName(span.key)}?`);
  return lines.join('\n');
}

/** Where the money went, by merchant (its cleaned-up name, never the statement text): the five biggest. */
function topMerchants(transactions: Transaction[], categories: Category[], first: string, last: string) {
  const excluded = new Set(categories.filter((c) => c.excluded).map((c) => c.id));
  const by = new Map<string, { name: string; cents: number; count: number }>();
  for (const t of transactions) {
    if (t.postedOn < first || t.postedOn > last || !isRegular(t) || (t.categoryId != null && excluded.has(t.categoryId))) continue;
    const name = cleanMerchant(t.merchant || t.description);
    const m = by.get(name) ?? { name, cents: 0, count: 0 };
    m.cents += spendOf(t);
    if (spendOf(t) > 0) m.count += 1;
    by.set(name, m);
  }
  return [...by.values()].filter((m) => m.cents > 0).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name)).slice(0, 5);
}

