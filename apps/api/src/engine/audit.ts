import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { load } from 'cheerio/slim';
import { USER_AGENT } from '../config.ts';
import type { LinkSuggestion, MapKeyword, MapNode, PageRecord, PageSummary } from '../types.ts';
import { mainContent, siteKey } from './extract.ts';
import { GENERIC, clamp, contentTokens, stem, stems, titleCase } from './text.ts';

export type Level = 'high' | 'medium' | 'low';
export interface Fix {
  id: string;
  level: Level;
  title: string;
  detail: string;
  /** Text that can be used as it is. */
  copy?: string;
}

export const CHECKS: Record<string, string> = {
  noindex: 'Hidden from Google',
  status: 'Page does not load',
  canonical: 'Points to another page',
  'title-missing': 'No title',
  'title-duplicate': 'Same title as another page',
  'title-long': 'Title too long',
  'title-short': 'Title too short',
  'title-keyword': 'Keyword not in the title',
  'h1-missing': 'No main heading',
  'h1-many': 'Several main headings',
  'meta-missing': 'No meta description',
  'meta-duplicate': 'Same meta description as another page',
  'meta-long': 'Meta description too long',
  thin: 'Too little content',
  headings: 'Few subheadings',
  subtopics: 'Subtopics not answered',
  orphan: 'No links in',
  'few-links': 'Few links in',
  deep: 'Far from the home page',
  schema: 'No structured data',
  alt: 'Images without a description',
  slow: 'Slow to answer',
  viewport: 'Not set up for phones',
};

const POINTS: Record<Level, number> = { high: 18, medium: 8, low: 3 };
export const scoreOf = (fixes: Fix[]) => clamp(100 - fixes.reduce((s, f) => s + POINTS[f.level], 0), 0, 100);

/** Words of a keyword that the text never uses, ignoring filler words and word endings. */
function missingWords(kw: string, have: Set<string>): string[] {
  return [...new Set(contentTokens(kw))].filter((t) => !have.has(stem(t)) && !GENERIC.has(stem(t)));
}

/** Volume of a group of keywords, counting close variants ("scrap metal", "metal scrap") once. */
export function distinctVolume(keywords: { kw: string; volume: number | null }[]): number | null {
  const best = new Map<string, number>();
  for (const k of keywords) {
    if (k.volume === null) continue;
    const key = [...new Set(stems(k.kw))].sort().join(' ') || k.kw;
    best.set(key, Math.max(best.get(key) ?? 0, k.volume));
  }
  return best.size ? [...best.values()].reduce((s, v) => s + v, 0) : null;
}

/** Keywords of the topic that the page does not touch, one line for each distinct question or angle. */
export function untouched(keywords: MapKeyword[], text: string, limit = 10): MapKeyword[] {
  const have = new Set(stems(text));
  const seen = new Set<string>();
  const out: MapKeyword[] = [];
  for (const k of keywords) {
    const miss = missingWords(k.kw, have);
    if (!miss.length) continue;
    const key = miss.map(stem).sort().join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(k);
  }
  return out.sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0)).slice(0, limit);
}

export interface SiteFacts {
  brand: string;
  titles: Map<string, number>;
  metas: Map<string, number>;
}

export function siteFacts(pages: PageRecord[], brand: string): SiteFacts {
  const count = (values: string[]) => {
    const m = new Map<string, number>();
    for (const v of values) if (v) m.set(v.toLowerCase(), (m.get(v.toLowerCase()) ?? 0) + 1);
    return m;
  };
  return { brand, titles: count(pages.map((p) => p.title)), metas: count(pages.map((p) => p.metaDescription)) };
}

function titleIdea(kw: string, brand: string): string {
  const t = titleCase(kw);
  return brand && t.length + brand.length < 57 ? `${t} | ${brand}` : t;
}

/** The keyword in front of what the title already says, when both fit. */
function blend(kw: string, title: string): string | undefined {
  const t = `${titleCase(kw)} | ${title.split(/\s[|–—-]\s/)[0]}`;
  return t.length <= 60 ? t : undefined;
}

type Basics = Pick<PageRecord, 'url' | 'title' | 'metaDescription' | 'h1' | 'h2' | 'canonical' | 'noindex' | 'wordCount'>;

export function checkPage(p: Basics, site: SiteFacts, node: MapNode | null, summary: PageSummary | null): Fix[] {
  const out: Fix[] = [];
  const add = (id: string, level: Level, detail: string, copy?: string) => out.push({ id, level, title: CHECKS[id], detail, copy });
  const kw = node?.primaryKeyword ?? '';
  const inside = (text: string) => missingWords(kw, new Set(stems(text))).length === 0;
  const utility = summary?.kind === 'utility';

  if (p.noindex) add('noindex', utility ? 'low' : 'high', 'A noindex tag tells Google to leave this page out. Remove it if the page should be found in search.');
  if (p.canonical && p.canonical.replace(/\/$/, '') !== p.url.replace(/\/$/, '')) add('canonical', 'medium', `The canonical tag names ${p.canonical}, so Google may show that page instead. Point it at this page unless the other one should win.`);
  if (utility) return out;

  if (!p.title) add('title-missing', 'high', 'Add a title that starts with what people search for.', kw ? titleIdea(kw, site.brand) : undefined);
  else {
    if ((site.titles.get(p.title.toLowerCase()) ?? 0) > 1) add('title-duplicate', 'medium', `${site.titles.get(p.title.toLowerCase())} pages share the title “${p.title}”. Give each one its own.`);
    if (p.title.length > 65) add('title-long', 'low', `${p.title.length} characters. Google usually cuts titles after about 60, so put the important words first.`);
    else if (p.title.length < 25) add('title-short', 'low', `Only ${p.title.length} characters. There is room to say what the page offers and where.`);
    // a navigational search names a place or a company, often someone else's, so it is no advice for a title
    if (kw && node!.intent !== 'navigational' && !inside(p.title)) add('title-keyword', 'medium', `The title is “${p.title}”. It does not mention “${kw}”, the main search for this topic. Work it in if it fits the page.`, blend(kw, p.title));
  }
  if (!p.h1) add('h1-missing', 'medium', 'Add one H1 that says what the page is about.', kw ? titleCase(kw) : undefined);
  if (!p.metaDescription) add('meta-missing', 'medium', 'Write one or two sentences, up to about 155 characters, that say what the visitor gets. Google often uses it under the title.');
  else {
    if ((site.metas.get(p.metaDescription.toLowerCase()) ?? 0) > 1) add('meta-duplicate', 'low', `${site.metas.get(p.metaDescription.toLowerCase())} pages use the same description.`);
    if (p.metaDescription.length > 165) add('meta-long', 'low', `${p.metaDescription.length} characters. Everything after about 155 is usually cut.`);
  }
  if (p.wordCount < 250) add('thin', 'high', `${p.wordCount} words of main content. Answer the topic properly, or fold this page into a stronger one.`);
  if (p.wordCount > 500 && p.h2.length < 3) add('headings', 'low', `${p.h2.length} subheadings for ${p.wordCount.toLocaleString('en-US')} words. Break the text up so readers can find their answer.`);
  if (summary && summary.depth !== 0) {
    if (summary.inlinks === 0) add('orphan', 'high', 'No other page on the site links here. Add a link from at least one related page.');
    else if (summary.contentInlinks < 3) add('few-links', 'medium', `${summary.contentInlinks} links from the text of other pages. Links from related pages show which page matters for this topic.`);
    if (summary.depth > 3) add('deep', 'low', `${summary.depth} clicks from the home page. Link to it from a hub page.`);
  }
  return out;
}

// ── Live look at one page ─────────────────────────────────────────────────────
export interface Live extends Basics {
  status: number;
  ms: number;
  kb: number;
  text: string;
  h1Count: number;
  schema: string[];
  images: number;
  noAlt: number;
  viewport: boolean;
  lang: string;
  lists: number;
  tables: number;
  questions: string[];
  intro: string;
  updated: string | null;
  external: number;
}

/** Addresses typed in by a user are only fetched when they lead to the public internet. */
export async function isPublicHost(host: string): Promise<boolean> {
  try {
    const found = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    return found.length > 0 && found.every(({ address: a }) => !/^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1?$|f[cd]|fe80|::ffff:)/i.test(a));
  } catch {
    return false;
  }
}

const tidy = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** With `guard`, every hop of a redirect has to lead to the public internet too. */
export async function fetchHtml(start: string, guard = false, timeoutMs = 15000): Promise<{ status: number; url: string; html: string; ms: number } | null> {
  const t = performance.now();
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    let url = start;
    let res: Response | null = null;
    for (let hop = 0; hop < 6; hop++) {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol) || (guard && !(await isPublicHost(u.hostname.replace(/^\[|\]$/g, ''))))) return null;
      res = await fetch(url, { redirect: 'manual', signal, headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en' } });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!next) break;
      await res.body?.cancel();
      url = new URL(next, url).href;
      res = null;
    }
    if (!res) return null;
    const ms = Math.round(performance.now() - t);
    if (Number(res.headers.get('content-length') ?? 0) > 6_000_000) {
      await res.body?.cancel();
      return { status: res.status, url, html: '', ms };
    }
    return { status: res.status, url, html: (await res.text()).slice(0, 6_000_000), ms };
  } catch {
    return null;
  }
}

function schemaTypes(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) for (const n of node) schemaTypes(n, out);
  else if (node && typeof node === 'object') {
    const t = (node as Record<string, unknown>)['@type'];
    for (const x of Array.isArray(t) ? t : [t]) if (typeof x === 'string') out.add(x);
    for (const v of Object.values(node)) if (v && typeof v === 'object') schemaTypes(v, out);
  }
}

export async function readLive(url: string, guard = false): Promise<Live | null> {
  const got = await fetchHtml(url, guard);
  if (!got) return null;
  const $ = load(got.html);
  const types = new Set<string>();
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      schemaTypes(JSON.parse($(el).text()), types);
    } catch {
      /* broken markup counts as none */
    }
  });
  $('[itemtype]').each((_, el) => void types.add(($(el).attr('itemtype') ?? '').split('/').pop() ?? ''));
  const canonical = $('link[rel="canonical"]').attr('href');
  const updated = $('meta[property="article:modified_time"]').attr('content') ?? $('time[datetime]').first().attr('datetime') ?? null;
  const host = siteKey(new URL(got.url).host);
  const base = {
    title: tidy($('title').first().text()),
    metaDescription: tidy($('meta[name="description"]').attr('content')),
    noindex: /noindex/i.test($('meta[name="robots"]').attr('content') ?? ''),
    viewport: $('meta[name="viewport"]').length > 0,
    lang: $('html').attr('lang') ?? '',
    h1Count: $('h1').length,
  };
  $('script, style, noscript, svg, nav, header, footer, aside, form, iframe, template, [role="navigation"]').remove();
  const main = mainContent($);
  const h1 = tidy($('h1').first().text());
  const h2: string[] = [];
  main.find('h2, h3').each((_, el) => {
    const t = tidy($(el).text());
    if (t && t.length < 160) h2.push(t);
  });
  const images = main.find('img');
  let noAlt = 0;
  images.each((_, el) => {
    if ($(el).attr('alt') === undefined) noAlt++;
  });
  let external = 0;
  main.find('a[href^="http"]').each((_, el) => {
    try {
      if (siteKey(new URL($(el).attr('href')!).host) !== host) external++;
    } catch {
      /* not a link we can read */
    }
  });
  const intro = main.find('p').toArray().map((el) => tidy($(el).text())).find((t) => t.split(' ').length >= 12) ?? '';
  const lists = main.find('ul, ol').length;
  const tables = main.find('table').length;
  main.find('p, li, h1, h2, h3, h4, h5, h6, td, th, div, br, section').each((_, el) => void $(el).append(' '));
  const text = tidy(main.text());
  let canon: string | null = null;
  try {
    canon = canonical ? new URL(canonical, got.url).href : null;
  } catch {
    /* unreadable canonical */
  }
  return {
    url, ...base, status: got.status, ms: got.ms, kb: Math.round(got.html.length / 1024), canonical: canon, h1, h2, text, wordCount: text ? text.split(' ').length : 0,
    schema: [...types].filter(Boolean).slice(0, 12), images: images.length, noAlt, lists, tables, questions: h2.filter((h) => /\?$|^(?:how|what|why|when|which|who|can|does|do|is|are|should|where)\b/i.test(h)), intro, updated, external,
  };
}

const SCHEMA_FOR: Record<string, string> = {
  Article: 'Article',
  'How-to guide': 'Article',
  'Question / explainer article': 'Article',
  'Buying guide': 'Article',
  'Comparison page': 'Article',
  'Best-of / review page': 'Article',
  'Pricing / cost guide': 'Article',
  'Service / product page': 'Service or Product',
  'Location / service-area page': 'LocalBusiness',
};

export function checkLive(live: Live, site: SiteFacts, node: MapNode | null, summary: PageSummary | null): Fix[] {
  if (live.status >= 400) return [{ id: 'status', level: 'high', title: CHECKS.status, detail: `The server answered ${live.status}. Fix the page, or send the address to the closest working page.` }];
  const out = checkPage(live, site, node, summary);
  const add = (id: string, level: Level, detail: string, copy?: string) => out.push({ id, level, title: CHECKS[id], detail, copy });
  if (live.h1Count > 1) add('h1-many', 'low', `${live.h1Count} H1 headings. Keep one for the page topic and make the others H2.`);
  if (!live.schema.length) add('schema', 'low', `Structured data helps Google read the page. ${node ? `${SCHEMA_FOR[node.pageType] ?? 'WebPage'} fits this page.` : ''}`.trim());
  if (live.noAlt) add('alt', 'low', `${live.noAlt} of ${live.images} images have no alt text. Describe what the picture shows.`);
  if (live.ms > 1500) add('slow', 'medium', `Opened twice, the server took at least ${(live.ms / 1000).toFixed(1)} seconds to send the page. Under 0.8 seconds is good.`);
  if (!live.viewport) add('viewport', 'high', 'The page has no viewport tag, so phones show a shrunken desktop page.');
  if (node) {
    const miss = untouched(node.keywords, `${live.title} ${live.h1} ${live.text}`);
    if (miss.length) add('subtopics', miss.length > 3 ? 'medium' : 'low', `People also search for these, and the page does not mention them: ${miss.map((k) => k.kw).join(', ')}.`, miss.map((k) => k.kw).join('\n'));
  }
  const rank: Record<Level, number> = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Things that make a page easy to quote. Google has no special switch for AI answers, so these are good-writing checks. */
export function answerChecks(live: Live, node: MapNode | null): { label: string; ok: boolean; note: string }[] {
  const introWords = live.intro ? live.intro.split(' ').length : 0;
  const kwIn = node ? missingWords(node.primaryKeyword, new Set(stems(live.intro))).length === 0 : true;
  return [
    { label: 'Can be shown in Google', ok: !live.noindex && live.status < 400, note: live.noindex ? 'A noindex tag blocks it.' : 'Nothing blocks it.' },
    { label: 'Answers early', ok: introWords > 0 && introWords <= 80 && kwIn, note: !introWords ? 'No opening paragraph found.' : !kwIn ? 'The first paragraph does not mention the topic.' : introWords > 80 ? `The first paragraph runs to ${introWords} words. Lead with a short answer.` : 'The first paragraph is short and on topic.' },
    { label: 'Uses questions as headings', ok: live.questions.length >= 2, note: `${live.questions.length} of ${live.h2.length} subheadings ask or answer a question.` },
    { label: 'Has lists or tables', ok: live.lists + live.tables > 0, note: `${live.lists} lists, ${live.tables} tables.` },
    { label: 'Links to other sites', ok: live.external > 0, note: live.external ? `${live.external} links to other sites.` : 'None. Link the source when you quote a fact or a number.' },
    { label: 'Shows a date', ok: Boolean(live.updated), note: live.updated ? `Marked ${live.updated.slice(0, 10)}.` : 'No publish or update date in the page.' },
  ];
}

// ── Writing brief for a page that does not exist yet ──────────────────────────
export interface Brief {
  title: string;
  h1: string;
  url: string;
  pageType: string;
  schema: string;
  sections: { heading: string; volume: number | null }[];
  questions: string[];
}

const QUESTION = /^(?:how|what|why|when|which|who|can|does|do|is|are|should|where)\b/i;

export function writeBrief(node: MapNode, brand: string): Brief {
  const main = new Set(stems(node.primaryKeyword));
  const seen = new Set<string>();
  const sections: Brief['sections'] = [];
  const questions: string[] = [];
  for (const k of [...node.keywords].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))) {
    const extra = [...new Set(stems(k.kw))].filter((s) => !main.has(s) && !GENERIC.has(s)).sort();
    const key = extra.join(' ');
    // one letter or number left over is an autocomplete fragment, not a subject
    if (!extra.length || seen.has(key) || extra.every((s) => s.length < 3)) continue;
    seen.add(key);
    if (QUESTION.test(k.kw)) questions.push(k.kw[0].toUpperCase() + k.kw.slice(1) + '?');
    else sections.push({ heading: titleCase(k.kw), volume: k.volume });
  }
  return { title: titleIdea(node.primaryKeyword, brand), h1: titleCase(node.primaryKeyword), url: node.slug, pageType: node.pageType, schema: SCHEMA_FOR[node.pageType] ?? 'WebPage', sections: sections.slice(0, 8), questions: questions.slice(0, 8) };
}

export const linksInto = (links: LinkSuggestion[], url: string) => links.filter((l) => l.to === url).slice(0, 6);
export const linksOut = (links: LinkSuggestion[], url: string) => links.filter((l) => l.from === url).slice(0, 6);
