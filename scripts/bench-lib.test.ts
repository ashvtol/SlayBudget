import { describe, expect, it } from 'vitest';
import { benchLine, summarize } from './bench-lib';

describe('bench-lib: the same statistics and lines as the Rust harness', () => {
  it('median and slowest of the timed runs (warm-ups already dropped)', () => {
    expect(summarize([4, 2, 5, 1, 3])).toEqual({ status: 'ok', medianMs: 3, slowestMs: 5, runs: 5 });
    expect(summarize([1, 2, 3, 10])).toEqual({ status: 'ok', medianMs: 2.5, slowestMs: 10, runs: 4 });
  });

  it('a line in the same order as the Rust one, three decimals', () => {
    expect(benchLine('screen.start', 'M', { status: 'ok', medianMs: 812.34567, slowestMs: 901, runs: 5 })).toBe(
      '{"id":"screen.start","size":"M","status":"ok","medianMs":812.346,"slowestMs":901,"runs":5}',
    );
    expect(benchLine('screen.start', 'M', { status: 'failed', error: 'timed out after 30 s' })).toBe(
      '{"id":"screen.start","size":"M","status":"failed","error":"timed out after 30 s"}',
    );
  });
});

import { formatChange, parseHistory, renderReport, type HistoryLine } from './bench-lib';

const h = (over: Partial<HistoryLine>): HistoryLine => ({
  v: 1, run: '2026-11-30T00:00:00Z', version: '0.12.0', commit: 'aaa', date: '2026-11-30T00:00:00Z', machine: 'Mac14,9 M2 Pro 32GB',
  id: 'core.open', size: 'M', status: 'ok', medianMs: 100, slowestMs: 110, runs: 5, ...over,
});

describe('bench-lib: history and report', () => {
  it('3. reads history lines, ignoring unknown fields and broken lines', () => {
    const text = [JSON.stringify({ ...h({}), extra: 'ignored' }), 'not json', '', JSON.stringify(h({ id: 'core.habits' }))].join('\n');
    expect(parseHistory(text).map((l) => l.id)).toEqual(['core.open', 'core.habits']);
  });

  it('shows every change in time and in percent, the sign always written', () => {
    expect(formatChange(41, 38)).toBe('+3 ms (+8%)');
    expect(formatChange(280, 1900)).toBe('−1,620 ms (−85%)');
    expect(formatChange(38, 38)).toBe('±0 ms (0%)');
    expect(formatChange(0.42, 0.4)).toBe('+0.02 ms (+5%)');
  });

  it('4, 5. compares the same machine only, with the last release and the one before; marks 20% slower or faster', () => {
    const history = [
      h({ run: 'r1', version: '0.11.0', medianMs: 100 }),
      h({ run: 'r1', version: '0.11.0', id: 'core.habits', medianMs: 50 }),
      h({ run: 'r2', version: '0.11.1', medianMs: 105 }),
      h({ run: 'r2', version: '0.11.1', id: 'core.habits', medianMs: 50 }),
      h({ run: 'rx', version: '0.11.1', machine: 'MacBookAir10,1 M1 8GB', medianMs: 900 }),
      h({ run: 'r3', version: '0.12.0', medianMs: 130 }),
      h({ run: 'r3', version: '0.12.0', id: 'core.habits', medianMs: 30 }),
    ];
    const report = renderReport(history, 'r3');
    expect(report).toContain('| core.open | M | 130 ms | 105 ms (0.11.1) | +25 ms (+24%) | 100 ms (0.11.0) | slower |');
    expect(report).toContain('| core.habits | M | 30 ms | 50 ms (0.11.1) | −20 ms (−40%) | 50 ms (0.11.0) | faster |');
    expect(report).not.toContain('900');
  });

  it('says when there is nothing earlier to compare with, and lists failures', () => {
    const report = renderReport([h({ run: 'r1' }), h({ run: 'r1', id: 'screen.start', status: 'failed', error: 'timed out', medianMs: undefined, slowestMs: undefined })], 'r1');
    expect(report).toContain('First run on this machine');
    expect(report).toContain('| screen.start | M | failed: timed out |');
  });
});

import { stamp } from './bench-lib';

describe('bench-lib: stamping a harness line for the history', () => {
  it('adds the run, version, commit, date and machine, keeping the harness fields in order', () => {
    const meta = { run: 'r9', version: '0.12.1', commit: 'abc1234', date: '2026-11-30T03:00:00Z', machine: 'Mac14,9 M2 Pro 32GB' };
    expect(stamp('{"id":"core.open","size":"S","status":"ok","medianMs":30.8,"slowestMs":31,"runs":5}', meta)).toBe(
      '{"v":1,"run":"r9","version":"0.12.1","commit":"abc1234","date":"2026-11-30T03:00:00Z","machine":"Mac14,9 M2 Pro 32GB","id":"core.open","size":"S","status":"ok","medianMs":30.8,"slowestMs":31,"runs":5}',
    );
    expect(stamp('not a result', meta)).toBeNull();
  });
});
