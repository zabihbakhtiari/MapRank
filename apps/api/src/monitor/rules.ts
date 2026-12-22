import { store } from '../db.ts';
import { stems } from '../engine/text.ts';
import { topicFinder } from '../tools.ts';
import type { LinkSuggestion, MergeSuggestion, PageSummary, Summary } from '../types.ts';
import { addr, all, comparable, compareKeys, one, pct, sourceDays, totals, type Compared, type Monitored, type Row, type Totals } from './core.ts';
import { addDays, iso, nice, niceRange, periodFor, type Period } from './dates.ts';
import { planRows, type Phase } from './plan.ts';
import { ISSUES } from './sitecheck.ts';

export const CATEGORIES = {
  critical: 'Critical',
  high: 'High priority',
  medium: 'Medium priority',
  low: 'Low priority',
  opportunity: 'Opportunity',
  positive: 'Good news',
  info: 'For information',
} as const;
export type Category = keyof typeof CATEGORIES;
export type Sure = 'high' | 'medium' | 'low';
export type Effort = 'small' | 'medium' | 'large';
/** The data a rule needs. A finding is only called solved when its data was really looked at again. */
export type Scope = 'search' | 'ranks' | 'crawl' | 'vitals' | 'plan';

export interface Finding {
  fp: string;
  rule: string;
  scope: Scope;
  category: Category;
  title: string;
  description: string;
  why: string;
  url: string | null;
  keyword: string | null;
  source: string;
  period: string;
  previous: string | null;
  current: string | null;
  /** Measured facts only. */
  evidence: string[];
  /** What might explain them. Never presented as fact. */
  maybe: string[];
  steps: string[];
  expected: string;
  confidence: Sure;
  effort: Effort;
  phase: Phase;
  impact: number;
  planKind: 'topic' | 'link' | 'merge' | null;
  planItem: string | null;
}
type Draft = Partial<Finding> & Pick<Finding, 'fp' | 'rule' | 'scope' | 'category' | 'title' | 'description' | 'evidence' | 'steps'>;
const make = (d: Draft): Finding => ({
  why: '', url: null, keyword: null, source: '', period: '', previous: null, current: null, maybe: [], expected: '', confidence: 'medium', effort: 'small', phase: 'improve', impact: 0, planKind: null, planItem: null, ...d,
});

export const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
export const n1 = (x: number) => (Math.round(x * 10) / 10).toString();
export const share = (x: number) => `${(x * 100).toFixed(x < 0.0995 ? 1 : 0)}%`;
export const move = (p: number) => `${p > 0 ? '+' : ''}${Math.round(p)}%`;
const PATH = (url: string) => {
  try {
    return decodeURI(new URL(url).pathname);
  } catch {
    return url;
  }
};
const SC = 'Google Search Console';
const CRAWL = 'MapRank site check';

export interface Outcome {
  findings: Finding[];
  /** Everything that is true now, including what was left out to keep the list short. */
  present: Set<string>;
  scopes: Set<Scope>;
  site: { now: Totals; was: Totals; period: Period } | null;
}

export function findAll(m: Monitored): Outcome {
  const { project, config } = m;
  const id = project.id;
  const findings: Finding[] = [];
  const present = new Set<string>();
  const scopes = new Set<Scope>();
  /** Keeps the strongest few and remembers that the rest exist. */
  const take = (list: Finding[], max: number) => {
    list.sort((a, b) => b.impact - a.impact);
    list.forEach((f, i) => {
      present.add(f.fp);
      if (i < max) findings.push(f);
    });
  };

  const titles = new Map<string, string>();
  for (const p of store.getResult<PageSummary[]>(id, 'pages') ?? []) titles.set(addr(p.url), p.title);
  for (const r of all(`SELECT url, title FROM site_pages WHERE project_id = ? AND title <> ''`, id)) titles.set(addr(r.url), r.title);
  // "Bike repair | Shop name": the part that ends most titles names the site, not the page
  const endings = new Map<string, number>();
  const ending = (t: string) => / [|–—·-] [^|–—·]+$/.exec(t)?.[0] ?? '';
  for (const t of titles.values()) if (ending(t)) endings.set(ending(t), (endings.get(ending(t)) ?? 0) + 1);
  const nameOf = (url: string) => {
    const t = titles.get(addr(url)) ?? '';
    const end = ending(t);
    return (end && (endings.get(end) ?? 0) > Math.max(2, titles.size * 0.3) ? t.slice(0, -end.length).trim() : t) || PATH(url);
  };
  const brand = new Set(stems(store.getResult<Summary>(id, 'summary')?.context.brand ?? ''));
  const branded = (q: string) => brand.size > 0 && [...brand].every((b) => stems(q).includes(b));
  const topicOf = topicFinder(id);
  const already = new Set(all(`SELECT fingerprint FROM recommendations WHERE project_id = ? AND status IN ('new', 'approved')`, id).map((r) => r.fingerprint as string));
  const decided = new Set(all(`SELECT fingerprint FROM recommendations WHERE project_id = ? AND status IN ('dismissed', 'irrelevant', 'snoozed', 'task', 'done')`, id).map((r) => r.fingerprint as string));

  // ── Search Console ──────────────────────────────────────────────────────────
  const days = sourceDays(id, 'search');
  const detail = sourceDays(id, 'search-detail');
  let site: Outcome['site'] = null;
  const wanted = new Map<string, { q: string; n: number }[]>(); // searches that already reach for a planned page
  if (days) {
    const p = periodFor('28', days.last);
    const now = totals(id, 'site', '', p.from, p.to);
    const was = totals(id, 'site', '', p.prevFrom, p.prevTo);
    if (now && was) site = { now, was, period: p };
  }
  if (detail) {
    scopes.add('search');
    const p = periodFor('28', detail.last);
    const text = `${niceRange(p.from, p.to)} against ${niceRange(p.prevFrom, p.prevTo)}`;
    const recent = niceRange(p.from, p.to);
    const both = comparable(detail, p);
    const pages = compareKeys(id, 'page', p);
    const changes = all('SELECT url, field, at FROM page_changes WHERE project_id = ? AND at >= ? ORDER BY id DESC', id, Date.parse(p.prevFrom));
    const changesOf = (url: string) => changes.filter((c) => addr(c.url) === addr(url)).slice(0, 4).map((c) => `The ${c.field} of this page changed around ${nice(iso(c.at))}`);
    const siteMove = site ? pct(site.now.clicks, site.was.clicks) : null;

    if (site && siteMove !== null && site.was.clicks >= config.minClicks * 2) {
      const s = site;
      const facts = [`Clicks: ${n0(s.was.clicks)} to ${n0(s.now.clicks)} (${move(siteMove)})`, `Impressions: ${n0(s.was.impressions)} to ${n0(s.now.impressions)}`, ...(s.was.position && s.now.position ? [`Average position: ${n1(s.was.position)} to ${n1(s.now.position)}`] : [])];
      const yearAgo = totals(id, 'site', '', addDays(p.from, -364), addDays(p.to, -364));
      const yearAgoWas = totals(id, 'site', '', addDays(p.prevFrom, -364), addDays(p.prevTo, -364));
      const then = yearAgo && yearAgoWas ? pct(yearAgo.clicks, yearAgoWas.clicks) : null;
      if (then !== null) facts.push(`The same weeks a year earlier: ${move(then)}`);
      if (siteMove <= -config.dropPct)
        take([make({
          fp: 'site-drop', rule: 'site-drop', scope: 'search', category: 'high', title: `The whole site lost ${Math.abs(Math.round(siteMove))}% of its search clicks`,
          description: 'Clicks from Google fell across the site, so start with what all pages share before changing single pages.', why: 'A fall on every page at once usually has one cause.',
          source: SC, period: text, previous: `${n0(s.was.clicks)} clicks`, current: `${n0(s.now.clicks)} clicks`, evidence: facts,
          maybe: [then !== null && then <= -config.dropPct / 2 ? 'It also fell at this time last year, so part of it may be the season.' : 'Fewer people may be searching. Compare your main phrases in Google Trends.', 'A technical problem, a Google update or a change to the search results can do this too.'],
          steps: ['Check the technical problems list for anything new.', 'Look for a message or manual action in Search Console.', 'Compare which pages and searches lost the most.', 'Note what changed on the site in these weeks.'],
          expected: 'You know the cause before spending time on content.', confidence: s.was.clicks >= 200 ? 'high' : 'medium', effort: 'medium', phase: 'fix', impact: 10,
        })], 1);
      else if (siteMove >= config.dropPct)
        take([make({ fp: 'site-gain', rule: 'site-gain', scope: 'search', category: 'positive', title: `Search clicks grew by ${Math.round(siteMove)}%`, description: 'The site gets clearly more clicks from Google than in the four weeks before.', source: SC, period: text, previous: `${n0(s.was.clicks)} clicks`, current: `${n0(s.now.clicks)} clicks`, evidence: facts, steps: [], confidence: 'high', impact: 5 })], 1);
    }

    if (both) {
      const lost: Finding[] = [];
      const won: Finding[] = [];
      for (const c of pages) {
        const d = pct(c.now.clicks, c.was.clicks);
        if (d === null) continue;
        if (c.was.clicks >= config.minClicks && d <= -config.dropPct) {
          const f = decline(c, d, text, nameOf(c.key), changesOf(c.key));
          // when everything fell by about as much, the site finding already says it
          if (siteMove !== null && siteMove <= -config.dropPct && Math.abs(d - siteMove) <= 15) present.add(f.fp);
          else lost.push(f);
        } else if (d >= config.dropPct && c.now.clicks - c.was.clicks >= config.minClicks)
          won.push(make({ fp: `gain:${addr(c.key)}`, rule: 'page-gain', scope: 'search', category: 'positive', title: `${nameOf(c.key)} is growing`, description: `It got ${n0(c.now.clicks - c.was.clicks)} more clicks than in the four weeks before.`, url: c.key, source: SC, period: text, previous: `${n0(c.was.clicks)} clicks`, current: `${n0(c.now.clicks)} clicks`, evidence: [`Clicks: ${n0(c.was.clicks)} to ${n0(c.now.clicks)} (${move(d)})`, `Impressions: ${n0(c.was.impressions)} to ${n0(c.now.impressions)}`, ...changesOf(c.key)], steps: [], confidence: c.now.clicks >= 100 ? 'high' : 'medium', impact: Math.min(10, Math.log2(1 + c.now.clicks - c.was.clicks)) }));
      }
      take(lost, 8);
      take(won, 5);
    }

    // clicks this site gets at a similar position, or a rule of thumb when there are too few pages
    const bucket = (pos: number) => (pos <= 3 ? 0 : pos <= 6 ? 1 : 2);
    const usual = [0.05, 0.02, 0.01].map((rule, b) => {
      const own = pages.filter((c) => c.now.impressions >= 100 && c.now.position! <= 10 && bucket(c.now.position!) === b).map((c) => c.now.ctr!).sort((a, z) => a - z);
      return own.length >= 5 ? { rate: own[Math.floor(own.length / 2)], own: true } : { rate: rule, own: false };
    });
    const flagged = new Set<string>();
    const low: Finding[] = [];
    for (const { key, now } of pages) {
      if (now.impressions < 200 || !now.position || now.position > 10) continue;
      const u = usual[bucket(now.position)];
      if (now.ctr! >= u.rate * 0.5) continue;
      flagged.add(key);
      low.push(make({
        fp: `ctr:${addr(key)}`, rule: 'low-ctr', scope: 'search', category: 'opportunity', title: `Improve how ${nameOf(key)} looks in Google`,
        description: `Google showed this page ${n0(now.impressions)} times and ${n0(now.clicks)} people clicked.`, why: 'The page already ranks on the first page, so a better title can bring visits without better rankings.',
        url: key, source: SC, period: recent, current: `${share(now.ctr!)} clicked`, previous: null,
        evidence: [`Shown ${n0(now.impressions)} times, clicked ${n0(now.clicks)} times (${share(now.ctr!)})`, `Average position ${n1(now.position)}`, u.own ? `Your own pages at a similar position get about ${share(u.rate)}` : `A common rule of thumb for this position is about ${share(u.rate)}. Your site has too few pages to compare with itself`, ...top(id, key)],
        maybe: ['An AI Overview, ads or a map above the result can take clicks that no title wins back. Look at the results page first.'],
        steps: ['Search the top phrases below and see what is shown around your result.', 'Rewrite the title so it answers the search and says why to choose this page.', 'Write a description with the detail people compare, such as price, place or time.', 'Check the click rate again after four weeks.'],
        expected: 'A higher share of clicks at the same position. This cannot be promised.', confidence: u.own && now.impressions >= 500 ? 'medium' : 'low', effort: 'small', phase: 'improve', impact: Math.min(10, Math.log2(1 + now.impressions * (u.rate - now.ctr!))),
      }));
    }
    take(low, 8);

    const pairs = all('SELECT * FROM query_pages WHERE project_id = ? AND impressions >= 10', id);
    const near = new Map<string, Row[]>();
    for (const r of pairs) if (r.position > 7.5 && r.position <= 20.5 && r.impressions >= 50 && !branded(r.query)) near.set(r.page, [...(near.get(r.page) ?? []), r]);
    take([...near].map(([url, qs]) => {
      qs.sort((a, b) => b.impressions - a.impressions);
      const sum = qs.reduce((s, q) => s + q.impressions, 0);
      const text = store.getPage(id, url);
      const have = new Set(stems(text ? `${text.title} ${text.h1} ${text.h2.join(' ')} ${text.text}` : ''));
      const lacking = text ? qs.filter((q) => stems(q.query).some((w) => !have.has(w))).slice(0, 5).map((q) => q.query as string) : [];
      flagged.add(url);
      return make({
        fp: `near:${addr(url)}`, rule: 'near-page-one', scope: 'search', category: 'opportunity', title: `Lift ${nameOf(url)} onto the first page`,
        description: `${qs.length === 1 ? 'One search shows' : `${qs.length} searches show`} this page just below or at the bottom of the first page.`, why: 'Most clicks go to the first few results, so these are the shortest distances to more visits.',
        url, keyword: qs[0].query, source: SC, period: recent, current: `position ${n1(qs[0].position)}`,
        evidence: [...qs.slice(0, 6).map((q) => `“${q.query}”: position ${n1(q.position)}, shown ${n0(q.impressions)} times`), ...(lacking.length ? [`Words from these searches are not on the page: ${lacking.join(', ')}`] : [])],
        maybe: ['The page may answer these searches only in part.'],
        steps: [lacking.length ? 'Add a section for each search the page does not answer yet.' : 'Compare the page with the ones ranked above it and fill in what is missing.', 'Link to it from related pages, with these phrases in the link text.', 'Check that the title matches the most shown search.'],
        expected: 'Better positions for searches that already show the page. This cannot be promised.', confidence: sum >= 300 ? 'medium' : 'low', effort: 'medium', phase: 'improve', impact: Math.min(10, Math.log2(1 + sum) * 0.9),
      });
    }), 8);

    take(pages.filter((c) => c.now.impressions >= 300 && c.now.clicks === 0 && !flagged.has(c.key)).map(({ key, now }) => make({
      fp: `noclick:${addr(key)}`, rule: 'no-clicks', scope: 'search', category: 'opportunity', title: `${nameOf(key)} is shown but never clicked`,
      description: `Google showed it ${n0(now.impressions)} times without a single click.`, why: 'Google sees a link between the page and these searches, but people do not.',
      url: key, source: SC, period: recent, current: '0 clicks', evidence: [`Shown ${n0(now.impressions)} times, no clicks`, `Average position ${n1(now.position!)}`, ...top(id, key)],
      maybe: ['The searches may want something else than this page offers.'], steps: ['Read the searches below and decide whether this page should answer them.', 'If yes, answer them clearly near the top. If not, leave the page as it is.'],
      expected: 'A clear decision about the page.', confidence: 'medium', effort: 'small', phase: 'improve', impact: Math.min(8, Math.log2(1 + now.impressions) * 0.7),
    })), 4);

    // two pages sharing one search
    const byQuery = new Map<string, Row[]>();
    for (const r of pairs) byQuery.set(r.query, [...(byQuery.get(r.query) ?? []), r]);
    const clash = new Map<string, { urls: string[]; qs: { q: string; rows: Row[]; n: number }[] }>();
    for (const [q, rows] of byQuery) {
      const n = rows.reduce((s, r) => s + r.impressions, 0);
      const big = rows.filter((r) => r.impressions >= n * 0.25 && r.position <= 50).sort((a, b) => b.impressions - a.impressions);
      if (n < 50 || big.length < 2 || branded(q)) continue;
      const urls = big.slice(0, 2).map((r) => r.page as string).sort();
      const key = urls.map(addr).join(' + ');
      const had = clash.get(key) ?? { urls, qs: [] };
      had.qs.push({ q, rows: big, n });
      clash.set(key, had);
    }
    const merges = store.getResult<MergeSuggestion[]>(id, 'merges') ?? [];
    take([...clash].map(([key, { urls, qs }]) => {
      qs.sort((a, b) => b.n - a.n);
      const plan = merges.find((g) => urls.every((u) => g.pages.some((p) => addr(p.url) === addr(u))));
      const sum = qs.reduce((s, q) => s + q.n, 0);
      return make({
        fp: `clash:${key}`, rule: 'cannibal', scope: 'search', category: 'medium', title: `Two pages share the same searches: ${nameOf(urls[0])} and ${nameOf(urls[1])}`,
        description: 'Google switches between these pages for the same search.', why: 'When two pages answer the same thing, neither gets all the links and clicks.',
        url: urls[0], keyword: qs[0].q, source: SC, period: recent, current: `${qs.length} shared ${qs.length === 1 ? 'search' : 'searches'}`,
        evidence: [...qs.slice(0, 5).map((q) => `“${q.q}”: ${q.rows.map((r) => `${PATH(r.page)} at ${n1(r.position)}, shown ${n0(r.impressions)} times`).join('; ')}`), ...(plan ? ['Your combine list already suggests these pages'] : [])],
        maybe: ['Two pages can both be right when they serve different needs. Read them side by side before you combine anything.'],
        steps: plan ? plan.steps : ['Read both pages and decide which one should answer these searches.', 'Give the other page a clearly different job, or fold it into the first one and redirect it.', 'Update links so they point to the page you keep.'],
        expected: 'One clear page for these searches.', confidence: sum >= 300 ? 'medium' : 'low', effort: 'medium', phase: 'combine', impact: Math.min(9, Math.log2(1 + sum) * 0.8), planKind: plan ? 'merge' : null, planItem: plan?.id ?? null,
      });
    }), 5);

    // searches that no page and no topic answers
    const fresh: Finding[] = [];
    for (const { key: q, now } of compareKeys(id, 'query', p)) {
      if (now.impressions < 50 || branded(q)) continue;
      const topic = topicOf(q);
      if (topic?.status === 'gap') wanted.set(topic.id, [...(wanted.get(topic.id) ?? []), { q, n: now.impressions }]);
      else if (!topic && now.impressions >= 100 && now.position! > 20)
        fresh.push(make({
          fp: `query:${q}`, rule: 'new-topic', scope: 'search', category: 'opportunity', title: `Consider a page about “${q}”`, description: `People search for this and Google already shows your site, but no topic on your map covers it.`,
          why: 'Google connects your site with this search before you have written about it.', keyword: q, source: SC, period: recent, current: `position ${n1(now.position!)}`,
          evidence: [`Shown ${n0(now.impressions)} times`, `Average position ${n1(now.position!)}`, 'No topic on your map matches this search'], maybe: ['It may not fit what your business offers.'],
          steps: ['Decide whether this search fits the site.', 'If it does, plan one page that answers it and add it to the content plan.', 'If it does not, mark this as not relevant.'], expected: 'A new page only where it makes sense.', confidence: now.impressions >= 500 ? 'medium' : 'low', effort: 'large', phase: 'pages', impact: Math.min(9, Math.log2(1 + now.impressions) * 0.7),
        }));
    }
    take(fresh, 5);
  }

  // ── Tracked rankings ────────────────────────────────────────────────────────
  const words = all('SELECT * FROM tracked_keywords WHERE project_id = ? AND archived_at IS NULL', id);
  if (words.length && one('SELECT 1 FROM rank_checks r JOIN tracked_keywords k ON k.id = r.keyword_id WHERE k.project_id = ?', id)) {
    scopes.add('ranks');
    const drops: Finding[] = [];
    const ups: Finding[] = [];
    const wrong: Finding[] = [];
    for (const w of words) {
      const [cur, prev] = all('SELECT * FROM rank_checks WHERE keyword_id = ? ORDER BY date DESC LIMIT 2', w.id);
      if (!cur) continue;
      const place = (r: Row) => (r.position ? `position ${r.position}` : `not in the top ${r.depth}`);
      const base = { keyword: w.keyword as string, url: (w.target_url ?? cur.url) as string | null, source: `Rank check by ${cur.provider === 'dataforseo' ? 'DataForSEO' : cur.provider}` };
      if (w.target_url && cur.url && addr(cur.url) !== addr(w.target_url))
        wrong.push(make({ ...base, fp: `wrongpage:${w.id}`, rule: 'wrong-page', scope: 'ranks', category: 'medium', title: `Google shows another page for “${w.keyword}”`, description: 'The page that ranks is not the one you chose for this keyword.', why: 'The chosen page may be weaker, or the two pages may be too alike.', period: nice(cur.date), current: `${PATH(cur.url)} ranks, ${PATH(w.target_url)} is chosen`, evidence: [`Ranking page: ${PATH(cur.url)}`, `Chosen page: ${PATH(w.target_url)}`, `Now ${place(cur)}`], steps: ['Compare both pages for this keyword.', 'Either choose the ranking page as the target, or make the chosen page the better answer and link to it.'], expected: 'One clear page for this keyword.', confidence: 'high', effort: 'medium', impact: 5 }));
      if (!prev) continue;
      const a = prev.position as number | null;
      const b = cur.position as number | null;
      const facts = [`${nice(prev.date)}: ${place(prev)}`, `${nice(cur.date)}: ${place(cur)}`, ...(cur.url ? [`Ranking page: ${cur.url}`] : [])];
      const when = { period: `${nice(prev.date)} against ${nice(cur.date)}`, previous: place(prev), current: place(cur), evidence: facts };
      if (a !== null && (b === null || b - a >= config.positionDrop || (a <= 10 && b > 10)))
        drops.push(make({ ...base, ...when, fp: `rank:${w.id}`, rule: 'rank-drop', scope: 'ranks', category: a <= 10 ? 'high' : 'medium', title: `“${w.keyword}” fell from ${a} to ${b ?? `below ${cur.depth}`}`, description: 'A keyword you track lost its place in the results.', why: 'Rankings move from day to day, so a single fall is a signal and not yet a trend.', maybe: ['It may come back by itself. Check once more before changing the page.', 'New competitors or a changed results page can push a page down.'], steps: ['Check the position again in a few days.', 'If it stays down, compare your page with the ones that moved above it.', 'Look at what changed on your page and its links since the last check.'], expected: 'You act on real falls and leave normal movement alone.', confidence: b === null || b - a >= 10 ? 'medium' : 'low', effort: 'medium', impact: a <= 10 ? 7 : 4 }));
      else if (b !== null && (a === null || a - b >= config.positionDrop || (b <= 10 && a > 10)))
        ups.push(make({ ...base, ...when, fp: `rankup:${w.id}`, rule: 'rank-gain', scope: 'ranks', category: 'positive', title: `“${w.keyword}” rose to position ${b}`, description: b <= 10 && (a === null || a > 10) ? 'It is now on the first page.' : 'A keyword you track moved up.', steps: [], confidence: 'medium', impact: b <= 10 ? 6 : 3 }));
    }
    take(drops, 8);
    take(ups, 5);
    take(wrong, 5);
  }

  // ── Site check ──────────────────────────────────────────────────────────────
  const check = one('SELECT * FROM site_checks WHERE project_id = ? AND usable = 1 ORDER BY id DESC LIMIT 1', id);
  if (check) {
    scopes.add('crawl');
    const when = nice(iso(check.at));
    const groups = new Map<string, Row[]>();
    for (const r of all(`SELECT * FROM issues WHERE project_id = ? AND status = 'open' ORDER BY id`, id)) {
      // a page that vanished from Google by mistake deserves its own line
      const key = r.check_key === 'noindex' && r.severity === 'critical' ? `noindex:${r.url}` : (r.check_key as string);
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const pagesN = (n: number) => `${n} ${n === 1 ? 'address' : 'addresses'}`;
    // the page that holds a broken link matters as much as the address that is broken
    const proof = (r: Row) => {
      const [what = '', ...more] = JSON.parse(r.evidence) as string[];
      const from = more.filter((x) => x.startsWith('Linked from '));
      return `${r.url}: ${what}${from.length ? `. ${from[0]}${more.length > 1 ? ` and ${more.length - 1} more` : ''}` : ''}`;
    };
    const list: Finding[] = [];
    for (const [key, rows] of groups) {
      const kind = ISSUES[rows[0].check_key];
      const one1 = rows.length === 1;
      const worst = rows.some((r) => r.severity === 'critical') ? 'critical' : kind.severity;
      const before = rows.filter((r) => r.first_check !== check.id && r.reappeared_check !== check.id).length + one('SELECT COUNT(*) n FROM issues WHERE project_id = ? AND check_key = ? AND resolved_check = ?', id, rows[0].check_key, check.id)!.n;
      const isFirst = one('SELECT COUNT(*) n FROM site_checks WHERE project_id = ? AND usable = 1', id)!.n < 2;
      list.push(make({
        fp: `tech:${key}`, rule: `tech-${rows[0].check_key}`, scope: 'crawl', category: worst, title: one1 ? `${kind.label}: ${PATH(rows[0].url)}` : `${kind.label} (${rows.length})`,
        description: one1 ? `Found on one address in the last site check.` : `Found on ${rows.length} addresses in the last site check.`, why: WHY[rows[0].check_key] ?? '', url: one1 ? rows[0].url : null, source: CRAWL, period: when,
        previous: isFirst ? null : pagesN(before), current: pagesN(rows.length), evidence: rows.slice(0, 8).map(proof).concat(rows.length > 8 ? [`and ${rows.length - 8} more in the technical list`] : []),
        steps: [kind.fix, 'Run the site check again to confirm it is solved.'], expected: 'The next site check no longer finds it.', confidence: 'high', effort: rows.length > 30 ? 'large' : rows.length > 5 ? 'medium' : 'small', phase: 'fix', impact: Math.min(8, Math.log2(1 + rows.length) + (worst === 'critical' ? 4 : 0)),
      }));
    }
    take(list, 30);
  }

  // ── Speed ───────────────────────────────────────────────────────────────────
  const speed = one(`SELECT * FROM vitals WHERE project_id = ? AND form = 'PHONE' ORDER BY date DESC LIMIT 1`, id);
  if (speed) {
    scopes.add('vitals');
    const rows: [string, string, number | null, number, number, string][] = [
      ['lcp', 'Main content appears', speed.lcp, 2500, 4000, `${(speed.lcp / 1000).toFixed(1)} seconds`],
      ['inp', 'Reaction to taps', speed.inp, 200, 500, `${speed.inp} milliseconds`],
      ['cls', 'Layout movement', speed.cls, 0.1, 0.25, `${speed.cls}`],
    ];
    take(rows.filter((r) => r[2] !== null && r[2] > r[3]).map(([k, label, v, good, poor, text]) => make({
      fp: `vitals:${k}`, rule: 'vitals', scope: 'vitals', category: v! > poor ? 'high' : 'medium', title: `Phones: ${label.toLowerCase()} is ${v! > poor ? 'poor' : 'too slow for a good score'}`,
      description: `Real Chrome visitors on phones measured ${text}.`, why: 'Google uses these numbers as one signal among many, and slow pages lose visitors.', source: 'Chrome UX Report', period: `28 days up to ${nice(speed.date)}`, current: text,
      evidence: [`${label}: ${text} for three out of four visits`, `Good is ${k === 'cls' ? good : k === 'lcp' ? `${good / 1000} seconds` : `${good} milliseconds`} or less`], steps: [k === 'lcp' ? 'Make the largest picture or text block at the top load first, and compress it.' : k === 'inp' ? 'Find scripts that block the page and load them later or remove them.' : 'Give pictures, ads and embeds a fixed size so nothing jumps.', 'Test the slowest templates in PageSpeed Insights.'],
      expected: 'The number improves over the next 28 days, because it is an average.', confidence: 'high', effort: 'large', phase: 'fix', impact: 5,
    })), 3);
  }

  // ── The plan ────────────────────────────────────────────────────────────────
  const rows = planRows(id);
  if (rows.length) {
    scopes.add('plan');
    const MAP = 'Your topical map';
    const states = { link: store.getStates(id, 'link'), merge: store.getStates(id, 'merge') };
    const gaps = rows.filter((r) => r.planned && !r.steps.live && !r.done).map((r) => {
      const asked = (wanted.get(r.id) ?? []).sort((a, b) => b.n - a.n).slice(0, 4);
      const n = asked.reduce((s, q) => s + q.n, 0);
      return make({
        fp: `gap:${r.id}`, rule: 'planned-page', scope: 'plan', category: 'opportunity', title: `Write the page “${r.title}”`, description: asked.length ? 'The plan asks for this page, and Google already shows your site for the searches it would answer.' : 'The plan asks for this page and it is not on the site yet.',
        why: 'It is a gap in the topic the site wants to cover.', url: r.url, keyword: r.keyword, source: asked.length ? `${MAP} and ${SC}` : MAP, period: detail && asked.length ? `28 days up to ${nice(detail.last)}` : 'Last site check', current: 'No page',
        evidence: [`Topic ${r.code}, main keyword “${r.keyword}”`, ...(r.volume ? [`About ${n0(r.volume)} searches a month (DataForSEO estimate)`] : []), ...asked.map((q) => `“${q.q}”: shown ${n0(q.n)} times`), r.steps.live === null ? 'The site has not been checked yet' : 'The last site check found no page for it'],
        steps: [`Write the page at ${r.slug} using the writing plan of topic ${r.code}.`, 'Add links to it from its pillar page and from related topics.', 'Set the address in the content plan if MapRank does not find it by itself.'], expected: 'The topic is covered. Rankings take time and cannot be promised.', confidence: asked.length ? 'high' : 'medium', effort: 'large', phase: 'pages',
        impact: Math.min(10, r.priority / 14 + (n ? Math.log2(1 + n) * 0.4 : 0)), planKind: 'topic', planItem: r.id,
      });
    });
    // decided ones stay true, but they must not use up the few places in the list
    const undecided = (list: Finding[], max: number) => {
      for (const f of list) present.add(f.fp);
      const left = list.filter((f) => !decided.has(f.fp));
      // what is already on the list keeps its place, so the list does not grow with every run
      const kept = left.filter((f) => already.has(f.fp));
      findings.push(...kept);
      take(left.filter((f) => !already.has(f.fp)), Math.max(0, max - kept.length));
    };
    undecided(gaps, 5);

    undecided(rows.filter((r) => r.status === 'weak' && !r.done && r.url).map((r) => make({
      fp: `weak:${r.id}`, rule: 'weak-page', scope: 'plan', category: 'medium', title: `Strengthen the page for “${r.title}”`, description: 'The page touches this topic but does not cover it well.', why: 'A page that answers the topic fully can stand for it. A thin one rarely does.', url: r.url, keyword: r.keyword, source: MAP, period: 'last analysis', current: 'Weak coverage',
      evidence: [`Topic ${r.code}, main keyword “${r.keyword}”`, `Closest page: ${r.url}`, ...(r.issues ? [`${r.issues} open technical ${r.issues === 1 ? 'problem' : 'problems'} on this page`] : [])], steps: ['Open the topic and read its improvement list.', 'Add what is missing, then link to the page from its pillar.'], expected: 'The next analysis marks the topic as covered.', confidence: 'medium', effort: 'medium', phase: 'improve', impact: r.priority / 18, planKind: 'topic', planItem: r.id,
    })), 3);

    const groups = new Map<string, LinkSuggestion[]>();
    for (const l of store.getResult<LinkSuggestion[]>(id, 'links') ?? []) if (!states.link.has(l.id)) groups.set(l.to, [...(groups.get(l.to) ?? []), l]);
    undecided([...groups].filter(([, ls]) => ls.length >= 2).map(([to, all1]) => {
      const ls = all1.sort((a, b) => b.score - a.score).slice(0, 10);
      return make({
        fp: `links:${addr(to)}`, rule: 'add-links', scope: 'plan', category: 'medium', title: `Link to ${ls[0].toTitle} from ${ls.length} pages`, description: 'These related pages do not link to it from their text yet.', why: 'Links from related pages help people and Google find the page that matters for a topic.', url: to, source: MAP, period: 'last analysis', current: `${ls.length} links missing`,
        evidence: ls.slice(0, 6).map((l) => `${PATH(l.from)}: link the words “${l.anchor}”`), steps: ['Add each link where it helps the reader.', 'Use the suggested words, or natural ones close to them.'], expected: 'The next site check finds the links and marks them done.', confidence: 'medium', effort: ls.length > 5 ? 'medium' : 'small', phase: 'links', impact: Math.min(8, ls.reduce((s, l) => s + l.score, 0) / 60), planKind: 'link', planItem: ls.map((l) => l.id).join(','),
      });
    }), 5);

    undecided((store.getResult<MergeSuggestion[]>(id, 'merges') ?? []).filter((g) => !states.merge.has(g.id)).map((g) => make({
      fp: `merge:${g.id}`, rule: 'combine', scope: 'plan', category: g.score >= 60 ? 'medium' : 'low', title: `${g.action === 'merge' ? 'Combine pages into' : g.action === 'differentiate' ? 'Make pages clearly different:' : 'Expand or fold in:'} ${g.keepTitle}`, description: g.reason, why: 'Overlapping pages split links and attention.', url: g.keepUrl, source: MAP, period: 'last analysis', current: `${g.pages.length} pages`,
      evidence: g.pages.slice(0, 6).map((p) => `${PATH(p.url)}: ${n0(p.wordCount)} words, ${p.inlinks} links in`), maybe: ['Read the pages before you combine them. Similar text can still serve different needs.'], steps: g.steps, expected: 'One strong page instead of several weaker ones.', confidence: 'medium', effort: 'medium', phase: 'combine', impact: g.score / 15, planKind: 'merge', planItem: g.id,
    })), 3);
  }
  return { findings, present, scopes, site };
}

const WHY: Record<string, string> = {
  'server-error': 'Visitors and Google cannot open the page.',
  noindex: 'Google leaves pages with this tag out of its results.',
  'broken-internal': 'People reach a dead end, and the link helps no page.',
  'canonical-broken': 'Google is sent to a page that does not exist.',
  'redirect-loop': 'The page can never open.',
  'sitemap-broken': 'The sitemap should only list pages that work.',
  'redirect-chain': 'Each extra step slows people down.',
  'title-missing': 'The title is the first thing people read in the results.',
  'title-duplicate': 'Google and people cannot tell the pages apart.',
  'h1-missing': 'The main heading tells people they are in the right place.',
  orphan: 'A page without links is hard to find.',
  'broken-external': 'It sends your readers to a dead page.',
};

const top = (id: string, url: string) => all('SELECT * FROM query_pages WHERE project_id = ? AND page = ? ORDER BY impressions DESC LIMIT 3', id, url).map((q) => `Search “${q.query}”: position ${n1(q.position)}, shown ${n0(q.impressions)} times`);

/** Says which number moved, because each one asks for a different answer. */
function decline(c: Compared, d: number, period: string, name: string, changes: string[]): Finding {
  const { now, was } = c;
  const facts = [`Clicks: ${n0(was.clicks)} to ${n0(now.clicks)} (${move(d)})`, `Impressions: ${n0(was.impressions)} to ${n0(now.impressions)}`];
  if (was.position && now.position) facts.push(`Average position: ${n1(was.position)} to ${n1(now.position)}`);
  if (was.ctr !== null && now.ctr !== null) facts.push(`Click rate: ${share(was.ctr)} to ${share(now.ctr)}`);
  const fell = was.position && now.position ? now.position - was.position : 0;
  const shown = pct(now.impressions, was.impressions) ?? 0;
  const kind = now.impressions === 0 ? 'gone' : fell >= 2 ? 'rank' : shown <= -20 ? 'demand' : was.ctr && now.ctr !== null && now.ctr < was.ctr * 0.8 ? 'snippet' : 'mixed';
  const say: Record<typeof kind, { d: string; maybe: string[]; steps: string[] }> = {
    gone: { d: 'Google stopped showing this page.', maybe: ['It may have been removed, redirected or hidden with a noindex tag.'], steps: ['Open the page and check that it works.', 'Inspect the address in Search Console to see whether it is indexed.', 'If it moved, redirect the old address to the new one.'] },
    rank: { d: 'The page ranks lower than before.', maybe: ['Other pages may answer the search better now.', 'A recent change on the page or fewer links to it can also cause this.'], steps: ['Search its main phrases and read the pages now above it.', 'Undo or improve recent changes if they match the fall.', 'Add what is missing, and link to the page from related ones.'] },
    demand: { d: 'The page is shown less often, while its position held.', maybe: ['Fewer people may be searching right now, for example because of the season.', 'Google may show it for fewer searches than before.'], steps: ['Compare the main phrase in Google Trends with last year.', 'If interest fell everywhere, leave the page as it is.', 'If not, check which searches it lost in Search Console.'] },
    snippet: { d: 'The page is shown as often as before, but fewer people click.', maybe: ['Ads, an AI Overview or a richer result may sit above it now.', 'The title may no longer match what people want.'], steps: ['Look at the results page for its main phrases.', 'Improve the title and description if the competing ones are clearer.'] },
    mixed: { d: 'Clicks fell without one clear reason in the data.', maybe: ['Several small changes can add up to this.'], steps: ['Check the page and its main searches by hand before changing anything.'] },
  };
  return make({
    fp: `drop:${addr(c.key)}`, rule: 'page-drop', scope: 'search', category: was.clicks >= 100 || kind === 'gone' ? 'high' : 'medium', title: `${name} lost ${Math.abs(Math.round(d))}% of its clicks`, description: say[kind].d, why: `That is ${n0(was.clicks - now.clicks)} fewer visits in four weeks.`,
    url: c.key, source: SC, period, previous: `${n0(was.clicks)} clicks`, current: `${n0(now.clicks)} clicks`, evidence: [...facts, ...changes], maybe: say[kind].maybe, steps: say[kind].steps, expected: 'You know whether the page needs work, and what kind.',
    confidence: was.clicks >= 100 ? 'high' : was.clicks >= 40 ? 'medium' : 'low', effort: kind === 'rank' ? 'medium' : 'small', phase: kind === 'gone' ? 'fix' : 'improve', impact: Math.min(10, Math.log2(1 + was.clicks - now.clicks)),
  });
}

const BASE: Record<Category, number> = { critical: 88, high: 72, medium: 52, low: 28, opportunity: 50, positive: 10, info: 5 };
/** One number to sort by: how serious it is, how much it touches, how sure it is and how much work it takes. */
export const priorityOf = (f: Finding) =>
  Math.max(1, Math.min(99, Math.round(BASE[f.category] + f.impact * 1.6 + { high: 4, medium: 0, low: -6 }[f.confidence] - { small: 0, medium: 3, large: 7 }[f.effort])));
