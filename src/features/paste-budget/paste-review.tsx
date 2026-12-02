import { useEffect, useMemo, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Button } from '@/components/button';
import { Select } from '@/components/select';
import { ipc } from '@/lib/ipc';
import { formatMoney } from '@/lib/format';
import { MONTH_START_SETTING, cycleOf, readStartDay } from '@/lib/cycle';
import { useProfileStore } from '@/lib/stores/profile-store';
import type { Cadence, Category, CategoryGroup, PastedItem, Recurring } from '@/lib/types';
import { useCurrencyStore } from '@/features/currency/currency-store';
import { useAnalyticsStore } from '@/features/analytics/analytics-store';
import { parseLines, propose, type Proposal, type ProposeContext } from './paste-budget';

const EVERY: Record<Cadence, string> = {
  weekly: 'a week', biweekly: 'every 2 weeks', monthly: 'a month', quarterly: 'every 3 months', yearly: 'a year',
  biennial: 'every 2 years', triennial: 'every 3 years', quadrennial: 'every 4 years', once: 'once',
};
const STATUS_TEXT = { unreadable: "Couldn't read", total: 'A total: left out', 'other-currency': 'Different currency?', ok: '' } as const;

/** What you changed on a line in the review. */
interface Edit {
  ticked?: boolean;
  asBill?: boolean;
  /** Your category instead, or 'new'. */
  category?: number | 'new';
  groupId?: number;
}

/** Budget from a pasted list: type or paste, see what each line becomes, change any of it, then Add (one ⌘Z). */
export function PasteReview({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (added: number) => void }) {
  const profileId = useProfileStore((s) => s.activeProfileId);
  const today = useAnalyticsStore((s) => s.today);
  const currency = useCurrencyStore((s) => s.displayCurrency);
  const [ctx, setCtx] = useState<(ProposeContext & { month: string }) | null>(null);
  const [text, setText] = useState('');
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void Promise.all([ipc().listCategories(), ipc().listCategoryGroups(), ipc().listRecurring(profileId), ipc().getBudgetPlan(), ipc().getSetting(MONTH_START_SETTING)]).then(
      ([categories, groups, bills, plan, start]) => {
        if (!live) return;
        setCtx({ categories, groups, bills, sharedGroups: new Set(plan.groups.map((g) => g.groupId)), month: cycleOf(today, readStartDay(start)) });
      },
    );
    return () => {
      live = false;
    };
  }, [open, profileId, today]);

  const proposals = useMemo(() => (ctx ? propose(parseLines(text, currency), ctx) : []), [ctx, text, currency]);
  // A new paste starts the review over.
  const onText = (v: string) => {
    setText(v);
    setEdits({});
  };
  const final = proposals.map((p, i) => applyEdit(p, edits[i], ctx));
  const kept = final.filter((p) => p.ticked);

  const add = async () => {
    if (!ctx) return;
    const items: PastedItem[] = kept.map((p) => ({
      name: p.line.name!,
      cents: p.line.cents!,
      cadence: p.asBill ? p.line.cadence : 'monthly',
      asBill: p.asBill,
      categoryId: p.categoryId,
      newCategory: p.categoryId == null && p.newCategory ? { groupId: p.newCategory.groupId, emoji: p.newCategory.emoji, color: p.newCategory.color } : null,
      billId: p.asBill ? p.billId : null,
    }));
    try {
      const n = await ipc().applyPastedList(ctx.month, items);
      setFailure(null);
      onText('');
      onDone(n);
    } catch (e) {
      setFailure(`Couldn't add them: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title="Paste a list" width={640}>
      <div className="flex flex-col gap-4 px-6 py-5">
        <p className="m-0 text-[12.5px]" style={{ color: 'var(--muted)' }}>
          One item per line, like "Rent 1200", "Groceries 450/mo" or "Car insurance 600 yearly". Budgets and bills are added only when you press Add, and ⌘Z takes them all back.
        </p>
        <textarea
          aria-label="Your list"
          value={text}
          onChange={(e) => onText(e.target.value)}
          rows={6}
          placeholder={'Rent 1200\nGroceries 450\nCar insurance 600 yearly\nNetflix 15.49 monthly'}
          className="w-full resize-y rounded-lg border p-3 font-mono text-[12.5px] outline-none"
          style={{ background: 'var(--panel)', borderColor: 'var(--line)', color: 'var(--text)' }}
        />
        {ctx && final.length > 0 && (
          <ul aria-label="What each line becomes" className="m-0 flex list-none flex-col p-0">
            {final.map((p, i) => (
              <Row key={i} p={p} ctx={ctx} currency={currency} edit={(e) => setEdits({ ...edits, [i]: { ...edits[i], ...e } })} />
            ))}
          </ul>
        )}
        {failure && <p role="alert" className="m-0 text-[12px]" style={{ color: 'var(--neg)' }}>{failure}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={kept.length === 0} onClick={() => void add()}>
            {`Add ${kept.length} ${kept.length === 1 ? 'item' : 'items'}`}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}

/** A proposal with your changes on top. */
function applyEdit(p: Proposal, e: Edit | undefined, ctx: (ProposeContext & { month: string }) | null): Proposal {
  if (!e || p.line.status !== 'ok') return p;
  const next = { ...p, ticked: e.ticked ?? p.ticked, asBill: e.asBill ?? p.asBill };
  if (typeof e.category === 'number') {
    const c = ctx?.categories.find((x) => x.id === e.category);
    next.categoryId = e.category;
    next.found = 'yours';
    next.wasCents = c?.budgetCents ?? null;
    const g = ctx?.groups.find((x) => x.id === c?.groupId);
    next.sharedGroup = g && ctx?.sharedGroups.has(g.id) ? g.name : null;
  } else if (e.category === 'new' && p.line.name) {
    next.categoryId = null;
    next.found = 'new';
    next.newCategory = p.newCategory ?? { name: p.line.name, groupId: ctx?.groups[0]?.id ?? 0, emoji: null, color: null };
  }
  if (e.groupId != null && next.newCategory) next.newCategory = { ...next.newCategory, groupId: e.groupId };
  return next;
}

function Row({ p, ctx, currency, edit }: { p: Proposal; ctx: { categories: Category[]; groups: CategoryGroup[]; bills: Recurring[] }; currency: string; edit: (e: Edit) => void }) {
  const name = p.line.name ?? p.line.text;
  const ok = p.line.status === 'ok';
  const cat = p.categoryId != null ? ctx.categories.find((c) => c.id === p.categoryId) : undefined;
  const money = (c: number) => formatMoney(c, currency);
  let target = '';
  if (ok && p.asBill) {
    const bill = p.billId != null ? ctx.bills.find((b) => b.saved?.id === p.billId) : undefined;
    target = bill ? `your bill ${bill.saved!.name}${p.wasCents != null ? ` (was ${money(p.wasCents)})` : ''}` : `new bill${cat ? ` in ${cat.name}` : ''}`;
  } else if (ok && cat) {
    target = p.sharedGroup
      ? `${cat.name} (adds to ${p.sharedGroup}'s shared budget)`
      : `${cat.name} (yours; ${p.wasCents != null ? `was ${money(p.wasCents)}` : 'no budget yet'})`;
  } else if (ok && p.newCategory) {
    target = `New category "${p.newCategory.name}"`;
  }
  return (
    <li aria-label={name} className="flex min-h-[36px] flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5 text-[13px]" style={{ borderColor: 'var(--line)', color: ok ? 'var(--text)' : 'var(--muted)' }}>
      <input type="checkbox" aria-label={`Include ${name}`} checked={p.ticked} disabled={!ok} onChange={(e) => edit({ ticked: e.target.checked })} />
      <span className="w-[150px] truncate font-medium">{name}</span>
      {ok ? (
        <>
          <span className="w-[150px] tabular-nums">
            {money(p.line.cents!)} {p.asBill ? EVERY[p.line.cadence] : 'a month'}
          </span>
          <span role="radiogroup" aria-label={`Budget or bill for ${name}`} className="inline-flex gap-2 text-[12px]">
            {(['Budget', 'Bill'] as const).map((k) => (
              <label key={k} className="inline-flex items-center gap-1">
                <input type="radio" name={`kind-${name}`} aria-label={k} checked={(k === 'Bill') === p.asBill} onChange={() => edit({ asBill: k === 'Bill' })} />
                {k}
              </label>
            ))}
          </span>
          <span className="min-w-0 flex-1" style={{ color: 'var(--muted)' }}>
            → {target}
          </span>
          {!p.asBill && (
            <span className="flex basis-full items-center gap-2 pl-[26px]">
            <Select
              aria-label={`Category for ${name}`}
              value={p.categoryId ?? 'new'}
              onChange={(e) => edit({ category: e.target.value === 'new' ? 'new' : Number(e.target.value) })}
            >
              {p.newCategory && <option value="new">{`New category "${p.newCategory.name}"`}</option>}
              {ctx.categories
                .filter((c) => !c.archived && c.kind === 'expense' && !c.excluded)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
            {p.categoryId == null && p.newCategory && (
              <>
                <span className="text-[12px]" style={{ color: 'var(--muted)' }}>in</span>
                <Select aria-label={`Group for ${name}`} value={p.newCategory.groupId} onChange={(e) => edit({ groupId: Number(e.target.value) })}>
                  {ctx.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </>
            )}
            </span>
          )}
        </>
      ) : (
        <span className="text-[12px] font-semibold" style={{ color: 'var(--warn)' }}>
          {STATUS_TEXT[p.line.status]}
        </span>
      )}
    </li>
  );
}
