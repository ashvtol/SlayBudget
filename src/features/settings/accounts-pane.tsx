import { useCallback, useEffect, useState } from 'react';
import { ipc } from '@/lib/ipc';
import { useProfileStore } from '@/lib/stores/profile-store';
import { useNavStore } from '@/lib/stores/nav-store';
import type { AccountClue, AccountType, MergeReport, Source, Tag, TypeGuess } from '@/lib/types';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Select } from '@/components/select';
import { SegmentedControl } from '@/components/segmented-control';
import { Button } from '@/components/button';
import { ToolbarButton } from '@/components/toolbar-button';
import { IconChevronRight, IconMore } from '@/components/icons';
import { ActionsPopover, MenuItem } from '@/features/categories/actions-popover';

const TYPES: [AccountType, string][] = [
  ['card', 'Card'],
  ['checking', 'Checking'],
  ['savings', 'Savings'],
  ['investment', 'Investment'],
];

/** "a card", "an investment account". */
const A_TYPE: Record<AccountType, string> = { card: 'a card', checking: 'a checking account', savings: 'a savings account', investment: 'an investment account' };
const TYPE_NAME = Object.fromEntries(TYPES) as Record<AccountType, string>;

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "Chase, ending 1004", "CSV files with columns Amount, Date", "QFX, OFX, QBO or QIF files", "PDF statements from Citi". */
export function describeClue(c: AccountClue): string {
  if (c.kind === 'last4') {
    const [bank, digits] = c.value.split('|');
    return bank ? `${bank}, ending ${digits}` : `Ending ${digits}`;
  }
  if (c.value === 'ofx') return 'QFX, OFX, QBO or QIF files';
  if (c.value.startsWith('pdf:')) return `PDF statements from ${c.value.slice(4).replace(/\b\w/g, (x) => x.toUpperCase())}`;
  if (c.value.startsWith('csv:')) return `CSV files with columns ${c.value.slice(4).split('|').map(capitalize).join(', ')}`;
  return c.value;
}

const listed = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** What merging `from` into `into` will do, in words, from its preview (only the parts that apply). */
export function mergeSummary(r: MergeReport, from: string, into: string): string {
  const n = r.merged + r.moved;
  const rows = (k: number) => `${k} ${k === 1 ? 'transaction' : 'transactions'}`;
  let first: string;
  if (n === 0) first = 'It has no transactions.';
  else if (r.merged === 0) first = `${rows(n)} ${n === 1 ? 'moves' : 'move'} over.`;
  else {
    const kept = r.merged === 1 ? 'your category, notes and tags are kept' : 'your categories, notes and tags are kept';
    const combined =
      r.moved === 0
        ? n === 1
          ? `it is already in ${into} and is combined (${kept})`
          : `all ${n} are already in ${into} and are combined (${kept})`
        : `${r.merged} ${r.merged === 1 ? 'is' : 'are'} already in ${into} and ${r.merged === 1 ? 'is' : 'are'} combined (${kept}), ${r.moved} ${r.moved === 1 ? 'moves' : 'move'} over`;
    first = `${rows(n)}: ${combined}.`;
  }
  const attached = [
    r.balances > 0 && 'balances',
    r.holdings > 0 && 'holdings',
    r.clues > 0 && 'statement clues',
    r.goals > 0 && 'savings goals',
    r.rules > 0 && 'rules',
  ].filter((x): x is string => !!x);
  const last = attached.length ? `Its ${listed(attached)} move too, then ${from} is removed.` : `Then ${from} is removed.`;
  return `${first} ${last}`;
}

/** Settings > Accounts: name, bank, type, default tag and what each account is recognized by; account folders. */
export function AccountsPane() {
  const activeProfile = useProfileStore((s) => s.activeProfileId);
  const profiles = useProfileStore((s) => s.profiles);
  const profileId = activeProfile ?? profiles[0]?.id ?? null;
  const [accounts, setAccounts] = useState<Source[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [merged, setMerged] = useState<string | null>(null);
  const [guesses, setGuesses] = useState<TypeGuess[]>([]);

  const load = useCallback(() => {
    void ipc()
      .listSources()
      .then((all) => setAccounts(all.filter((a) => profileId == null || a.profileId === profileId)));
    void ipc().listTags().then(setTags);
    void ipc().accountTypeGuesses(profileId).then(setGuesses);
  }, [profileId]);
  useEffect(load, [load]);
  // An account changed (renamed, merged, tagged): every screen refreshes, as after Undo, so the sidebar's accounts and
  // the lists follow.
  const changed = () => {
    load();
    useNavStore.getState().refresh();
  };

  const folders = async () => {
    if (profileId == null) return;
    try {
      const { folder, created } = await ipc().createAccountFolders(profileId);
      setStatus(created.length ? `Made ${created.length} ${created.length === 1 ? 'folder' : 'folders'} in ${folder}.` : `Every account already has a folder in ${folder}.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section aria-label="Accounts" className="flex flex-col gap-4">
      <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
        SlayBudget recognizes which account a statement belongs to and asks you once when it isn't sure. Your answers
        are listed here as what each account is recognized by.
      </p>
      {merged && (
        <p role="status" className="m-0 text-[12px]" style={{ color: 'var(--pos)' }}>
          {merged}
        </p>
      )}
      {guesses.length >= 2 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3" style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}>
          <p className="m-0 text-[13px]">
            {guesses.length} accounts have no type. SlayBudget can tell from their names and statements.
          </p>
          <Button variant="primary" onClick={() => void ipc().applyTypeGuesses(profileId).then(changed)}>
            Set all {guesses.length}
          </Button>
        </div>
      )}
      {accounts.map((a) => (
        <AccountCard
          key={a.id}
          account={a}
          guess={guesses.find((g) => g.sourceId === a.id) ?? null}
          tags={tags}
          others={accounts.filter((o) => o.id !== a.id && o.profileId === a.profileId && o.currency === a.currency)}
          onChanged={changed}
          onMerged={(message) => {
            setMerged(message);
            changed();
          }}
        />
      ))}
      <div className="flex flex-col gap-1.5 rounded-xl border p-4" style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}>
        <div className="text-[13px] font-semibold">Account folders</div>
        <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
          Make a folder for each account inside your watched folder (Import sources). A statement you drop into one is
          imported into that account.
        </p>
        <Button onClick={() => void folders()} className="mt-1 w-fit">
          Create a folder for each account
        </Button>
        {status && (
          <p role="status" className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
            {status}
          </p>
        )}
      </div>
    </section>
  );
}

function AccountCard({
  account,
  guess,
  tags,
  others,
  onChanged,
  onMerged,
}: {
  account: Source;
  /** What it looks like, when it has no type. */
  guess: TypeGuess | null;
  tags: Tag[];
  /** Accounts it can be merged into: the same profile and currency. */
  others: Source[];
  onChanged: () => void;
  onMerged: (message: string) => void;
}) {
  const [name, setName] = useState(account.name);
  const [bank, setBank] = useState(account.institution ?? '');
  const [tagId, setTagId] = useState<number | null>(account.defaultTagId ?? null);
  const [alsoExisting, setAlsoExisting] = useState(false);
  const [existing, setExisting] = useState(0);
  const [clues, setClues] = useState<AccountClue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [merging, setMerging] = useState<{ into: Source; report: MergeReport } | null>(null);
  const askMerge = async (intoId: number) => {
    const into = others.find((o) => o.id === intoId);
    if (!into) return;
    try {
      setError(null);
      setMerging({ into, report: await ipc().previewMergeAccounts(account.id, into.id) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const merge = async () => {
    if (!merging) return;
    const into = merging.into;
    setMerging(null);
    try {
      await ipc().mergeAccounts(account.id, into.id);
      onMerged(`Merged ${account.name} into ${into.name}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const loadClues = useCallback(() => void ipc().accountClues(account.id).then(setClues), [account.id]);
  useEffect(loadClues, [loadClues]);
  useEffect(() => {
    void ipc().countTransactions({ sourceIds: [account.id] }).then(setExisting);
  }, [account.id]);

  const save = async (patch: Parameters<ReturnType<typeof ipc>['updateAccount']>[1]) => {
    try {
      setError(null);
      await ipc().updateAccount(account.id, patch);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const field = 'field';
  const tagChanged = tagId !== (account.defaultTagId ?? null);

  return (
    <div role="group" aria-label={account.name} className="flex flex-col gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}>
      <div className="flex items-start gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
        <input
          aria-label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() !== account.name && void save({ name })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className={`${field} w-[200px] font-semibold`}
        />
        <input
          aria-label="Bank"
          placeholder="Bank"
          value={bank}
          onChange={(e) => setBank(e.target.value)}
          onBlur={() => bank.trim() !== (account.institution ?? '') && void save({ institution: bank.trim() || null })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className={`${field} w-[150px]`}
        />
        <SegmentedControl aria-label="Type" options={TYPES.map(([id, label]) => ({ id, label }))} value={account.accountType} onChange={(v) => void save({ accountType: v })} />
        </div>
        {others.length > 0 && <AccountActionsMenu others={others} onMergeInto={(id) => void askMerge(id)} />}
      </div>
      {guess && account.accountType == null && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
            Looks like {A_TYPE[guess.accountType]}: {guess.reason}.
          </p>
          <Button onClick={() => void save({ accountType: guess.accountType })}>Set as {TYPE_NAME[guess.accountType]}</Button>
        </div>
      )}
      {merging && (
        <ConfirmDialog
          title={`Merge ${account.name} into ${merging.into.name}?`}
          body={mergeSummary(merging.report, account.name, merging.into.name)}
          confirmLabel="Merge"
          onConfirm={() => void merge()}
          onCancel={() => setMerging(null)}
        />
      )}
      {error && <p role="alert" className="m-0 text-[12px]" style={{ color: 'var(--neg)' }}>{error}</p>}
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span style={{ color: 'var(--muted)' }}>Default tag</span>
        <Select aria-label="Default tag" value={tagId ?? ''} onChange={(e) => setTagId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">None</option>
          {tags.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
        {tagChanged && (
          <>
            {tagId != null && existing > 0 && (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={alsoExisting} onChange={(e) => setAlsoExisting(e.target.checked)} />
                Also tag the {existing} {existing === 1 ? 'transaction' : 'transactions'} already in {account.name}
              </label>
            )}
            <Button variant="primary" onClick={() => void ipc().setAccountDefaultTag(account.id, tagId, alsoExisting).then(onChanged)} aria-label="Save default tag">
              Save
            </Button>
          </>
        )}
      </div>
      <div className="flex flex-col gap-1 text-[12px]">
        <span style={{ color: 'var(--muted)' }}>Recognized by</span>
        {clues.length === 0 ? (
          <span style={{ color: 'var(--subtle)' }}>Nothing yet: asked on its next import.</span>
        ) : (
          <ul aria-label="Recognized by" className="m-0 flex list-none flex-col gap-1 p-0">
            {clues.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span>{describeClue(c)}</span>
                <button
                  type="button"
                  aria-label={`Forget ${describeClue(c)}`}
                  onClick={() => void ipc().forgetAccountClue(c.id).then(loadClues)}
                  className="h-[22px] rounded-md px-2 text-[11px] font-semibold hover:bg-[var(--hover)]"
                  style={{ color: 'var(--muted)' }}
                >
                  Forget
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** "⋯" on an account's name row, as a Mac app puts an item's actions: Merge into › the profile's other accounts in the
 *  same currency. */
function AccountActionsMenu({ others, onMergeInto }: { others: Source[]; onMergeInto: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    setSub(false);
  }, []);
  return (
    <div className="relative">
      <ToolbarButton icon={IconMore} aria-label="Account actions" active={open} onClick={() => (open ? close() : setOpen(true))} />
      {open && (
        <ActionsPopover label="Account actions" onClose={close}>
          {!sub ? (
            <MenuItem onClick={() => setSub(true)}>
              <span className="flex-1">Merge into</span>
              <IconChevronRight size={12} />
            </MenuItem>
          ) : (
            others.map((o) => (
              <MenuItem
                key={o.id}
                onClick={() => {
                  close();
                  onMergeInto(o.id);
                }}
              >
                {o.name}
              </MenuItem>
            ))
          )}
        </ActionsPopover>
      )}
    </div>
  );
}
