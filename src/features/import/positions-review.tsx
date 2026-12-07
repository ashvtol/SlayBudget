import { useState } from 'react';
import { Button } from '@/components/button';
import { Money } from '@/components/money';
import { Select } from '@/components/select';
import type { AccountChoice, PositionsPreview, Source } from '@/lib/types';

const LONG = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => `${LONG[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;

export interface PositionsAnswer {
  positions: { number: string; choice: AccountChoice }[];
  asOf: string | null;
}

/** A positions file's accounts before anything is saved: which SlayBudget account each is (a new one, named as the file
 *  suggests, or one you have), and the date when the file doesn't say. */
export function PositionsReview({ fileName, preview, sources, today, onImport, onCancel }: {
  fileName: string;
  preview: PositionsPreview;
  sources: Source[];
  today: string;
  onImport: (a: PositionsAnswer) => void;
  onCancel: () => void;
}) {
  const [picks, setPicks] = useState(() => preview.accounts.map((a) => (a.matchedSource != null ? String(a.matchedSource) : 'new')));
  const [names, setNames] = useState(() => preview.accounts.map((a) => a.suggestedName));
  const [asOf, setAsOf] = useState(preview.asOf ?? today);
  const label = (a: PositionsPreview['accounts'][number]) => `${a.name} ••${a.ending}`;
  const ready = names.every((n, i) => picks[i] !== 'new' || n.trim() !== '') && !!asOf;
  return (
    <section aria-label={`Review ${fileName}`} className="flex flex-col gap-4 rounded-2xl border p-5" style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-base font-semibold">{preview.format ?? `${preview.broker} holdings`}</h2>
        {preview.asOf ? (
          <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>{`Holdings as of ${day(preview.asOf)}. Nothing is saved until you import.`}</p>
        ) : (
          <label className="flex items-center gap-3 text-[13px]">
            <span>The file doesn't say its date. As of</span>
            <input type="date" aria-label="As of" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="field-bare h-[28px] rounded-md border px-2" style={{ borderColor: 'var(--line-strong)', background: 'var(--bg)', color: 'var(--text)' }} />
          </label>
        )}
      </div>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {preview.accounts.map((a, i) => (
          <li key={a.number} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
            <div className="flex min-w-0 flex-col">
              <span className="text-[13px] font-medium">{label(a)}</span>
              <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
                {`${a.holdings} holding${a.holdings === 1 ? '' : 's'} · `}
                <Money cents={a.totalCents} decimals={false} tone="muted" />
              </span>
              {a.note && <span className="max-w-[420px] text-[12px]" style={{ color: 'var(--muted)' }}>{a.note}</span>}
            </div>
            <div className="flex items-center gap-2">
              <Select aria-label={`Account for ${label(a)}`} value={picks[i]} onChange={(e) => setPicks((p) => p.map((x, j) => (j === i ? e.target.value : x)))}>
                <option value="new">New account</option>
                {sources.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name}
                  </option>
                ))}
              </Select>
              {picks[i] === 'new' && (
                <input
                  aria-label={`Name for ${label(a)}`}
                  value={names[i]}
                  onChange={(e) => setNames((n) => n.map((x, j) => (j === i ? e.target.value : x)))}
                  className="field-bare h-[28px] w-[220px] rounded-md border px-2 text-[13px]"
                  style={{ borderColor: 'var(--line-strong)', background: 'var(--bg)', color: 'var(--text)' }}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          variant="primary"
          disabled={!ready}
          onClick={() =>
            onImport({
              asOf: preview.asOf ? null : asOf,
              positions: preview.accounts.map((a, i) => ({
                number: a.number,
                choice:
                  picks[i] === 'new'
                    ? { kind: 'new', account: { name: names[i].trim(), institution: preview.broker, accountType: 'investment', color: null, defaultTagId: null }, remember: true }
                    : { kind: 'existing', sourceId: Number(picks[i]), remember: true },
              })),
            })
          }
        >
          Import holdings
        </Button>
      </div>
    </section>
  );
}
