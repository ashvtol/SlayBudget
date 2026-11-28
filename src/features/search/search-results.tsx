import { formatMoney, formatSignedMoney, relativeDayLabel } from '@/lib/format';
import { amountOff, splitAmount } from '@/lib/search';
import { CategoryPill } from '@/components/category-pill';
import type { Category, Source, Transaction } from '@/lib/types';

/** Shared result rows for both the palette and the standalone search window. */
export function SearchResults({ results, categoriesById, sourcesById = {}, query, onPick }: {
  results: Transaction[];
  categoriesById: Record<number, Category>;
  /** The accounts, to say where each result came from. */
  sourcesById?: Record<number, Source>;
  query: string;
  onPick?: (t: Transaction) => void;
}) {
  if (query.trim() === '') {
    return <p className="px-4 py-6 text-sm" style={{ color: 'var(--muted)' }}>Try “starbucks over $5 last month” or “groceries in January”.</p>;
  }
  if (results.length === 0) {
    return <p className="px-4 py-6 text-sm" style={{ color: 'var(--muted)' }}>No matches.</p>;
  }
  // Searching an amount: exact matches come first, then the close ones under a heading. (When the number matched no
  // amount, it was searched as a word, and there's no heading.)
  const amount = splitAmount(query.trim())[0];
  const offs = amount ? results.map((t) => amountOff(t, amount)) : [];
  const byAmount = amount != null && offs.every((o) => o != null);
  const firstClose = byAmount ? offs.findIndex((o) => (o ?? 0) > 0) : -1;
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {results.map((t, i) => (
        <li key={t.id}>
          {i === firstClose && amount && (
            <div className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)', borderTop: '1px solid var(--line)' }}>
              Close to {formatMoney(amount.target, results[i].currency)}
            </div>
          )}
          <button
            type="button"
            onClick={() => onPick?.(t)}
            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
            style={{ borderTop: '1px solid var(--line)' }}
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm">{t.description}</span>
              <span className="flex min-w-0 gap-1.5 text-xs" style={{ color: 'var(--muted)' }}>
                <span className="shrink-0">{relativeDayLabel(t.postedOn)}</span>
                {sourcesById[t.sourceId] && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate" style={{ color: 'var(--muted)' }}>{sourcesById[t.sourceId].name}</span>
                  </>
                )}
              </span>
            </span>
            <span className="flex items-center gap-3">
              {t.categoryId != null && <CategoryPill category={categoriesById[t.categoryId]} />}
              <span className="tabular-nums text-sm" style={{ color: t.amountCents < 0 ? 'var(--text)' : 'var(--pos)' }}>
                {formatSignedMoney(t.amountCents, t.currency)}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
