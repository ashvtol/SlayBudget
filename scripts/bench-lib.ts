// Shared by the benchmark scripts: statistics and the history line, the same as the Rust harness
// (crates/core/src/bench_stats.rs), so core and screen results read alike.

export type Outcome = { status: 'ok'; medianMs: number; slowestMs: number; runs: number } | { status: 'failed'; error: string };

/** Median and slowest of the timed runs (warm-ups are dropped before this). */
export function summarize(samples: number[]): Outcome {
  if (samples.length === 0) return { status: 'failed', error: 'no timed runs' };
  const s = [...samples].sort((a, b) => a - b);
  const n = s.length;
  const medianMs = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  return { status: 'ok', medianMs, slowestMs: s[n - 1], runs: n };
}

const ms = (x: number) => Math.round(x * 1000) / 1000;

/** `{"id":…,"size":…,"status":"ok","medianMs":…,"slowestMs":…,"runs":…}` (or failed with its error), in that order. */
export function benchLine(id: string, size: string, o: Outcome): string {
  const head = `{"id":${JSON.stringify(id)},"size":${JSON.stringify(size)}`;
  return o.status === 'ok'
    ? `${head},"status":"ok","medianMs":${ms(o.medianMs)},"slowestMs":${ms(o.slowestMs)},"runs":${o.runs}}`
    : `${head},"status":"failed","error":${JSON.stringify(o.error)}}`;
}

/** One benchmark result in bench/history.jsonl. */
export interface HistoryLine {
  v: 1;
  /** The run it belongs to (its start time): every line of one `npm run bench` shares it. */
  run: string;
  version: string;
  commit: string;
  date: string;
  /** Mac model, chip and memory: only runs on the same machine are compared. */
  machine: string;
  id: string;
  size: string;
  status: 'ok' | 'failed';
  medianMs?: number;
  slowestMs?: number;
  runs?: number;
  error?: string;
}

/** The history's lines; broken lines are skipped and unknown fields ignored. */
export function parseHistory(text: string): HistoryLine[] {
  const out: HistoryLine[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    try {
      const x = JSON.parse(raw);
      if (typeof x.id === 'string' && typeof x.run === 'string' && typeof x.machine === 'string') out.push(x as HistoryLine);
    } catch {
      /* a broken line: skipped */
    }
  }
  return out;
}

/** "0.42", "4.9", "41", "1,620". */
function fmtMs(x: number): string {
  const a = Math.abs(x);
  if (a === 0) return '0';
  if (a < 1) return String(Math.round(a * 100) / 100);
  if (a < 100) return String(Math.round(a * 10) / 10);
  return Math.round(a).toLocaleString('en-US');
}

/** "+3 ms (+8%)", "−1,620 ms (−85%)", "±0 ms (0%)": the change from `before` to `now`, in time and percent. */
export function formatChange(now: number, before: number): string {
  const diff = Math.round((now - before) * 1000) / 1000;
  const pct = before > 0 ? Math.round((diff / before) * 100) : 0;
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '±';
  const pctText = pct === 0 ? '0%' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`;
  return `${sign}${fmtMs(diff)} ms (${pctText})`;
}

/** 20% slower or faster than the last release is worth a mark. */
export const MARK_PERCENT = 20;

/** The marks for `run` against the last release on the same machine: { id size → 'slower' | 'faster' }. */
export function compare(history: HistoryLine[], run: string) {
  const current = history.filter((l) => l.run === run);
  const machine = current[0]?.machine;
  const version = current[0]?.version;
  // Earlier releases on this machine, newest first; each version's latest run stands for it.
  const earlier = history.filter((l) => l.machine === machine && l.run !== run && l.version !== version);
  const versions: string[] = [];
  for (let i = earlier.length - 1; i >= 0; i--) if (!versions.includes(earlier[i].version)) versions.push(earlier[i].version);
  const latestOf = (v: string | undefined, id: string, size: string) => {
    if (!v) return undefined;
    for (let i = earlier.length - 1; i >= 0; i--) {
      const l = earlier[i];
      if (l.version === v && l.id === id && l.size === size && l.status === 'ok') return l;
    }
    return undefined;
  };
  return current.map((l) => {
    const last = latestOf(versions[0], l.id, l.size);
    const before = latestOf(versions[1], l.id, l.size);
    const pct = l.status === 'ok' && last?.medianMs ? ((l.medianMs! - last.medianMs) / last.medianMs) * 100 : 0;
    const mark = pct >= MARK_PERCENT ? 'slower' : pct <= -MARK_PERCENT ? 'faster' : '';
    return { line: l, last, before, mark, versions };
  });
}

/** bench/REPORT.md for `run`: each benchmark against the last release and the one before, on the same machine. */
export function renderReport(history: HistoryLine[], run: string): string {
  const rows = compare(history, run);
  const head = rows[0]?.line;
  if (!head) return '# Benchmarks\n\nNo run found.\n';
  const out = [
    '# Benchmarks',
    '',
    `Run ${head.date} · ${head.version} (${head.commit}) · ${head.machine}`,
    '',
    'Medians of 5 timed runs after 2 warm-ups. Compared only with runs on the same machine; "slower" and "faster" mark',
    `a change of ${MARK_PERCENT}% or more against the last release.`,
    '',
  ];
  if (!rows.some((r) => r.last)) out.push('First run on this machine: nothing earlier to compare with.', '');
  const [lastV, beforeV] = rows[0].versions;
  out.push(`| Benchmark | Size | This run | Last release${lastV ? ` (${lastV})` : ''} | Change | Release before${beforeV ? ` (${beforeV})` : ''} | |`, '|---|---|---|---|---|---|---|');
  for (const { line: l, last, before, mark } of rows) {
    if (l.status !== 'ok') {
      out.push(`| ${l.id} | ${l.size} | failed: ${l.error ?? 'unknown'} |`);
      continue;
    }
    const cell = (x?: HistoryLine) => (x?.medianMs != null ? `${fmtMs(x.medianMs)} ms (${x.version})` : '—');
    const change = last?.medianMs != null ? formatChange(l.medianMs!, last.medianMs) : '—';
    out.push(`| ${l.id} | ${l.size} | ${fmtMs(l.medianMs!)} ms | ${cell(last)} | ${change} | ${cell(before)} | ${mark} |`);
  }
  return out.join('\n') + '\n';
}

export interface RunMeta {
  run: string;
  version: string;
  commit: string;
  date: string;
  machine: string;
}

/** A harness line with the run's version, commit, date and machine in front, ready for the history; null if it isn't
 *  a result line. */
export function stamp(line: string, meta: RunMeta): string | null {
  try {
    const x = JSON.parse(line);
    if (typeof x.id !== 'string') return null;
    return JSON.stringify({ v: 1, ...meta, ...x });
  } catch {
    return null;
  }
}
