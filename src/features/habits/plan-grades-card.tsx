import { Card } from '@/components/card';
import { useNavStore } from '@/lib/stores/nav-store';
import { LEVEL_NAME, type Grade, type GradeLink, type Level } from './plan-grades';

/** Each level's color; always shown with its word (Apple HIG: never color alone). */
const COLOR: Record<Level, string> = { weak: 'var(--neg)', fair: 'var(--warn)', good: 'var(--accent)', excellent: 'var(--pos)' };
const LINK_LABEL: Record<GradeLink, string> = {
  'suggested-budget': 'Suggested budget',
  categories: 'Categories',
  'net-worth': 'Net worth',
  'clean-up-other': 'Clean up Other',
};

/** Plan grades: Weak, Fair, Good or Excellent on four Money habits numbers, the weakest first. */
export function PlanGradesCard({ grades }: { grades: Grade[] }) {
  const go = useNavStore((s) => s.go);
  const openCleanUpOther = useNavStore((s) => s.openCleanUpOther);
  const follow = (link: GradeLink) => {
    if (link === 'suggested-budget') document.getElementById('suggested-budget')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (link === 'categories') go('categories');
    else if (link === 'net-worth') go('networth');
    else openCleanUpOther();
  };
  return (
    <Card title="Plan grades" actions={<span className="text-[11.5px]" style={{ color: 'var(--muted)' }}>Rules of thumb, the same for everyone</span>}>
      <ul className="m-0 grid list-none grid-cols-2 gap-x-8 gap-y-5 p-0">
        {grades.map((g) => {
          const word = g.level ? LEVEL_NAME[g.level] : 'Not graded';
          return (
            <li key={g.id} aria-label={`${g.name}: ${word}`} className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] font-semibold">{g.name}</span>
                {g.value && <span className="text-[13px] tabular-nums">{g.value}</span>}
                <span className="ml-auto inline-flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: g.level ? COLOR[g.level] : 'var(--muted)' }}>
                  <span aria-hidden="true" className="inline-block h-[7px] w-[7px] rounded-full" style={{ background: g.level ? COLOR[g.level] : 'var(--line-strong)' }} />
                  {word}
                </span>
              </div>
              {g.level ? (
                <>
                  <p className="m-0 text-[12.5px]">{g.why}</p>
                  <p className="m-0 text-[12.5px]" style={{ color: 'var(--muted)' }}>
                    {g.next}
                  </p>
                </>
              ) : (
                <p className="m-0 text-[12.5px]" style={{ color: 'var(--muted)' }}>
                  {g.missing}
                </p>
              )}
              <button type="button" onClick={() => follow(g.link)} className="self-start text-[12px] font-semibold hover:opacity-80" style={{ color: 'var(--accent)' }}>
                {LINK_LABEL[g.link]} <span aria-hidden="true">›</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
