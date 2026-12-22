import type { FastifyInstance, FastifyReply } from 'fastify';
import { TOOL_PRICES, TOOL_ROWS } from './config.ts';
import { store, type RunInfo } from './db.ts';
import { CHECKS, answerChecks, checkLive, checkPage, distinctVolume, fetchHtml, isPublicHost, linksInto, linksOut, readLive, scoreOf, siteFacts, writeBrief, type Fix, type Level } from './engine/audit.ts';
import { fetchText, parseRobots, readSitemaps } from './engine/crawl.ts';
import { dfs, dfsConfigured, maskedIn, type DfsKeyword, type KeywordIdea, type SearchPage } from './engine/dataforseo.ts';
import { expandKeywords } from './engine/expand.ts';
import { normalizeUrl, siteKey } from './engine/extract.ts';
import { classifyIntent } from './engine/intent.ts';
import { containment, normalizeKeyword, shortId, stems } from './engine/text.ts';
import { ADMIN, byTab, notFound, paged, sendCsv, withState, type Query } from './lists.ts';
import { MARKETS, type LinkSuggestion, type MapNode, type MergeSuggestion, type PageSummary, type Project, type Summary } from './types.ts';
import { load } from 'cheerio/slim';

const mapOf = (id: string) => store.getResult<MapNode[]>(id, 'map') ?? [];
const pagesOf = (id: string) => store.getResult<PageSummary[]>(id, 'pages') ?? [];
const linksOf = (id: string) => store.getResult<LinkSuggestion[]>(id, 'links') ?? [];
const mergesOf = (id: string) => store.getResult<MergeSuggestion[]>(id, 'merges') ?? [];
const brandOf = (id: string) => store.getResult<Summary>(id, 'summary')?.context.brand ?? '';
const byPriority = (a: MapNode, b: MapNode) => b.priority - a.priority;

// ── Credit ────────────────────────────────────────────────────────────────────
let balance: { at: number; value: number | null } = { at: 0, value: null };
export async function credit(fresh = false): Promise<number | null> {
  if (dfsConfigured() && (fresh || Date.now() - balance.at > 60_000)) {
    const value = await dfs.balance();
    // no answer this time: keep the last figure and ask again soon
    balance = value === null ? { at: Date.now() - 50_000, value: balance.value } : { at: Date.now(), value };
  }
  return balance.value;
}

// ── Improvements ──────────────────────────────────────────────────────────────
export interface SiteFix extends Fix {
  check: string;
  url: string;
  pageTitle: string;
  nodeId: string | null;
  nodeCode: string | null;
  nodeTitle: string | null;
}
const RANK: Record<Level, number> = { high: 0, medium: 1, low: 2 };
const found = new Map<string, { at: number | null; fixes: SiteFix[]; pages: number }>();
const fixId = (url: string, check: string) => `${shortId(url)}#${check}`;

/** Everything the saved crawl shows is wrong with a page. Worked out once for each analysis. */
function allFixes(projectId: string) {
  const at = store.getProject(projectId)?.analyzedAt ?? null;
  const had = found.get(projectId);
  if (had && had.at === at) return had;
  const summaries = new Map(pagesOf(projectId).map((p) => [p.url, p]));
  const nodes = new Map(mapOf(projectId).map((n) => [n.id, n]));
  const pages = summaries.size ? store.loadPages(projectId) : [];
  const site = siteFacts(pages, brandOf(projectId));
  const fixes: (SiteFix & { strength: number })[] = [];
  let checked = 0;
  for (const p of pages) {
    const summary = summaries.get(p.url);
    if (!summary || summary.kind === 'utility') continue;
    checked++;
    const node = summary.nodeId ? (nodes.get(summary.nodeId) ?? null) : null;
    // only the topic's own page is held to the topic's keywords
    const own = node?.matchedUrl === p.url ? node : null;
    for (const f of checkPage(p, site, own, summary))
      fixes.push({ ...f, id: fixId(p.url, f.id), check: f.id, url: p.url, pageTitle: p.title || p.h1 || 'Untitled page', nodeId: node?.id ?? null, nodeCode: node?.code ?? null, nodeTitle: node?.title ?? null, strength: summary.pagerank });
  }
  fixes.sort((a, b) => RANK[a.level] - RANK[b.level] || b.strength - a.strength);
  const out = { at, pages: checked, fixes: fixes.map(({ strength: _, ...f }) => f) };
  found.set(projectId, out);
  if (found.size > 12) found.delete(found.keys().next().value as string);
  return out;
}

export function siteFixes(projectId: string) {
  const all = allFixes(projectId);
  const { live, tabs } = withState(projectId, 'fix', all.fixes);
  const perPage = new Map<string, Fix[]>();
  for (const f of live) if (f.state === 'open') perPage.set(f.url, [...(perPage.get(f.url) ?? []), f]);
  const lost = [...perPage.values()].reduce((s, f) => s + 100 - scoreOf(f), 0);
  return { live, tabs, pages: all.pages, clean: all.pages - perPage.size, score: all.pages ? Math.round(100 - lost / all.pages) : null };
}

/** Names for the activity log. Live checks are not in the saved list, so the id itself is read. */
export function fixLabels(projectId: string, ids: string[]): Map<string, string> {
  const urls = new Map(pagesOf(projectId).map((p) => [shortId(p.url), p.url]));
  return new Map(
    ids.map((id) => {
      const [key, check] = id.split('#');
      const url = urls.get(key);
      return [id, `${CHECKS[check] ?? check}${url ? `, ${new URL(url).pathname}` : ''}`];
    }),
  );
}

/** What the crawl knows about the page behind a topic. */
export function pageDetail(projectId: string, node: MapNode) {
  const url = node.matchedUrl;
  const p = url ? store.getPage(projectId, url) : null;
  const s = url ? pagesOf(projectId).find((x) => x.url === url) : undefined;
  return {
    page: p && s ? { ...s, metaDescription: p.metaDescription, h1: p.h1, h2: p.h2.slice(0, 30), canonical: p.canonical, noindex: p.noindex } : null,
    merges: url ? mergesOf(projectId).filter((m) => m.pages.some((x) => x.url === url)).slice(0, 3).map((m) => ({ id: m.id, action: m.action, keepTitle: m.keepTitle, count: m.pages.length, keep: m.keepUrl === url })) : [],
    noteCount: store.notes(projectId).filter((n) => n.nodeId === node.id).length,
  };
}

async function improveTopic(projectId: string, node: MapNode) {
  const links = linksOf(projectId);
  const linkRow = (l: LinkSuggestion) => ({ id: l.id, from: l.from, fromTitle: l.fromTitle, fromCode: l.fromCode, to: l.to, toTitle: l.toTitle, toCode: l.toCode, anchor: l.anchor });
  if (!node.matchedUrl) return { kind: 'write' as const, brief: writeBrief(node, brandOf(projectId)) };

  const url = node.matchedUrl;
  const summary = pagesOf(projectId).find((p) => p.url === url) ?? null;
  const saved = store.getPage(projectId, url);
  let live = await readLive(url);
  // one slow answer can be bad luck, so a slow page gets a second try
  if (live && live.ms > 1500) {
    const again = await readLive(url);
    if (again && again.ms < live.ms) live = again;
  }
  const site = siteFacts(store.loadPages(projectId), brandOf(projectId));
  const raw = live ? checkLive(live, site, node, summary) : saved ? checkPage(saved, site, node, summary) : [];
  const { live: fixes } = withState(projectId, 'fix', raw.map((f) => ({ ...f, check: f.id, id: fixId(url, f.id) })));
  const openLinks = withState(projectId, 'link', links).live.filter((l) => l.state === 'open');
  return {
    kind: 'page' as const,
    url,
    checkedLive: live !== null,
    score: scoreOf(fixes.filter((f) => f.state === 'open')),
    fixes,
    answers: live && live.status < 400 ? answerChecks(live, node) : [],
    facts: live && { status: live.status, ms: live.ms, kb: live.kb, words: live.wordCount, headings: live.h2.length, images: live.images, schema: live.schema, updated: live.updated },
    linksIn: linksInto(openLinks, url).map(linkRow),
    linksOut: linksOut(openLinks, url).map(linkRow),
  };
}

// ── Tools ─────────────────────────────────────────────────────────────────────
class Refused extends Error {
  code: number;
  constructor(message: string, code = 400) {
    super(message);
    this.code = code;
  }
}

async function needCredit(price: number) {
  if (!dfsConfigured()) throw new Refused('This needs a DataForSEO account. Add the login and password to apps/api/.env and restart.');
  const left = await credit();
  if (left !== null && left < price) throw new Refused(`This costs about $${price.toFixed(3)} and the DataForSEO balance is $${left.toFixed(2)}. Top it up first.`, 402);
}

function hostOf(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  try {
    const u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`);
    if (u.hostname.includes('.')) return siteKey(u.host);
  } catch {
    /* falls through to the message */
  }
  throw new Refused('Enter a website address, for example example.com.');
}

const ownHost = (p: Project) => (p.mode === 'existing' ? siteKey(new URL(p.domain).host) : null);
/** Sites that show up for everything. They take a place in the results, but nobody competes with them for customers. */
const GENERAL = /(^|\.)(facebook|instagram|youtube|tiktok|linkedin|pinterest|reddit|quora|wikipedia|wikihow|amazon|ebay|gumtree|craigslist|yelp|yellowpages|truelocal|localsearch|hotfrog|mapquest|tripadvisor|trustpilot|google|apple|medium|x|twitter)\.[a-z.]{2,6}$/;
const sameSite = (domain: string, own: string | null) => own !== null && (siteKey(domain) === own || domain.endsWith('.' + own));

/** Finds the topic a phrase belongs to. */
// different words for the same question: what is it worth, what does it cost
const PRICE = new Set(['worth', 'value', 'cost', 'rate', 'price', 'pay'].flatMap((w) => stems(w)));
const PASSING = new Set(['today', 'current', 'now', 'much', 'latest', 'per'].flatMap((w) => stems(w)));
const gist = (text: string) => [...new Set(stems(text).filter((w) => !PASSING.has(w)).map((w) => (PRICE.has(w) ? 'price' : w)))];

function topicFinder(projectId: string) {
  const exact = new Map<string, MapNode>();
  const loose = new Map<string, MapNode>();
  const key = (kw: string) => [...new Set(stems(kw))].sort().join(' ');
  const nodes = mapOf(projectId).filter((n) => n.level !== 'root');
  const main = nodes.map((n) => ({ n, words: [...new Set(stems(n.primaryKeyword))] })).filter((x) => x.words.length > 1).sort((a, b) => b.words.length - a.words.length);
  for (const n of mapOf(projectId))
    for (const k of [{ kw: n.primaryKeyword }, ...n.keywords]) {
      if (!exact.has(k.kw)) exact.set(k.kw, n);
      const l = key(k.kw);
      if (l && !loose.has(l)) loose.set(l, n);
    }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const titles = pagesOf(projectId)
    .flatMap((p) => {
      const node = p.kind !== 'utility' && p.nodeId ? byId.get(p.nodeId) : undefined;
      return node ? [{ node, words: new Set(gist(p.title)), address: new Set(gist(new URL(p.url).pathname.replace(/[^a-z0-9]+/gi, ' '))) }] : [];
    })
    .sort((a, b) => a.words.size - b.words.size);
  return (kw: string) => {
    const hit = exact.get(normalizeKeyword(kw)) ?? loose.get(key(kw));
    if (hit) return hit;
    // otherwise the most specific topic whose whole main keyword is inside the phrase
    const words = new Set(stems(kw));
    const inside = main.find((x) => x.words.every((w) => words.has(w)))?.n;
    if (inside) return inside;
    // or the topic of a page whose title already says all of it
    const need = gist(kw);
    const fits = need.length > 1 ? titles.filter((t) => need.every((w) => t.words.has(w))) : [];
    // several can mention it all; the one with it in the address is about it
    const named = (t: (typeof fits)[number]) => need.filter((w) => t.address.has(w)).length;
    const page = fits.sort((a, b) => named(b) - named(a))[0];
    return page?.node ?? null;
  };
}
const topicBrief = (n: MapNode | null) => (n ? { id: n.id, code: n.code, title: n.title, status: n.status, matchedUrl: n.matchedUrl } : null);

type Ran = { query: string; summary: string; cost: number; data: unknown; /** Slow work that finishes after the answer is on screen. */ later?: () => Promise<{ summary: string; cost: number; data: unknown }> };
type Body = Record<string, unknown>;

async function runKeywords(p: Project, b: Body): Promise<Ran> {
  const query = normalizeKeyword(String(b.q ?? '')).slice(0, 80);
  if (query.length < 2) throw new Refused('Enter a word or phrase to look up.');
  const market = MARKETS[p.settings.market] ?? MARKETS.us;
  if (b.paid) {
    await needCredit(TOOL_PRICES.keywords);
    const { keywords, cost } = await dfs.ideas(query, market, TOOL_ROWS.keywords);
    return { query, cost, summary: `${keywords.length} keywords with volume`, data: { paid: true, keywords: keywords.map((k) => ({ ...k, intent: k.intent ?? classifyIntent(k.kw) })) } };
  }
  const { suggestions } = await expandKeywords([query], market);
  if (!suggestions.length) throw new Refused('No suggestions came back. Try a shorter phrase, or try again in a few minutes.', 422);
  const keywords = suggestions.sort((a, b) => Number(b.kw === query) - Number(a.kw === query) || b.weight - a.weight).slice(0, 400).map((s) => ({ kw: s.kw, volume: null, kd: null, cpc: null, intent: classifyIntent(s.kw), trend: [] }));
  return { query, cost: 0, summary: `${keywords.length} keywords, free`, data: { paid: false, keywords } };
}

async function runOverview(p: Project, b: Body): Promise<Ran> {
  const query = normalizeKeyword(String(b.q ?? '')).slice(0, 120);
  if (query.length < 2) throw new Refused('Enter the search you want to check.');
  await needCredit(TOOL_PRICES.overview);
  const { page, cost } = await dfs.searchPage(query, MARKETS[p.settings.market] ?? MARKETS.us);
  const hidden = maskedIn(page).map((x) => x.url);
  const ran = { query, cost, summary: overviewLine(p, page, hidden.length > 0), data: { ...page, pending: hidden.length > 0 } };
  if (!hidden.length) return ran;
  return {
    ...ran,
    later: async () => {
      let extra = 0;
      try {
        const found = await dfs.addresses([...new Set(hidden)]);
        extra = found.cost;
        for (const x of maskedIn(page)) {
          const url = found.real.get(x.url);
          if (!url) continue;
          x.url = url;
          x.domain = siteKey(new URL(url).host);
        }
      } catch (e) {
        console.error('Source addresses:', (e as Error).message);
      }
      return { cost: extra, summary: overviewLine(p, page, false), data: { ...page, pending: false } };
    },
  };
}

/** One spelling for an address, so two ways of writing it compare as equal. */
const siteAddress = (url: string) => (normalizeUrl(url) ?? url).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const sourceAt = (page: SearchPage, own: string | null) => page.overview?.sources.findIndex((s) => sameSite(s.domain, own)) ?? -1;
/** Sources nobody could put a name to, so "not a source" cannot be said for sure. */
const unnamed = (page: SearchPage) => page.overview?.sources.filter((s) => !s.domain).length ?? 0;

function overviewLine(p: Project, page: SearchPage, pending: boolean): string {
  const own = ownHost(p);
  const rank = page.organic.find((o) => sameSite(o.domain, own))?.position;
  const place = own ? (rank ? `, position ${rank}` : ', not in the top 10') : '';
  if (!page.overview) return `No AI Overview${place}`;
  if (!own) return `${page.overview.sources.length} sources`;
  return `${sourceAt(page, own) >= 0 ? 'You are a source' : pending ? 'Checking the sources' : unnamed(page) ? 'Sources partly hidden' : 'You are not a source'}${place}`;
}

/** What to do next for one search, from what Google shows now and what the site has. */
function overviewView(p: Project, query: string, page: SearchPage & { pending?: boolean }, at: number) {
  // work that was cut off by a restart will never report back
  const pending = Boolean(page.pending) && Date.now() - at < 240_000;
  const hidden = unnamed(page);
  const own = ownHost(p);
  const mine = page.organic.find((o) => sameSite(o.domain, own)) ?? null;
  const citedAt = sourceAt(page, own);
  // the page Google already picked says more than any matching of words
  const picked = [mine?.url, page.overview?.sources[citedAt]?.url].flatMap((u) => (u ? [siteAddress(u)] : []));
  const shown = picked.length ? pagesOf(p.id).find((x) => picked.includes(siteAddress(x.url))) : undefined;
  const topic = (shown?.nodeId && mapOf(p.id).find((n) => n.id === shown.nodeId)) || topicFinder(p.id)(query);
  const saved = shown || topic?.matchedUrl ? store.getPage(p.id, shown?.url ?? topic!.matchedUrl!) : null;
  const have = new Set(stems(saved ? `${saved.title} ${saved.h1} ${saved.h2.join(' ')} ${saved.text}` : ''));
  const lacking = (texts: string[]) => (saved ? texts.filter((t) => containment([...new Set(stems(t))], have) < 0.6) : texts);
  const headings = page.overview?.lines.filter((l) => l.heading && l.text.length < 90).map((l) => l.text.replace(/:$/, '')) ?? [];
  const points = lacking(headings).slice(0, 8);
  const questions = lacking(page.questions).slice(0, 8);
  const steps: string[] = [];
  if (own) {
    if (page.overview && citedAt >= 0) steps.push('Your site is a source here. Keep the page current and check this search again after you change it.');
    if (!topic && !mine) steps.push('No topic on your map answers this search. If it fits your business, write a page for it.');
    else if (topic?.status === 'gap') steps.push(`“${topic.title}” is still a gap on your map. Write that page first.`);
    if (!mine) steps.push('Your site is not in the top 10. Most sources in AI Overviews also rank well in normal results, so work on the page and the links to it.');
    else if (page.overview && citedAt < 0 && !hidden && !pending) steps.push(`You rank ${mine.position} but are not a source. Put a short, direct answer near the top of the page.`);
  }
  if (points.length) steps.push(saved ? 'The answer covers points your page does not mention. They are listed below.' : 'Cover the points in the answer. They are listed below.');
  if (questions.length) steps.push('Answer the questions people also ask, each under its own heading.');
  if (!page.overview) steps.push('Google shows no AI Overview for this search right now. The normal results are what count.');
  return { ...page, pending, hidden, topic: topicBrief(topic), mine, citedAt: citedAt < 0 ? null : citedAt + 1, own, points, questionsToAnswer: questions, steps, hasPage: saved !== null };
}

async function runCompetitors(p: Project): Promise<Ran> {
  const nodes = mapOf(p.id).filter((n) => n.level !== 'root').sort(byPriority);
  if (!nodes.length) throw new Refused('Analyse the project first. The search uses the main keyword of each topic.');
  await needCredit(TOOL_PRICES.competitors);
  const keywords = [...new Set(nodes.map((n) => n.primaryKeyword))].slice(0, 200);
  const { rows, cost } = await dfs.rivals(keywords, MARKETS[p.settings.market] ?? MARKETS.us, TOOL_ROWS.rivals);
  return { query: `${keywords.length} main keywords`, cost, summary: `${rows.length} sites found`, data: { asked: keywords.length, rows } };
}

interface Audit {
  domain: string;
  home: { title: string; metaDescription: string; h1: string; words: number; schema: string[]; ms: number } | null;
  urls: number;
  sections: { name: string; pages: number }[];
  topics: { nodeId: string; url: string }[];
  ranks: { rival: Awaited<ReturnType<typeof dfs.rankOverview>>['row']; own: Awaited<ReturnType<typeof dfs.rankOverview>>['row'] | null } | null;
  keywords: DfsKeyword[];
}

async function runAudit(p: Project, b: Body): Promise<Ran> {
  const domain = hostOf(b.q);
  const own = ownHost(p);
  if (domain === own) throw new Refused('That is your own site. Enter a competitor.');
  if (!(await isPublicHost(domain))) throw new Refused(`${domain} could not be found.`);
  const paid = Boolean(b.paid);
  const price = own ? TOOL_PRICES.audit : TOOL_PRICES.auditNew;
  if (paid) await needCredit(price);

  const market = MARKETS[p.settings.market] ?? MARKETS.us;
  const readSite = async () => {
    const home = await readLive(`https://${domain}/`, true);
    if (!home) return { home: null, urls: [] as string[] };
    const origin = new URL(home.url).origin;
    const host = siteKey(new URL(home.url).host);
    const near = (u: string) => {
      try {
        return siteKey(new URL(u).host) === host;
      } catch {
        return false;
      }
    };
    const robots = await fetchText(`${origin}/robots.txt`, undefined, 10000, 'text/plain');
    const listed = robots?.status === 200 ? parseRobots(robots.body).sitemaps.filter(near) : [];
    return { home, urls: await readSitemaps(listed.length ? listed : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`], host, 5000, AbortSignal.timeout(40000), near).catch(() => []) };
  };
  const [site, rival, mine, gap] = await Promise.all([
    readSite(),
    paid ? dfs.rankOverview(domain, market) : null,
    paid && own ? dfs.rankOverview(own, market) : null,
    paid ? (own ? dfs.gap(domain, own, market, TOOL_ROWS.gap) : dfs.ranked(domain, market, TOOL_ROWS.gap)) : null,
  ]);
  if (!site.home && !paid) throw new Refused(`${domain} did not answer. It may block automated visits.`, 422);

  // a page counts as being about a topic when its address holds every word of the topic
  const slugs = site.urls.map((url) => ({ url, words: new Set(stems(decodeURI(new URL(url).pathname).replace(/[-_/.+]+/g, ' '))) }));
  const topics = mapOf(p.id)
    .filter((n) => n.level !== 'root')
    .flatMap((n) => {
      const need = [...new Set(stems(n.primaryKeyword))];
      const hit = need.length > 1 ? slugs.filter((s) => need.every((w) => s.words.has(w))).sort((a, b) => a.words.size - b.words.size)[0] : undefined;
      return hit ? [{ nodeId: n.id, url: hit.url }] : [];
    });
  const sections = new Map<string, number>();
  for (const u of site.urls) {
    const parts = new URL(u).pathname.split('/').filter(Boolean);
    const name = parts.length > 1 ? `/${parts[0]}/` : 'Top level pages';
    sections.set(name, (sections.get(name) ?? 0) + 1);
  }
  const h = site.home;
  const data: Audit = {
    domain,
    home: h && { title: h.title, metaDescription: h.metaDescription, h1: h.h1, words: h.wordCount, schema: h.schema, ms: h.ms },
    urls: site.urls.length,
    sections: [...sections].map(([name, pages]) => ({ name, pages })).sort((a, b) => b.pages - a.pages).slice(0, 8),
    topics,
    ranks: rival && { rival: rival.row, own: mine?.row ?? null },
    keywords: gap?.keywords ?? [],
  };
  const cost = (rival?.cost ?? 0) + (mine?.cost ?? 0) + (gap?.cost ?? 0);
  return { query: domain, cost, summary: [site.urls.length ? `${site.urls.length} pages` : 'No sitemap', paid ? `${data.keywords.length} keywords` : `${topics.length} shared topics`].join(', '), data };
}

function auditView(p: Project, a: Audit) {
  const nodes = new Map(mapOf(p.id).map((n) => [n.id, n]));
  const find = topicFinder(p.id);
  const home = p.mode === 'existing' ? pagesOf(p.id).find((x) => x.depth === 0) : undefined;
  return {
    ...a,
    topics: a.topics.flatMap((t) => {
      const n = nodes.get(t.nodeId);
      return n ? [{ ...topicBrief(n)!, volume: n.volume, priority: n.priority, theirs: t.url }] : [];
    }).sort((x, y) => y.priority - x.priority),
    keywords: a.keywords.map((k) => ({ ...k, topic: topicBrief(find(k.kw)) })),
    ownPages: p.mode === 'existing' ? pagesOf(p.id).length : null,
    ownHomeWords: home?.wordCount ?? null,
  };
}

async function runBacklinks(p: Project, b: Body): Promise<Ran> {
  const domain = b.q ? hostOf(b.q) : ownHost(p);
  if (!domain) throw new Refused('Enter the site to check.');
  await needCredit(TOOL_PRICES.backlinks);
  const { cost, ...data } = await dfs.links(domain);
  return { query: domain, cost, summary: `${data.summary.domains.toLocaleString('en-US')} linking sites`, data: { domain, ...data } };
}

/** Free: opens the pages someone lists and looks for a link to the site. */
async function runLinkCheck(p: Project, b: Body): Promise<Ran> {
  const own = b.q ? hostOf(b.q) : ownHost(p);
  if (!own) throw new Refused('Enter the site the links should point to.');
  const urls = [...new Set(String(b.urls ?? '').split(/[\s,]+/).filter(Boolean).flatMap((u) => normalizeUrl(/^https?:\/\//i.test(u) ? u : `https://${u}`) ?? []))].slice(0, 50);
  if (!urls.length) throw new Refused('Paste at least one page address.');
  const rows: { url: string; status: number | null; links: { to: string; anchor: string; rel: string }[] }[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < urls.length) {
        const i = next++;
        const got = await fetchHtml(urls[i], true, 12000);
        const links: { to: string; anchor: string; rel: string }[] = [];
        if (got?.html) {
          const $ = load(got.html);
          $('a[href]').each((_, el) => {
            try {
              const to = new URL($(el).attr('href')!, got.url);
              if (siteKey(to.host) === own && links.length < 10) links.push({ to: to.href, anchor: $(el).text().replace(/\s+/g, ' ').trim().slice(0, 120) || ($(el).find('img').attr('alt') ?? 'Image'), rel: ($(el).attr('rel') ?? '').toLowerCase() });
            } catch {
              /* not an address */
            }
          });
        }
        rows[i] = { url: urls[i], status: got?.status ?? null, links };
      }
    }),
  );
  const live = rows.filter((r) => r.links.length).length;
  return { query: `${urls.length} ${urls.length === 1 ? 'page' : 'pages'} for ${own}`, cost: 0, summary: `${live} of ${urls.length} link to it`, data: { domain: own, rows } };
}

const TOOLS: Record<string, (p: Project, b: Body) => Promise<Ran>> = { keywords: runKeywords, overview: runOverview, competitors: runCompetitors, audit: runAudit, backlinks: runBacklinks, linkcheck: runLinkCheck };

/** Saved results are joined with the map as it is today, not as it was when they were bought. */
function runView(p: Project, { tool, query, createdAt }: RunInfo, data: unknown): unknown {
  if (tool === 'keywords') {
    const find = topicFinder(p.id);
    const d = data as { paid: boolean; keywords: KeywordIdea[] };
    const ranks = new Map(mapOf(p.id).flatMap((n) => n.keywords).filter((k) => k.rankPos).map((k) => [k.kw, k.rankPos]));
    return { ...d, volume: distinctVolume(d.keywords), keywords: d.keywords.map((k) => ({ ...k, rankPos: ranks.get(k.kw) ?? null, topic: topicBrief(find(k.kw)) })) };
  }
  if (tool === 'overview') return overviewView(p, query, data as SearchPage, createdAt);
  if (tool === 'audit') return auditView(p, data as Audit);
  if (tool === 'competitors') {
    const own = ownHost(p);
    const d = data as { asked: number; rows: { domain: string }[] };
    return { ...d, rows: d.rows.map((r) => ({ ...r, own: sameSite(r.domain, own), general: GENERAL.test(r.domain) })) };
  }
  return data;
}

export function registerTools(app: FastifyInstance) {
  type P = { Params: { id: string; nodeId: string; noteId: string; tool: string; runId: string }; Querystring: Query };
  const refuse = (reply: FastifyReply, e: unknown) => {
    if (e instanceof Refused) return reply.code(e.code).send({ error: e.message });
    const text = e instanceof Error ? e.message : '';
    if (text.startsWith('DataForSEO')) return reply.code(422).send({ error: `${text.replace(/^DataForSEO: /, 'DataForSEO answered: ')}` });
    if (e instanceof Error && e.name === 'TimeoutError') return reply.code(422).send({ error: 'The data source took too long to answer. Try again.' });
    throw e;
  };

  // improvements
  app.get<P>('/projects/:id/improve', async (req, reply) => {
    const id = req.params.id;
    if (!store.getResult(id, 'pages')) return notFound(reply, 'Page inventory');
    const q = req.query;
    const { live, tabs, pages, clean, score } = siteFixes(id);
    let items = byTab(live, q.tab);
    const checks: Record<string, number> = {};
    const levels: Record<string, number> = { high: 0, medium: 0, low: 0 };
    for (const f of items) {
      checks[f.check] = (checks[f.check] ?? 0) + 1;
      levels[f.level]++;
    }
    if (q.level) items = items.filter((f) => f.level === q.level);
    if (q.check) items = items.filter((f) => f.check === q.check);
    const needle = (q.q ?? '').trim().toLowerCase();
    if (needle) items = items.filter((f) => `${f.url} ${f.pageTitle} ${f.title} ${f.nodeTitle ?? ''}`.toLowerCase().includes(needle));
    return { ...paged(items, q.page), tabs, checked: pages, clean, score, levels, checks: Object.entries(checks).map(([key, count]) => ({ key, label: CHECKS[key], count })).sort((a, b) => b.count - a.count) };
  });
  app.get<P>('/projects/:id/topics/:nodeId/improve', async (req, reply) => {
    const node = mapOf(req.params.id).find((n) => n.id === req.params.nodeId);
    return node ? improveTopic(req.params.id, node) : notFound(reply, 'Topic');
  });

  // notes
  app.get<P>('/projects/:id/notes', async (req, reply) => {
    if (!store.getProject(req.params.id)) return notFound(reply);
    const nodes = new Map(mapOf(req.params.id).map((n) => [n.id, n]));
    const all = store.notes(req.params.id);
    const { node, tab = 'all', q = '' } = req.query;
    const inTab: Record<string, (n: (typeof all)[number]) => boolean> = { all: () => true, map: (n) => n.nodeId === null, topics: (n) => n.nodeId !== null };
    const needle = q.trim().toLowerCase();
    const items = all.filter((n) => (node ? n.nodeId === node : (inTab[tab] ?? inTab.all)(n))).filter((n) => !needle || `${n.body} ${n.nodeTitle} ${n.user}`.toLowerCase().includes(needle));
    return { ...paged(items.map((n) => ({ ...n, nodeCode: nodes.get(n.nodeId ?? '')?.code ?? null })), req.query.page), tabs: Object.fromEntries(Object.entries(inTab).map(([k, f]) => [k, all.filter(f).length])) };
  });
  const bodyOf = (b: unknown) => String((b as Body | null)?.body ?? '').trim().slice(0, 4000);
  app.post<P>('/projects/:id/notes', async (req, reply) => {
    if (!store.getProject(req.params.id)) return notFound(reply);
    const body = bodyOf(req.body);
    if (!body) return reply.code(400).send({ error: 'Write something first.' });
    const nodeId = (req.body as Body).nodeId;
    const node = nodeId ? mapOf(req.params.id).find((n) => n.id === nodeId) : null;
    if (nodeId && !node) return notFound(reply, 'Topic');
    return { id: store.addNote(req.params.id, node?.id ?? null, node?.title ?? '', body) };
  });
  app.patch<P>('/projects/:id/notes/:noteId', async (req, reply) => {
    const body = bodyOf(req.body);
    if (!body) return reply.code(400).send({ error: 'Write something first.' });
    return store.editNote(req.params.id, req.params.noteId, body) ? { ok: true } : notFound(reply, 'Note');
  });
  app.delete<P>('/projects/:id/notes/:noteId', async (req, reply) => (store.deleteNote(req.params.id, req.params.noteId) ? { ok: true } : notFound(reply, 'Note')));

  // tools
  app.post<P>('/projects/:id/tools/:tool', async (req, reply) => {
    const p = store.getProject(req.params.id);
    const tool = Object.hasOwn(TOOLS, req.params.tool) ? TOOLS[req.params.tool] : null;
    if (!p || !tool) return notFound(reply, p ? 'Tool' : 'Project');
    try {
      const ran = await tool(p, (req.body ?? {}) as Body);
      const id = store.addRun(p.id, { ...ran, tool: req.params.tool });
      void ran.later?.().then((done) => {
        store.finishRun(p.id, id, done);
        balance.at = 0;
      }, console.error);
      return { id, cost: ran.cost };
    } catch (e) {
      return refuse(reply, e);
    } finally {
      balance.at = 0;
    }
  });
  app.get<P>('/projects/:id/runs', async (req) => paged(store.runs(req.params.id, req.query.tool ?? ''), req.query.page));
  app.get<P>('/projects/:id/runs/:runId', async (req, reply) => {
    const p = store.getProject(req.params.id);
    const run = p && store.getRun(p.id, req.params.runId);
    return run ? { ...run.info, data: runView(p, run.info, run.data) } : notFound(reply, 'Result');
  });
  app.delete<P>('/projects/:id/runs/:runId', ADMIN, async (req, reply) => (store.deleteRun(req.params.id, req.params.runId) ? { ok: true } : notFound(reply, 'Result')));
  app.get<P>('/projects/:id/runs/:runId/export', async (req, reply) => {
    const p = store.getProject(req.params.id);
    const run = p && store.getRun(p.id, req.params.runId);
    if (!run) return notFound(reply, 'Result');
    const v = runView(p, run.info, run.data) as any;
    const name = `${p.name}-${run.info.tool}-${run.info.query}`;
    if (run.info.tool === 'keywords' || run.info.tool === 'audit')
      return sendCsv(reply, name, [['Keyword', 'Searches a month', 'Difficulty', 'Cost per click', 'Intent', 'Their position', 'Their page', 'Topic on your map'], ...v.keywords.map((k: any) => [k.kw, k.volume, k.kd, k.cpc, k.intent, run.info.tool === 'audit' ? k.rankPos : null, k.rankUrl, k.topic?.title])]);
    if (run.info.tool === 'backlinks') return sendCsv(reply, name, [['From page', 'Site', 'Page title', 'To', 'Anchor', 'Follow', 'Site rank', 'First seen'], ...v.links.map((l: any) => [l.from, l.domain, l.title, l.to, l.anchor, l.follow ? 'yes' : 'no', l.rank, l.firstSeen])]);
    return notFound(reply, 'Export');
  });
}

