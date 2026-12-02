import { useNavStore } from '@/lib/stores/nav-store';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import type { Step, StepId } from './checklist-model';
import { useChecklistStore } from './checklist-store';

/** Where each step is done. */
function opener(id: StepId): () => void {
  const nav = useNavStore.getState();
  switch (id) {
    case 'import':
      return () => nav.go('import');
    case 'categories':
    case 'other':
      return () => nav.openCleanUpOther();
    case 'budgets':
      return () => nav.openPasteList();
    case 'budgets-month':
      return () => nav.go('categories');
    case 'bills':
    case 'answer':
      return () => nav.go('recurring');
    case 'balances':
      return () => nav.go('networth');
    case 'look-back':
      return () => nav.go('cashflow');
    case 'review':
      return () => {
        void useTransactionsStore.getState().applyFilter({ reviewed: false });
        nav.go('transactions');
      };
  }
}

/** Get started, or this month's check-in, at the top of the Dashboard. Steps tick themselves from your data. */
export function ChecklistCard() {
  const card = useChecklistStore((s) => s.card);
  const hide = useChecklistStore((s) => s.hide);
  if (!card) return null;
  const hideLabel = card.kind === 'start' ? 'Hide' : 'Hide for this month';
  const name = card.kind === 'start' ? 'Get started' : card.title;
  return (
    <section aria-label={name} className="rounded-[10px] border px-5 pb-3 pt-4" style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}>
      <header className="flex items-center gap-3">
        <h2 className="m-0 text-[14px] font-semibold">{card.title}</h2>
        <span className="text-[12px] tabular-nums" style={{ color: card.allDone ? 'var(--pos)' : 'var(--muted)' }}>
          {card.done} of {card.total} done
        </span>
        <button
          type="button"
          aria-label={card.kind === 'start' ? 'Hide Get started' : 'Hide for this month'}
          onClick={() => void hide()}
          className="label-caps ml-auto hover:opacity-80"
          style={{ color: 'var(--muted)' }}
        >
          {hideLabel}
        </button>
      </header>
      <div
        role="progressbar"
        aria-label="Steps done"
        aria-valuemin={0}
        aria-valuemax={card.total}
        aria-valuenow={card.done}
        className="mb-1 mt-3 h-[3px] overflow-hidden rounded-full"
        style={{ background: 'var(--line)' }}
      >
        <div className="h-full rounded-full" style={{ width: `${(card.done / card.total) * 100}%`, background: card.allDone ? 'var(--pos)' : 'var(--accent)' }} />
      </div>
      <ul className="m-0 list-none p-0">
        {card.steps.map((s) => (
          <StepRow key={s.id} step={s} />
        ))}
      </ul>
    </section>
  );
}

function StepRow({ step }: { step: Step }) {
  const label = step.count ? `${step.label}, ${step.count}` : step.label;
  return (
    <li aria-label={`${label}: ${step.done ? 'done' : 'to do'}`} className="h-[30px] border-b last:border-b-0" style={{ borderColor: 'var(--line)' }}>
      {/* One fixed-height row, done or not: only its words and color change. */}
      <button
        type="button"
        aria-label={label}
        onClick={opener(step.id)}
        className="flex h-full w-full items-center gap-2 text-left text-[13px] hover:opacity-80"
        style={{ color: step.done ? 'var(--muted)' : 'var(--text)' }}
      >
        <span className="flex-1 truncate">
          {step.label}
          {step.count && <span style={{ color: 'var(--muted)' }}> · {step.count}</span>}
        </span>
        {step.done ? (
          <span className="text-[12px] font-semibold" style={{ color: 'var(--pos)' }}>
            Done
          </span>
        ) : (
          <span aria-hidden="true" className="text-[14px]" style={{ color: 'var(--accent)' }}>
            ›
          </span>
        )}
      </button>
    </li>
  );
}
