// Review before saving: what importing a statement would do, row by row. New rows and possible duplicates start
// ticked (a duplicate says why and what it looks like); rows already saved are counted and folded away. Untick rows to
// leave them out, set a row's category, then Import or Cancel. Nothing is saved until Import.

import { useMemo, useState } from 'react';
import { Button } from '@/components/button';
import { CategoryPopup } from '@/components/category-popup';
import { formatMoney } from '@/lib/format';
import { displayCurrency } from '@/features/currency/currency-store';
import type { Category, ImportPreview, PreviewRow } from '@/lib/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Nov 3". */
const short = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
/** "Nov 1 to Nov 9, 2026" (or "Dec 28, 2025 to Jan 3, 2026" across a year). */
function range(first: string | null, last: string | null): string {
  if (!first || !last) return '';
  if (first === last) return `${short(first)}, ${first.slice(0, 4)}`;
  return first.slice(0, 4) === last.slice(0, 4) ? `${short(first)} to ${short(last)}, ${last.slice(0, 4)}` : `${short(first)}, ${first.slice(0, 4)} to ${short(last)}, ${last.slice(0, 4)}`;
}

export interface ReviewChoices {
  leaveOut: number[];
  categories: { place: number; categoryId: number }[];
}

/** One row: tick, date, name (and why it may be a duplicate), category, amount. A fixed height, so ticking or picking
 *  moves nothing. */
function ReviewRow({
  r,
  ticked,
  categoryId,
  categories,
  money,
  onToggle,
  onCategory,
}: {
  r: PreviewRow;
  ticked: boolean;
  categoryId: number | null;
  categories: Category[];
  money: (cents: number) => string;
  onToggle: () => void;
  onCategory: (id: number | null) => void;
}) {
  return (
    <li className={`flex ${r.status === 'possibleDuplicate' ? 'h-[52px]' : 'h-[36px]'} items-center gap-3 border-b px-1 text-[13px]`} style={{ borderColor: 'var(--line)' }}>
      <input type="checkbox" aria-label={`Import ${r.description} on ${short(r.postedOn)}`} checked={ticked} onChange={onToggle} className="shrink-0" />
      <span className="w-[52px] shrink-0 tabular-nums" style={{ color: 'var(--muted)' }}>
        {short(r.postedOn)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate" style={{ color: ticked ? 'var(--text)' : 'var(--muted)' }}>
          {r.description}
        </span>
        {r.status === 'possibleDuplicate' && (
          <span className="truncate text-[11.5px]" style={{ color: 'var(--muted)' }}>
            {r.duplicateReason}
            {r.duplicateOf && ` · Looks like ${r.duplicateOf.description} · ${short(r.duplicateOf.postedOn)} · ${money(r.duplicateOf.amountCents)}`}
          </span>
        )}
      </span>
      <CategoryPopup label={`Category for ${r.description}`} categories={categories} value={categoryId} onChange={onCategory} placeholder="Needs category" className="w-[180px] shrink-0" />
      <span className="w-[92px] shrink-0 text-right tabular-nums" style={{ color: r.amountCents > 0 ? 'var(--pos)' : 'var(--text)' }}>
        {r.amountCents > 0 ? '+' : ''}
        {money(r.amountCents)}
      </span>
    </li>
  );
}

export function ImportReview({
  fileName,
  preview,
  categories,
  onImport,
  onCancel,
  extra,
}: {
  fileName: string;
  preview: ImportPreview;
  categories: Category[];
  onImport: (choices: ReviewChoices) => void;
  onCancel: () => void;
  /** More actions for a batch ("Import all without review"). */
  extra?: React.ReactNode;
}) {
  const currency = displayCurrency();
  const money = (cents: number) => formatMoney(cents, currency);
  const importable = useMemo(() => preview.rows.filter((r) => r.status !== 'alreadyImported'), [preview]);
  const fresh = importable.filter((r) => r.status === 'new');
  const dups = importable.filter((r) => r.status === 'possibleDuplicate');
  const already = preview.rows.filter((r) => r.status === 'alreadyImported');
  const [off, setOff] = useState<Set<number>>(new Set());
  const [chosen, setChosen] = useState<Map<number, number>>(new Map());
  const [showAlready, setShowAlready] = useState(false);
  const picked = importable.length - importable.filter((r) => off.has(r.place)).length;
  const spending = categories.filter((c) => !c.archived);

  const toggle = (place: number) => {
    const next = new Set(off);
    if (next.has(place)) next.delete(place);
    else next.add(place);
    setOff(next);
  };

  const rowFor = (r: PreviewRow) => (
    <ReviewRow
      key={r.place}
      r={r}
      ticked={!off.has(r.place)}
      categoryId={chosen.get(r.place) ?? r.categoryId}
      categories={spending}
      money={money}
      onToggle={() => toggle(r.place)}
      onCategory={(id) => {
        const next = new Map(chosen);
        if (id == null) next.delete(r.place);
        else next.set(r.place, id);
        setChosen(next);
      }}
    />
  );
  const b = preview.balance;
  return (
    <section aria-label={`Review ${fileName}`} className="flex flex-col gap-4 rounded-[10px] border px-6 py-5" style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}>
      <header className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 text-[15px] font-semibold">Review before importing</h2>
          <p className="m-0 text-[12.5px]" style={{ color: 'var(--muted)' }}>
            {fileName} into <b style={{ color: 'var(--text)' }}>{preview.sourceName}</b>
            {preview.sourceId == null && ' (new account)'} · {range(preview.first, preview.last)}
          </p>
        </div>
        {b && (
          <div className="shrink-0 text-right text-[12.5px]" style={{ color: 'var(--muted)' }}>
            {b.cents < 0 ? `You owe ${money(-b.cents)} on ${short(b.on)}` : `Balance ${money(b.cents)} on ${short(b.on)}`}
          </div>
        )}
      </header>

      {importable.length === 0 && <p className="m-0 text-[13px]">Nothing new in this file: every row is already imported.</p>}

      {fresh.length > 0 && (
        <div role="group" aria-label="New" className="flex flex-col gap-1">
          <span className="label-caps" style={{ color: 'var(--muted)' }}>New · {fresh.length}</span>
          <ul className="m-0 max-h-[50vh] list-none overflow-y-auto p-0">
            {fresh.map(rowFor)}
          </ul>
        </div>
      )}

      {dups.length > 0 && (
        <div role="group" aria-label="Possible duplicates" className="flex flex-col gap-1">
          <span className="label-caps" style={{ color: 'var(--muted)' }}>Possible duplicates · {dups.length}</span>
          <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
            They look like rows you already have. Left ticked, they're imported and tagged to check; untick to leave them out.
          </span>
          <ul className="m-0 list-none p-0">
            {dups.map(rowFor)}
          </ul>
        </div>
      )}

      {already.length > 0 && (
        <div className="flex flex-col gap-1">
          <button type="button" aria-expanded={showAlready} onClick={() => setShowAlready(!showAlready)} className="self-start text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>
            {already.length} already imported
          </button>
          {showAlready && (
            <ul className="m-0 max-h-[30vh] list-none overflow-y-auto p-0 text-[12.5px]" style={{ color: 'var(--muted)' }}>
              {already.map((r) => (
                <li key={r.place} className="flex h-[28px] items-center gap-3 px-1">
                  <span className="w-[52px] shrink-0 tabular-nums">{short(r.postedOn)}</span>
                  <span className="min-w-0 flex-1 truncate">{r.description}</span>
                  <span className="w-[92px] shrink-0 text-right tabular-nums">{money(r.amountCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <footer className="flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
        <span className="text-[12.5px] tabular-nums" style={{ color: 'var(--muted)' }}>
          {picked} of {importable.length} to import
        </span>
        <span className="flex items-center gap-2">
          {extra}
          <Button onClick={onCancel}>Cancel</Button>
          <Button
            variant="primary"
            disabled={picked === 0}
            onClick={() =>
              onImport({
                leaveOut: importable.filter((r) => off.has(r.place)).map((r) => r.place),
                categories: [...chosen].filter(([place]) => !off.has(place)).map(([place, categoryId]) => ({ place, categoryId })),
              })
            }
          >
            Import {picked}
          </Button>
        </span>
      </footer>
    </section>
  );
}
