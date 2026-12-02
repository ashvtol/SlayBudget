import { useEffect, useState } from 'react';
import { markLookedBack } from '@/features/checklist/checklist-store';
import { ipc } from '@/lib/ipc';
import { MONTH_START_SETTING, readStartDay } from '@/lib/cycle';
import { SPREAD_BILLS_SETTING } from '@/lib/types';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useCurrencyStore } from '@/features/currency/currency-store';
import { ActionsPopover, MenuItem } from '@/features/categories/actions-popover';
import { useAnalyticsStore } from './analytics-store';
import { aiMonthSpan, monthForAI, type AIMonth } from './copy-for-ai';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A month as text for a chatbot, from the database: the month and the span it's compared with. */
export async function loadMonthForAI(which: AIMonth, profileId: number | null, today: string, currency: string): Promise<{ text: string; month: string }> {
  const startDay = readStartDay(await ipc().getSetting(MONTH_START_SETTING));
  const span = aiMonthSpan(which, today, startDay);
  const [transactions, categories, groups, recurring, plan, spread] = await Promise.all([
    ipc().listTransactions({ profileId, from: span.beforeFirst, to: span.end }),
    ipc().listCategories(),
    ipc().listCategoryGroups(),
    ipc().analyticsRecurring(profileId, today),
    ipc().getBudgetPlan(),
    ipc().getSetting(SPREAD_BILLS_SETTING),
  ]);
  const text = monthForAI({ which, today, startDay, currency, transactions, categories, groups, recurring, plan, spread: spread !== '0' });
  return { text, month: MONTHS[Number(span.key.slice(5, 7)) - 1] };
}

/** Put text on the clipboard (the app sends nothing anywhere). */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
}

/** Copy a month for AI (from the Dashboard button or ⌘K): the month's name, for "Copied October". */
export async function copyMonthForAI(which: AIMonth): Promise<string> {
  const { text, month } = await loadMonthForAI(
    which,
    useProfileStore.getState().activeProfileId,
    useAnalyticsStore.getState().today,
    useCurrencyStore.getState().displayCurrency,
  );
  await copyText(text);
  // Copying a month for AI counts as this month's look back.
  void markLookedBack();
  return month;
}

/** Whether a ⌘K search means Copy for AI ("copy", "ai", "copy for ai"). */
export const meansCopyForAI = (query: string): boolean => {
  const q = query.trim().toLowerCase();
  return q.length >= 2 && ('copy for ai'.startsWith(q) || q === 'ai' || q.endsWith('for ai'));
};

/** "Copy for AI": this month so far, or last month, as plain text to paste into any chatbot. */
export function CopyForAI() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 2500);
    return () => clearTimeout(t);
  }, [done]);

  const copy = async (which: AIMonth) => {
    setOpen(false);
    setDone(await copyMonthForAI(which));
  };

  return (
    <div className="relative flex items-center gap-2">
      <span role="status" className="sr-only">
        {done ? `Copied ${done} for AI` : ''}
      </span>
      {/* After a copy the words change ("Copied October") in green; a fixed width, so nothing moves. */}
      <button
        type="button"
        aria-label="Copy for AI"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Copies a month as plain text to paste into ChatGPT, Claude or any chatbot. The app sends nothing."
        onClick={() => setOpen(!open)}
        className="label-caps inline-flex min-w-[118px] items-center justify-end gap-1 hover:opacity-80"
        style={{ color: done ? 'var(--pos)' : 'var(--muted)' }}
      >
        {done ? `Copied ${done}` : 'Copy for AI'}
      </button>
      {open && (
        <ActionsPopover label="Copy for AI" onClose={() => setOpen(false)} above>
          <MenuItem onClick={() => void copy('this')}>This month so far</MenuItem>
          <MenuItem onClick={() => void copy('last')}>Last month</MenuItem>
          <p className="m-0 px-2 pb-1 pt-1.5 text-[11.5px]" style={{ color: 'var(--muted)' }}>
            Copies totals, categories, bills and top merchants as text. No accounts or notes; the app sends nothing.
          </p>
        </ActionsPopover>
      )}
    </div>
  );
}
