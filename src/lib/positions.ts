// Holdings files for the in-memory IPC: every CSV format crates/core/src/import/positions reads, mirrored exactly
// (checked on crates/core/tests/fixtures/positions_formats.json and positions.json). PDFs and OFX: the app only.

import type { Holding, HoldingKind } from './types';

export interface PositionsAccount {
  number: string;
  name: string;
  holdings: Holding[];
  /** Something the review should say (Coinbase's estimate). */
  note?: string | null;
}
export interface Positions {
  /** The bank name account clues use ("Fidelity", "E*TRADE"). */
  broker: string;
  /** What the file is ("Schwab positions"). */
  format: string;
  asOf: string | null;
  accounts: PositionsAccount[];
}

export const UNKNOWN_CSV =
  "Not a statement or holdings file SlayBudget knows. These work: bank and card statements (CSV, PDF, OFX, QFX, QBO, QIF); Fidelity, Schwab, Vanguard, E*TRADE and Merrill holdings (CSV); Robinhood monthly statements (PDF); Kraken balances and Coinbase history (CSV); and any brokerage's OFX or QFX download.";
export const ROBINHOOD_ACTIVITY = "This is Robinhood's account activity, not your holdings. For holdings, drop a monthly statement (Account → Statements, PDF).";

// ----- shared helpers (mirror positions.rs) -----

/** Every row of a CSV (or its first `limit`) as trimmed cells: quotes respected, a quoted cell may span lines, blank
 *  lines skipped. */
export function csvRows(text: string, limit = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let touched = false;
  const endRow = () => {
    if (touched) rows.push([...row, cell].map((c) => c.trim()));
    row = [];
    cell = '';
    touched = false;
  };
  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') {
      quoted = true;
      touched = true;
    } else if (c === ',') {
      row.push(cell);
      cell = '';
      touched = true;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else {
      cell += c;
      touched = true;
    }
  }
  if (rows.length < limit) endRow();
  return rows;
}

export const normalize = (h: string) => h.trim().replace(/^"+|"+$/g, '').split(/\s+/).filter(Boolean).join(' ').toLowerCase();
const headOf = (text: string) => (text.split(/\r?\n/)[0] ?? '').split(',').map(normalize);

/** A decimal like "$1,234.5678" or "-$0.86" scaled to `places` decimals, exactly; null if it isn't one. */
export function scaled(raw: string, places: number): number | null {
  let t = raw.trim().replace(/[$,+%\s]/g, '');
  if (!t) return null;
  const neg = t.startsWith('-');
  if (neg) t = t.slice(1);
  const [whole, frac = ''] = t.split('.');
  if (frac.length > places || !/^\d*$/.test(whole) || !/^\d*$/.test(frac) || (whole === '' && frac === '')) return null;
  const v = Number(whole || '0') * 10 ** places + Number(frac || '0') * 10 ** (places - frac.length);
  return neg ? -v : v;
}

/** `scaled`, rounding extra decimals to the nearest. */
export function scaledRound(raw: string, places: number): number | null {
  const t = raw.trim();
  const [whole, frac = ''] = t.split('.');
  if (frac.length <= places) return scaled(t, places);
  const kept = scaled(`${whole}.${frac.slice(0, places)}`, places);
  if (kept == null) return null;
  if (frac[places] < '5') return kept;
  return t.startsWith('-') ? kept - 1 : kept + 1;
}

const isCusip = (s: string) => s.length === 9 && /^[A-Za-z0-9]+$/.test(s) && /\d/.test(s);
const kindOf = (symbol: string): HoldingKind => (symbol.endsWith('**') ? 'cash' : isCusip(symbol) ? 'fund' : 'ticker');
export const ending = (n: string) => n.slice(-4);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number | string) => String(n).padStart(2, '0');
const ymd = (y: number | string, m: number | string, d: number | string) => `${y}-${pad(m)}-${pad(d)}`;
const cashHolding = (description: string, valueCents: number): Holding => ({ symbol: '', description, kind: 'cash', quantityMicros: null, priceMicros: null, valueCents, costCents: null });
const empty = (v: string) => v === '' || v === '--';

// ----- Fidelity -----

const FIDELITY = ['account number', 'account name', 'symbol', 'quantity', 'current value'];
export const isPositionsCsv = (text: string) => FIDELITY.every((h) => headOf(text).includes(h));

export function parseFidelityCsv(text: string): Positions {
  const rows = csvRows(text);
  const head = (rows[0] ?? []).map(normalize);
  const col = (n: string) => head.indexOf(n);
  const [num, acct, sym, qty, value, desc, price, cost] = ['account number', 'account name', 'symbol', 'quantity', 'current value', 'description', 'last price', 'cost basis total'].map(col);
  const accounts: PositionsAccount[] = [];
  for (const r of rows.slice(1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '') : '');
    const valueCents = scaled(get(value), 2);
    if (valueCents == null || !get(num) || r.length < 5) continue;
    const raw = get(sym);
    const pending = raw.toLowerCase() === 'pending activity';
    const holding: Holding = {
      symbol: pending ? '' : raw.replace(/\*+$/, ''),
      description: pending ? 'Pending activity' : get(desc),
      kind: pending ? 'cash' : raw.startsWith('-') ? 'option' : kindOf(raw),
      quantityMicros: scaled(get(qty), 6),
      priceMicros: scaled(get(price), 6),
      valueCents,
      costCents: scaled(get(cost), 2),
    };
    const a = accounts.find((x) => x.number === get(num));
    if (a) a.holdings.push(holding);
    else accounts.push({ number: get(num), name: get(acct), holdings: [holding], note: null });
  }
  const m = /Date downloaded ([A-Z][a-z]{2})-(\d{1,2})-(\d{4})/.exec(text);
  const month = m ? MONTHS.indexOf(m[1]) + 1 : 0;
  return { broker: 'Fidelity', format: 'Fidelity positions', asOf: m && month > 0 ? ymd(m[3], month, m[2]) : null, accounts };
}

// ----- Schwab -----

const SCHWAB_TITLE = /^Positions for (?:account )?(.*?) as of .*?, (\d{2,4})\/(\d{2})\/(\d{2,4})/;
const SCHWAB_ACCOUNT = /^(.*?)\s*\.\.\.(\d+)$/;
export function isSchwabCsv(text: string): boolean {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  return first.replace(/^"+/, '').startsWith('Positions for ') && first.includes(' as of ');
}

export function parseSchwabCsv(text: string): Positions {
  const rows = csvRows(text);
  const title = SCHWAB_TITLE.exec(rows[0]?.[0] ?? '');
  if (!title) throw new Error('not a Schwab positions file');
  const asOf = title[2].length === 4 ? ymd(title[2], title[3], title[4]) : ymd(title[4], title[2], title[3]);
  const accounts: PositionsAccount[] = [];
  const one = SCHWAB_ACCOUNT.exec(title[1].trim());
  if (one) accounts.push({ number: one[2], name: one[1].trim(), holdings: [], note: null });
  let cols: string[] = [];
  const totals: [number, number][] = [];
  for (const r of rows.slice(1)) {
    const cell = (n: string) => {
      const i = cols.indexOf(n);
      return i >= 0 ? (r[i] ?? '').trim() : '';
    };
    const first = (r[0] ?? '').trim();
    if (!first) continue;
    if (normalize(first) === 'symbol') {
      cols = r.map(normalize);
      continue;
    }
    if (r.slice(1).every((v) => !v.trim())) {
      const a = SCHWAB_ACCOUNT.exec(first);
      if (a) accounts.push({ number: a[2], name: a[1].trim(), holdings: [], note: null });
      continue;
    }
    const at = accounts.length - 1;
    if (at < 0) continue;
    const value = scaled(cell('market value'), 2);
    if (first === 'Account Total') {
      if (value != null) totals.push([at, value]);
    } else if (first === 'Cash & Cash Investments') {
      if (value == null) throw new Error('cash without a value');
      accounts[at].holdings.push(cashHolding('Cash & Cash Investments', value));
    } else if (value != null) {
      const q = cell('quantity');
      const p = cell('price');
      const c = cell('cost basis');
      accounts[at].holdings.push({
        symbol: first.replace(/\*+$/, ''),
        description: cell('description'),
        kind: cell('security type').toLowerCase().includes('option') ? 'option' : kindOf(first),
        quantityMicros: empty(q) ? null : scaled(q, 6),
        priceMicros: empty(p) ? null : scaled(p, 6),
        valueCents: value,
        costCents: empty(c) ? null : scaled(c, 2),
      });
    }
  }
  for (const [i, total] of totals) {
    const sum = accounts[i].holdings.reduce((t, h) => t + h.valueCents, 0);
    if (sum !== total) throw new Error(`${accounts[i].name}'s holdings add up to ${sum} cents, but its Account Total says ${total}`);
  }
  return { broker: 'Schwab', format: 'Schwab positions', asOf, accounts };
}

// ----- Vanguard -----

const VANGUARD = ['account number', 'investment name', 'symbol', 'shares', 'share price', 'total value'];
export const isVanguardCsv = (text: string) => VANGUARD.every((h) => headOf(text).includes(h));

export function parseVanguardCsv(text: string): Positions {
  const rows = csvRows(text);
  const head = (rows[0] ?? []).map(normalize);
  const [num, name, sym, shares, price, value] = VANGUARD.map((h) => head.indexOf(h));
  const accounts: PositionsAccount[] = [];
  for (const r of rows.slice(1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '') : '');
    if (normalize(get(0)) === 'account number') break;
    const valueCents = scaled(get(value), 2);
    const number = get(num);
    if (valueCents == null || !number) continue;
    const investment = get(name);
    const symbol = get(sym);
    const n = investment.toUpperCase();
    const cash = n.includes('MONEY MARKET') || n.includes('SETTLEMENT FUND') || symbol === 'VMFXX';
    const holding: Holding = { symbol, description: investment, kind: cash ? 'cash' : kindOf(symbol), quantityMicros: scaled(get(shares), 6), priceMicros: scaled(get(price), 6), valueCents, costCents: null };
    const a = accounts.find((x) => x.number === number);
    if (a) a.holdings.push(holding);
    else accounts.push({ number, name: `Account ••${ending(number)}`, holdings: [holding], note: null });
  }
  return { broker: 'Vanguard', format: 'Vanguard holdings', asOf: null, accounts };
}

// ----- E*TRADE -----

const ETRADE_ACCOUNT = /^(.*?)\s*-(\d{3,})$/;
const ETRADE_OPTION = /\$[\d.]+ (call|put)$/i;
export const isEtradeCsv = (text: string) => {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  return lines.some((l) => l.toLowerCase() === 'view summary - all positions') && lines.includes('Account Summary');
};

export function parseEtradeCsv(text: string): Positions {
  const rows = csvRows(text);
  let account: [string, string] | null = null;
  let cols: string[] = [];
  const holdings: Holding[] = [];
  let total: number | null = null;
  rows.forEach((r, i) => {
    const first = r[0] ?? '';
    if (normalize(first) === 'account' && !account) {
      const a = ETRADE_ACCOUNT.exec(rows[i + 1]?.[0] ?? '');
      if (a) account = [a[1].trim(), a[2]];
      return;
    }
    if (normalize(first) === 'symbol' && r.some((c) => normalize(c) === 'value $')) {
      cols = r.map(normalize);
      return;
    }
    if (!cols.length || !first) return;
    const cell = (n: string) => {
      const j = cols.indexOf(n);
      return j >= 0 ? (r[j] ?? '') : '';
    };
    const raw = scaled(cell('value $'), 4);
    const value = raw == null ? null : Math.trunc((raw + (raw >= 0 ? 50 : -50)) / 100);
    if (first === 'TOTAL') total = value;
    else if (first === 'CASH') {
      if (value == null) throw new Error('cash without a value');
      holdings.push(cashHolding('Cash', value));
    } else if (value != null) {
      const last = scaled(cell('last price $'), 6);
      const paid = scaled(cell('price paid $'), 6);
      const cost = last != null && paid != null && last !== 0 ? Number((BigInt(value) * BigInt(paid)) / BigInt(last)) : null;
      holdings.push({ symbol: first, description: first, kind: ETRADE_OPTION.test(first) ? 'option' : kindOf(first), quantityMicros: scaled(cell('quantity'), 6), priceMicros: last, valueCents: value, costCents: cost });
    }
  });
  const sum = holdings.reduce((t, h) => t + h.valueCents, 0);
  if (total != null && total !== sum) throw new Error(`the positions add up to ${sum} cents, but TOTAL says ${total}`);
  const g = /Generated at ([A-Z][a-z]{2}) (\d{1,2}) (\d{4})/.exec(text);
  const month = g ? MONTHS.indexOf(g[1]) + 1 : 0;
  const [name, number] = account ?? ['Brokerage', '0000'];
  return { broker: 'E*TRADE', format: 'E*TRADE positions', asOf: g && month > 0 ? ymd(g[3], month, g[2]) : null, accounts: [{ number, name, holdings, note: null }] };
}

// ----- Merrill -----

export const isMerrillCsv = (text: string) => ['cob date', 'account #', 'symbol', 'value ($)'].every((h) => headOf(text).includes(h));

export function parseMerrillCsv(text: string): Positions {
  const rows = csvRows(text);
  const head = (rows[0] ?? []).map(normalize);
  const accounts: PositionsAccount[] = [];
  let asOf: string | null = null;
  for (const r of rows.slice(1)) {
    const get = (n: string) => {
      const i = head.indexOf(n);
      const v = i >= 0 ? (r[i] ?? '') : '';
      return v === '--' ? '' : v;
    };
    const valueCents = scaled(get('value ($)'), 2);
    const number = get('account #');
    if (valueCents == null || !number) continue;
    if (asOf == null) {
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(get('cob date'));
      if (m) asOf = ymd(m[3], m[1], m[2]);
    }
    const description = get('security description');
    const symbol = get('symbol');
    const cusip = get('cusip #');
    const cash = description.toUpperCase().includes('BANK DEPOSIT') || (!symbol && !cusip);
    const gain = scaled(get('unrealized gain/loss ($)'), 2);
    const holding: Holding = {
      symbol: cash ? '' : symbol || cusip,
      description,
      kind: cash ? 'cash' : !symbol ? 'fund' : kindOf(symbol),
      quantityMicros: cash ? null : scaled(get('quantity'), 6),
      priceMicros: cash ? null : scaled(get('price ($)'), 6),
      valueCents,
      costCents: cash || gain == null ? null : valueCents - gain,
    };
    const a = accounts.find((x) => x.number === number);
    if (a) a.holdings.push(holding);
    else accounts.push({ number, name: get('account registration') || 'Account', holdings: [holding], note: null });
  }
  return { broker: 'Merrill', format: 'Merrill holdings', asOf, accounts };
}

// ----- crypto -----

const FIAT = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'NZD', 'SGD', 'HKD'];
const firstDate = (s: string) => {
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
/** Cents of a quantity (millionths) at a price (millionths of a dollar), rounded half away from zero. */
function valueOf(qty: number, price: number): number {
  const v = BigInt(qty) * BigInt(price);
  return Number((v + (v >= 0n ? 5_000_000_000n : -5_000_000_000n)) / 10_000_000_000n);
}

function krakenColumns(row: string[]): [number, number, number, number, number] | null {
  const n = row.map(normalize);
  const find = (f: (c: string) => boolean) => n.findIndex(f);
  const asset = find((c) => c.startsWith('currency') || c === 'symbol' || c === 'asset');
  const wallet = find((c) => c === 'wallet');
  const qty = find((c) => c === 'quantity' || c === 'amount' || c === 'balance');
  const price = find((c) => c.startsWith('price'));
  const value = find((c) => c.startsWith('total value') || c.startsWith('value'));
  return asset >= 0 && qty >= 0 && value >= 0 && wallet >= 0 ? [asset, wallet, qty, price, value] : null;
}
export const isKrakenCsv = (text: string) => csvRows(text, 10).some((r) => krakenColumns(r) != null);

export function parseKrakenCsv(text: string): Positions {
  const rows = csvRows(text);
  const head = rows.findIndex((r) => krakenColumns(r) != null);
  if (head < 0) throw new Error('not a Kraken balance export');
  const [asset, wallet, qty, price, value] = krakenColumns(rows[head])!;
  const asOf = rows.slice(0, head).flat().map(firstDate).find((x) => x != null) ?? null;
  const by: { name: string; wallets: string[]; q: number; p: number | null; v: number }[] = [];
  let total: number | null = null;
  for (const r of rows.slice(head + 1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '') : '');
    const name = get(asset).toUpperCase();
    if (name === 'TOTAL') {
      total = scaledRound(get(value), 2);
      continue;
    }
    const q = scaledRound(get(qty), 6);
    const v = scaledRound(get(value), 2);
    if (q == null || v == null) continue;
    const b = by.find((x) => x.name === name);
    if (b) {
      b.wallets.push(get(wallet));
      b.q += q;
      b.v += v;
    } else by.push({ name, wallets: [get(wallet)], q, p: scaledRound(get(price), 6), v });
  }
  const holdings: Holding[] = by.map((b) =>
    FIAT.includes(b.name) ? cashHolding(b.name, b.v) : { symbol: b.name, description: `${b.name} (${b.wallets.join(', ')})`, kind: 'crypto', quantityMicros: b.q, priceMicros: b.p, valueCents: b.v, costCents: null },
  );
  const sum = holdings.reduce((t, h) => t + h.valueCents, 0);
  if (total != null && total !== sum) throw new Error(`the balances add up to ${sum} cents, but the total says ${total}`);
  return { broker: 'Kraken', format: 'Kraken balances', asOf, accounts: [{ number: 'KRAKEN', name: 'Balances', holdings, note: null }] };
}

const coinbaseHeader = (row: string[]) => ['timestamp', 'transaction type', 'asset', 'quantity transacted'].every((h) => row.map(normalize).includes(h));
export const isCoinbaseCsv = (text: string) => csvRows(text, 10).some(coinbaseHeader);

function direction(kind: string): number {
  const k = kind.toLowerCase();
  if (k.includes('convert') || k.includes('sell') || k === 'send' || k.includes('withdrawal') || k.includes('spend') || k === 'donation' || k === 'subscription' || k === 'admin debit') return -1;
  if (['buy', 'receive', 'deposit', 'income', 'reward', 'earn', 'interest', 'rebate', 'incentive'].some((w) => k.includes(w))) return 1;
  return 0;
}

export const COINBASE_NOTE =
  "Coinbase files list transactions: quantities assume this file starts when the account opened, and values use each asset's last transaction price until daily prices are on.";

export function parseCoinbaseCsv(text: string): Positions {
  const rows = csvRows(text);
  const head = rows.findIndex(coinbaseHeader);
  if (head < 0) throw new Error('not a Coinbase transaction history');
  const cols = rows[head].map(normalize);
  const col = (...names: string[]) => cols.findIndex((c) => names.includes(c));
  const [ts, kind, asset, qty] = [col('timestamp'), col('transaction type'), col('asset'), col('quantity transacted')];
  const [price, subtotal, notes] = [col('price at transaction', 'spot price at transaction'), col('subtotal'), col('notes')];
  const order: string[] = [];
  const held = new Map<string, { q: number; p: number | null; day: string | null }>();
  const entry = (a: string) => {
    if (!held.has(a)) {
      order.push(a);
      held.set(a, { q: 0, p: null, day: null });
    }
    return held.get(a)!;
  };
  let asOf: string | null = null;
  for (const r of rows.slice(head + 1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '') : '');
    const a = get(asset).toUpperCase();
    const q = scaledRound(get(qty).replace(/^-+/, ''), 6);
    if (q == null || !a) continue;
    const day = firstDate(get(ts));
    if (day && (asOf == null || day > asOf)) asOf = day;
    const p = scaledRound(get(price).replace(/^\$+/, '').replace(/,/g, ''), 6);
    const e = entry(a);
    e.q += direction(get(kind)) * q;
    if (p != null) {
      e.p = p;
      e.day = day;
    }
    if (get(kind).toLowerCase().includes('convert')) {
      const c = /Converted [\d.,]+ \S+ to ([\d.,]+) (\S+)/i.exec(get(notes));
      if (c) {
        const tq = scaledRound(c[1].replace(/,/g, ''), 6) ?? 0;
        const usd = scaled(get(subtotal).replace(/^\$+/, ''), 2) ?? 0;
        const tp = tq > 0 ? Number((BigInt(usd) * 10_000_000_000n) / BigInt(tq)) : null;
        const t = entry(c[2].toUpperCase());
        t.q += tq;
        if (t.p == null) {
          t.p = tp;
          t.day = day;
        }
      }
    }
  }
  const holdings: Holding[] = order.flatMap((a) => {
    const { q, p, day } = held.get(a)!;
    if (q === 0) return [];
    const when = day ? ` · price from ${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}, ${day.slice(0, 4)}` : '';
    if (FIAT.includes(a)) return [cashHolding(a, Math.trunc(q / 10_000))];
    return [{ symbol: a, description: `${a}${when}`, kind: 'crypto' as const, quantityMicros: q, priceMicros: p, valueCents: p == null ? 0 : valueOf(q, p), costCents: null }];
  });
  return { broker: 'Coinbase', format: 'Coinbase history', asOf, accounts: [{ number: 'COINBASE', name: 'Crypto', holdings, note: COINBASE_NOTE }] };
}

// ----- detection -----

export const isRobinhoodActivityCsv = (text: string) => ['activity date', 'process date', 'settle date', 'instrument', 'trans code'].every((h) => headOf(text).includes(h));

const CHECKS: [(t: string) => boolean, string][] = [
  [isRobinhoodActivityCsv, 'Robinhood activity'],
  [isSchwabCsv, 'Schwab positions'],
  [isEtradeCsv, 'E*TRADE positions'],
  [isVanguardCsv, 'Vanguard holdings'],
  [isMerrillCsv, 'Merrill holdings'],
  [isPositionsCsv, 'Fidelity positions'],
  [isKrakenCsv, 'Kraken balances'],
  [isCoinbaseCsv, 'Coinbase history'],
];

/** What a CSV is when it's a holdings (or brokerage activity) file; null for a statement. Most specific first. */
export const detectCsv = (text: string): string | null => CHECKS.find(([is]) => is(text))?.[1] ?? null;

/** A holdings CSV read (null for a statement); Robinhood's activity is refused. */
export function readPositionsCsv(text: string): Positions | null {
  switch (detectCsv(text)) {
    case null:
      return null;
    case 'Robinhood activity':
      throw new Error(ROBINHOOD_ACTIVITY);
    case 'Schwab positions':
      return parseSchwabCsv(text);
    case 'E*TRADE positions':
      return parseEtradeCsv(text);
    case 'Vanguard holdings':
      return parseVanguardCsv(text);
    case 'Merrill holdings':
      return parseMerrillCsv(text);
    case 'Fidelity positions':
      return parseFidelityCsv(text);
    case 'Kraken balances':
      return parseKrakenCsv(text);
    default:
      return parseCoinbaseCsv(text);
  }
}

const REGISTRATIONS = ['individual', 'joint', 'ira', 'roth', 'hsa', 'brokerage', 'tod', 'trust', 'custodial', '529', 'cash management', 'account'];

/** "Fidelity Individual - TOD", "ACME CORP 401(k)" for an employer's plan, else "<bank> <name>" (as positions.rs). */
export function suggestedName(broker: string, a: PositionsAccount): string {
  const registration = REGISTRATIONS.some((w) => a.name.toLowerCase().includes(w));
  return broker === 'Fidelity' && !registration && a.number.length <= 6 ? `${a.name} 401(k)` : `${broker} ${a.name}`;
}
