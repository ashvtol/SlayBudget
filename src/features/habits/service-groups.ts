// The kinds of service where paying for two usually means paying twice: a built-in list of names per group, matched
// as whole words against a bill's name (statement prefixes like "APPLE.COM/BILL" are just more words).

export type ServiceGroup = 'video' | 'music' | 'cloud';

export const GROUP_LABEL: Record<ServiceGroup, string> = {
  video: 'video streaming',
  music: 'music',
  cloud: 'cloud storage',
};

/** Checked in this order, so "youtube music" is music before "youtube premium" could be video. */
const NAMES: [ServiceGroup, string[]][] = [
  ['music', ['spotify', 'apple music', 'youtube music', 'amazon music', 'tidal', 'pandora', 'siriusxm', 'sirius xm']],
  ['video', ['netflix', 'hulu', 'disney plus', 'disneyplus', 'hbo max', 'max', 'paramount plus', 'peacock', 'apple tv', 'prime video', 'youtube premium', 'espn plus']],
  ['cloud', ['icloud', 'google one', 'dropbox', 'onedrive', 'microsoft 365']],
];

/** Lowercase words: "+" reads as "plus", everything else that isn't a letter or digit separates words. */
const words = (s: string) => ` ${s.toLowerCase().replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Which group a bill belongs to by its name, or null. */
export function serviceGroup(name: string): ServiceGroup | null {
  const w = words(name);
  for (const [group, list] of NAMES) if (list.some((n) => w.includes(` ${n} `))) return group;
  return null;
}
