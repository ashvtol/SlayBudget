import { Page } from '@/app/shell/page';
import { deriveInsights } from './insights';
import { useAnalyticsStore } from './analytics-store';
import { useAnalyticsData } from './use-analytics-data';
import { RangeSelector } from './range-selector';
import { SpendingMap } from './spending-map';
import { MoneyHabits } from '@/features/habits/money-habits';

const TONE_COLOR: Record<string, string> = { good: 'var(--pos)', warn: 'var(--warn)', info: 'var(--accent)' };

export function InsightsPage() {
  useAnalyticsData();
  const { monthly, categories, budgets, cashflow, recurring, categoryMeta } = useAnalyticsStore();
  const insights = deriveInsights({ monthly, categories, budgets, cashflow, recurring, categoryMeta });

  return (
    <Page title="Insights" actions={<RangeSelector />}>
      <SpendingMap />
      {insights.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>Nothing notable in this range yet. Import more statements for richer insights.</p>
      ) : (
        <ul aria-label="Highlights" className="m-0 mb-6 grid list-none grid-cols-2 gap-3 p-0">
          {insights.map((i) => (
            <li key={i.id} className="flex gap-2.5 rounded-[10px] border px-4 py-3" style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}>
              <span aria-hidden className="mt-[7px] h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_COLOR[i.tone] }} />
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13px] font-medium">{i.title}</span>
                <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{i.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <MoneyHabits />
    </Page>
  );
}
