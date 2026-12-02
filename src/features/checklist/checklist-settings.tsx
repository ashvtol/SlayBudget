import { useEffect, useState } from 'react';
import { Switch } from '@/components/switch';
import { ipc } from '@/lib/ipc';
import { KEYS } from './checklist-store';

const muted = { color: 'var(--muted)' };

/** Settings › Notifications and reminders: the Dashboard's monthly check-in, and Get started once it was hidden. */
export function ChecklistSettings() {
  const [state, setState] = useState<{ monthly: boolean; start: boolean } | null>(null);
  useEffect(() => {
    void Promise.all([ipc().getSetting(KEYS.monthly), ipc().getSetting(KEYS.startHidden)]).then(([monthly, hidden]) =>
      setState({ monthly: monthly !== '0', start: hidden !== '1' }),
    );
  }, []);
  if (!state) return null;
  const row = (label: string, hint: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label className="flex items-center justify-between gap-4 py-3" style={{ borderTop: '1px solid var(--line)' }}>
      <span className="flex flex-col">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs" style={muted}>
          {hint}
        </span>
      </span>
      <Switch label={label} hideLabel size="md" checked={checked} onChange={onChange} />
    </label>
  );
  return (
    <div role="group" aria-label="Dashboard checklist">
      {row('Monthly check-in', "A short list on the Dashboard for each month's first 7 days: new transactions, Other, bills, last month and budgets.", state.monthly, (v) => {
        setState({ ...state, monthly: v });
        void ipc().setSetting(KEYS.monthly, v ? '1' : '0');
      })}
      {row('Show Get started', 'The setup list at the top of the Dashboard, until every step is done.', state.start, (v) => {
        setState({ ...state, start: v });
        void ipc().setSetting(KEYS.startHidden, v ? '0' : '1');
      })}
    </div>
  );
}
