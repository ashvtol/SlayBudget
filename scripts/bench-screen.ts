// Screen benchmarks (npm run bench:screen): what you feel, timed in headless Chrome on the web preview fed generated
// data (?bench=M). Real mouse clicks; each timing runs from the action until the page stops changing for 150 ms
// (measured in the page). "First open" benchmarks load the app fresh every run. Prints one JSON line per benchmark.
//
//   node scripts/bench-screen.ts [--only <id>] [--size M]
//
// Add a benchmark here with each feature, and before fixing anything reported slow (see README, Development).

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { benchLine, summarize, type Outcome } from './bench-lib.ts';

const PORT = 1437;
const DEBUG_PORT = 9334;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WARMUPS = 2;
const RUNS = 5;
const TIMEOUT_MS = 30_000;
const args = process.argv.slice(2);
const arg = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const SIZE = arg('--size') ?? 'M';
const ONLY = arg('--only');
const URL = `http://localhost:${PORT}/?bench=${SIZE}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- the preview server and Chrome ----------

async function startServer(): Promise<ChildProcess> {
  const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://localhost:${PORT}/`)).ok) return server;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  server.kill();
  throw new Error('the preview server did not start');
}

let ws: WebSocket;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
function send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const n = ++seq;
    pending.set(n, { resolve: resolve as (v: unknown) => void, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
}
async function connect() {
  for (let i = 0; i < 75; i++) {
    try {
      const targets = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
      const page = targets.find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r) => ws.addEventListener('open', r));
        ws.addEventListener('message', (e) => {
          const m = JSON.parse(String(e.data));
          const p = m.id && pending.get(m.id);
          if (!p) return;
          pending.delete(m.id);
          if (m.error) p.reject(new Error(m.error.message));
          else p.resolve(m.result);
        });
        return;
      }
    } catch {
      /* Chrome still starting */
    }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}
async function js<T = unknown>(expr: string): Promise<T> {
  const r = await send<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

// In every page, before the app runs: the time of the latest DOM change, and helpers.
const PAGE_HELPERS = `
window.__lastChange = performance.now();
new MutationObserver(() => { window.__lastChange = performance.now(); })
  .observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
window.__bench = {
  /** When the page stopped changing: the last change once nothing has changed for 150 ms (and two frames drew). */
  async settled() {
    const start = performance.now();
    for (;;) {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (performance.now() - window.__lastChange >= 150) return window.__lastChange;
      if (performance.now() - start > ${TIMEOUT_MS}) throw new Error('the page never settled');
      await new Promise((r) => setTimeout(r, 25));
    }
  },
  /** The center of the first element matching, in page pixels, scrolled into view. */
  center(selector, text) {
    const all = [...document.querySelectorAll(selector)];
    const el = text == null ? all[0] : all.find((e) => e.textContent.trim().startsWith(text));
    if (!el) throw new Error('not found: ' + selector + (text ? ' ' + text : ''));
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  },
  section() { return document.querySelector('nav a[aria-current]')?.textContent.replace(/\\d+$/, '').trim() ?? ''; },
};
`;

async function fresh(url = URL) {
  await send('Page.navigate', { url });
  await js('new Promise((r) => (document.readyState === "complete" ? r() : addEventListener("load", r)))');
  return js<number>('__bench.settled()');
}
async function click(selector: string, text?: string) {
  const [x, y] = await js<[number, number]>(`__bench.center(${JSON.stringify(selector)}, ${JSON.stringify(text ?? null)})`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
/** Time `act` from just before it until the page settles. */
async function timed(act: () => Promise<void>): Promise<number> {
  await js('window.__t0 = performance.now()');
  await act();
  return js<number>('__bench.settled().then((t) => t - window.__t0)');
}
const nav = (label: string) => () => click('nav a', label);

// ---------- the benchmarks ----------

type Bench = { id: string; run: () => Promise<number> };
const PAGES: [string, string][] = [
  ['transactions', 'Transactions'],
  ['cashflow', 'Cash flow'],
  ['net_worth', 'Net worth'],
  ['investments', 'Investments'],
  ['categories', 'Categories'],
  ['recurrings', 'Recurrings'],
  ['insights', 'Insights'],
  ['import', 'Import'],
];
const STATEMENT = ['Date,Description,Amount', ...Array.from({ length: 500 }, (_, i) => `2026-12-${String(1 + (i % 28)).padStart(2, '0')},NEW CAFE ${100 + i} SEATTLE WA,-${3 + (i % 40)}.${String(i % 100).padStart(2, '0')}`)].join('\n');

const BENCHES: Bench[] = [
  { id: 'screen.start', run: () => fresh() },
  // The Dashboard and Cash flow with months starting on the 15th (pay cycles).
  { id: 'screen.start.cycle15', run: () => fresh(`${URL}&start=15`) },
  {
    id: 'screen.first_open.cashflow.cycle15',
    run: async () => {
      await fresh(`${URL}&start=15`);
      return timed(nav('Cash flow'));
    },
  },
  ...PAGES.map(([id, label]) => ({
    id: `screen.first_open.${id}`,
    run: async () => {
      await fresh();
      return timed(nav(label));
    },
  })),
  // Opening a bill's transaction from Recurrings: on its name, and on its category pill (a pill once swallowed the click).
  ...(['name', 'pill'] as const).map((where) => ({
    id: where === 'name' ? 'screen.recurring_to_transaction' : 'screen.recurring_to_transaction.pill',
    run: async () => {
      await fresh();
      await click('nav a', 'Recurrings');
      await js('__bench.settled()');
      const row = '[title="Open in Transactions"]';
      const t = await timed(() => click(where === 'name' ? `${row} [role=row] span span` : `${row} [role=row] > span:nth-last-child(3)`));
      if ((await js<string>('__bench.section()')) !== 'Transactions') throw new Error('the click did not open the transaction');
      return t;
    },
  })),
  {
    // Covering a budget gone over from its Dashboard card: from the click to the re-read Dashboard (the card gone and the
    // note shown). Sample data with Groceries' budget at $1 (?over=Groceries), since only it has spending this month.
    id: 'screen.cover_overrun',
    run: async () => {
      await fresh(`http://localhost:${PORT}/?over=Groceries`);
      // "Groceries is $560 over": late in a month an "is on pace to go over" card can rightly take its place.
      const card = 'article[aria-label^="Groceries is $"]';
      const t = await timed(() => click(`${card} button`));
      if (await js<boolean>(`!!document.querySelector(${JSON.stringify(card)})`)) throw new Error('the card is still there');
      return t;
    },
  },
  // ↓ to the next row, from the key to the details drawn: a list whose rows are all in the page, and the virtual one.
  ...(['Recurrings', 'Transactions'] as const).map((page) => ({
    id: `screen.arrow_down.${page.toLowerCase()}`,
    run: async () => {
      await fresh();
      await click('nav a', page);
      await js('__bench.settled()');
      const main = `main[aria-label="${page === 'Transactions' ? 'All transactions' : page}"]`;
      const current = () => js<string>(`document.querySelector('${main} [aria-current="true"]')?.textContent ?? ''`);
      const before = await current();
      const key = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 };
      const t = await timed(async () => {
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      });
      if ((await current()) === before) throw new Error('the arrow key did not move the row');
      return t;
    },
  })),
  {
    id: 'screen.search_type',
    run: async () => {
      await fresh();
      await click('button', 'Search');
      return timed(async () => {
        await send('Input.insertText', { text: 'golden' });
      });
    },
  },
  {
    // Copy for AI, last month: from the menu click to "Copied <month>" (two months of the data built into text).
    id: 'screen.copy_for_ai',
    run: async () => {
      await fresh();
      await click('button[aria-label="Copy for AI"]');
      await js('__bench.settled()');
      const t = await timed(() => click('[role=menuitem]', 'Last month'));
      if (!(await js<boolean>('/Copied/.test(document.querySelector(\'button[aria-label="Copy for AI"]\')?.textContent ?? "")'))) throw new Error('nothing was copied');
      return t;
    },
  },
  {
    // The slowest frame while scrolling Transactions top to bottom.
    id: 'screen.transactions_scroll',
    run: async () => {
      await fresh();
      await click('nav a', 'Transactions');
      await js('__bench.settled()');
      return js<number>(`(async () => {
        const row = document.querySelector('[role=row]');
        let box = row?.parentElement;
        while (box && !(box.scrollHeight > box.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        if (!box) throw new Error('no scrolling list');
        let worst = 0, last = performance.now();
        for (let i = 1; i <= 60; i++) {
          box.scrollTop = (box.scrollHeight * i) / 60;
          await new Promise((r) => requestAnimationFrame(r));
          const now = performance.now();
          worst = Math.max(worst, now - last);
          last = now;
        }
        return worst;
      })()`);
    },
  },
  {
    // A 500-row statement for a new account: from answering "Which account is this?" to the review drawn.
    id: 'screen.import_review500',
    run: async () => {
      await fresh();
      await click('nav a', 'Import');
      await js('__bench.settled()');
      await js(`(() => {
        const input = document.querySelector('input[aria-label="Choose files"]');
        const dt = new DataTransfer();
        dt.items.add(new File([${JSON.stringify(STATEMENT)}], 'Ally1234_Checking.csv', { type: 'text/csv' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await js(`(async () => { for (let i = 0; i < 300 && !document.querySelector('[aria-label*="Which account"]'); i++) await new Promise((r) => setTimeout(r, 50)); })()`);
      const t = await timed(() => click('[aria-label*="Which account"] button', 'Import'));
      if (!(await js<boolean>('!!document.querySelector(\'[aria-label^="Review "]\')'))) throw new Error('no review shown');
      return t;
    },
  },
];

// ---------- run ----------

const server = await startServer();
const profile = mkdtempSync(join(tmpdir(), 'sb-bench-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
try {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HELPERS });
  for (const b of BENCHES) {
    if (ONLY && ONLY !== b.id) continue;
    process.stderr.write(`bench: ${b.id} (${SIZE})\n`);
    const samples: number[] = [];
    let outcome: Outcome | null = null;
    for (let i = 0; i < WARMUPS + RUNS; i++) {
      try {
        const t = await Promise.race([b.run(), sleep(TIMEOUT_MS * 2).then(() => Promise.reject(new Error('timed out')))]);
        if (i >= WARMUPS) samples.push(t);
      } catch (e) {
        outcome = { status: 'failed', error: e instanceof Error ? e.message : String(e) };
        break;
      }
    }
    console.log(benchLine(b.id, SIZE, outcome ?? summarize(samples)));
  }
} finally {
  chrome.kill();
  server.kill();
}
