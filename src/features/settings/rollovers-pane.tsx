import { useEffect, useState } from 'react';
import { Switch } from '@/components/switch';
import { ipc } from '@/lib/ipc';
import { SPREAD_BILLS_SETTING } from '@/lib/types';

export const ROLLOVERS_KEY = 'budgets.rollovers';

/** Settings > Rollovers (Copilot): carry leftover budget into the next month. */
export function RolloversPane() {
  const [on, setOn] = useState<boolean | null>(null);
  const [spread, setSpread] = useState(true);
  useEffect(() => {
    let live = true;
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
  }, []);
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
    </div>
  );
}
