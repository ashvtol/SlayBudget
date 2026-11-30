// npm run bench: run the core and screen benchmarks, add the results to bench/history.jsonl and write bench/REPORT.md.
// Anything 20% or more slower than the last release on this machine is printed (a warning: nothing is blocked).
//
//   npm run bench [-- --only <id>] [-- --sizes S,M] [-- --core-only | --screen-only] [-- --no-save]
//
// --no-save (the release rehearsal): compare and warn, but add nothing to the history (the report goes to a temp file),
// so the release commit stays as it was approved. Each release's full run is recorded after it's published.

import { execSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compare, parseHistory, renderReport, stamp, type RunMeta } from './bench-lib.ts';

const args = process.argv.slice(2);
const arg = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const only = arg('--only');
const save = !args.includes('--no-save');
const sizes = arg('--sizes') ?? 'S,M,L';
const core = !args.includes('--screen-only') && (!only || only.startsWith('core.'));
const screen = !args.includes('--core-only') && (!only || only.startsWith('screen.'));

const sh = (cmd: string) => execSync(cmd, { encoding: 'utf8' }).trim();
/** "Mac14,9 Apple M2 Pro 32GB": runs only compare on the same machine. */
function machine(): string {
  try {
    return `${sh('sysctl -n hw.model')} ${sh('sysctl -n machdep.cpu.brand_string')} ${Math.round(Number(sh('sysctl -n hw.memsize')) / 2 ** 30)}GB`;
  } catch {
    return `${process.platform}-${process.arch}`;
  }
}
const started = new Date().toISOString();
const meta: RunMeta = {
  run: started,
  version: JSON.parse(readFileSync('package.json', 'utf8')).version,
  commit: sh('git rev-parse --short HEAD'),
  date: started,
  machine: machine(),
};

const lines: string[] = [];
const run = (cmd: string, cmdArgs: string[]) => {
  const r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 2 ** 20 });
  if (r.status !== 0) console.error(`bench: ${cmd} ${cmdArgs.join(' ')} exited with ${r.status}`);
  for (const l of r.stdout.split('\n')) {
    const s = stamp(l, meta);
    if (s) lines.push(s);
  }
};
if (core) run('cargo', ['run', '-q', '--release', '-p', 'slaybudget-core', '--features', 'bench', '--bin', 'bench', '--', '--sizes', sizes, ...(only ? ['--only', only] : [])]);
if (screen) run('node', ['scripts/bench-screen.ts', ...(only ? ['--only', only] : [])]);

const past = existsSync('bench/history.jsonl') ? readFileSync('bench/history.jsonl', 'utf8') : '';
const history = parseHistory(past + lines.join('\n'));
let reportPath = 'bench/REPORT.md';
if (save) {
  mkdirSync('bench', { recursive: true });
  if (lines.length) appendFileSync('bench/history.jsonl', lines.join('\n') + '\n');
} else reportPath = join(tmpdir(), `slaybudget-bench-${meta.commit}.md`);
writeFileSync(reportPath, renderReport(history, meta.run));

const rows = compare(history, meta.run);
const failed = rows.filter((r) => r.line.status !== 'ok');
const slower = rows.filter((r) => r.mark === 'slower');
console.log(save ? `bench: ${rows.length} results added to bench/history.jsonl; report in ${reportPath}` : `bench: ${rows.length} results compared (not saved); report in ${reportPath}`);
for (const r of slower) console.log(`bench: SLOWER ${r.line.id} (${r.line.size}): ${r.line.medianMs} ms, was ${r.last?.medianMs} ms in ${r.last?.version}`);
for (const r of failed) console.log(`bench: FAILED ${r.line.id} (${r.line.size}): ${r.line.error}`);
