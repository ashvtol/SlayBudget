// The tags the app starts you with (mirrors `tags::STARTERS`): each marks spending that's unusual on purpose, so
// "higher than usual" ignores it. The example says what each is for, wherever tags are listed.

export const STARTER_TAGS = [
  { name: 'Trip', example: 'Flights, hotels and meals on a vacation' },
  { name: 'One-off', example: 'A sofa, a laptop: big, rare and planned' },
  { name: 'Gift', example: 'Presents for birthdays and holidays' },
  { name: 'Reimbursable', example: "Work expenses you'll be paid back for" },
] as const;

/** A starter tag's example by its name (any case), or null for your own tags. */
export function starterExample(name: string): string | null {
  return STARTER_TAGS.find((t) => t.name.toLowerCase() === name.trim().toLowerCase())?.example ?? null;
}
