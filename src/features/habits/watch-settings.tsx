// What to watch (Insights): which spending categories "higher than usual" watches (all, unless you switch one off),
// and which tags it ignores (a "Trip" dinner shouldn't make Dining look unusual). Saved in settings.

import { Switch } from '@/components/switch';
import { starterExample } from '@/lib/starter-tags';
import { useHabitsStore } from './habits-store';

export function WatchSettings() {
  const categories = useHabitsStore((s) => s.categories);
  const tags = useHabitsStore((s) => s.tags);
  const unwatched = useHabitsStore((s) => s.unwatched);
  const ignored = useHabitsStore((s) => s.ignored);
  const setWatched = useHabitsStore((s) => s.setWatched);
  const setIgnored = useHabitsStore((s) => s.setIgnored);
  const spending = categories.filter((c) => c.kind === 'expense' && !c.excluded && !c.archived).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section aria-label="What to watch" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="m-0 text-[14px] font-semibold">What to watch</h3>
        <p className="m-0 text-[12.5px]" style={{ color: 'var(--muted)' }}>
          "Higher than usual" looks at these categories each month. Ignore a tag to leave out spending that's unusual on purpose, like a trip.
        </p>
      </div>
      <div className="grid grid-cols-[2fr_1fr] gap-8">
        <div className="flex flex-col gap-2">
          <span className="label-caps" style={{ color: 'var(--muted)' }}>Categories</span>
          <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-2 p-0">
            {spending.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                <span className="truncate">{c.name}</span>
                <Switch size="sm" hideLabel label={`Watch ${c.name}`} checked={!unwatched.includes(c.id)} onChange={(on) => void setWatched(c.id, on)} />
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-2">
          <span className="label-caps" style={{ color: 'var(--muted)' }}>Ignore tags</span>
          {tags.length === 0 ? (
            <p className="m-0 text-[12.5px]" style={{ color: 'var(--muted)' }}>No tags yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {tags.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                  <span className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.color }} />
                      <span className="truncate">{t.name}</span>
                    </span>
                    {starterExample(t.name) && (
                      <span className="pl-3.5 text-[11.5px]" style={{ color: 'var(--subtle)' }}>
                        {starterExample(t.name)}
                      </span>
                    )}
                  </span>
                  <Switch size="sm" hideLabel label={`Ignore ${t.name}`} checked={ignored.includes(t.id)} onChange={(on) => void setIgnored(t.id, on)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
