// npm run bench:report: rewrite bench/REPORT.md for the latest run in bench/history.jsonl.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseHistory, renderReport } from './bench-lib.ts';

const history = parseHistory(readFileSync('bench/history.jsonl', 'utf8'));
const latest = history.at(-1)?.run;
if (!latest) {
  console.error('bench:report: no runs in bench/history.jsonl yet (npm run bench)');
  process.exit(1);
}
writeFileSync('bench/REPORT.md', renderReport(history, latest));
console.log('bench:report: wrote bench/REPORT.md');
