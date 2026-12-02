import { CategoryPopup } from '@/components/category-popup';
import { useEffect, useMemo, useState } from 'react';
import { ipc } from '@/lib/ipc';
import { cleanMerchant } from '@/lib/merchant';
import type { Cadence, Category, NewRecurring, SavedRecurring, Transaction } from '@/lib/types';
import { Select } from '@/components/select';
import { MatchList } from '@/features/transactions/match-list';
import { useProfileStore } from '@/lib/stores/profile-store';

const FREQUENCIES: [Cadence, string][] = [
  ['weekly', 'Weekly'],
  ['biweekly', 'Every 2 weeks'],
  ['monthly', 'Monthly'],
  ['quarterly', 'Quarterly'],
  ['yearly', 'Annually'],
  ['biennial', 'Every 2 years'],
  ['triennial', 'Every 3 years'],
  ['quadrennial', 'Every 4 years'],
  ['once', 'Once'],
];

const MONTHS_STEP: Partial<Record<Cadence, number>> = { monthly: 1, quarterly: 3, yearly: 12, biennial: 24, triennial: 36, quadrennial: 48 };
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
/** `n` payments after `first` on its cadence (a due day past a short month's end falls on its last day). */
function stepDate(first: string, cadence: Cadence, n: number): string {
  const [y, m, d] = first.split('-').map(Number);
  if (cadence === 'weekly' || cadence === 'biweekly') {
    const at = new Date(Date.UTC(y, m - 1, d + n * (cadence === 'weekly' ? 7 : 14)));
    return at.toISOString().slice(0, 10);
  }
  const total = y * 12 + (m - 1) + n * (MONTHS_STEP[cadence] ?? 1);
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, new Date(Date.UTC(ny, nm, 0)).getUTCDate()))}`;
}
/** How many payments from `first` through `last`, on its cadence. */
function paymentsThrough(first: string, cadence: Cadence, last: string): number {
  let n = 0;
  while (n < 1000 && stepDate(first, cadence, n) <= last) n++;
  return n;
}
const longDay = (d: string) => `${SHORT[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;

const dollars = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
/** Dollars typed in a field as cents; empty or negative is not an amount (NaN). */
const toCents = (text: string) => {
  const t = text.replace(/[$,\s]/g, '');
  const n = Number(t);
  return t === '' || !Number.isFinite(n) || n < 0 ? Number.NaN : Math.round(n * 100);
};

// One fixed height: WebKit draws a select at its own height and ignores vertical padding.
const fieldClass = 'h-[34px] w-full rounded-md border bg-transparent px-2 text-[13px]';
const fieldStyle = { borderColor: 'var(--line-strong)', color: 'var(--text)', background: 'var(--panel)' } as const;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-[12px]" style={{ color: 'var(--muted)' }}>
      {label}
      {children}
    </label>
  );
}

/** A recurring bill's rules: name, what it matches, amount range, frequency, day, category.
 *  With `preview`, lists the past transactions the rules would claim (behind an ⓘ), all ticked: untick any to leave
 *  them out of the bill. */
export function RecurringForm({
  initial,
  categories,
  preview = false,
  onSave,
  onCancel,
}: {
  initial: NewRecurring;
  categories: Category[];
  preview?: boolean;
  /** `exclude`: matching transactions you unticked, to leave out of the bill. */
  onSave: (rule: NewRecurring, exclude: number[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [matchKind, setMatchKind] = useState(initial.matchKind);
  const [pattern, setPattern] = useState(initial.pattern);
  const [min, setMin] = useState(dollars(initial.minCents));
  const [max, setMax] = useState(dollars(initial.maxCents));
  const [frequency, setFrequency] = useState<Cadence>(initial.frequency);
  const [day, setDay] = useState(initial.dayOfMonth == null ? '' : String(initial.dayOfMonth));
  const [categoryId, setCategoryId] = useState<number | null>(initial.categoryId);
  const [also, setAlso] = useState((initial.alsoMatches ?? []).join(', '));
  const [paidBack, setPaidBack] = useState((initial.paidBackBy ?? []).join(', '));
  const [dueOn, setDueOn] = useState(initial.dueOn ?? '');
  const [saveFrom, setSaveFrom] = useState(initial.saveFrom ?? '');
  const [firstDue, setFirstDue] = useState(initial.firstDue ?? '');
  const [endsOn, setEndsOn] = useState(initial.endsOn ?? '');
  const [count, setCount] = useState('');
  const profiles = useProfileStore((st) => st.profiles);
  const viewing = useProfileStore((st) => st.activeProfileId);
  const [profileId, setProfileId] = useState<number | null>(initial.profileId !== undefined ? initial.profileId : viewing);
  const once = frequency === 'once';
  /** Why the dates can't be saved, if they can't. */
  const dateProblem = once && !isDate(dueOn)
    ? 'A one-time bill needs a due date.'
    : once && isDate(saveFrom) && saveFrom > dueOn
      ? "Saving can't start after the due date."
      : !once && isDate(firstDue) && isDate(endsOn) && endsOn < firstDue
      ? "The last payment can't be before the first."
      : null;
  const [matches, setMatches] = useState<Transaction[] | null>(null);
  /** Matching transactions you unticked; they stay unticked while the rule changes. */
  const [unticked, setUnticked] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** A new bill: the bills you already have, to warn before saving a second copy of one. */
  const [existing, setExisting] = useState<SavedRecurring[]>([]);
  useEffect(() => {
    if (!preview) return;
    let live = true;
    void ipc()
      .listRecurring(null)
      .then((rs) => live && setExisting(rs.flatMap((r) => (r.saved && r.saved.status !== 'archived' ? [r.saved] : []))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [preview]);

  const rule = useMemo<NewRecurring | null>(() => {
    const minCents = toCents(min);
    const maxCents = toCents(max);
    const dayNum = day.trim() === '' ? null : Number(day);
    if (!name.trim() || !pattern.trim() || Number.isNaN(minCents) || Number.isNaN(maxCents) || maxCents < minCents) return null;
    if (dayNum != null && (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31)) return null;
    if (dateProblem) return null;
    const date = (d: string) => (isDate(d) ? d : null);
    const names = (text: string) => text.split(',').map((n) => n.trim()).filter(Boolean);
    // Left empty: still undecided if it never was decided, else "not paid back".
    const paidBackBy = names(paidBack).length > 0 ? names(paidBack) : initial.paidBackBy == null ? null : [];
    return {
      name: name.trim(), categoryId, matchKind, pattern: pattern.trim(), minCents, maxCents, frequency, dayOfMonth: once ? null : dayNum,
      alsoMatches: names(also), paidBackBy,
      dueOn: once ? date(dueOn) : null, saveFrom: once ? date(saveFrom) : null,
      firstDue: once ? null : date(firstDue), endsOn: once ? null : date(endsOn),
      profileId,
    };
  }, [name, categoryId, matchKind, pattern, min, max, frequency, day, also, paidBack, initial.paidBackBy, once, dateProblem, dueOn, saveFrom, firstDue, endsOn, profileId]);

  /** "Number of payments": the end date is the first payment and that many less one steps of its cadence. */
  function setPayments(text: string) {
    setCount(text);
    const n = Number(text);
    if (isDate(firstDue) && Number.isInteger(n) && n >= 1) setEndsOn(stepDate(firstDue, frequency, n - 1));
  }
  const payments = !once && isDate(firstDue) && isDate(endsOn) && endsOn >= firstDue ? paymentsThrough(firstDue, frequency, endsOn) : null;

  useEffect(() => {
    if (!preview || !rule) return;
    let live = true;
    void ipc()
      .previewRecurringMatches(rule)
      .then((m) => live && setMatches(m));
    return () => {
      live = false;
    };
  }, [preview, rule]);

  async function save() {
    if (!rule) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(rule, (matches ?? []).filter((t) => unticked.has(t.id)).map((t) => t.id));
    } catch (e) {
      setError(`Couldn’t save: ${(e as Error).message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const twin = existing.find((s) => s.matchKind === matchKind && s.pattern.trim().toLowerCase() === pattern.trim().toLowerCase());
  const sortedCategories = [...categories].filter((c) => !c.archived && c.kind === 'expense').sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="flex flex-col gap-3">
      <Field label="Name">
        <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} style={fieldStyle} />
      </Field>
      <div className="flex flex-col gap-1 text-[12px]" style={{ color: 'var(--muted)' }}>
        Matches
        <div className="flex gap-3" role="radiogroup" aria-label="Match by">
          <label className="flex items-center gap-1.5" style={{ color: 'var(--text)' }}>
            <input type="radio" checked={matchKind === 'merchant'} onChange={() => setMatchKind('merchant')} /> Exact name
          </label>
          <label className="flex items-center gap-1.5" style={{ color: 'var(--text)' }}>
            <input type="radio" checked={matchKind === 'contains'} onChange={() => setMatchKind('contains')} /> Name contains
          </label>
        </div>
        <input aria-label="Match text" value={pattern} onChange={(e) => setPattern(e.target.value)} className={fieldClass} style={fieldStyle} />
      </div>
      <Field label="Also matches (other names it goes by, separated by commas)">
        <input aria-label="Also matches" value={also} onChange={(e) => setAlso(e.target.value)} placeholder="e.g. wmt plus" className={fieldClass} style={fieldStyle} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From ($)">
          <input aria-label="Minimum amount" value={min} onChange={(e) => setMin(e.target.value)} className={fieldClass} style={fieldStyle} />
        </Field>
        <Field label="To ($)">
          <input aria-label="Maximum amount" value={max} onChange={(e) => setMax(e.target.value)} className={fieldClass} style={fieldStyle} />
        </Field>
        <Field label="Frequency">
          <Select className="w-full" selectClassName="h-[34px]" aria-label="Frequency" value={frequency} onChange={(e) => { setFrequency(e.target.value as Cadence); setCount(''); }}>
            {FREQUENCIES.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </Select>
        </Field>
        {once ? (
          <Field label="Due date">
            <input type="date" aria-label="Due date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className={fieldClass} style={fieldStyle} />
          </Field>
        ) : (
          <Field label="Day of month (blank = any)">
            <input aria-label="Day of month" value={day} onChange={(e) => setDay(e.target.value)} className={fieldClass} style={fieldStyle} />
          </Field>
        )}
        {once ? (
          <Field label="Start saving from (blank = today)">
            <input type="date" aria-label="Start saving from" value={saveFrom} onChange={(e) => setSaveFrom(e.target.value)} className={fieldClass} style={fieldStyle} />
          </Field>
        ) : (
          <>
            <Field label="First payment (optional)">
              <input type="date" aria-label="First payment" value={firstDue} onChange={(e) => { setFirstDue(e.target.value); setCount(''); }} className={fieldClass} style={fieldStyle} />
            </Field>
            <Field label="Ends on (blank = no end)">
              <input type="date" aria-label="Ends on" value={endsOn} onChange={(e) => { setEndsOn(e.target.value); setCount(''); }} className={fieldClass} style={fieldStyle} />
            </Field>
            <Field label="Or calculate from number of payments">
              <input
                type="number"
                min={1}
                aria-label="Number of payments"
                value={count}
                disabled={!isDate(firstDue)}
                placeholder={isDate(firstDue) ? 'e.g. 12' : 'Set the first payment'}
                onChange={(e) => setPayments(e.target.value)}
                className={`${fieldClass} disabled:opacity-50`}
                style={fieldStyle}
              />
            </Field>
          </>
        )}
      </div>
      {payments != null && (
        <p className="m-0 -mt-1 text-[12px]" style={{ color: 'var(--muted)' }}>
          {payments} payment{payments === 1 ? '' : 's'}, the last on {longDay(endsOn)}
        </p>
      )}
      {profiles.length > 1 && (
        <Field label="Profile">
          <Select className="w-full" selectClassName="h-[34px]" aria-label="Profile" value={profileId == null ? '' : String(profileId)} onChange={(e) => setProfileId(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">Anyone</option>
            {profiles.map((p) => (
              <option key={p.id} value={String(p.id)}>{p.name}</option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Category">
        <CategoryPopup
          className="w-full"
          buttonClassName="h-[34px]"
          label="Category"
          categories={sortedCategories}
          value={categoryId}
          placeholder="From its transactions"
          noneLabel="From its transactions"
          onChange={setCategoryId}
        />
      </Field>
      <Field label="Paid back by (credits that refund it, separated by commas)">
        <input aria-label="Paid back by" value={paidBack} onChange={(e) => setPaidBack(e.target.value)} placeholder="e.g. Platinum Walmart+" className={fieldClass} style={fieldStyle} />
      </Field>
      {preview && matches != null && (
        <MatchList
          rows={matches.map((transaction) => ({ transaction }))}
          ticked={new Set(matches.filter((t) => !unticked.has(t.id)).map((t) => t.id))}
          onChange={(next) => setUnticked(new Set(matches.filter((t) => !next.has(t.id)).map((t) => t.id)))}
          categoriesById={Object.fromEntries(categories.map((c) => [c.id, c]))}
        />
      )}
      {dateProblem ? (
        <p className="m-0 text-[12px]" style={{ color: 'var(--warn)' }}>{dateProblem}</p>
      ) : (
        !rule && <p className="m-0 text-[12px]" style={{ color: 'var(--warn)' }}>Fill in a name, what to match, and an amount range (from is at most to).</p>
      )}
      {twin && <p className="m-0 text-[12px]" style={{ color: 'var(--warn)' }}>You already have {twin.name} with this rule. Saving makes a second bill.</p>}
      {error && <p className="m-0 text-[12px]" style={{ color: 'var(--neg)' }}>{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>
          Cancel
        </button>
        <button type="button" disabled={!rule || busy} onClick={() => void save()} className="rounded-md px-3 py-1.5 text-[12px] font-semibold disabled:opacity-40" style={{ background: 'var(--accent)', color: 'var(--bg)' }}>
          Save
        </button>
      </div>
    </div>
  );
}

/** Centered modal frame used by the recurring dialogs. It keeps to the window: a long list scrolls inside it. */
export function Modal({ label, role = 'dialog', onClose, children }: { label: string; role?: 'dialog' | 'alertdialog'; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center" style={{ background: 'color-mix(in srgb, black 45%, transparent)' }}>
      <div
        role={role}
        aria-modal="true"
        aria-label={label}
        className="flex w-[440px] flex-col rounded-xl border p-5 shadow-2xl"
        style={{ maxHeight: '85vh', background: 'var(--panel)', borderColor: 'var(--line-strong)', color: 'var(--text)' }}
      >
        <h2 className="m-0 mb-4 shrink-0 text-[16px] font-semibold">{label}</h2>
        <div className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1">{children}</div>
      </div>
    </div>
  );
}

/** "+" on Recurrings: search a transaction by name, then confirm its prefilled rules. */
export function NewRecurringDialog({
  transactions,
  categories,
  onCreated,
  onClose,
}: {
  transactions: Transaction[];
  categories: Category[];
  onCreated: (id: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<NewRecurring | null>(null);
  const latestByMerchant = useMemo(() => {
    const seen = new Map<string, Transaction>();
    for (const t of [...transactions].sort((a, b) => b.postedOn.localeCompare(a.postedOn))) {
      if (t.amountCents < 0 && !seen.has(t.merchant)) seen.set(t.merchant, t);
    }
    return [...seen.values()];
  }, [transactions]);
  const q = query.trim().toLowerCase();
  const results = q ? latestByMerchant.filter((t) => cleanMerchant(t.merchant).toLowerCase().includes(q)).slice(0, 8) : [];

  return (
    <Modal label="New recurring" onClose={onClose}>
      {draft ? (
        <RecurringForm
          initial={draft}
          categories={categories}
          preview
          onCancel={onClose}
          onSave={async (rule, exclude) => onCreated(await ipc().createRecurring(rule, exclude))}
        />
      ) : (
        <div className="flex flex-col gap-2">
          <input
            autoFocus
            aria-label="Search transactions"
            placeholder="Search a name, e.g. Netflix"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`field-bare ${fieldClass}`}
            style={fieldStyle}
          />
          {results.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => void ipc().draftRecurring(t.id).then(setDraft)}
              className="flex h-[30px] items-center justify-between rounded-md px-2 text-left text-[13px] hover:bg-[var(--hover)]"
            >
              <span>{cleanMerchant(t.merchant)}</span>
              <span style={{ color: 'var(--muted)' }}>{t.postedOn}</span>
            </button>
          ))}
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
