import { useEffect, useState } from 'react';
import { Select } from '@/components/select';
import { Switch } from '@/components/switch';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { MONTH_START_SETTING, readStartDay } from '@/lib/cycle';
import { ipc } from '@/lib/ipc';
import { paycheckSources, paydaySuggestion } from '@/lib/paychecks';
import { SPREAD_BILLS_SETTING } from '@/lib/types';

/** 1st, 2nd, 3rd, 4th … 21st, 22nd, 23rd … 28th. */
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const titleCase = (s: string) => s.split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');

export const ROLLOVERS_KEY = 'budgets.rollovers';

/** Settings > Rollovers (Copilot): carry leftover budget into the next month. */
export function RolloversPane() {
  const [on, setOn] = useState<boolean | null>(null);
  const [spread, setSpread] = useState(true);
  const [startDay, setStartDay] = useState(1);
  const [payday, setPayday] = useState<{ day: number; from: string } | { day: null; reason: string } | null>(null);
  const today = useAnalyticsStore((s) => s.today);
  useEffect(() => {
    let live = true;
    void ipc()
      .getSetting(MONTH_START_SETTING)
      .then((v) => live && setStartDay(readStartDay(v)));
    const [y, m] = today.split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 5, 1)).toISOString().slice(0, 10);
    void ipc()
      .listTransactions({ profileId: null, from, to: today })
      .then((txs) => {
        if (!live) return;
        const s = paydaySuggestion(txs, today);
        setPayday(s && s.day != null ? { day: s.day, from: titleCase(paycheckSources(txs, today)[0].merchant) } : s);
      });
    void ipc()
      .getSetting(ROLLOVERS_KEY)
      .then((v) => live && setOn(v === '1'));
    // On unless switched off.
    void ipc()
      .getSetting(SPREAD_BILLS_SETTING)
      .then((v) => live && setSpread(v !== '0'));
    return () => {
      live = false;
    };
  }, [today]);
  const changeStart = async (day: number) => {
    setStartDay(day);
    await ipc().setSetting(MONTH_START_SETTING, String(day));
  };
  const change = async (next: boolean) => {
    setOn(next);
    await ipc().setSetting(ROLLOVERS_KEY, next ? '1' : '0');
  };
  const changeSpread = async (next: boolean) => {
    setSpread(next);
    await ipc().setSetting(SPREAD_BILLS_SETTING, next ? '1' : '0');
  };
  return (
    <div className="flex flex-col gap-3">
      <Switch label="Enable rollover" checked={on ?? false} onChange={(v) => void change(v)} />
      <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
        With rollover, what a category doesn't spend in a month carries into the next month, and overspending comes out of it. Choose which
        categories roll over when you edit their budget.
      </p>
      <div className="mt-3 flex flex-col gap-3 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
        <Switch label="Spread bills that aren't monthly over the year" checked={spread} onChange={(v) => void changeSpread(v)} />
        <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
          A yearly, quarterly or one-time bill sets aside a share each month in Free to spend, instead of taking the whole charge in the month it
          lands. Off, Free to spend sets aside only the bills due this month.
        </p>
      </div>
      <div className="mt-3 flex flex-col gap-3 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
        <label className="flex items-center justify-between gap-4 text-[13px]">
          Month starts on
          <Select aria-label="Month starts on" value={String(startDay)} onChange={(e) => void changeStart(Number(e.target.value))}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {ordinal(d)}
              </option>
            ))}
          </Select>
        </label>
        <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
          {startDay === 1
            ? 'Budgets, Cash flow and Free to spend use calendar months.'
            : `Each month runs from the ${ordinal(startDay)} to the ${ordinal(startDay - 1)} of the next, for budgets, Cash flow and Free to spend. Transactions and Recurrings keep calendar months.`}
        </p>
        {payday && (
          <p className="m-0 flex items-center gap-3 text-[12px]" style={{ color: 'var(--muted)' }}>
            {payday.day != null ? <span>{`Your ${payday.from} usually arrives on the ${ordinal(payday.day)}`}</span> : <span>{payday.reason}</span>}
            {payday.day != null && payday.day !== startDay && (
              <button type="button" className="font-medium" style={{ color: 'var(--accent)' }} onClick={() => void changeStart(payday.day)}>
                {`Start on the ${ordinal(payday.day)}`}
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
