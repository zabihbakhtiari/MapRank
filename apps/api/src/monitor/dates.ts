export const DAY = 86_400_000;
/** Calendar days are plain YYYY-MM-DD text, so no time zone can shift them. */
export const iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number): string => iso(Date.parse(`${d}T00:00:00Z`) + n * DAY);
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
/** Today where this computer is. */
export const localDay = (t = Date.now()): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && iso(Date.parse(`${s}T00:00:00Z`)) === s;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const nice = (d: string): string => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export const niceRange = (a: string, b: string): string => (a === b ? nice(a) : `${a.slice(0, 4) === b.slice(0, 4) ? nice(a).slice(0, -5) : nice(a)} to ${nice(b)}`);

export type Compare = 'day' | '7' | '28' | 'mtd' | 'custom';
export const COMPARES: Compare[] = ['day', '7', '28', 'mtd', 'custom'];
export interface Period {
  kind: Compare;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  /** What is being compared, in words. */
  text: string;
  note: string | null;
}

/** Two stretches of the same length, ending on the last day the source has reported. */
export function periodFor(kind: Compare, latest: string, custom?: { from: string; to: string }): Period {
  if (kind === 'custom' && custom) {
    const to = custom.to > latest ? latest : custom.to;
    const from = custom.from > to ? to : custom.from;
    const len = daysBetween(from, to) + 1;
    return { kind, from, to, prevFrom: addDays(from, -len), prevTo: addDays(from, -1), text: `${niceRange(from, to)} against the ${len} days before`, note: custom.to > latest ? `Data is only complete up to ${nice(latest)}, so the range stops there.` : null };
  }
  if (kind === 'mtd') {
    const from = `${latest.slice(0, 7)}-01`;
    const prevEnd = addDays(from, -1);
    const prevFrom = `${prevEnd.slice(0, 7)}-01`;
    const day = Number(latest.slice(8));
    const lastDay = Number(prevEnd.slice(8));
    const prevTo = addDays(prevFrom, Math.min(day, lastDay) - 1);
    return {
      kind, from, to: latest, prevFrom, prevTo,
      text: `${niceRange(from, latest)} against ${niceRange(prevFrom, prevTo)}`,
      note: day > lastDay ? `Last month had ${lastDay} days, so ${day} days are compared with ${lastDay}.` : prevTo < prevEnd ? 'The month is not over, so it is compared with the same days of last month and not the whole month.' : null,
    };
  }
  const len = kind === 'day' ? 1 : kind === '7' ? 7 : 28;
  const from = addDays(latest, 1 - len);
  return { kind, from, to: latest, prevFrom: addDays(from, -len), prevTo: addDays(from, -1), text: len === 1 ? `${nice(latest)} against ${nice(addDays(latest, -1))}` : `${niceRange(from, latest)} against the ${len} days before`, note: len === 1 ? 'Single days move a lot, so read this with care.' : null };
}
