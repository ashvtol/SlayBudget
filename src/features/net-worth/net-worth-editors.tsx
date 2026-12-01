import { useState, type ReactNode } from 'react';
import { Button } from '@/components/button';
import { SegmentedControl } from '@/components/segmented-control';
import { Select } from '@/components/select';
import { displayCurrency } from '@/features/currency/currency-store';
import { ipc } from '@/lib/ipc';
import type { AccountLine, AssetKind, AssetLine, DebtKind, DebtLine, Goal, Source } from '@/lib/types';
import { balanceSourceLine, debtLines } from './net-worth-model';

const ASSET_KINDS: { id: AssetKind; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'vehicle', label: 'Vehicle' },
  { id: 'cash', label: 'Cash' },
  { id: 'metals', label: 'Metals' },
  { id: 'investments', label: 'Investments' },
  { id: 'other', label: 'Other' },
];
const DEBT_KINDS: { id: DebtKind; label: string }[] = [
  { id: 'mortgage', label: 'Mortgage' },
  { id: 'car', label: 'Car loan' },
  { id: 'student', label: 'Student loan' },
  { id: 'personal', label: 'Personal loan' },
  { id: 'other', label: 'Other' },
];

/** "5,000" or "$5,000.50" as cents; empty is null; anything else undefined. */
export function parseCents(text: string): number | null | undefined {
  const t = text.replace(/[$,\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : undefined;
}
const toText = (cents: number | null | undefined) => (cents == null ? '' : String(cents / 100));

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4 text-[13px]">
      <span>{label}</span>
      {children}
    </label>
  );
}
const inputClass = 'field-bare h-[28px] w-[200px] rounded-md border px-2 text-right text-[13px] outline-none';
const inputStyle = { borderColor: 'var(--line-strong)', background: 'var(--bg)', color: 'var(--text)' };

function TextInput({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  // Names read from the left; amounts line up on the right.
  const text = label === 'Name';
  return (
    <Field label={label}>
      <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputClass} ${text ? '!text-left' : ''}`} style={inputStyle} inputMode={text ? 'text' : 'decimal'} />
    </Field>
  );
}
function DateInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input type="date" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} style={inputStyle} />
    </Field>
  );
}

function Form({ note, error, onSave, onDelete, children }: { note?: ReactNode; error: string | null; onSave: () => void; onDelete?: () => void; children: ReactNode }) {
  return (
    <form
      className="flex flex-col gap-3 px-8 py-6"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      {note && (
        <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
          {note}
        </p>
      )}
      {children}
      <p role="alert" className="m-0 min-h-[18px] text-[12px]" style={{ color: 'var(--neg)' }}>
        {error ?? ''}
      </p>
      <div className="flex justify-between">
        {onDelete ? (
          <Button variant="destructive" onClick={onDelete}>
            Delete
          </Button>
        ) : (
          <span />
        )}
        <Button variant="primary" type="submit">
          Save
        </Button>
      </div>
    </form>
  );
}

const run = async (f: () => Promise<unknown>, setError: (e: string | null) => void, onDone: () => void) => {
  try {
    await f();
    onDone();
  } catch (e) {
    setError(e instanceof Error ? e.message : String(e));
  }
};

/** An account's balance: "Balance today", or for a card "I owe" (saved as owed). */
export function AccountEditor({ account, today, onDone }: { account: AccountLine; today: string; onDone: () => void }) {
  // A card owes; an account you haven't said the type of can be either.
  const [owes, setOwes] = useState(account.accountType === 'card' || (account.balance?.cents ?? 0) < 0);
  const card = account.accountType === 'card' || (account.accountType == null && owes);
  const [amount, setAmount] = useState('');
  const [on, setOn] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const label = card ? 'I owe' : 'Balance today';
  return (
    <Form
      note={account.balance ? `${balanceSourceLine(account.balance)}. A balance you set follows your transactions from its date.` : 'Nothing tells this account\'s balance yet. Set it once; it follows your transactions from then on.'}
      error={error}
      onSave={() => {
        const cents = parseCents(amount);
        if (cents == null) return setError('Type an amount');
        void run(() => ipc().setAccountBalance(account.sourceId, card ? -cents : cents, on), setError, onDone);
      }}
    >
      {account.accountType == null && (
        <Field label="This account">
          <SegmentedControl
            aria-label="This account"
            options={[
              { id: 'holds', label: 'Balance' },
              { id: 'owes', label: 'I owe' },
            ]}
            value={owes ? 'owes' : 'holds'}
            onChange={(v) => setOwes(v === 'owes')}
          />
        </Field>
      )}
      <TextInput label={label} value={amount} onChange={setAmount} placeholder="0.00" />
      <DateInput label="On" value={on} onChange={setOn} />
    </Form>
  );
}

/** A new asset, or an existing one's name, kind and value (a new value keeps the old ones as history). */
export function AssetEditor({ asset, today, profileId, onDone }: { asset?: AssetLine; today: string; profileId: number | null; onDone: () => void }) {
  const [name, setName] = useState(asset?.name ?? '');
  const [kind, setKind] = useState<AssetKind>(asset?.kind ?? 'home');
  const [value, setValue] = useState(toText(asset?.cents));
  const [on, setOn] = useState(today);
  const [error, setError] = useState<string | null>(null);
  return (
    <Form
      error={error}
      onDelete={asset ? () => void run(() => ipc().deleteAsset(asset.id), setError, onDone) : undefined}
      onSave={() => {
        const cents = parseCents(value);
        if (cents == null) return setError('Type its value');
        void run(
          async () => {
            if (!asset) return ipc().addAsset({ name, kind, profileId, cents, on });
            await ipc().updateAsset(asset.id, name, kind, asset.profileId);
            if (cents !== asset.cents) await ipc().setAssetValue(asset.id, cents, on);
          },
          setError,
          onDone,
        );
      }}
    >
      <TextInput label="Name" value={name} onChange={setName} placeholder="Home" />
      <Field label="Kind">
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as AssetKind)}>
          {ASSET_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      <TextInput label="Value" value={value} onChange={setValue} placeholder="0" />
      <DateInput label="On" value={on} onChange={setOn} />
    </Form>
  );
}

/** A new loan, or an existing one: balance, rate, payment and the bill that pays it. */
export function DebtEditor({ debt, bills, today, profileId, onDone }: { debt?: DebtLine; bills: { id: number; name: string }[]; today: string; profileId: number | null; onDone: () => void }) {
  const [name, setName] = useState(debt?.name ?? '');
  const [kind, setKind] = useState<DebtKind>(debt?.kind ?? 'mortgage');
  const [balance, setBalance] = useState(toText(debt?.balance?.cents));
  const [on, setOn] = useState(today);
  const [rate, setRate] = useState(debt?.aprBp != null ? String(debt.aprBp / 100) : '');
  const [payment, setPayment] = useState(toText(debt?.paymentCents));
  const [paidBy, setPaidBy] = useState(debt?.paidBy != null ? String(debt.paidBy) : '');
  const [error, setError] = useState<string | null>(null);
  const lines = debt ? debtLines(debt, today, displayCurrency()).filter(Boolean).join(' · ') : null;
  return (
    <Form
      note={lines}
      error={error}
      onDelete={debt ? () => void run(() => ipc().deleteDebt(debt.id), setError, onDone) : undefined}
      onSave={() => {
        const cents = parseCents(balance);
        if (cents == null) return setError('Type what it owes');
        const r = rate.trim() === '' ? null : Number(rate.replace('%', ''));
        if (r != null && !Number.isFinite(r)) return setError('A rate is a number, like 6.1');
        const pay = parseCents(payment);
        if (pay === undefined) return setError('A payment is an amount');
        const details = { name, kind, profileId: debt?.profileId ?? profileId, aprBp: r == null ? null : Math.round(r * 100), paymentCents: pay, paidBy: paidBy === '' ? null : Number(paidBy) };
        void run(
          async () => {
            if (!debt) return ipc().addDebt({ ...details, cents, on });
            await ipc().updateDebt(debt.id, details);
            if (cents !== debt.balance?.cents) await ipc().setDebtBalance(debt.id, cents, on);
          },
          setError,
          onDone,
        );
      }}
    >
      <TextInput label="Name" value={name} onChange={setName} placeholder="Mortgage" />
      <Field label="Kind">
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as DebtKind)}>
          {DEBT_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      <TextInput label="Balance" value={balance} onChange={setBalance} placeholder="0" />
      <DateInput label="On" value={on} onChange={setOn} />
      <TextInput label="Rate (APR %)" value={rate} onChange={setRate} placeholder="Optional" />
      <TextInput label="Monthly payment" value={payment} onChange={setPayment} placeholder="Optional" />
      <Field label="Paid by">
        <Select aria-label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
          <option value="">No bill</option>
          {bills.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </Field>
    </Form>
  );
}

/** A savings goal: a target, a date if you like, and progress by hand or from an account. */
export function GoalEditor({ goal, sources, profileId, onDone }: { goal?: Goal; sources: Source[]; profileId: number | null; onDone: () => void }) {
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(toText(goal?.targetCents));
  const [byDate, setByDate] = useState(goal?.byDate ?? '');
  const [have, setHave] = useState(toText(goal?.haveCents));
  const [linked, setLinked] = useState(goal?.sourceId != null ? String(goal.sourceId) : '');
  const [error, setError] = useState<string | null>(null);
  return (
    <Form
      error={error}
      onDelete={goal ? () => void run(() => ipc().deleteGoal(goal.id), setError, onDone) : undefined}
      onSave={() => {
        const targetCents = parseCents(target);
        if (targetCents == null) return setError('Type a target');
        const haveCents = parseCents(have);
        if (haveCents === undefined) return setError('What you have is an amount');
        const g = { name, targetCents, byDate: byDate || null, haveCents: linked ? null : haveCents, sourceId: linked ? Number(linked) : null, profileId: goal?.profileId ?? profileId };
        void run(() => (goal ? ipc().updateGoal(goal.id, g) : ipc().addGoal(g)), setError, onDone);
      }}
    >
      <TextInput label="Name" value={name} onChange={setName} placeholder="Emergency fund" />
      <TextInput label="Target" value={target} onChange={setTarget} placeholder="0" />
      <DateInput label="By" value={byDate} onChange={setByDate} />
      <Field label="Progress from">
        <Select aria-label="Progress from" value={linked} onChange={(e) => setLinked(e.target.value)}>
          <option value="">What I type</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      {!linked && <TextInput label="I have" value={have} onChange={setHave} placeholder="0" />}
    </Form>
  );
}
