import type { MapNode, SerpCheck } from '../types.ts';
import { dfs } from './dataforseo.ts';

/** How many of the ten results two searches need to share before one page can answer both. */
const SAME = 4;
const APART = 2;
const address = (u: string) => u.replace(/^https?:\/\/(?:www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');

export interface Where { code: number; name: string; lang: string; own: string | null }

/**
 * Looks at Google itself. When the results for a topic are mostly the same as for the page it is close to,
 * Google sees one need, so one page is enough. The answers are kept in `seen`, so no search is paid for twice.
 */
export async function checkOnGoogle(node: MapNode, against: { keyword: string; label: string } | null, w: Where, seen: Map<string, SerpCheck['top']>, signal?: AbortSignal): Promise<{ serp: SerpCheck; cost: number }> {
  let cost = 0;
  const get = async (kw: string) => {
    const had = seen.get(kw);
    if (had) return had;
    const r = await dfs.results(kw, w.code, w.lang, signal);
    cost += r.cost;
    seen.set(kw, r.top);
    return r.top;
  };
  const top = await get(node.primaryKeyword);
  const other = against && against.keyword !== node.primaryKeyword ? await get(against.keyword) : null;
  const theirs = new Set(other?.map((r) => address(r.url)));
  const mine = w.own ? top.find((r) => r.domain === w.own || r.domain.endsWith(`.${w.own}`)) : undefined;
  return { cost, serp: { at: Date.now(), place: w.name, keyword: node.primaryKeyword, shared: other ? top.filter((r) => theirs.has(address(r.url))).length : null, against: against?.label ?? null, own: mine ? { position: mine.position, url: mine.url } : null, top } };
}

/** Lets the live results correct the advice. */
export function applySerp(node: MapNode, serp: SerpCheck, titleOf: (url: string) => string | null, nodes: MapNode[]): void {
  node.serp = serp;
  const a = node.advice;
  if (!a) return;
  a.evidence = a.evidence.filter((e) => e.basis !== 'google');
  const own = serp.own;
  if (own) {
    a.evidence.push({ label: 'On Google now', seen: `Your site is at position ${own.position} in ${serp.place}`, basis: 'google', url: own.url });
    if (a.action === 'new-page') {
      Object.assign(a, { gap: 'improve', action: 'improve-page', target: own.url, targetTitle: titleOf(own.url), reason: `Google already ranks one of your pages at position ${own.position} for this. Improve that page instead of writing a new one.`, confidence: 'high', review: null });
      node.status = 'weak';
      node.matchedUrl = own.url;
    } else if (a.confidence !== 'high') a.confidence = 'high';
    return;
  }
  if (!serp.top.length) return;
  a.evidence.push({ label: 'On Google now', seen: `Your site is not in the top 10 in ${serp.place}. First: ${serp.top.slice(0, 3).map((t) => t.domain).join(', ')}`, basis: 'google' });
  if (serp.shared === null) return;
  a.evidence.push({ label: 'Compared with the closest topic', seen: `${serp.shared} of 10 results are the same as for “${serp.against}”`, basis: 'google' });
  if (a.action !== 'new-page') return;
  // what had to be looked up on Google, or was missing a number, is answered now
  if (serp.shared >= SAME || serp.shared <= APART) if (/^(?:No search volume|Only the word)/.test(a.review ?? '')) a.review = null;
  if (serp.shared >= SAME) {
    const page = nodes.find((n) => n.title === serp.against)?.matchedUrl ?? null;
    Object.assign(a, { action: 'add-section', target: page, targetTitle: page && titleOf(page), reason: `Google shows mostly the same results for this and for “${serp.against}”, so one page can answer both. ${page ? 'Add it there.' : 'Do not write two.'}`, confidence: 'high' });
    if (!page) a.review ??= `“${serp.against}” has no page yet. Decide on that one first, and answer both there.`;
    node.status = 'weak';
  } else if (serp.shared <= APART) {
    a.confidence = 'high';
    a.reason = 'A separate need. Google shows different results for it than for your closest page.';
  } else a.review ??= 'Google’s results partly overlap with your closest page. Decide whether one page can answer both.';
}
