// What an account with no type looks like, and why: mirrors crates/core/src/accounts.rs `type_guesses`
// (spec/SPEC-account-types.md).

import type { AccountType, Source, Transaction, TypeGuess } from './types';

/** Words in an account's name or bank that say its type, in this order (a "Credit Union Checking" is checking). */
const NAME_WORDS: [AccountType, string[]][] = [
  ['checking', ['checking', 'chequing']],
  ['savings', ['saving']],
  ['investment', ['brokerage', 'ira', '401k', '401(k)', 'roth', 'invest']],
  ['card', ['card', 'credit', 'visa', 'mastercard', 'amex', 'american express', 'discover']],
];

const cardPayment = (d: string) => (d.includes('PAYMENT') && d.includes('THANK YOU')) || d.includes('AUTOPAY') || d.includes('AUTO-PMT');
const pay = (d: string) => d.includes('PAYROLL') || d.includes('DIRECT DEP');

const quoted = (d: string) => {
  const one = d.split(/\s+/).filter(Boolean).join(' ');
  return [...one].length > 40 ? `“${[...one].slice(0, 39).join('').trimEnd()}…”` : `“${one}”`;
};

/** Two or more credits like this (never one alone), quoting the most common. */
function creditsLike(credits: string[], test: (d: string) => boolean): string | null {
  const like = credits.filter(test);
  if (like.length < 2) return null;
  const by = new Map<string, number>();
  for (const d of like) by.set(d, (by.get(d) ?? 0) + 1);
  const [best] = [...by.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return quoted(best[0]);
}

export function typeGuesses(sources: Source[], transactions: Transaction[], holds: (sourceId: number) => boolean, profile: number | null): TypeGuess[] {
  const out: TypeGuess[] = [];
  const untyped = sources
    .filter((s) => s.accountType == null && (profile == null || s.profileId === profile))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id));
  for (const s of untyped) {
    const guess = (accountType: AccountType, reason: string) => out.push({ sourceId: s.id, accountType, reason });
    if (holds(s.id)) {
      guess('investment', 'it holds investments');
      continue;
    }
    const words = `${s.name} ${s.institution ?? ''}`.toLowerCase();
    const named = NAME_WORDS.find(([, list]) => list.some((w) => words.includes(w)));
    if (named) {
      guess(named[0], 'from its name');
      continue;
    }
    const credits = transactions.filter((t) => t.sourceId === s.id && t.amountCents > 0).map((t) => t.description.trim().toUpperCase());
    const card = creditsLike(credits, cardPayment);
    if (card) {
      guess('card', `it gets card payments (${card})`);
      continue;
    }
    const paid = creditsLike(credits, pay);
    if (paid) guess('checking', `your pay goes into it (${paid})`);
  }
  return out;
}
