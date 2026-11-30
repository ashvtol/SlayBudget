import { useState } from 'react';
import { Money } from '@/components/money';
import { leftToPlan, planState } from './plan';

export interface PlanBlockProps {
  monthName: string;
  /** Your take-home a month; null until you set it. */
  takeHomeCents: number | null;
  takeHomeSuggestion: { cents: number; reason: string } | null;
  /** What you save each month; null until you set it. */
  savingsCents: number | null;
  savingsSuggestionCents: number | null;
  budgetsCents: number;
  bills: { cents: number; items: { id: number; name: string; cents: number }[] };
  /** null clears it. */
  onTakeHome(cents: number | null): void;
  onSavings(cents: number | null): void;
  onBudgets(): void;
  onBill(id: number): void;
}

const STATE = {
  left: { color: 'var(--text)' },
  planned: { color: 'var(--pos)' },
  over: { color: 'var(--warn)' },
} as const;

/** "8,100" or "$8,100.50" as cents; empty is null; anything else undefined (ignored). */
function parseCents(text: string): number | null | undefined {
  const t = text.replace(/[$,\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : undefined;
}

/** An amount you can edit in place: the button and its field share one fixed box, so nothing moves. */
function EditableAmount({ label, cents, onSave, placeholder, minus = false }: { label: string; cents: number | null; onSave(c: number | null): void; placeholder: string; /** Shown as taken away (−$1,500). */ minus?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const box = 'h-[26px] w-[120px] rounded-md text-right text-[14px] tabular-nums';
  const done = () => {
    const c = parseCents(text);
    setEditing(false);
    if (c !== undefined) onSave(c);
  };
  if (editing) {
    return (
      <input
        aria-label={label}
        autoFocus
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done();
          if (e.key === 'Escape') setEditing(false);
        }}
        className={`${box} field-bare border px-2 outline-none`}
        style={{ borderColor: 'var(--line-strong)', background: 'var(--bg)', color: 'var(--text)' }}
      />
    );
  }
  return (
    <button
      type="button"
      aria-label={`Edit ${label.toLowerCase()}`}
      onClick={() => {
        setText(cents == null ? '' : String(cents / 100));
        setEditing(true);
      }}
      className={`${box} border border-transparent px-2 hover:border-[var(--line-strong)]`}
    >
      {cents == null ? (
        <span style={{ color: 'var(--muted)' }}>{placeholder}</span>
      ) : (
        <>
          {minus && '−'}
          <Money cents={cents} decimals={false} />
        </>
      )}
    </button>
  );
}

function UseButton({ cents, onUse }: { cents: number; onUse(c: number): void }) {
  return (
    <button type="button" onClick={() => onUse(cents)} className="text-[12px] font-medium" style={{ color: 'var(--accent)' }}>
      Use <Money cents={cents} decimals={false} still />
    </button>
  );
}

const Minus = ({ cents }: { cents: number }) => (
  <span className="w-[120px] px-2 text-right text-[14px] tabular-nums">
    −<Money cents={cents} decimals={false} />
  </span>
);

/** Left to plan: what your take-home leaves after budgets, the bills no budget covers, and what you save. */
export function PlanBlock(p: PlanBlockProps) {
  const [showBills, setShowBills] = useState(false);
  const row = 'flex min-h-[30px] items-center justify-between gap-4 text-[13px]';
  const left = p.takeHomeCents == null ? null : leftToPlan({ takeHomeCents: p.takeHomeCents, budgetsCents: p.budgetsCents, billsCents: p.bills.cents, savingsCents: p.savingsCents ?? 0 });
  const state = left == null ? null : planState(left);
  return (
    <section aria-label="Plan" className="flex flex-col gap-1 rounded-[10px] border px-8 py-6" style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}>
      <div className="label-caps mb-2" style={{ color: 'var(--muted)' }}>
        Plan · {p.monthName}
      </div>

      {p.takeHomeCents == null && (
        <div className="mb-2 flex flex-col gap-1 text-[13px]">
          <div>Add your take-home pay to plan the month</div>
          {p.takeHomeSuggestion && (
            <div className="flex items-center gap-2" style={{ color: 'var(--muted)' }}>
              <UseButton cents={p.takeHomeSuggestion.cents} onUse={p.onTakeHome} />
              <span>{p.takeHomeSuggestion.reason}</span>
            </div>
          )}
        </div>
      )}

      <div className={row}>
        <span>Take-home</span>
        <EditableAmount label="Take-home" cents={p.takeHomeCents} onSave={p.onTakeHome} placeholder="Add" />
      </div>
      <div className={row}>
        <button type="button" onClick={p.onBudgets} className="text-left hover:underline">
          Budgets
        </button>
        <Minus cents={p.budgetsCents} />
      </div>
      <div className={row}>
        <button type="button" aria-expanded={showBills} onClick={() => setShowBills((v) => !v)} className="text-left hover:underline">
          Bills outside budgets
          <svg aria-hidden viewBox="0 0 10 10" className="ml-1 inline-block h-[10px] w-[10px]" style={{ color: 'var(--muted)', transform: showBills ? 'rotate(90deg)' : undefined }}>
            <path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
        <Minus cents={p.bills.cents} />
      </div>
      {showBills && (
        <ul className="mb-1 flex flex-col pl-4 text-[12px]" style={{ color: 'var(--muted)' }}>
          {p.bills.items.length === 0 && <li>None: every bill sits in a budgeted category</li>}
          {p.bills.items.map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => p.onBill(b.id)} className="flex w-full justify-between py-0.5 hover:underline">
                <span>{b.name}</span>
                <span className="px-2">
                  <Money cents={b.cents} decimals={false} tone="muted" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={row}>
        <span className="flex items-center gap-2">
          Save each month
          {p.savingsCents == null && p.savingsSuggestionCents != null && <UseButton cents={p.savingsSuggestionCents} onUse={p.onSavings} />}
        </span>
        <EditableAmount label="Savings" cents={p.savingsCents} onSave={p.onSavings} placeholder="Add" minus />
      </div>

      {left != null && state && (
        <div className="mt-2 flex items-center justify-between border-t pt-3" style={{ borderColor: 'var(--line)' }}>
          <span className="text-[13px]" style={{ color: 'var(--muted)' }}>
            Left to plan
          </span>
          <span role="status" className="text-[15px] font-semibold" style={STATE[state]}>
            {state === 'planned' ? 'All planned' : state === 'over' ? (
              <>
                Over-planned by <Money cents={-left} decimals={false} tone="default" className="text-inherit" />
              </>
            ) : (
              <>
                <Money cents={left} decimals={false} /> left to plan
              </>
            )}
          </span>
        </div>
      )}
    </section>
  );
}
