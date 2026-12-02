import { useEffect, useMemo, useRef, useState } from 'react';
import { ipc } from '@/lib/ipc';
import { useNavStore } from '@/lib/stores/nav-store';
import { useTransactionsStore } from '@/features/transactions/transactions-store';
import type { Category, Source, Transaction } from '@/lib/types';
import { SearchResults } from './search-results';
import { useSearchStore } from './search-store';
import { openSearchWindow } from './open-window';
import { copyMonthForAI, meansCopyForAI } from '@/features/analytics/copy-for-ai-button';

/** Command-palette search overlay. Opens on Cmd/Ctrl+K or Cmd/Ctrl+F. */
export function SearchPalette() {
  const { open, query, results, loading, setQuery, closePalette } = useSearchStore();
  // Read fresh each time it opens: the Transactions screen's copy is empty until that screen has been shown.
  const [categoriesById, setCategoriesById] = useState<Record<number, Category>>({});
  const [sourcesById, setSourcesById] = useState<Record<number, Source>>({});
  const go = useNavStore((s) => s.go);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    let live = true;
    void ipc()
      .listCategories()
      .then((cats) => live && setCategoriesById(Object.fromEntries(cats.map((c) => [c.id, c]))));
    void ipc()
      .listSources()
      .then((list) => live && setSourcesById(Object.fromEntries(list.map((x) => [x.id, x]))));
    return () => {
      live = false;
    };
  }, [open]);

  const pick = useMemo(
    () => (t: Transaction) => {
      go('transactions');
      void useTransactionsStore.getState().focusById(t.id);
      closePalette();
    },
    [go, closePalette],
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]"
      style={{ background: 'rgba(0,0,0,0.45)' }}
      onClick={closePalette}
      role="presentation"
    >
      <div
        className="w-[36rem] max-w-[92vw] overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Search transactions"
      >
        <div className="flex items-center gap-2 px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') closePalette();
              if (e.key === 'Enter' && results[0]) pick(results[0]);
            }}
            placeholder="Search transactions…"
            aria-label="Search query"
            className="field-bare flex-1 bg-transparent text-base outline-none"
            style={{ color: 'var(--text)' }}
          />
          {loading && <span className="text-xs" style={{ color: 'var(--muted)' }}>…</span>}
          <button
            type="button"
            onClick={() => void openSearchWindow()}
            aria-label="Open search in a new window"
            title="Open in new window"
            className="rounded-md px-1.5 text-sm"
            style={{ color: 'var(--muted)' }}
          >
            ⧉
          </button>
        </div>
        <div className="max-h-[50vh] overflow-y-auto">
          {meansCopyForAI(query) && (
            <div className="py-1" style={{ borderBottom: '1px solid var(--line)' }}>
              {(
                [
                  ['last', 'Copy last month for AI'],
                  ['this', 'Copy this month so far for AI'],
                ] as const
              ).map(([which, label]) => (
                <button
                  key={which}
                  type="button"
                  aria-label={label}
                  onClick={() => void copyMonthForAI(which).then(closePalette)}
                  className="flex w-full items-center justify-between px-4 py-2 text-left text-[13px] hover:bg-[var(--hover)]"
                  style={{ color: 'var(--text)' }}
                >
                  {label}
                  <span className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                    Plain text for any chatbot · sends nothing
                  </span>
                </button>
              ))}
            </div>
          )}
          <SearchResults results={results} categoriesById={categoriesById} sourcesById={sourcesById} query={query} onPick={pick} />
        </div>
      </div>
    </div>
  );
}
